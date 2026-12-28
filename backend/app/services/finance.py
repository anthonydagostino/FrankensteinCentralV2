"""Derived finance metrics from the normalized Firefly data."""

from __future__ import annotations

import heapq
import re
from collections import defaultdict
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any

from ..config_loader import DashboardConfig
from ..util import money, money_str

ZERO = Decimal("0.00")


def firefly_links(vanity: str) -> dict[str, Any]:
    """Deep link templates into the Firefly UI for the configured vanity URL (empty when none is set)."""
    base = vanity.rstrip("/") if vanity else ""
    if not base:
        return {}
    return {
        "home": base,
        "accounts": f"{base}/accounts/asset",
        "budgets": f"{base}/budgets",
        "bills": f"{base}/subscriptions",
        "categories": f"{base}/categories",
        "transactions": f"{base}/transactions/withdrawal",
        "account_template": f"{base}/accounts/show/{{id}}",
        "transaction_template": f"{base}/transactions/show/{{group_id}}",
    }


def is_card_account(acct: dict[str, Any]) -> bool:
    """Credit cards are Firefly ccAsset accounts or liabilities typed as debt or credit card."""
    if acct.get("role") == "ccAsset":
        return True
    return bool(acct.get("type") in ("liabilities", "liability") and (acct.get("liability_type") or "").lower() in ("debt", "credit card", "creditcard"))


def owed_amount(acct: dict[str, Any]) -> Decimal:
    """Positive balance owed on a card: negative asset balances or the absolute liability balance."""
    bal = money(acct.get("balance"))
    if acct.get("type") == "asset":
        return max(ZERO, -bal)
    return abs(bal)


def group_accounts(accounts: list[dict[str, Any]], links: dict[str, Any], card_set: set[str] | None = None) -> dict[str, Any]:
    """Accounts split into assets, cards, and other liabilities with UI links and card balances as amounts owed.
    `card_set` widens what counts as a card beyond Firefly's own marking (see cash.card_ids)."""
    assets, cards, liabilities = [], [], []
    tmpl = links.get("account_template")
    for a in accounts:
        row = {
            "id": a["id"],
            "name": a["name"],
            "type": a["type"],
            "role": a.get("role"),
            "balance": a["balance"],
            "balance_date": a.get("balance_date"),
            "url": tmpl.format(id=a["id"]) if tmpl else None,
        }
        if is_card_account(a) or (card_set is not None and a["id"] in card_set):
            row["owed"] = money_str(owed_amount(a))
            cards.append(row)
        elif a["type"] == "asset":
            assets.append(row)
        else:
            row["owed"] = money_str(abs(money(a["balance"])))
            liabilities.append(row)
    return {"assets": assets, "credit_cards": cards, "liabilities": liabilities}


def net_worth_fallback(accounts: list[dict[str, Any]]) -> Decimal:
    """Net worth from account balances when Firefly's summary endpoint failed (assets minus liabilities, honoring include_net_worth)."""
    total = ZERO
    for a in accounts:
        if a.get("include_net_worth") is False:
            continue
        bal = money(a.get("balance"))
        if a["type"] == "asset":
            total += bal
        else:
            total -= abs(bal)
    return total


def card_account_ids(accounts: list[dict[str, Any]]) -> set[str]:
    return {a["id"] for a in accounts if is_card_account(a)}


# A card payment that the bank feed books as a deposit onto the card (the paying account is not fed, so Firefly
# gives it a revenue account): the statement wording of Amex, Discover, Chase and Capital One, and the generic forms.
CARD_PAYMENT_RX = re.compile(
    r"(?i)payment\s*-\s*thank\s*you|thank\s*you.*payment|auto\s*pay|e-?payment|online\s*payment|mobile\s*pmt|directpay|payment\s+received"
)


def is_card_payment(t: dict[str, Any], cards: set[str]) -> bool:
    """A payment onto a card arriving as a deposit: money moved from a bank account, never a refund or income."""
    return t.get("type") == "deposit" and str(t.get("destination_id")) in cards and bool(CARD_PAYMENT_RX.search(t.get("description") or ""))


def spend_sign(t: dict[str, Any], cards: set[str]) -> int:
    """What a row does to spending: a withdrawal adds, money coming back onto a card (a refund or a statement
    credit, a deposit whose destination is a card) subtracts, and everything else (transfers, paychecks, card
    payments) is zero. So a $10 charge followed by a $10 refund is $0 spent, not $10."""
    if t.get("type") == "withdrawal":
        return 1
    if t.get("type") == "deposit" and str(t.get("destination_id")) in cards and not is_card_payment(t, cards):
        return -1
    return 0


