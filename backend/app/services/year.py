"""The year in one card: what was taken home, where it went, what was kept, and where December 31 lands.

Everything up to today is counted from Firefly's rows, the pots' months marked as moved, and the balance snapshots.
Everything after today is the plan (services/paycheck.py) carried forward: the pay dates still to come at the expected
take-home, the quarterly lumps still to come, the plan's bills and spend money taken out, and the rest kept. The two
are never mixed in one number without a `projected` name on it, and what cannot be known is null, never zero.

The pots live inside the savings account (the plan's hint says "what went to Marcus"), so one transfer to Marcus covers
both. Kept therefore counts the transfers into that account once, and its own row is what went there on top of the pots.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal
from itertools import pairwise
from typing import Any

from ..config_loader import FinanceConfig, PaycheckConfig, PlanLine
from ..util import compile_pattern, money, money_str, shown_years
from .cash import resolve_cash_accounts
from .finance import spend_sign
from .networth import counts_toward_net_worth, signed
from .paycheck import Moves, day_of, is_paycheck, matches, month_bounds, pay_dates

ZERO = Decimal("0")
MONTHS = range(1, 13)
EARLY_DAYS = 3  # a check may land this long before its pay date (a holiday, a bank that pays early)
LATE_DAYS = 6  # and is still expected this long after it; a weekly check gets three, or it would overlap the next one


@dataclass
class Place:
    """Somewhere savings go: a savings transfer of the plan, or a pot."""

    name: str
    kind: str  # "savings" or "pot"
    reason: str | None = None  # why it is not tracked
    ids: set[str] = field(default_factory=set)
    label: str = ""  # the account as named in the plan, for a bank feed that knows it only by name
    holds_pots: bool = False
    since: str = ""  # "YYYY-MM": a month before it with nothing moved was not skipped, the plan had not started
    moved: dict[int, Decimal] = field(default_factory=lambda: defaultdict(lambda: ZERO))
    ahead: Decimal = ZERO

    @property
    def total(self) -> Decimal:
        return sum(self.moved.values(), ZERO)


def _opt(value: Decimal | None) -> str | None:
    return None if value is None else money_str(value)


def _pct(part: Decimal, whole: Decimal) -> int | None:
    return int((part / whole * 100).quantize(Decimal("1"))) if whole > 0 else None


def _pair(due: list[date], landed: list[date], today: date, late: int) -> list[date]:
    """The pay dates still to come: each deposit settles the pay date it landed around, and one that never came is let go."""
    free = sorted(landed)
    ahead = []
    for d in due:
        hit = next((x for x in free if d - timedelta(days=EARLY_DAYS) <= x <= d + timedelta(days=late)), None)
        if hit is not None:
            free.remove(hit)
        elif today <= d + timedelta(days=late):
            ahead.append(max(d, today))
    return ahead


def _lumps_ahead(cfg: PaycheckConfig, year: int, landed: list[date], today: date) -> list[date]:
    """When the quarterly lumps still to come are counted: mid month after each quarter that ends on this job. A lump that
    is late is expected until the next quarter ends. Without a pattern a landed lump cannot be seen, so it is expected
    only until its date, never counted twice."""
    if cfg.anchor is None or not cfg.quarterly:
        return []
    ends = [date(year - 1, 12, 31), date(year, 3, 31), date(year, 6, 30), date(year, 9, 30), date(year, 12, 31)]
    ahead = []
    for end, following in pairwise(ends):
        due = end + timedelta(days=15)
        limit = following if cfg.quarterly_match else due
        if end >= cfg.anchor and today <= limit and not any(end < x <= following for x in landed):
            ahead.append(max(due, today))
    return ahead


def _places(cfg: PaycheckConfig, finance: FinanceConfig, accounts: list[dict[str, Any]], moves: Moves, year: int) -> list[Place]:
    _, savings = resolve_cash_accounts(finance, accounts)
    start = cfg.anchor.strftime("%Y-%m") if cfg.anchor else ""
    out: list[Place] = []
    taken: set[str] = set()
    names = {s.name for s in cfg.savings}
    # a quarterly line is a place of its own only when it says which account it goes to; one that shares a name adds to that place
    for s in [*cfg.savings, *(q for q in cfg.quarterly if q.account.strip() and q.name not in names)]:
        p = Place(s.name, "savings", since=start)
        want = s.account.strip().lower()
        if want:
            p.label = want
            named = [a for a in accounts if want in (a.get("name") or "").lower()]
            exact = [a for a in named if (a.get("name") or "").lower() == want]
            p.ids = {str(a["id"]) for a in exact or named}
        elif savings is not None and finance.savings_match and compile_pattern(finance.savings_match).search(s.name):
            p.ids = {str(savings["id"])}  # the config already says which account this is
            p.label = str(savings.get("name") or "").lower()
        else:
            p.reason = "no account named in the plan"
        if p.reason is None and (p.ids & taken or any(o.label == p.label for o in out if o.label)):
            p.reason, p.ids, p.label = "shares its account with the line above", set(), ""
        taken |= p.ids
        p.holds_pots = savings is not None and str(savings["id"]) in p.ids
        out.append(p)
    pots = {line.name: line for line in cfg.lines if line.group == "sinking"}
    prefix = f"{year}-"
    # a pot renamed or taken out of the plan still holds what went into it
    for name in [*pots, *(n for n, m in moves.items() if n not in pots and any(k.startswith(prefix) for k in m))]:
        line = pots.get(name)
        since = line.since.strftime("%Y-%m") if line and line.since else start
        out.append(Place(name, "pot", since=since))
    return out


def _kept_to(t: dict[str, Any], places: list[Place], checking_id: str | None) -> Place | None:
    """The place a row moved money to, when it left checking for one. A bank feed that could not pair the two sides books
    the move as a withdrawal to a payee with the account's name, so those count too."""
    if t.get("type") not in ("transfer", "withdrawal"):
        return None
    source, dest = str(t.get("source_id")), str(t.get("destination_id"))
    if checking_id is not None and source != checking_id:
        return None
    for p in places:
        if p.kind != "savings" or p.reason or source in p.ids:
            continue
        if dest in p.ids or (t["type"] == "withdrawal" and p.label and p.label in (t.get("destination_name") or "").lower()):
            return p
    return None


