"""Firefly III: accounts, summary, transactions (split level), insights, budgets, bills."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

import httpx

from ..config_loader import DashboardConfig
from ..settings import Settings
from ..util import iso, money_or_none, shown_years, today_local, utcnow
from .base import BaseIntegration, Degraded, attempt, bearer_headers, describe_error, error_text, load_fixture, make_client, request, shift_date, together

log = logging.getLogger("frankenstein.firefly")

FIREFLY_ACCEPT = "application/vnd.api+json, application/json"
MAX_PAGES = 200  # 100 rows each: a cap of 20,000 rows per listing before the refresh is marked degraded
MAX_REQUESTS = 4  # at the same time: a home server answers each one with a database query
FIXTURE_ANCHOR = date(2026, 10, 20)


def _dec(value: Any) -> Decimal:
    """Money that tolerates a null or malformed Firefly amount (one bad split must not fail the refresh)."""
    return money_or_none(value) or Decimal("0.00")


def _money_str(value: Any) -> str:
    return f"{_dec(value):.2f}"


def flatten_transactions(groups: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Flatten Firefly transaction groups into split rows keyed by transaction_journal_id."""
    rows: list[dict[str, Any]] = []
    for group in groups:
        gid = str(group.get("id"))
        attrs = group.get("attributes", {}) or {}
        for split in attrs.get("transactions", []) or []:
            raw_date = str(split.get("date") or "")
            rows.append(
                {
                    "journal_id": int(split.get("transaction_journal_id") or 0),
                    "group_id": gid,
                    "type": split.get("type"),
                    "date": raw_date[:10],
                    "amount": _money_str(split.get("amount")),
                    "description": split.get("description") or "",
                    "source_id": str(split.get("source_id")) if split.get("source_id") is not None else None,
                    "source_name": split.get("source_name") or "",
                    "source_type": split.get("source_type"),
                    "destination_id": str(split.get("destination_id")) if split.get("destination_id") is not None else None,
                    "destination_name": split.get("destination_name") or "",
                    "destination_type": split.get("destination_type"),
                    "category_name": split.get("category_name") or "",
                    "budget_name": split.get("budget_name") or "",
                    "tags": list(split.get("tags") or []),
                    "notes": split.get("notes") or "",
                    "external_id": split.get("external_id"),
                    "currency_code": split.get("currency_code") or "USD",
                }
            )
    rows.sort(key=lambda r: (r["date"], r["journal_id"]))
    return rows


