"""Milestones: the round numbers crossed and the ones coming, and the streaks worth keeping.

Three sources, each optional, none calling out: net worth from the 90-day history (the next round number and when
the last 90 days' pace gets there, and any round number crossed in the last week), lifting from Lock-In's export
(sessions completed in all and the weeks in a row at four or more), and the pots from the months marked as moved.
A milestone crossed in the last week carries `new` until it has been seen, so each gets one small celebration.
"""

from __future__ import annotations

import math
from datetime import date, timedelta
from decimal import ROUND_CEILING, Decimal
from typing import Any

from ..integrations.lockin import week_start
from ..util import money, money_str

RECENT_DAYS = 7
SESSION_STEPS = (10, 25, 50, 100, 150, 200, 250, 300, 400, 500, 750, 1000)
STREAK_WEEK_SESSIONS = 4
MAX_ETA_DAYS = 3650  # past ten years a date says nothing (and a pace of cents would run off the calendar)
ZERO = Decimal("0")


def round_step(value: Decimal) -> Decimal:
    """How far apart the round numbers are at this size: 5k up to 50k, 10k up to 250k, 25k up to a million, then 100k."""
    v = abs(value)
    if v < 50_000:
        return Decimal(5_000)
    if v < 250_000:
        return Decimal(10_000)
    if v < 1_000_000:
        return Decimal(25_000)
    return Decimal(100_000)


def next_round(value: Decimal) -> Decimal:
    step = round_step(value)
    return (Decimal(math.floor(value / step)) + 1) * step


def crossed_rounds(before: Decimal, after: Decimal) -> list[Decimal]:
    """Every round number passed going up from `before` to `after`."""
    out: list[Decimal] = []
    if after <= before:
        return out
    r = next_round(before)
    while r <= after:
        out.append(r)
        r = next_round(r)
    return out


def short_money(value: Decimal) -> str:
    """$50k, $125k, $1.2M: the words a round number is said in."""
    v = int(value)
    if v < 0:
        return "-" + short_money(-value)
    if v >= 1_000_000:
        m = v / 1_000_000
        return f"${m:.1f}M".replace(".0M", "M")
    if v >= 1_000:
        k = v / 1_000
        return f"${k:.1f}k".replace(".0k", "k")
    return f"${v}"


def _item(kind: str, mid: str, title: str, detail: str, when: str | None = None, **extra: Any) -> dict[str, Any]:
    return {"kind": kind, "id": mid, "title": title, "detail": detail, "date": when, **extra}


def net_worth_milestones(history: dict[str, Any] | None, today: date) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """(reached in the last week, next up) from the 90-day history."""
    series = (history or {}).get("series") or []
    if not series:
        return [], []
    now = money(series[-1]["net_worth"])
    reached: list[dict[str, Any]] = []
    week_ago = next((p for p in series if p["date"] >= (today - timedelta(days=RECENT_DAYS)).isoformat()), series[0])
    if week_ago is not series[-1]:
        for r in crossed_rounds(money(week_ago["net_worth"]), now):
            # the day it was crossed: this week's first point at or over it (it may have been over it months ago too)
            day = next((p["date"] for p in series if p["date"] >= week_ago["date"] and money(p["net_worth"]) >= r), series[-1]["date"])
            reached.append(
                _item(
                    "net_worth",
                    f"nw:{int(r)}",
                    f"Net worth passed {short_money(r)}",
                    f"Crossed on {date.fromisoformat(day).strftime('%b %-d')}.",
                    day,
                    value=money_str(r),
                )
            )
    target = next_round(now)
    to_go = target - now
    pace = (now - money(series[0]["net_worth"])) / max(len(series) - 1, 1) if len(series) > 1 else ZERO
    eta_iso: str | None = None
    if pace > 0 and to_go / pace > MAX_ETA_DAYS:
        when = "more than ten years away at the last 90 days' pace"
    elif pace > 0:
        days = int((to_go / pace).to_integral_value())
        eta = today + timedelta(days=days)
        if days <= 45:
            when = f"about {days} days at the last 90 days' pace" if days > 1 else "about a day away"
        elif days <= 400:
            when = f"about {eta.strftime('%B %Y')} at the last 90 days' pace"
        else:
            when = f"about {eta.year} at the last 90 days' pace"
        eta_iso = eta.isoformat()
    else:
        when = f"net worth {'fell' if pace < 0 else 'did not change'} over the last 90 days, so no date yet"
    nxt = [
        _item(
            "net_worth",
            f"nw:{int(target)}",
            f"{short_money(target)} net worth",
            f"${int(to_go.to_integral_value(ROUND_CEILING)):,} to go, {when}.",
            eta_iso,
            value=money_str(target),
            to_go=money_str(to_go),
        )
    ]
    return reached, nxt