def _line_for(cfg: PaycheckConfig, t: dict[str, Any], when: date) -> PlanLine | None:
    """The plan line a charge counts against: the first that matches, as in the month's plan. A pot pays for nothing before it started."""
    for line in cfg.lines:
        if line.group == "sinking":
            since = line.since or cfg.anchor
            if since is None or when < since:
                continue
        if matches(line, t):
            return line
    return None


def _day_worth(rows: list[dict[str, Any]]) -> Decimal:
    return sum((signed({"type": r.get("type")}, money(r.get("balance"))) for r in rows if int(r.get("include", 1))), ZERO)


def _net_worth(today: date, closed: bool, year: int, accounts: list[dict[str, Any]], snapshots: list[dict[str, Any]]) -> dict[str, Any]:
    """The change since the year's first snapshot. The live balances are today's; a year that is over ends at its last snapshot."""
    by_day: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in snapshots:
        if f"{year}-01-01" <= str(r.get("date")) <= today.isoformat():
            by_day[str(r["date"])].append(r)
    days = sorted(by_day)
    live = sum((signed(a, money(a.get("balance"))) for a in accounts if counts_toward_net_worth(a)), ZERO)
    now = live if not closed else (_day_worth(by_day[days[-1]]) if days else None)
    since = days[0] if days else None
    jan1 = f"{year}-01-01"
    # one reading is no change, except on January 1 itself, where the year has just begun and the change is nothing
    one = since is None or since == (days[-1] if closed else today.isoformat())
    change = ZERO if one and since == jan1 and not closed else None if one or now is None or since is None else now - _day_worth(by_day[since])
    return {"now": now, "since": since, "from_start": since == jan1, "change": change}


