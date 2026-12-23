"""Net worth over time.

Firefly knows today's balances and every transaction, so the balance of each account on any earlier day in the
window follows by walking the transactions back from today. On top of that the box keeps one balance snapshot per
account per day (`balance_snapshots`), written after every Firefly refresh, so the history also covers what the
transaction window will one day forget. A stored snapshot wins over a reconstruction for the same day.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from ..util import money, money_str

ZERO = Decimal("0")
DEFAULT_DAYS = 90


def counts_toward_net_worth(account: dict[str, Any]) -> bool:
    return account.get("include_net_worth") is not False


def signed(account: dict[str, Any], balance: Decimal) -> Decimal:
    """What a balance adds to net worth: assets as they are (a card is an asset account with a negative balance),
    liabilities as a debt."""
    return balance if account.get("type") == "asset" else -abs(balance)


def balances_by_day(accounts: list[dict[str, Any]], transactions: list[dict[str, Any]], start: date, today: date) -> dict[str, dict[date, Decimal]]:
    """Per account, the balance at the end of every day from `start` to `today`, walked back from today's balance."""
    ids = {a["id"] for a in accounts}
    # the net change of each account on each day, from every transaction that touched it
    change: dict[str, dict[date, Decimal]] = defaultdict(lambda: defaultdict(Decimal))
    for t in transactions:
        try:
            when = date.fromisoformat(str(t.get("date"))[:10])
        except ValueError:
            continue
        if when <= start or when > today:
            continue
        amount = money(t.get("amount"))
        src, dst = t.get("source_id"), t.get("destination_id")
        if src in ids:
            change[str(src)][when] -= amount
        if dst in ids:
            change[str(dst)][when] += amount
    out: dict[str, dict[date, Decimal]] = {}
    for a in accounts:
        balance = money(a.get("balance"))
        series: dict[date, Decimal] = {}
        day = today
        while day >= start:
            series[day] = balance
            balance -= change[a["id"]].get(day, ZERO)  # undo the day's movement to reach the evening before
            day -= timedelta(days=1)
        out[a["id"]] = series
    return out


def snapshot_rows(accounts: list[dict[str, Any]], today: date) -> list[tuple[str, str, str, str, str, int]]:
    return [
        (today.isoformat(), a["id"], a.get("name") or "", a.get("type") or "", money_str(money(a.get("balance"))), int(counts_toward_net_worth(a)))
        for a in accounts
    ]


def history(
    accounts: list[dict[str, Any]],
    transactions: list[dict[str, Any]],
    snapshots: list[dict[str, Any]],
    today: date,
    days: int = DEFAULT_DAYS,
) -> dict[str, Any]:
    """One point per day for the last `days` days: net worth, what is owned and what is owed. Stored snapshots
    win over the reconstruction; an account that exists only in old snapshots still counts for those days."""
    start = today - timedelta(days=days - 1)
    rebuilt = balances_by_day(accounts, transactions, start, today)
    meta = {a["id"]: a for a in accounts}
    stored: dict[date, dict[str, dict[str, Any]]] = defaultdict(dict)
    for row in snapshots:
        try:
            when = date.fromisoformat(str(row["date"]))
        except (KeyError, ValueError):
            continue
        if start <= when <= today:
            stored[when][str(row["account_id"])] = row
    series = []
    for i in range(days):
        day = start + timedelta(days=i)
        assets = owed = ZERO
        seen: set[str] = set()
        for acct_id, row in stored.get(day, {}).items():
            if not int(row.get("include", 1)):
                seen.add(acct_id)
                continue
            value = signed({"type": row.get("type")}, money(row.get("balance")))
            assets, owed = (assets + value, owed) if value >= 0 else (assets, owed - value)
            seen.add(acct_id)
        for acct_id, by_day in rebuilt.items():
            if acct_id in seen or not counts_toward_net_worth(meta[acct_id]):
                continue
            value = signed(meta[acct_id], by_day[day])
            assets, owed = (assets + value, owed) if value >= 0 else (assets, owed - value)
        series.append({"date": day.isoformat(), "net_worth": money_str(assets - owed), "assets": money_str(assets), "liabilities": money_str(owed)})

    def change(back: int) -> str | None:
        if len(series) <= back:
            return None
        return money_str(money(series[-1]["net_worth"]) - money(series[-1 - back]["net_worth"]))

    month_start = next((p for p in series if p["date"] >= today.replace(day=1).isoformat()), None)
    first_of_month = money(series[-1]["net_worth"]) - money(month_start["net_worth"]) if month_start and month_start is not series[-1] else None
    return {
        "days": days,
        "series": series,
        "change_7d": change(7),
        "change_30d": change(30),
        "change_mtd": money_str(first_of_month) if first_of_month is not None else None,
        "snapshot_days": len({d for d in stored if start <= d <= today}),
    }
