"""Monthly savings interest: look up the account's APY on the web, compute the month's interest
from Firefly's daily balances, and post it once as a deposit from a revenue account.

Marcus credits interest at the end of each month and its own site refuses automated requests, so the
rate comes from public search results (DuckDuckGo, then Bing) and the amount is computed here: daily
compounding at the APY over each day's closing balance. One deposit per account per month, keyed by
external_id, so a rerun never posts twice.

Backfill or redo a month by hand:  python -m app.integrations.interest 2026-11 [--since 2026-08-09] [--apy 3.50] [--dry-run]
"""

from __future__ import annotations

import argparse
import asyncio
import calendar
import html
import re
from collections import Counter
from datetime import date, timedelta
from decimal import Decimal, localcontext
from typing import Any

import httpx

from ..settings import Settings
from ..util import money
from .base import bearer_headers, make_client, request
from .firefly import FIREFLY_ACCEPT

SEARCH_URLS = (
    "https://html.duckduckgo.com/html/",
    "https://www.bing.com/search",
)
BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
APY_RE = re.compile(r"(\d{1,2}\.\d{1,2})\s*%\s*APY", re.IGNORECASE)
MIN_AGREEING = 2  # a rate must appear at least this often in the results to be trusted
SANE_APY = (Decimal("0.05"), Decimal("10"))
CONTEXT_CHARS = 120  # how far before a rate the bank's name must appear for the rate to count
OFFER_WORDS = re.compile(r"\b(cds?|certificates?|up to|bonus|promo\w*|checking|money market)\b", re.IGNORECASE)
MAX_STEP = Decimal("0.75")  # a search rate further than this from the last good rate is treated as a misread


def posting_day(year: int, month: int) -> date:
    """The day before the last day of the month: when the month's interest is posted."""
    return date(year, month, calendar.monthrange(year, month)[1]) - timedelta(days=1)


def apy_from_text(raw_html: str, bank: str = "marcus") -> Decimal | None:
    """The APY most search results agree on for the bank's savings account (percent, e.g. 3.50), or None.

    A rate counts only when the bank's name appears shortly before it and no CD, checking, "up to" or
    promotional wording sits between the two, so roundups listing other banks or products do not outvote it."""
    text = re.sub(r"<script.*?</script>|<style.*?</style>", " ", raw_html, flags=re.S)
    text = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", text)))
    rates = []
    for m in APY_RE.finditer(text):
        before = text[max(0, m.start() - CONTEXT_CHARS) : m.start()]
        named = before.lower().rfind(bank.lower())
        if named < 0 or OFFER_WORDS.search(before[named:]):
            continue
        rates.append(Decimal(m.group(1)))
    rates = [r for r in rates if SANE_APY[0] <= r <= SANE_APY[1]]
    if not rates:
        return None
    rate, count = Counter(rates).most_common(1)[0]
    return rate.quantize(Decimal("0.01")) if count >= MIN_AGREEING else None


def search_queries(primary: str) -> list[str]:
    """The configured query first, then plainer wordings: engines rank rate roundups differently per phrasing."""
    out = [primary, "marcus goldman sachs online savings APY", "marcus savings account interest rate APY"]
    return list(dict.fromkeys(q for q in out if q))


async def lookup_apy(query: str) -> tuple[Decimal | None, str]:
    """Search the web for the rate; (apy percent, source) with source naming the engine or the failure."""
    errors = []
    async with make_client(timeout=20.0, headers={"User-Agent": BROWSER_UA, "Accept-Language": "en-US,en;q=0.9"}) as client:
        for url in SEARCH_URLS:
            host = httpx.URL(url).host
            for q in search_queries(query):
                try:
                    resp = await client.get(url, params={"q": q})
                except httpx.HTTPError as exc:
                    errors.append(f"{host}: {exc.__class__.__name__}")
                    break
                if resp.status_code != 200:  # DuckDuckGo answers 202 with a challenge page when it rate limits
                    errors.append(f"{host}: HTTP {resp.status_code}")
                    break
                apy = apy_from_text(resp.text)
                if apy is not None:
                    return apy, host
            else:
                errors.append(f"{host}: no agreeing APY")
    return None, "; ".join(errors)


