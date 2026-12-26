"""The budget per paycheck: this cycle's dates, whether the check landed, every plan line with what it has
absorbed so far, and where the rest of the check goes.

Monthly amounts in config become per-check amounts: the monthly amount over the regular checks in a month (half of
it on each biweekly check), so two checks cover a month's rent in full. Some months bring a third check; that one
is extra: bills and set-asides skip it and the whole check beyond the envelopes goes to savings. Spend is read from Firefly
transactions in the cycle, matched to a line by its regex against the category name first, then the description;
a row that matches no line is reported as "not in the plan" rather than hidden. Date math goes through `today`
so it can be swept across a calendar in tests.
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from ..config_loader import PaycheckConfig, PlanLine
from ..util import compile_pattern, money, money_str
from .cash import resolve_cash_accounts
from .finance import spend_sign

ZERO = Decimal("0")
CENT = Decimal("0.01")


def cycle_bounds(cfg: PaycheckConfig, today: date) -> tuple[date, date]:
    """The pay cycle holding `today`: from a pay date through the day before the next one.

    Weekly and biweekly cycles are counted from the anchor in both directions. Semimonthly pays on the 1st and
    the 15th; monthly on the anchor's day of month (clamped to the month's last day)."""
    if cfg.every in ("weekly", "biweekly"):
        step = 7 if cfg.every == "weekly" else 14
        anchor = cfg.anchor or today
        offset = (today - anchor).days % step
        start = today - timedelta(days=offset)
        return start, start + timedelta(days=step - 1)
    if cfg.every == "semimonthly":
        if today.day < 15:
            return today.replace(day=1), today.replace(day=14)
        start = today.replace(day=15)
        return start, _next_month(today).replace(day=1) - timedelta(days=1)
    pay_day = (cfg.anchor or today).day
    this_month = _clamp(today.year, today.month, pay_day)
    if today >= this_month:
        start = this_month
        nxt = _next_month(today)
        end = _clamp(nxt.year, nxt.month, pay_day) - timedelta(days=1)
    else:
        prev = (today.replace(day=1) - timedelta(days=1)).replace(day=1)
        start = _clamp(prev.year, prev.month, pay_day)
        end = this_month - timedelta(days=1)
    return start, end


def _next_month(d: date) -> date:
    return (d.replace(day=1) + timedelta(days=32)).replace(day=1)


def _clamp(year: int, month: int, day: int) -> date:
    last = (_next_month(date(year, month, 1)) - timedelta(days=1)).day
    return date(year, month, min(day, last))


def per_check(monthly: Decimal, checks_per_month: int) -> Decimal:
    """A line's share of one regular check."""
    return (monthly / checks_per_month).quantize(CENT, rounding=ROUND_HALF_UP)


def is_extra_check(cfg: PaycheckConfig, start: date) -> bool:
    """Whether the check paid on `start` is beyond the regular ones for its month (the third biweekly check,
    the fifth weekly one). Semimonthly and monthly pay never have one."""
    if cfg.every not in ("weekly", "biweekly"):
        return False
    step = 7 if cfg.every == "weekly" else 14
    n, d = 0, start
    while d.month == start.month and d.year == start.year:
        n += 1
        d -= timedelta(days=step)
    return n > cfg.checks_per_month


def _matches(line: PlanLine, t: dict[str, Any]) -> bool:
    if not line.match:
        return False
    rx = compile_pattern(line.match)
    return bool(rx.search(t.get("category_name") or "") or rx.search(t.get("description") or ""))


def _in_cycle(t: dict[str, Any], start: date, end: date) -> bool:
    try:
        d = date.fromisoformat(str(t.get("date") or "")[:10])
    except ValueError:
        return False
    return start <= d <= end


def _is_paycheck(t: dict[str, Any], rx: Any, checking_id: str | None) -> bool:
    if t.get("type") != "deposit" or not rx.search(t.get("description") or ""):
        return False
    return checking_id is None or str(t.get("destination_id")) == checking_id