def spend_between(transactions: list[dict[str, Any]], start: date, end: date, cards: set[str] | None = None) -> Decimal:
    """Net spending in the window: withdrawals minus refunds and credits back onto a card. Transfers never count."""
    cards = cards or set()
    total = ZERO
    for t in transactions:
        sign = spend_sign(t, cards)
        if sign == 0:
            continue
        d = date.fromisoformat(t["date"][:10])
        if start <= d <= end:
            total += sign * money(t["amount"])
    return total


def daily_spend(transactions: list[dict[str, Any]], today: date, days: int = 30, cards: set[str] | None = None) -> list[dict[str, Any]]:
    """Net spend per day for the trailing `days` days, zero filled, as the spark line series (a refund day can dip below zero)."""
    cards = cards or set()
    start = today - timedelta(days=days - 1)
    buckets: dict[date, Decimal] = defaultdict(lambda: ZERO)
    for t in transactions:
        sign = spend_sign(t, cards)
        if sign == 0:
            continue
        d = date.fromisoformat(t["date"][:10])
        if start <= d <= today:
            buckets[d] += sign * money(t["amount"])
    return [{"date": (start + timedelta(days=i)).isoformat(), "amount": money_str(buckets.get(start + timedelta(days=i), ZERO))} for i in range(days)]


def top_categories(
    data: dict[str, Any], transactions: list[dict[str, Any]], month_start: date, today: date, limit: int = 6, cards: set[str] | None = None
) -> list[dict[str, Any]]:
    """The top spending categories this month: Firefly's insight when available, otherwise computed from the rows.
    Either way, money that came back onto a card this month is taken off its category."""
    cards = cards or set()
    cats = data.get("categories") or []
    if not cats:
        totals: dict[str, Decimal] = defaultdict(lambda: ZERO)
        for t in transactions:
            if t.get("type") != "withdrawal":
                continue
            d = date.fromisoformat(t["date"][:10])
            if month_start <= d <= today:
                totals[t.get("category_name") or "(no category)"] += money(t["amount"])
        cats = [{"name": k, "amount": money_str(v)} for k, v in totals.items()]
    refunds: dict[str, Decimal] = defaultdict(lambda: ZERO)
    for t in transactions:
        if spend_sign(t, cards) < 0 and t.get("category_name") and month_start <= date.fromisoformat(t["date"][:10]) <= today:
            refunds[t["category_name"]] += money(t["amount"])
    if refunds:
        cats = [{**c, "amount": money_str(max(ZERO, money(c["amount"]) - refunds.get(c["name"], ZERO)))} for c in cats]
        cats = [c for c in cats if money(c["amount"]) > 0]
    cats = sorted(cats, key=lambda c: money(c["amount"]), reverse=True)
    total = sum((money(c["amount"]) for c in cats), ZERO)
    out = []
    for c in cats[:limit]:
        amt = money(c["amount"])
        out.append({"name": c["name"], "amount": money_str(amt), "share": float(round(amt / total, 4)) if total > 0 else 0.0})
    return out


def budgets_view(data: dict[str, Any]) -> list[dict[str, Any]]:
    """Budgets with spent percentage and an ok/warn/over level for the bar colors."""
    out = []
    for b in data.get("budgets") or []:
        limit = money(b.get("limit"))
        spent = money(b.get("spent"))
        pct = float(round(spent / limit * 100, 1)) if limit > 0 else None
        level = "ok"
        if pct is not None:
            if pct >= 100:
                level = "over"
            elif pct >= 85:
                level = "warn"
        out.append({"id": b["id"], "name": b["name"], "limit": money_str(limit), "spent": money_str(spent), "pct": pct, "level": level})
    out.sort(key=lambda b: -(b["pct"] or 0))
    return out


def upcoming_bills(data: dict[str, Any], today: date, days: int = 14) -> list[dict[str, Any]]:
    """Bills expected within `days` days, soonest first, with the days until due."""
    out = []
    for b in data.get("bills") or []:
        nxt = b.get("next_expected")
        if not nxt:
            continue
        d = date.fromisoformat(nxt[:10])
        if today <= d <= today + timedelta(days=days):
            out.append(
                {
                    "id": b["id"],
                    "name": b["name"],
                    "amount": b.get("amount_max") or b.get("amount_min"),
                    "due": d.isoformat(),
                    "days": (d - today).days,
                    "paid": b.get("paid_this_period", False),
                }
            )
    out.sort(key=lambda b: b["due"])
    return out