def daily_rate(apy_percent: Decimal) -> Decimal:
    """Daily compounding rate equivalent to the APY."""
    with localcontext() as ctx:
        ctx.prec = 28
        return ((Decimal(1) + apy_percent / 100).ln() / 365).exp() - 1


def month_interest(opening: Decimal, changes: dict[date, Decimal], start: date, end: date, apy_percent: Decimal) -> Decimal:
    """Interest on each day's closing balance from start through end (inclusive), compounding daily."""
    rate = daily_rate(apy_percent)
    balance = opening
    accrued = Decimal(0)
    day = start
    while day <= end:
        balance += changes.get(day, Decimal(0))
        accrued += (balance + accrued) * rate
        day += timedelta(days=1)
    return money(accrued)


def external_id(account_id: str, year: int, month: int) -> str:
    return f"fc-interest-{account_id}-{year:04d}-{month:02d}"


class FireflyInterest:
    """The Firefly side: find the account, read its balances, post the deposit."""

    def __init__(self, settings: Settings, client: httpx.AsyncClient):
        self.base = settings.firefly_url.rstrip("/") + "/api/v1"
        self.client = client

    async def _get(self, path: str, **params: Any) -> dict[str, Any]:
        resp = await request(self.client, "GET", self.base + path, params=params or None, service="Firefly")
        resp.raise_for_status()
        data: dict[str, Any] = resp.json()
        return data

    async def account_id(self, name: str) -> str:
        data = await self._get("/accounts", type="asset", limit=200)
        for acct in data.get("data", []):
            if (acct.get("attributes", {}).get("name") or "").strip().lower() == name.strip().lower():
                return str(acct["id"])
        raise LookupError(f"no Firefly asset account named {name!r}")

    async def balance_on(self, account_id: str, day: date) -> Decimal:
        """Closing balance at the end of `day`."""
        data = await self._get(f"/accounts/{account_id}", date=day.isoformat())
        return Decimal(str(data["data"]["attributes"]["current_balance"]))

    async def splits(self, account_id: str, start: date, end: date) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        page = 1
        while True:
            data = await self._get(f"/accounts/{account_id}/transactions", start=start.isoformat(), end=end.isoformat(), limit=100, page=page)
            for group in data.get("data", []):
                out.extend(group.get("attributes", {}).get("transactions", []) or [])
            pages = int(data.get("meta", {}).get("pagination", {}).get("total_pages", 1) or 1)
            if page >= pages:
                return out
            page += 1

    async def post_deposit(self, account_id: str, revenue_name: str, day: date, amount: Decimal, ext_id: str, notes: str) -> str:
        split = {
            "type": "deposit",
            "date": day.isoformat(),
            "amount": f"{amount:.2f}",
            "description": f"Interest for {day:%B %Y}",
            "source_name": revenue_name,
            "destination_id": account_id,
            "category_name": "Interest",
            "external_id": ext_id,
            "notes": notes,
        }
        body = {"apply_rules": False, "fire_webhooks": False, "error_if_duplicate_hash": True, "transactions": [split]}
        # one attempt only: a retry after a timeout that Firefly did commit would be refused as a duplicate
        resp = await request(self.client, "POST", self.base + "/transactions", json=body, retries=0, service="Firefly")
        resp.raise_for_status()
        return str(resp.json()["data"]["id"])


async def find_posted(ff: FireflyInterest, account_id: str, year: int, month: int) -> bool:
    """True when the month's interest deposit is already in Firefly, wherever in the month it is dated."""
    first = date(year, month, 1)
    last = date(year, month, calendar.monthrange(year, month)[1])
    ext = external_id(account_id, year, month)
    return any((s.get("external_id") or "") == ext for s in await ff.splits(account_id, first, last))


async def month_posted(settings: Settings, year: int, month: int) -> bool:
    """Whether the month's interest is already posted, without looking up a rate."""
    async with make_client(timeout=30.0, headers=bearer_headers(settings.firefly_token, FIREFLY_ACCEPT)) as client:
        ff = FireflyInterest(settings, client)
        return await find_posted(ff, await ff.account_id(settings.interest_account), year, month)