def build_paycheck(cfg: PaycheckConfig, finance_cfg: Any, data: dict[str, Any], today: date, cards: set[str]) -> dict[str, Any]:
    """The whole paycheck view for `today` (every amount a two decimal string; null means unknown)."""
    start, end = cycle_bounds(cfg, today)
    per_month = cfg.checks_per_month
    extra = is_extra_check(cfg, start)
    accounts = data.get("accounts") or []
    rows = data.get("transactions") or []
    checking, _ = resolve_cash_accounts(finance_cfg, accounts)
    checking_id = checking["id"] if checking else None
    pay_rx = compile_pattern(cfg.match)

    # the check: the matching deposit in this cycle, else the newest one before it as the expectation
    landed = [t for t in rows if _is_paycheck(t, pay_rx, checking_id) and _in_cycle(t, start, end)]
    earlier = [t for t in rows if _is_paycheck(t, pay_rx, checking_id) and not _in_cycle(t, start, end) and str(t.get("date"))[:10] < start.isoformat()]
    earlier.sort(key=lambda t: str(t.get("date")))
    if landed:
        landed.sort(key=lambda t: str(t.get("date")))
        amount = sum((money(t["amount"]) for t in landed), ZERO)
        check = {"landed": True, "amount": money_str(amount), "date": str(landed[-1]["date"])[:10], "expected": False}
    elif earlier:
        last = earlier[-1]
        check = {"landed": False, "amount": money_str(money(last["amount"])), "date": str(last["date"])[:10], "expected": True}
    else:
        check = {"landed": False, "amount": None, "date": None, "expected": False}

    # the lines
    cycle_rows = [t for t in rows if _in_cycle(t, start, end)]
    claimed: set[Any] = set()
    lines: list[dict[str, Any]] = []
    planned = spent_total = bills = ZERO
    for line in cfg.lines:
        # an extra check skips the bills and the set-asides: the month's regular checks already carry them
        amount_per_check = ZERO if extra and line.group != "envelope" else per_check(line.monthly, per_month)
        spent = ZERO
        count = 0
        for t in cycle_rows:
            if t.get("journal_id") in claimed or not _matches(line, t):
                continue
            sign = spend_sign(t, cards)
            if sign == 0:
                continue
            claimed.add(t.get("journal_id"))
            spent += sign * money(t["amount"])
            count += 1
        left = amount_per_check - spent
        if line.group == "fixed":
            status = "paid" if count else ("skipped" if extra else "due")
        elif amount_per_check > 0 and spent > amount_per_check:
            status = "over"
        elif amount_per_check > 0 and spent >= amount_per_check * Decimal("0.85"):
            status = "warn"
        else:
            status = "ok"
        pct = int((spent / amount_per_check * 100).quantize(Decimal("1"))) if amount_per_check > 0 else None
        lines.append(
            {
                "name": line.name,
                "group": line.group,
                "monthly": money_str(line.monthly),
                "per_check": money_str(amount_per_check),
                "spent": money_str(spent),
                "left": money_str(left),
                "pct": pct,
                "count": count,
                "status": status,
                "note": line.note,
            }
        )
        if line.group == "fixed":
            bills += amount_per_check  # a bill is set aside, not spent down: it stays out of the spend totals
        else:
            planned += amount_per_check
            spent_total += spent

    # spend in the cycle that no line claims: reported, never hidden
    unplanned = ZERO
    unplanned_count = 0
    for t in cycle_rows:
        if t.get("journal_id") in claimed:
            continue
        sign = spend_sign(t, cards)
        if sign == 0:
            continue
        unplanned += sign * money(t["amount"])
        unplanned_count += 1

    # where the rest goes
    savings_rows: list[dict[str, Any]] = []
    savings_planned = ZERO
    for s in cfg.savings:
        amt = ZERO if extra else per_check(s.amount, per_month)
        savings_rows.append({"name": s.name, "per_check": money_str(amt), "note": s.note})
        savings_planned += amt
    check_amount = money(check["amount"]) if check["amount"] is not None else None
    to_savings = check_amount - bills - planned if check_amount is not None else None
    if to_savings is not None and savings_rows:
        rest = to_savings - savings_planned
        savings_rows[-1]["per_check"] = money_str(money(savings_rows[-1]["per_check"]) + rest)
        savings_rows[-1]["rest"] = True

    quarterly_total = sum((q.amount for q in cfg.quarterly), ZERO)
    quarter_end = _quarter_end(today)
    days_left = (end - today).days
    return {
        "configured": bool(cfg.lines),
        "every": cfg.every,
        "checks_per_year": cfg.checks_per_year,
        "checks_per_month": per_month,
        "cycle": {"start": start.isoformat(), "end": end.isoformat(), "days_left": days_left, "days": (end - start).days + 1, "extra": extra},
        "check": check,
        "lines": lines,
        "totals": {
            "bills": money_str(bills),
            "planned": money_str(planned),
            "spent": money_str(spent_total),
            "left": money_str(planned - spent_total),
            "unplanned": money_str(unplanned),
            "unplanned_count": unplanned_count,
            "to_savings": money_str(to_savings) if to_savings is not None else None,
        },
        "savings": savings_rows,
        "quarterly": {
            "lines": [{"name": q.name, "amount": money_str(q.amount), "note": q.note} for q in cfg.quarterly],
            "total": money_str(quarterly_total),
            "quarter_ends": quarter_end.isoformat(),
            "note": cfg.quarterly_note,
        },
        "words": _words(check, planned, spent_total, unplanned, days_left, to_savings, extra),
        "as_of": today.isoformat(),
    }


def _quarter_end(today: date) -> date:
    month = ((today.month - 1) // 3 + 1) * 3
    return _clamp(today.year, month, 31)


def _words(check: dict[str, Any], planned: Decimal, spent: Decimal, unplanned: Decimal, days_left: int, to_savings: Decimal | None, extra: bool) -> str:
    left = planned - spent
    when = "today" if days_left == 0 else f"in {days_left} day{'s' if days_left != 1 else ''}"
    kind = "Extra check" if extra else "Check"
    if check["landed"]:
        head = f"{kind} landed {check['date']}" + (", bills and set-asides skip it" if extra else "")
    elif check["expected"]:
        head = f"Check not in yet, last one was ${money(check['amount']):,.2f}"
    else:
        head = "No paycheck found yet"
    body = f"{'$' + f'{left:,.2f}' + ' of the spend money left' if left >= 0 else '$' + f'{-left:,.2f}' + ' over the spend money'}, next check {when}"
    tail = f", ${to_savings:,.2f} to savings" if to_savings is not None and to_savings > 0 else ""
    outside = f". ${unplanned:,.2f} spent outside the plan" if unplanned > 0 else ""
    return f"{head}. {body}{tail}{outside}."
