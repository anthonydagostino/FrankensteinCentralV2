"""The month's plan, funded by the paychecks as they land.

A set-aside line is a pot. Each month Anthony marks whether he moved that month's amount to savings (a toggle on the
card; the dashboard never assumes it), the pot is the opening amount plus every month marked moved, and a charge
matched to the line draws from the pot instead of counting against the month. So six months of $600 moved make a
$3,600 trips pot, booking a $2,000 trip leaves $1,600 in it, and a bigger booking takes it negative and says so.

The budget unit is the calendar month, because everything is paid on cards and the statement closes monthly:
every line is its monthly amount judged month to date. The paychecks are how the month gets funded, so the
card also says which checks are expected this month, which have landed, and what each one is for (the first
pays rent and the bills, the second pays the cards and moves savings, a third goes whole to savings).

Spend is read from Firefly transactions in the month, matched to a line by its regex against the category name
first, then the description; a row that matches no line is reported as "outside the plan" rather than hidden.
Date math goes through `today` so it can be swept across a calendar in tests.
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from ..config_loader import PaycheckConfig, PlanLine
from ..util import compile_pattern, money, money_str
from .cash import resolve_cash_accounts
from .finance import spend_sign

ZERO = Decimal("0")


def month_bounds(today: date) -> tuple[date, date]:
    start = today.replace(day=1)
    return start, _next_month(start) - timedelta(days=1)


def _next_month(d: date) -> date:
    return (d.replace(day=1) + timedelta(days=32)).replace(day=1)


def _clamp(year: int, month: int, day: int) -> date:
    last = (_next_month(date(year, month, 1)) - timedelta(days=1)).day
    return date(year, month, min(day, last))


def pay_dates(cfg: PaycheckConfig, start: date, end: date) -> list[date]:
    """The pay dates expected between `start` and `end`. Nothing is expected before the first pay date
    (`anchor`); with no anchor nothing is expected at all, the plan still tracks the month's spending."""
    first = cfg.anchor
    if first is None:
        return []
    out: list[date] = []
    if cfg.every in ("weekly", "biweekly"):
        step = timedelta(days=7 if cfg.every == "weekly" else 14)
        d = first
        if d < start:  # jump to the first pay date in or after the window
            d = first + step * ((start - first).days // step.days)
            if d < start:
                d += step
        while d <= end:
            out.append(d)
            d += step
    elif cfg.every == "semimonthly":
        d = start
        while d <= end:
            out.extend(x for x in (d.replace(day=1), d.replace(day=15)) if start <= x <= end and x >= first)
            d = _next_month(d)
    else:
        d = start
        while d <= end:
            x = _clamp(d.year, d.month, first.day)
            if start <= x <= end and x >= first:
                out.append(x)
            d = _next_month(d)
    return out


Moves = dict[str, dict[str, str]]  # line name -> {"YYYY-MM": amount moved that month}


def pot_funded(line: PlanLine, moves: Moves) -> tuple[Decimal, int]:
    """What has gone into a pot: the opening amount plus every month Anthony marked as moved (at the amount recorded
    then, so a later change to the line does not rewrite history). Nothing is assumed: a month not marked is a month
    nothing went in."""
    months = moves.get(line.name) or {}
    total = sum((money(v) for v in months.values()), ZERO)
    return line.opening + total, len(months)


def matches(line: PlanLine, t: dict[str, Any]) -> bool:
    if not line.match:
        return False
    rx = compile_pattern(line.match)
    return bool(rx.search(t.get("category_name") or "") or rx.search(t.get("description") or ""))


def day_of(t: dict[str, Any]) -> date | None:
    try:
        return date.fromisoformat(str(t.get("date") or "")[:10])
    except ValueError:
        return None


def _in(t: dict[str, Any], start: date, end: date) -> bool:
    d = day_of(t)
    return d is not None and start <= d <= end


def is_paycheck(t: dict[str, Any], rx: Any, checking_id: str | None) -> bool:
    if t.get("type") != "deposit" or not rx.search(t.get("description") or ""):
        return False
    return checking_id is None or str(t.get("destination_id")) == checking_id


def _check_rows(expected: list[date], landed: list[dict[str, Any]], last_amount: Decimal | None, bills: Decimal) -> list[dict[str, Any]]:
    """One row per check expected this month, in order, with the deposit that landed for it (deposits are
    assigned to pay dates in order) and what the check is for."""
    rows: list[dict[str, Any]] = []
    n = max(len(expected), len(landed))
    for i in range(n):
        dep = landed[i] if i < len(landed) else None
        due = expected[i] if i < len(expected) else None
        if i == 0:
            job, amount = "rent and the bills", bills
        elif i == 1:
            job, amount = "pay the cards, then savings", None
        else:
            job, amount = "whole to savings", None
        rows.append(
            {
                "n": i + 1,
                "expected": due.isoformat() if due else None,
                "landed": dep is not None,
                "date": str(dep["date"])[:10] if dep else None,
                "amount": money_str(money(dep["amount"])) if dep else (money_str(last_amount) if last_amount is not None else None),
                "assumed": dep is None and last_amount is not None,
                "job": job,
                "job_amount": money_str(amount) if amount is not None else None,
            }
        )
    return rows


def build_paycheck(cfg: PaycheckConfig, finance_cfg: Any, data: dict[str, Any], today: date, cards: set[str], moves: Moves | None = None) -> dict[str, Any]:
    """The month's plan for `today` (every amount a two decimal string; null means unknown). `moves` are the set-aside
    contributions marked as moved to savings, per line and month."""
    moves = moves or {}
    start, end = month_bounds(today)
    this_month = start.strftime("%Y-%m")
    accounts = data.get("accounts") or []
    rows = data.get("transactions") or []
    checking, _ = resolve_cash_accounts(finance_cfg, accounts)
    checking_id = checking["id"] if checking else None
    pay_rx = compile_pattern(cfg.match)

    # the checks: expected this month from the cadence and the first pay date; landed from the deposits. The quarterly
    # deposit is not a check even when it matches the paycheck pattern as well (the year's card reads it the same way).
    expected = pay_dates(cfg, start, end)
    lump_rx = compile_pattern(cfg.quarterly_match) if cfg.quarterly_match.strip() else None
    deposits = sorted(
        (t for t in rows if is_paycheck(t, pay_rx, checking_id) and not (lump_rx and is_paycheck(t, lump_rx, checking_id))), key=lambda t: str(t.get("date"))
    )
    landed = [t for t in deposits if _in(t, start, end)]
    earlier = [t for t in deposits if (d := day_of(t)) is not None and d < start]
    known = landed or earlier
    # a check not landed yet is counted at the plan's expected take-home, else at the last one seen
    last_amount = cfg.check if cfg.check is not None else (money(known[-1]["amount"]) if known else None)
    income = sum((money(t["amount"]) for t in landed), ZERO)
    first_pay = cfg.anchor
    before_start = first_pay is not None and today < first_pay and not landed
    next_pay = next((d for d in pay_dates(cfg, today, today + timedelta(days=400)) if d >= today), None)

    # the lines, month to date; a set-aside also looks back over its whole life, so the pot knows what it paid for
    month_rows = [t for t in rows if _in(t, start, end)]
    claimed: set[Any] = set()
    lines: list[dict[str, Any]] = []
    planned = spent_total = bills = set_aside = set_aside_moved = ZERO
    for line in cfg.lines:
        since = (line.since or first_pay) if line.group == "sinking" else None
        pool = [t for t in rows if since is not None and _in(t, since, end)] if line.group == "sinking" else month_rows
        spent = ZERO  # this month
        drawn = ZERO  # all time, set-asides only
        count = 0
        paid: list[dict[str, Any]] = []  # set-asides only: every charge the pot paid for
        for t in pool:
            if t.get("journal_id") in claimed or not matches(line, t):
                continue
            sign = spend_sign(t, cards)
            if sign == 0:
                continue
            claimed.add(t.get("journal_id"))
            amount = sign * money(t["amount"])
            drawn += amount
            if _in(t, start, end):
                spent += amount
                count += 1
            if line.group == "sinking":
                d = day_of(t)
                paid.append({"date": d.isoformat() if d else None, "description": str(t.get("description") or ""), "amount": money_str(amount)})
        left = line.monthly - spent
        row: dict[str, Any] = {
            "name": line.name,
            "group": line.group,
            "monthly": money_str(line.monthly),
            "spent": money_str(spent),
            "left": money_str(left),
            "pct": int((spent / line.monthly * 100).quantize(Decimal("1"))) if line.monthly > 0 else None,
            "count": count,
            "note": line.note,
        }
        if line.group == "fixed":
            row["status"] = "paid" if count else "due"
            bills += line.monthly  # a bill is funded, not spent down: it stays out of the spend totals
        elif line.group == "sinking":
            funded, months_moved = pot_funded(line, moves)
            balance = funded - drawn
            moved_now = this_month in (moves.get(line.name) or {})
            row.update(
                {
                    "since": since.isoformat() if since else None,
                    "funded": money_str(funded),
                    "months_moved": months_moved,
                    "moved_this_month": moved_now,
                    "moved_amount": money_str(money((moves.get(line.name) or {})[this_month])) if moved_now else None,
                    "drawn": money_str(drawn),
                    "balance": money_str(balance),
                    "status": "short" if balance < 0 else "ok",
                    "paid": sorted(paid, key=lambda r: r["date"] or "", reverse=True)[:40],
                    "moves": [{"month": m, "amount": money_str(money(a))} for m, a in sorted((moves.get(line.name) or {}).items(), reverse=True)],
                }
            )
            set_aside += line.monthly  # the month's contribution leaves the month; the pot pays for the thing itself
            if moved_now:
                set_aside_moved += money((moves.get(line.name) or {})[this_month])
        else:
            if line.monthly > 0 and spent > line.monthly:
                row["status"] = "over"
            elif line.monthly > 0 and spent >= line.monthly * Decimal("0.85"):
                row["status"] = "warn"
            else:
                row["status"] = "ok"
            planned += line.monthly
            spent_total += spent
        lines.append(row)

    unplanned = ZERO
    unplanned_count = 0
    for t in month_rows:
        if t.get("journal_id") in claimed:
            continue
        sign = spend_sign(t, cards)
        if sign == 0:
            continue
        unplanned += sign * money(t["amount"])
        unplanned_count += 1

    # the month's income: what landed, plus the checks still expected at the last known amount
    missing = max(0, len(expected) - len(landed))
    projected_income = None if missing and last_amount is None else income + (last_amount or ZERO) * missing
    to_savings = projected_income - bills - planned - set_aside if projected_income is not None else None
    savings_rows: list[dict[str, Any]] = []
    savings_planned = ZERO
    for s in cfg.savings:
        savings_rows.append({"name": s.name, "amount": money_str(s.amount), "note": s.note})
        savings_planned += s.amount
    # the last transfer is a budget like every other line: the planned paycheck income (the checks expected this month at
    # the expected take-home) minus bills, spend money, set-asides and the fixed transfers. It does not move with what
    # actually landed; the ledger's "Checks in" and "Short" rows carry that. Without an expected take-home it falls back
    # to the projected income, the best the plan has.
    n_checks = max(len(expected), len(landed))  # a month before the first pay date still counts the checks that came
    budget_income = cfg.check * n_checks if cfg.check is not None else projected_income
    if savings_rows:
        savings_rows[-1]["rest"] = True
        if n_checks == 0 and not landed:
            savings_rows[-1]["no_checks"] = True  # nothing planned in: no number to show
        elif budget_income is not None:
            rest = budget_income - bills - planned - set_aside - savings_planned
            savings_rows[-1]["amount"] = money_str(money(savings_rows[-1]["amount"]) + rest)

    quarterly_total = sum((q.amount for q in cfg.quarterly), ZERO)
    days_left = (end - today).days
    checks = _check_rows(expected, landed, last_amount, bills)
    return {
        "configured": bool(cfg.lines),
        "every": cfg.every,
        "month": {"start": start.isoformat(), "end": end.isoformat(), "days_left": days_left, "name": start.strftime("%B"), "key": this_month},
        "checks": {
            "rows": checks,
            "expected": len(expected),
            "landed": len(landed),
            "income": money_str(income),
            "projected_income": money_str(projected_income) if projected_income is not None else None,
            "first_pay": first_pay.isoformat() if first_pay else None,
            "before_start": before_start,
            "next_pay": next_pay.isoformat() if next_pay else None,
        },
        "lines": lines,
        "totals": {
            "bills": money_str(bills),
            "set_aside": money_str(set_aside),
            "set_aside_moved": money_str(set_aside_moved),
            "planned": money_str(planned),
            "spent": money_str(spent_total),
            "left": money_str(planned - spent_total),
            "unplanned": money_str(unplanned),
            "unplanned_count": unplanned_count,
            "to_savings": money_str(to_savings) if to_savings is not None else None,
            "projected": bool(missing) and to_savings is not None,
        },
        "savings": savings_rows,
        "quarterly": {
            "lines": [{"name": q.name, "amount": money_str(q.amount), "note": q.note} for q in cfg.quarterly],
            "total": money_str(quarterly_total),
            "quarter_ends": _quarter_end(today).isoformat(),
            "note": cfg.quarterly_note,
        },
        "words": _words(start, len(expected), len(landed), before_start, first_pay, planned, spent_total, unplanned, days_left, to_savings, bool(missing)),
        "as_of": today.isoformat(),
    }


def _quarter_end(today: date) -> date:
    month = ((today.month - 1) // 3 + 1) * 3
    return _clamp(today.year, month, 31)


def _words(
    start: date,
    expected: int,
    landed: int,
    before_start: bool,
    first_pay: date | None,
    planned: Decimal,
    spent: Decimal,
    unplanned: Decimal,
    days_left: int,
    to_savings: Decimal | None,
    projected: bool,
) -> str:
    left = planned - spent
    if before_start and first_pay is not None:
        head = f"No paychecks until {first_pay.isoformat()}"
    elif expected == 0 and landed == 0:
        head = "No paycheck expected this month"
    elif landed >= expected:
        head = f"All {landed} check{'s' if landed != 1 else ''} in for {start.strftime('%B')}"
    else:
        head = f"{landed} of {expected} checks in for {start.strftime('%B')}"
    when = "today" if days_left == 0 else f"{days_left} day{'s' if days_left != 1 else ''} left"
    body = f"{'$' + f'{left:,.2f}' + ' of the spend money left' if left >= 0 else '$' + f'{-left:,.2f}' + ' over the spend money'}, {when} in the month"
    tail = ""
    if to_savings is not None and to_savings > 0:
        tail = f", ${to_savings:,.2f} to savings" + (" once the checks are in" if projected else "")
    outside = f". ${unplanned:,.2f} spent outside the plan" if unplanned > 0 else ""
    return f"{head}. {body}{tail}{outside}."