def balance_changes(splits: list[dict[str, Any]], account_id: str, skip_external: str) -> dict[date, Decimal]:
    """Net change per day on the account; direction from source and destination, never the amount's sign."""
    changes: dict[date, Decimal] = {}
    for s in splits:
        if (s.get("external_id") or "") == skip_external:
            continue
        amount = abs(Decimal(str(s.get("amount") or "0")))
        day = date.fromisoformat(str(s["date"])[:10])
        if str(s.get("destination_id")) == account_id:
            changes[day] = changes.get(day, Decimal(0)) + amount
        elif str(s.get("source_id")) == account_id:
            changes[day] = changes.get(day, Decimal(0)) - amount
    return changes


async def post_month(
    settings: Settings, year: int, month: int, apy: Decimal, apy_source: str, since: date | None = None, dry_run: bool = False
) -> dict[str, Any]:
    """Compute and post one month's interest; returns what was done. Never posts a month twice."""
    first = date(year, month, 1)
    last = date(year, month, calendar.monthrange(year, month)[1])
    start = max(first, since) if since else first
    async with make_client(timeout=30.0, headers=bearer_headers(settings.firefly_token, FIREFLY_ACCEPT)) as client:
        ff = FireflyInterest(settings, client)
        acct = await ff.account_id(settings.interest_account)
        ext = external_id(acct, year, month)
        record: dict[str, Any] = {"month": f"{year:04d}-{month:02d}", "account": settings.interest_account, "apy": f"{apy:.2f}", "apy_source": apy_source}
        if await find_posted(ff, acct, year, month):
            return {**record, "posted": False, "skipped": "already posted"}
        splits = await ff.splits(acct, start, last)
        opening = await ff.balance_on(acct, start - timedelta(days=1))
        amount = month_interest(opening, balance_changes(splits, acct, ext), start, last, apy)
        record.update(amount=f"{amount:.2f}", days=(last - start).days + 1, opening=f"{opening:.2f}")
        if amount <= 0 or dry_run:
            return {**record, "posted": False, "skipped": "dry run" if dry_run else "nothing earned"}
        notes = f"Computed by FrankensteinCentral: {apy:.2f}% APY ({apy_source}), daily compounding on daily balances {start} to {last}."
        try:
            record["group_id"] = await ff.post_deposit(acct, settings.interest_revenue, posting_day(year, month), amount, ext, notes)
        except Exception:
            # the request may have failed after Firefly saved it (a timeout, a proxy error): look before reporting failure
            if await find_posted(ff, acct, year, month):
                return {**record, "posted": True, "group_id": None}
            raise
        return {**record, "posted": True}


async def resolve_apy(settings: Settings, last_known: str | None) -> tuple[Decimal | None, str]:
    """Search first, checked against a reference rate; failing that, the reference itself.

    The reference is INTEREST_APY when set (Anthony's own number wins), otherwise the last rate that worked.
    A search result more than MAX_STEP away from it is taken as a misread roundup and not used."""
    reference, ref_name = (
        (Decimal(settings.interest_apy), "INTEREST_APY") if settings.interest_apy else (Decimal(last_known), "last known rate") if last_known else (None, "")
    )
    apy, source = await lookup_apy(settings.interest_search)
    if apy is not None and reference is not None and abs(apy - reference) > MAX_STEP:
        source = f"{source} found {apy:.2f}%, too far from the {ref_name} {reference:.2f}%"
        apy = None
    if apy is not None:
        return apy, f"search: {source}"
    if reference is not None:
        return reference, f"{ref_name} (search failed: {source})"
    return None, source


def _main() -> None:
    from ..settings import get_settings

    parser = argparse.ArgumentParser(description="Post one month of savings interest to Firefly.")
    parser.add_argument("month", help="YYYY-MM")
    parser.add_argument("--since", type=date.fromisoformat, help="first day to accrue (default: the 1st)")
    parser.add_argument("--apy", type=Decimal, help="percent, e.g. 3.50 (default: search the web)")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    year, month = (int(x) for x in args.month.split("-"))
    settings = get_settings()

    async def run() -> dict[str, Any]:
        apy, source = (args.apy, "command line") if args.apy is not None else await resolve_apy(settings, None)
        if apy is None:
            raise SystemExit(f"no APY: {source}")
        return await post_month(settings, year, month, apy, source, since=args.since, dry_run=args.dry_run)

    print(asyncio.run(run()))


if __name__ == "__main__":
    _main()