def build_year(
    clock: date,
    cfg: PaycheckConfig,
    finance: FinanceConfig,
    data: dict[str, Any],
    snapshots: list[dict[str, Any]],
    cards: set[str],
    moves: Moves | None = None,
    year: int | None = None,
) -> dict[str, Any]:
    """The card's data for `year` (the clock's own by default). Amounts are two decimal strings; null means unknown."""
    year = year or clock.year
    closed = year < clock.year
    today = date(year, 12, 31) if closed else clock
    first, last = date(year, 1, 1), date(year, 12, 31)
    moves = moves or {}
    accounts = data.get("accounts") or []
    checking, _ = resolve_cash_accounts(finance, accounts)
    checking_id = str(checking["id"]) if checking else None
    places = _places(cfg, finance, accounts, moves, year)
    savings, pots = [p for p in places if p.kind == "savings"], [p for p in places if p.kind == "pot"]
    home = next((p for p in savings if p.holds_pots), None)

    # ---- what happened, one pass over the year's rows
    pay_rx = compile_pattern(cfg.match)
    lump_rx = compile_pattern(cfg.quarterly_match) if cfg.quarterly_match.strip() else None
    checks: dict[int, list[tuple[date, Decimal]]] = defaultdict(list)
    lumps: list[tuple[date, Decimal]] = []
    spent: dict[str, Decimal] = defaultdict(lambda: ZERO)  # by group
    this_month: dict[str, Decimal] = defaultdict(lambda: ZERO)  # by line, the current month only
    posted: set[str] = set()
    unmatched, unmatched_count = ZERO, 0
    for t in data.get("transactions") or []:
        when = day_of(t)
        if when is None or not first <= when <= today:
            continue
        amount = money(t["amount"])
        if lump_rx is not None and is_paycheck(t, lump_rx, checking_id):  # first: it may match the paycheck pattern as well
            lumps.append((when, amount))
            continue
        if is_paycheck(t, pay_rx, checking_id):
            checks[when.month].append((when, amount))
            continue
        place = _kept_to(t, savings, checking_id)
        if place is not None:
            place.moved[when.month] += amount
            continue
        sign = spend_sign(t, cards)
        if sign == 0:
            continue
        line = _line_for(cfg, t, when)
        if line is None:
            unmatched += sign * amount
            unmatched_count += 1
            continue
        spent[line.group] += sign * amount
        if when.month == today.month:
            this_month[line.name] += sign * amount
            posted.add(line.name)
    for p in pots:
        for key, value in (moves.get(p.name) or {}).items():
            if key.startswith(f"{year}-") and int(key[5:]) <= today.month:
                p.moved[int(key[5:])] += money(value)

    earned_in = {m: sum((a for _, a in checks[m]), ZERO) + sum((a for d, a in lumps if d.month == m), ZERO) for m in MONTHS}
    earned = sum(earned_in.values(), ZERO)

    def kept_through(month: int) -> Decimal:
        """Kept by the end of a month. One transfer fills the savings account and the pots in it, so the larger of the two counts."""

        def upto(group: list[Place]) -> Decimal:
            return sum((a for p in group for m, a in p.moved.items() if m <= month), ZERO)

        in_pots = upto(pots)
        return upto([p for p in savings if p is not home]) + (max(upto([home]), in_pots) if home and not home.reason else in_pots)

    kept = kept_through(today.month)
    pot_total = sum((p.total for p in pots), ZERO)
    unbacked = max(ZERO, pot_total - home.total) if home else ZERO

    def beside_pots(p: Place, month: int) -> Decimal:
        """What went to a place in one month, the savings account without the pots it holds."""
        inside = sum((x.moved.get(month, ZERO) for x in pots), ZERO) if p is home else ZERO
        return max(ZERO, p.moved.get(month, ZERO) - inside)

    # ---- the plan carried forward from today to December 31
    worth = _net_worth(today, closed, year, accounts, snapshots)
    known = [a for m in MONTHS for _, a in checks[m]]
    check = cfg.check if cfg.check is not None else (known[-1] if known else None)
    late = 3 if cfg.every == "weekly" else LATE_DAYS
    due = [] if closed else _pair(pay_dates(cfg, first, last), [d for m in MONTHS for d, _ in checks[m]], today, late)
    lump_dates = [] if closed else _lumps_ahead(cfg, year, [d for d, _ in lumps], today)
    lump = sum((q.amount for q in cfg.quarterly), ZERO)
    projects = not closed and cfg.anchor is not None and (check is not None or not due)
    each = check or ZERO
    earned_ahead: dict[int, Decimal] = {}
    kept_ahead: dict[int, Decimal] = {}
    worth_ahead = ZERO
    if projects and cfg.anchor is not None:
        plan_month = cfg.anchor.replace(day=1)
        bills = [line for line in cfg.lines if line.group == "fixed"]
        envelopes = [line for line in cfg.lines if line.group == "envelope"]
        for m in range(today.month, 13):
            current = m == today.month
            coming = each * sum(1 for d in due if d.month == m)
            lumps_now = sum(1 for d in lump_dates if d.month == m)
            in_force = month_bounds(date(year, m, 1))[0] >= plan_month  # before the first pay month the plan costs nothing either
            costs = sum((line.monthly for line in [*bills, *envelopes]), ZERO) if in_force else ZERO
            left = costs
            if current and in_force:
                left = sum((line.monthly for line in bills if line.name not in posted), ZERO)
                left += sum((max(ZERO, line.monthly - this_month[line.name]) for line in envelopes), ZERO)
            # what the month's checks leave fills the pots, then the savings in order, and the last one takes the rest
            free = max(ZERO, sum((a for _, a in checks[m]), ZERO) * int(current) + coming - costs)
            before = sum((p.ahead for p in places if not p.reason), ZERO)
            for line in (x for x in cfg.lines if x.group == "sinking"):
                pot = next(p for p in pots if p.name == line.name)
                part = min(free, line.monthly)
                free -= part
                pot.ahead += ZERO if current and m in pot.moved else part
            goal: dict[str, Decimal] = defaultdict(lambda: ZERO)  # the month's whole amount for each savings account
            for i, s in enumerate(cfg.savings):
                part = free if i == len(cfg.savings) - 1 else min(free, s.amount)
                free -= part
                goal[s.name] += part
            # a lump that landed this month counts too: its share is either moved already or still to move
            shares = lumps_now + int(current and any(d.month == m for d, _ in lumps))
            for q in cfg.quarterly:
                goal[q.name] += q.amount * shares
            for p in places:
                if p.name in goal and p.kind == "savings":
                    p.ahead += max(ZERO, goal[p.name] - beside_pots(p, m)) if current else goal[p.name]
            for q in cfg.quarterly:  # a quarterly line named like a pot tops it up
                for p in pots:
                    if p.name == q.name:
                        p.ahead += q.amount * lumps_now
            earned_ahead[m] = coming + lump * lumps_now
            kept_ahead[m] = sum((p.ahead for p in places if not p.reason), ZERO) - before
            worth_ahead += earned_ahead[m] - left

    # ---- the rows
    months = []
    run = run_ahead = run_kept_ahead = ZERO
    for m in MONTHS:
        past = m <= today.month
        run += earned_in[m]
        run_ahead += earned_ahead.get(m, ZERO)
        run_kept_ahead += kept_ahead.get(m, ZERO)
        end = month_bounds(date(year, m, 1))[1]
        forward = projects and m >= today.month
        months.append(
            {
                "month": f"{year}-{m:02d}",
                "end": min(end, today).isoformat() if past else end.isoformat(),
                "earned": money_str(run) if past else None,
                "kept": money_str(kept_through(m)) if past else None,
                "earned_projected": money_str(run + run_ahead) if forward else None,
                "kept_projected": money_str(kept + run_kept_ahead) if forward else None,
                "checks": len(checks[m]),
                "checks_ahead": sum(1 for d in due if d.month == m) if projects else 0,
            }
        )

    def place_row(p: Place) -> dict[str, Any]:
        dots = []
        for m in MONTHS:
            if beside_pots(p, m) > 0:
                dots.append("moved")
            elif m > today.month:
                dots.append("ahead")
            elif f"{year}-{m:02d}" < p.since:
                dots.append("before")
            else:
                dots.append("open" if m == today.month and not closed else "skipped")
        total = max(ZERO, p.total - pot_total) if p is home else p.total
        return {
            "name": p.name,
            "kind": p.kind,
            "tracked": p.reason is None,
            "reason": p.reason,
            "holds_pots": p is home and bool(pots),
            "total": None if p.reason else money_str(total),
            "projected": money_str(total + p.ahead) if projects and not p.reason else None,
            "months_moved": None if p.reason else dots.count("moved"),
            "months_skipped": None if p.reason else dots.count("skipped"),
            "dots": [] if p.reason else dots,
        }

    rows = [place_row(p) for p in [*savings, *pots]]
    now = worth["now"]
    return {
        "year": year,
        "years": shown_years(clock),
        "as_of": today.isoformat(),
        "closed": closed,
        "just_started": not closed and (today - first).days < 14 and earned == 0 and kept == 0,
        "first_pay": cfg.anchor.isoformat() if cfg.anchor and cfg.anchor.year == year else None,
        "earned": {
            "total": money_str(earned),
            "checks": sum(len(c) for c in checks.values()),
            "lumps": len(lumps),
            "lumps_total": money_str(sum((a for _, a in lumps), ZERO)),
            "lumps_tracked": lump_rx is not None or not cfg.quarterly,
            "projected": money_str(earned + run_ahead) if projects else None,
            "checks_ahead": len(due) if projects else 0,
            "lumps_ahead": len(lump_dates) if projects else 0,
            "check": _opt(check),
        },
        "kept": {
            "total": money_str(kept),
            "pct": _pct(kept, earned),
            "projected": money_str(kept + run_kept_ahead) if projects else None,
            "not_tracked": [p.name for p in savings if p.reason],
        },
        "net_worth": {
            "change": _opt(worth["change"]),
            "since": worth["since"],
            "from_start": worth["from_start"],
            "projected": money_str(now + worth_ahead) if projects and now is not None else None,
        },
        "months": months,
        "where": {
            "bills": {"amount": money_str(spent["fixed"]), "pct": _pct(spent["fixed"], earned)},
            "spend": {"amount": money_str(spent["envelope"]), "pct": _pct(spent["envelope"], earned)},
            "set_aside": {"amount": money_str(pot_total), "pct": _pct(pot_total, earned)},
            "savings": {"amount": money_str(kept - pot_total), "pct": _pct(kept - pot_total, earned)},
            "unmatched": {"amount": money_str(unmatched), "pct": _pct(unmatched, earned)},
            "unmatched_count": unmatched_count,
            "from_pots": money_str(spent["sinking"]),
        },
        "places": rows,
        "pots_unbacked": money_str(unbacked),
        "accounts": sorted(a["name"] for a in accounts if a.get("type") == "asset" and str(a["id"]) not in cards and str(a["id"]) != checking_id),
    }