def lifting_milestones(lockin: dict[str, Any] | None, today: date) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """(reached, next, streaks) from Lock-In's export: sessions completed in all, and weeks in a row at four or more."""
    export = (lockin or {}).get("_export") or {}
    days = sorted({str(s["date"])[:10] for s in export.get("sessions") or [] if s.get("date") and s.get("completedAt") is not None})
    if not days:
        return [], [], []
    total = len(days)
    cutoff = (today - timedelta(days=RECENT_DAYS)).isoformat()
    reached = [
        _item(
            "lifting",
            f"sessions:{step}",
            f"Session {step} done",
            f"The {step}th lift since Lock-In started, on {date.fromisoformat(days[step - 1]).strftime('%b %-d')}.",
            days[step - 1],
            value=step,
        )
        for step in SESSION_STEPS
        if step <= total and days[step - 1] >= cutoff
    ]
    target = next((s for s in SESSION_STEPS if s > total), None)
    nxt: list[dict[str, Any]] = []
    if target:
        nxt.append(
            _item(
                "lifting",
                f"sessions:{target}",
                f"Session {target}",
                f"{target - total} more lift{'s' if target - total != 1 else ''}. {total} done so far.",
                None,
                value=target,
                to_go=target - total,
            )
        )
    # weeks in a row at four sessions or more, counting back from this week (this week only if it already has four)
    by_week: dict[date, int] = {}
    for d in days:
        by_week[week_start(date.fromisoformat(d))] = by_week.get(week_start(date.fromisoformat(d)), 0) + 1
    week = week_start(today)
    weeks = 0
    if by_week.get(week, 0) < STREAK_WEEK_SESSIONS:
        week -= timedelta(days=7)
    while by_week.get(week, 0) >= STREAK_WEEK_SESSIONS:
        weeks += 1
        week -= timedelta(days=7)
    streaks = (
        [
            _item(
                "lifting",
                "weeks",
                f"{weeks} week{'s' if weeks != 1 else ''} in a row at {STREAK_WEEK_SESSIONS}+ lifts",
                f"{by_week.get(week_start(today), 0)} this week so far.",
                None,
                value=weeks,
            )
        ]
        if weeks
        else []
    )
    return reached, nxt, streaks


def pot_streaks(moves: dict[str, dict[str, str]], today: date) -> list[dict[str, Any]]:
    """Per pot, the months in a row with money put in, counting back from this month (or last month if this one has
    not been funded yet). Only the longest two are worth a line."""
    out: list[dict[str, Any]] = []
    this_month = today.strftime("%Y-%m")
    for name, months in moves.items():
        funded = {m for m, a in months.items() if money(a) > 0}
        if not funded:
            continue
        y, m = today.year, today.month
        if this_month not in funded:
            y, m = (y - 1, 12) if m == 1 else (y, m - 1)
        run = 0
        while f"{y:04d}-{m:02d}" in funded:
            run += 1
            y, m = (y - 1, 12) if m == 1 else (y, m - 1)
        if run >= 2:
            out.append(
                _item(
                    "pots",
                    f"pot:{name}",
                    f"{name}: {run} months in a row",
                    "Put in every month" + (", this month included." if this_month in funded else "; this month still to go."),
                    None,
                    value=run,
                )
            )
    out.sort(key=lambda i: -int(i["value"]))
    return out[:2]


def build(today: date, history: dict[str, Any] | None, lockin: dict[str, Any] | None, moves: dict[str, dict[str, str]], seen: dict[str, str]) -> dict[str, Any]:
    nw_reached, nw_next = net_worth_milestones(history, today)
    lift_reached, lift_next, lift_streaks = lifting_milestones(lockin, today)
    reached = sorted(nw_reached + lift_reached, key=lambda i: i["date"] or "", reverse=True)
    for item in reached:
        item["new"] = item["id"] not in seen
    return {
        "reached": reached,
        "next": nw_next + lift_next,
        "streaks": lift_streaks + pot_streaks(moves, today),
        "new_count": sum(1 for i in reached if i["new"]),
        "today": today.isoformat(),
    }