def recent_transactions(transactions: list[dict[str, Any]], links: dict[str, Any], limit: int = 15) -> list[dict[str, Any]]:
    """The newest `limit` splits with a sign and counterparty the UI can render without knowing Firefly's model."""
    tmpl = links.get("transaction_template")
    rows = heapq.nlargest(limit, transactions, key=lambda t: (t["date"], t["journal_id"]))
    out = []
    for t in rows:
        if t["type"] == "withdrawal":
            account = t.get("source_name")
            counterparty = t.get("destination_name")
            sign = -1
        elif t["type"] == "deposit":
            account = t.get("destination_name")
            counterparty = t.get("source_name")
            sign = 1
        else:
            account = f"{t.get('source_name')} to {t.get('destination_name')}"
            counterparty = None
            sign = 0
        out.append(
            {
                "journal_id": t["journal_id"],
                "group_id": t["group_id"],
                "date": t["date"],
                "description": t["description"],
                "amount": t["amount"],
                "sign": sign,
                "type": t["type"],
                "account": account,
                "counterparty": counterparty,
                "category": t.get("category_name") or None,
                "url": tmpl.format(group_id=t["group_id"]) if tmpl else None,
            }
        )
    return out


OWN_ID_PREFIX = "fc-"  # external ids this dashboard gives the rows it posts itself (interest), which say nothing about the feed


def freshness(data: dict[str, Any], accounts: list[dict[str, Any]], now: datetime, stale_after_hours: int) -> dict[str, Any]:
    """Newest transaction per bank fed account (external_id present, or any card account)."""
    newest: dict[str, str] = {}
    name_by_id = {a["id"]: a["name"] for a in accounts}
    card_ids = {a["id"] for a in accounts if is_card_account(a)}
    for t in data.get("transactions") or []:
        for key in ("source_id", "destination_id"):
            aid = t.get(key)
            fed = t.get("external_id") and not str(t["external_id"]).startswith(OWN_ID_PREFIX)
            if aid in name_by_id and (fed or aid in card_ids) and t["date"] > newest.get(aid, ""):
                newest[aid] = t["date"]
    per_account = [{"account_id": aid, "account": name_by_id[aid], "newest": d} for aid, d in newest.items()]
    per_account.sort(key=lambda r: r["newest"], reverse=True)
    overall = max(newest.values()) if newest else None
    hours = None
    stale = False
    if overall:
        newest_dt = datetime.fromisoformat(overall[:10]).replace(tzinfo=now.tzinfo)
        hours = round((now - newest_dt).total_seconds() / 3600, 1)
        stale = hours > stale_after_hours
    return {"newest_transaction": overall, "hours_since": hours, "stale": stale, "stale_after_hours": stale_after_hours, "per_account": per_account[:8]}


def build_summary(
    data: dict[str, Any], config: DashboardConfig, vanity_url: str, today: date, now: datetime, marks: dict[int, dict[str, Any]] | None = None
) -> dict[str, Any]:
    """The finance summary view: net worth, month to date spend paced against the same day last month
    (clamped to the last day of a shorter month, null when last month had no spend), categories, budgets, bills,
    daily spend, account groups, the cash position, and data freshness. Spend is net of refunds and credits
    back onto the cards."""
    from .cash import card_ids, position

    links = firefly_links(vanity_url)
    accounts = data.get("accounts") or []
    transactions = data.get("transactions") or []
    cards = card_ids(accounts, config.finance)
    month_start = today.replace(day=1)
    last_month_end = month_start - timedelta(days=1)
    last_month_start = last_month_end.replace(day=1)
    same_day_last_month = min(last_month_start + timedelta(days=today.day - 1), last_month_end)

    summary = data.get("summary") or {}
    net_worth = money(summary.get("net_worth")) if summary.get("net_worth") is not None else net_worth_fallback(accounts)
    mtd = spend_between(transactions, month_start, today, cards)
    last = spend_between(transactions, last_month_start, same_day_last_month, cards)
    if last > 0:
        pace_pct = float(round((mtd - last) / last * 100, 1))
        pace = "ahead" if mtd > last else "behind"
    else:
        pace_pct = None
        pace = None
    left = summary.get("left_to_spend")
    return {
        "currency": config.finance.currency,
        "firefly_version": (data.get("about") or {}).get("version"),
        "net_worth": money_str(net_worth),
        "mtd_spend": money_str(mtd),
        "last_month_same_day": money_str(last),
        "pace": pace,
        "pace_pct": pace_pct,
        "left_to_spend": left,
        "earned_mtd": summary.get("earned"),
        "bills_unpaid": summary.get("bills_unpaid"),
        "daily_spend": daily_spend(transactions, today, cards=cards),
        "categories": top_categories(data, transactions, month_start, today, cards=cards),
        "budgets": budgets_view(data),
        "bills": upcoming_bills(data, today),
        "accounts": group_accounts(accounts, links, cards),
        "cash": position(config.finance, accounts, transactions, marks or {}, today),
        "freshness": freshness(data, accounts, now, config.finance.stale_after_hours),
        "links": links,
        "privacy_default": config.finance.hide_amounts_by_default,
    }