def normalize_accounts(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Active accounts with balances as two decimal strings. credit_limit is Firefly's virtual balance, which this
    dashboard uses as the limit for credit card accounts (Firefly has no dedicated field)."""
    out = []
    for item in items:
        a = item.get("attributes", {}) or {}
        if a.get("active") is False:
            continue
        out.append(
            {
                "id": str(item.get("id")),
                "name": a.get("name") or "",
                "type": a.get("type") or "",
                "role": a.get("account_role") or "",
                "liability_type": a.get("liability_type"),
                "currency": a.get("currency_code") or "USD",
                "balance": _money_str(a.get("current_balance")),
                "balance_date": (a.get("current_balance_date") or "")[:10] or None,
                "credit_limit": _money_str(a.get("virtual_balance")) if money_or_none(a.get("virtual_balance")) else None,
                "include_net_worth": a.get("include_net_worth", True),
                "notes": a.get("notes") or "",
            }
        )
    return out


def normalize_summary(raw: Any) -> dict[str, str | None]:
    """Summary basic returns keys like net-worth-in-USD. Take the first currency variant of each."""
    out: dict[str, str | None] = {"net_worth": None, "spent": None, "earned": None, "bills_unpaid": None, "left_to_spend": None, "currency": None}
    mapping = {
        "net-worth-in-": "net_worth",
        "spent-in-": "spent",
        "earned-in-": "earned",
        "bills-unpaid-in-": "bills_unpaid",
        "left-to-spend-in-": "left_to_spend",
    }
    items = raw.values() if isinstance(raw, dict) else raw
    for item in items:
        key = str(item.get("key", ""))
        for prefix, name in mapping.items():
            if key.startswith(prefix) and out[name] is None:
                value = item.get("monetary_value")
                if value is None:
                    value = item.get("value_parsed")
                out[name] = _money_str(value)
                out["currency"] = out["currency"] or item.get("currency_code")
    return out


def normalize_insight(raw: Any) -> list[dict[str, Any]]:
    """Insight endpoints return a list of {name, difference}; amounts are made positive and sorted descending."""
    out = []
    for item in raw or []:
        amount = _dec(item.get("difference_float", item.get("difference")))
        out.append({"id": str(item.get("id")), "name": item.get("name") or "(none)", "amount": _money_str(abs(amount))})
    out.sort(key=lambda x: Decimal(x["amount"]), reverse=True)
    return out


def normalize_budgets(budgets: list[dict[str, Any]], limits: dict[str, list[dict[str, Any]]]) -> list[dict[str, Any]]:
    """Budgets with this month's limit and spent totals summed over their budget limits."""
    out = []
    for b in budgets:
        a = b.get("attributes", {}) or {}
        if a.get("active") is False:
            continue
        bid = str(b.get("id"))
        limit_total = Decimal("0.00")
        spent_total = Decimal("0.00")
        for lim in limits.get(bid, []):
            la = lim.get("attributes", {}) or {}
            limit_total += _dec(la.get("amount"))
            spent_total += abs(_dec(la.get("spent")))
        if limit_total == 0:
            # Firefly also reports spent on the budget itself for the period
            for s in a.get("spent", []) or []:
                spent_total += abs(_dec(s.get("sum")))
        out.append({"id": bid, "name": a.get("name") or "", "limit": _money_str(limit_total), "spent": _money_str(spent_total)})
    return out


def normalize_bills(raw: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Active bills (Firefly calls them subscriptions in newer versions) with the next expected date."""
    out = []
    for b in raw:
        a = b.get("attributes", {}) or {}
        if a.get("active") is False:
            continue
        next_dates = a.get("pay_dates") or []
        paid = a.get("paid_dates") or []
        next_expected = a.get("next_expected_match")
        if not next_expected and next_dates:
            next_expected = next_dates[0]
        out.append(
            {
                "id": str(b.get("id")),
                "name": a.get("name") or "",
                "amount_min": _money_str(a.get("amount_min")),
                "amount_max": _money_str(a.get("amount_max")),
                "next_expected": (next_expected or "")[:10] or None,
                "paid_this_period": bool(paid),
                "repeat_freq": a.get("repeat_freq"),
            }
        )
    return out


def normalize_piggy_banks(raw: list[dict[str, Any]], events: dict[str, list[dict[str, Any]]], month_start: date) -> list[dict[str, Any]]:
    """Firefly piggy banks as savings goals: the target, what is saved, what went in since the month started (the
    piggy bank's events dated in the month) and the account the money sits in. Reads both the single account shape
    (Firefly 6.1) and the account list (6.2)."""
    out = []
    for p in raw:
        a = p.get("attributes", {}) or {}
        if a.get("active") is False:
            continue
        pid = str(p.get("id"))
        accounts = a.get("accounts") or []
        if accounts:
            first = accounts[0] or {}
            account_id = str(first.get("id") or first.get("account_id") or "") or None
            account_name = str(first.get("name") or first.get("account_name") or "")
            saved = sum((_dec(x.get("current_amount")) for x in accounts), Decimal("0"))
        else:
            account_id = str(a["account_id"]) if a.get("account_id") is not None else None
            account_name = str(a.get("account_name") or "")
            saved = _dec(a.get("current_amount"))
        target = _dec(a.get("target_amount"))
        this_month = Decimal("0")
        for e in events.get(pid, []):
            ea = e.get("attributes", {}) or {}
            when = str(ea.get("date") or ea.get("created_at") or "")[:10]
            if when and date.fromisoformat(when) >= month_start:
                this_month += _dec(ea.get("amount"))
        out.append(
            {
                "id": pid,
                "name": a.get("name") or "",
                "account_id": account_id,
                "account_name": account_name,
                "target": _money_str(target),
                "saved": _money_str(saved),
                "left": _money_str(max(Decimal("0"), target - saved)),
                "pct": float(round(saved / target * 100, 1)) if target > 0 else None,
                "this_month": _money_str(this_month),
                "start_date": (a.get("start_date") or "")[:10] or None,
                "target_date": (a.get("target_date") or "")[:10] or None,
                "notes": a.get("notes") or "",
                "order": int(a.get("order") or 0),
            }
        )
    out.sort(key=lambda g: (g["order"], str(g["name"]).lower()))
    return out


def normalize_recurrences(raw: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Firefly's recurring transactions (the ones it creates by itself on a schedule), active or not, with their
    first split's amount and accounts so the dashboard can say what each one does."""
    out = []
    for r in raw:
        a = r.get("attributes", {}) or {}
        splits = a.get("transactions") or []
        first = splits[0] if splits else {}
        reps = a.get("repetitions") or []
        rep0 = reps[0] if reps else {}
        out.append(
            {
                "id": str(r.get("id")),
                "title": a.get("title") or "",
                "description": first.get("description") or "",
                "type": a.get("type") or first.get("type") or "",
                "active": a.get("active") is not False,
                "amount": _money_str(first.get("amount")),
                "source_name": first.get("source_name") or "",
                "destination_name": first.get("destination_name") or "",
                "frequency": rep0.get("type") or "",
                "first_date": (a.get("first_date") or "")[:10] or None,
                "latest_date": (a.get("latest_date") or "")[:10] or None,
                "repeat_until": (a.get("repeat_until") or "")[:10] or None,
                "next_date": ((rep0.get("occurrences") or [None])[0] or "")[:10] or None,
                "notes": a.get("notes") or "",
            }
        )
    out.sort(key=lambda r: (not r["active"], str(r["title"]).lower()))
    return out


def window_start(today: date) -> date:
    """Transactions window start: Jan 1 of the current year minus 60 days (spec 8.5.5).

    In the first two weeks of January it reaches back over the year that just ended as well, so that year can still be
    looked at. After that a view of an earlier year sees just the rows that fall inside it (see DECISIONS.md).
    """
    return date(shown_years(today)[-1], 1, 1) - timedelta(days=60)


class Truncated(Exception):
    """A paged listing hit MAX_PAGES; `items` holds the rows fetched so far."""

    def __init__(self, items: list[dict[str, Any]], message: str) -> None:
        super().__init__(message)
        self.items = items


class FireflyClient:
    """The Firefly API with the dashboard's token: single reads, whole listings, and writes."""

    def __init__(self, settings: Settings, client: httpx.AsyncClient) -> None:
        self.base = settings.firefly_url.rstrip("/") + "/api/v1"
        self.client = client
        self._gate = asyncio.Semaphore(MAX_REQUESTS)

    async def get(self, path: str, **params: Any) -> dict[str, Any]:
        async with self._gate:
            resp = await request(self.client, "GET", self.base + path, params=params or None, service="Firefly")
        resp.raise_for_status()
        payload: dict[str, Any] = resp.json()
        return payload

    async def paged(self, path: str, **params: Any) -> list[dict[str, Any]]:
        """Every page of a listing: the first says how many there are, the rest come together.
        Raises Truncated (with the rows so far) past MAX_PAGES."""
        first = await self.get(path, page=1, limit=100, **params)
        total = int(((first.get("meta") or {}).get("pagination") or {}).get("total_pages") or 1)
        rest = await together((self.get(path, page=n, limit=100, **params) for n in range(2, min(total, MAX_PAGES) + 1)), limit=MAX_REQUESTS)
        items = [row for payload in (first, *rest) for row in payload.get("data") or []]
        if total > MAX_PAGES:
            raise Truncated(items, f"{path} truncated at {MAX_PAGES} pages")
        return items

    async def send(self, method: str, path: str, body: dict[str, Any], retries: int = 2) -> httpx.Response:
        """A write. The reply is handed back unread: once Firefly has accepted it, a body we cannot parse is no failure."""
        resp = await request(self.client, method, self.base + path, json=body, retries=retries, service="Firefly")
        resp.raise_for_status()
        return resp


@asynccontextmanager
async def firefly_client(settings: Settings, timeout: float = 20.0) -> AsyncIterator[FireflyClient]:
    async with make_client(timeout=timeout, headers=bearer_headers(settings.firefly_token, FIREFLY_ACCEPT)) as client:
        yield FireflyClient(settings, client)


class FireflyIntegration(BaseIntegration):
    name = "firefly"
    interval_seconds = 10 * 60
    required_env = ["FIREFLY_URL", "FIREFLY_TOKEN"]

    def __init__(self, settings: Settings, config: DashboardConfig) -> None:
        super().__init__(settings, config)
        self._logged_version: str | None = None

    async def fetch(self) -> dict[str, Any]:
        today = today_local()
        start = window_start(today)
        month_start = today.replace(day=1)
        month_end = (month_start + timedelta(days=40)).replace(day=1) - timedelta(days=1)
        month = {"start": month_start.isoformat(), "end": month_end.isoformat()}
        errors: dict[str, str] = {}
        async with firefly_client(self.settings) as ff:
            version = ((await ff.get("/about")).get("data") or {}).get("version")
            if version != self._logged_version:
                log.info("Firefly III version %s", version)
                self._logged_version = version

            async def transactions() -> list[dict[str, Any]]:
                try:
                    groups = await ff.paged("/transactions", start=start.isoformat(), end=today.isoformat(), type="all")
                except Truncated as exc:
                    groups = exc.items
                    errors["transactions"] = str(exc)
                return flatten_transactions(groups)

            async def summary() -> dict[str, str | None]:
                return normalize_summary(await ff.get("/summary/basic", **month))

            async def insight(kind: str) -> list[dict[str, Any]]:
                return normalize_insight(await ff.get(f"/insight/expense/{kind}", **month))

            async def limits_for(bid: str) -> list[dict[str, Any]]:
                try:
                    return (await ff.get(f"/budgets/{bid}/limits", **month)).get("data") or []
                except Exception as exc:
                    errors.setdefault("budgets", f"limits: {describe_error(exc, 'Firefly')}")  # or a budget reads as $0 without a word
                    return []

            async def budgets() -> list[dict[str, Any]]:
                raw = await ff.paged("/budgets", **month)  # Firefly fills in what was spent only when it is given the dates
                ids = [str(b.get("id")) for b in raw]
                return normalize_budgets(raw, dict(zip(ids, await together(limits_for(bid) for bid in ids), strict=True)))

            async def bills() -> list[dict[str, Any]]:
                return normalize_bills(await ff.paged("/bills", start=today.isoformat(), end=(today + timedelta(days=14)).isoformat()))

            async def recurrences() -> list[dict[str, Any]]:
                return normalize_recurrences(await ff.paged("/recurrences"))

            async def events_for(pid: str) -> list[dict[str, Any]]:
                try:
                    return await ff.paged(f"/piggy-banks/{pid}/events")
                except Exception as exc:
                    errors.setdefault("piggy_banks", f"events: {describe_error(exc, 'Firefly')}")
                    return []

            async def piggy_banks() -> list[dict[str, Any]]:
                raw = await ff.paged("/piggy-banks")
                ids = [str(p.get("id")) for p in raw]
                return normalize_piggy_banks(raw, dict(zip(ids, await together(events_for(pid) for pid in ids), strict=True)), month_start)

            # accounts and transactions must load; the rest is optional and noted when it fails. FireflyClient limits
            # how many requests run at once, so everything can be started here.
            optional: list[tuple[str, Any, Any]] = [
                ("summary", summary(), {}),
                ("categories", insight("category"), []),
                ("merchants", insight("expense"), []),
                ("budgets", budgets(), []),
                ("bills", bills(), []),
                ("recurrences", recurrences(), []),
                ("piggy_banks", piggy_banks(), []),
            ]
            assets, liabilities, rows, *parts = await together(
                [
                    ff.paged("/accounts", type="asset"),
                    ff.paged("/accounts", type="liabilities"),
                    transactions(),
                    *(attempt(label, call, errors, default, "Firefly") for label, call, default in optional),
                ],
                limit=3 + len(optional),
            )

        labels = [label for label, _, _ in optional]
        data = {
            "about": {"version": version},
            "accounts": normalize_accounts(assets + liabilities),
            "transactions": rows,
            "window": {"start": start.isoformat(), "end": today.isoformat()},
            **dict(zip(labels, parts, strict=True)),
            "fetched_date": today.isoformat(),
        }
        if errors:
            raise Degraded(data, error_text(errors, ["transactions", *labels]))
        return data

    # ------------------------------------------------------------------
    def mock(self) -> dict[str, Any]:
        today = today_local()
        delta = today - FIXTURE_ANCHOR
        fx = load_fixture("firefly/firefly.json")

        def _shift(value: str | None) -> str | None:
            return shift_date(value, delta)

        groups = fx["transactions"]["data"]
        for g in groups:
            for split in g["attributes"]["transactions"]:
                split["date"] = _shift(split["date"])
        accounts = normalize_accounts(fx["accounts"]["data"])
        for a in accounts:
            a["balance_date"] = _shift(a["balance_date"])
        bills = normalize_bills(fx["bills"]["data"])
        for b in bills:
            b["next_expected"] = _shift(b["next_expected"])
        recurrences = normalize_recurrences((fx.get("recurrences") or {}).get("data") or [])
        for r in recurrences:
            for key in ("first_date", "latest_date", "next_date"):
                r[key] = _shift(r[key])
        events: dict[str, list[dict[str, Any]]] = fx.get("piggy_bank_events") or {}
        for rows in events.values():
            for e in rows:
                e["attributes"]["created_at"] = _shift(e["attributes"]["created_at"])
        goals = normalize_piggy_banks((fx.get("piggy_banks") or {}).get("data") or [], events, today.replace(day=1))
        for g in goals:
            g["start_date"] = _shift(g["start_date"])
            g["target_date"] = _shift(g["target_date"])
        return {
            "about": {"version": fx["about"]["data"]["version"]},
            "accounts": accounts,
            "summary": normalize_summary(fx["summary"]),
            "transactions": flatten_transactions(groups),
            "window": {"start": window_start(today).isoformat(), "end": today.isoformat()},
            "categories": normalize_insight(fx["insight_category"]),
            "merchants": normalize_insight(fx["insight_expense"]),
            "budgets": normalize_budgets(fx["budgets"]["data"], {str(b["id"]): fx["budget_limits"].get(str(b["id"]), []) for b in fx["budgets"]["data"]}),
            "bills": bills,
            "recurrences": recurrences,
            "piggy_banks": goals,
            "fetched_date": today.isoformat(),
        }


# --------------------------------------------------------------------------
# Optional: Firefly Data Importer auto import trigger
# --------------------------------------------------------------------------
def importer_base(settings: Settings) -> str:
    """The importer URL with a scheme: a bare host:port in .env is taken as http://, not refused."""
    url = settings.firefly_importer_url.strip().rstrip("/")
    if url and "://" not in url:
        url = "http://" + url
    return url


async def trigger_importer(settings: Settings) -> dict[str, Any]:
    """Ask the Firefly Data Importer to run: upload one configuration JSON (/autoupload) when
    FIREFLY_IMPORT_CONFIG names a readable file, otherwise its configured directory (/autoimport)."""
    base = importer_base(settings)
    config_path = Path(settings.firefly_import_config) if settings.firefly_import_config else None
    async with make_client(timeout=120.0) as client:
        if config_path is not None:
            if not config_path.is_file():
                raise FileNotFoundError(f"FIREFLY_IMPORT_CONFIG not found inside the container: {config_path}")
            files = {"json": (config_path.name, config_path.read_bytes(), "application/json")}
            resp = await client.post(
                f"{base}/autoupload", data={"secret": settings.firefly_importer_secret}, files=files, headers={"Accept": "application/json"}
            )
            mode = "autoupload"
        else:
            params = {"directory": settings.firefly_importer_dir, "secret": settings.firefly_importer_secret}
            resp = await client.post(f"{base}/autoimport", params=params, headers={"Accept": "application/json"})
            mode = "autoimport"
    return {"status_code": resp.status_code, "ok": resp.status_code < 400, "mode": mode, "triggered_at": iso(utcnow())}


# --------------------------------------------------------------------------
# Recurring transactions: switch one on or off
# --------------------------------------------------------------------------
async def set_recurrence_active(settings: Settings, recurrence_id: str, active: bool) -> None:
    """PUT the recurrence's active flag. Firefly stops creating its transactions from then on; the ones it already
    created stay in the ledger."""
    async with firefly_client(settings) as ff:
        await ff.send("PUT", f"/recurrences/{recurrence_id}", {"active": active})


# --------------------------------------------------------------------------
# Savings goals: a new piggy bank
# --------------------------------------------------------------------------
async def create_piggy_bank(settings: Settings, name: str, account_id: str, target: str, target_date: str | None, notes: str) -> str | None:
    """POST a piggy bank on the given asset account. Sends the account both ways Firefly has asked for it (6.1 wants
    account_id, 6.2 wants an accounts list) and returns the new id when the reply carries one."""
    body: dict[str, Any] = {
        "name": name,
        "account_id": account_id,
        "accounts": [{"account_id": account_id}],
        "target_amount": target,
        "start_date": today_local().isoformat(),
        "notes": notes or None,
    }
    if target_date:
        body["target_date"] = target_date
    async with firefly_client(settings) as ff:
        # one try: a create that timed out may still have gone through, and a second one would make a second goal
        resp = await ff.send("POST", "/piggy-banks", body, retries=0)
    try:
        new_id = (resp.json().get("data") or {}).get("id")
    except (ValueError, AttributeError):
        return None
    return str(new_id) if new_id is not None else None


# --------------------------------------------------------------------------
# Optional: tag write back
# --------------------------------------------------------------------------
async def add_tags_to_group(settings: Settings, group_id: str, journal_id: int, new_tags: list[str]) -> bool:
    """PUT the full split array back with extra tags on the given journal. Never drops splits or tags."""
    async with firefly_client(settings) as ff:
        group = (await ff.get(f"/transactions/{group_id}")).get("data", {})
        attrs = group.get("attributes", {}) or {}
        splits = []
        changed = False
        for split in attrs.get("transactions", []) or []:
            tags = list(split.get("tags") or [])
            if int(split.get("transaction_journal_id") or 0) == journal_id:
                for t in new_tags:
                    if t not in tags:
                        tags.append(t)
                        changed = True
            payload = {
                "transaction_journal_id": split.get("transaction_journal_id"),
                "type": split.get("type"),
                "date": split.get("date"),
                "amount": split.get("amount"),
                "description": split.get("description"),
                "source_id": split.get("source_id"),
                "destination_id": split.get("destination_id"),
                "category_name": split.get("category_name"),
                "budget_id": split.get("budget_id"),
                "notes": split.get("notes"),
                "tags": tags,
            }
            splits.append({k: v for k, v in payload.items() if v is not None})
        if not changed:
            return False
        body = {"apply_rules": False, "fire_webhooks": False, "group_title": attrs.get("group_title"), "transactions": splits}
        await ff.send("PUT", f"/transactions/{group_id}", body)
        return True
