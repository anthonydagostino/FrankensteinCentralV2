"""Sunday reset: the week in a minute, then one decision for the next one.

Pure functions over the XP events, the ring's kept days and Firefly's rows. A decision that can be counted is counted, so
nobody has to remember to report back; one written by hand is answered by hand.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import ROUND_DOWN, Decimal
from typing import Any

from ..util import money, money_str
from .finance import spend_sign
from .paycheck import day_of, matches
from .xp import GOOD_NIGHT_MIN, STEP_GOAL, Event

ZERO = Decimal("0")
KINDS = ("workouts", "sleep", "steps", "tasks", "spend", "custom")
COUNTED = {"workouts": "session", "sleep": "night", "steps": "steps", "tasks": "task"}
MAX_TEXT = 120
COMPARE_WEEKS = 4


@dataclass
class Facts:
    """Everything the recap reads. None or empty means not connected, and that line is left out."""

    today: date
    events: list[Event]
    health: list[dict[str, Any]]
    target_sessions: int | None = None
    rows: list[dict[str, Any]] | None = None
    lines: list[Any] = field(default_factory=list)
    savings: dict[str, Any] | None = None
    cards: set[str] = field(default_factory=set)
    weights: list[tuple[str, float]] = field(default_factory=list)
    open_tasks: list[dict[str, Any]] = field(default_factory=list)
    calendar: list[dict[str, Any]] = field(default_factory=list)
    bills: list[dict[str, Any]] = field(default_factory=list)
    trip: dict[str, Any] | None = None
    quests: dict[str, list[str]] = field(default_factory=dict)  # drawn per day (services/adventure.py)


def monday_of(d: date) -> date:
    return d - timedelta(days=d.weekday())


def review_week(today: date) -> date:
    """The Monday of the week to look back on: this one on a Sunday, otherwise the last one that finished."""
    return monday_of(today) if today.weekday() == 6 else monday_of(today) - timedelta(weeks=1)


def _in_week(day: str, week: date) -> bool:
    return week.isoformat() <= day <= (week + timedelta(days=6)).isoformat()


def count(f: Facts, kind: str, week: date) -> int:
    return sum(1 for e in f.events if e.kind == kind and _in_week(e.day, week))


def spending(f: Facts, week: date) -> tuple[Decimal, dict[str, Decimal]] | None:
    """The week's spend money and where it went: no bills, no move to savings, refunds taken off."""
    if f.rows is None:
        return None
    bills = [line for line in f.lines if line.group == "fixed"]
    name = str((f.savings or {}).get("name") or "").lower()
    total = ZERO
    by: dict[str, Decimal] = defaultdict(lambda: ZERO)
    for t in f.rows:
        d = day_of(t)
        sign = spend_sign(t, f.cards)
        if d is None or sign == 0 or not _in_week(d.isoformat(), week) or any(matches(b, t) for b in bills):
            continue
        if name and name in str(t.get("destination_name") or "").lower():
            continue
        amount = sign * money(t["amount"])
        total += amount
        by[t.get("category_name") or "Uncategorized"] += amount
    return total, dict(by)


def usual_spending(f: Facts, week: date) -> Decimal | None:
    """The average of the four weeks before, or None when the bank data does not reach that far back."""
    days = [d for t in f.rows or [] if (d := day_of(t)) is not None]
    if not days or min(days) > week - timedelta(weeks=COMPARE_WEEKS):
        return None
    totals = [s[0] for i in range(1, COMPARE_WEEKS + 1) if (s := spending(f, week - timedelta(weeks=i))) is not None]
    return sum(totals, ZERO) / len(totals)


def _average(f: Facts, name: str, week: date) -> tuple[int, int] | None:
    values = [d[name] for d in f.health if _in_week(d["day"], week) and d.get(name) is not None]
    return (round(sum(values) / len(values)), len(values)) if values else None


def _hours(minutes: int) -> str:
    return f"{minutes // 60}h {minutes % 60:02d}m"


def _weight_change(f: Facts, week: date) -> float | None:
    before = [w for d, w in f.weights if d < week.isoformat()]
    during = [w for d, w in f.weights if _in_week(d, week)]
    return round(during[-1] - before[-1], 1) if before and during else None


def plural(n: int, one: str, many: str | None = None) -> str:
    return f"{n} {one if n == 1 else many or one + 's'}"


def recap(f: Facts, week: date) -> dict[str, Any]:
    """The rows of the week with what each compares to, and the wins and slips read off them."""
    prior = week - timedelta(weeks=1)
    rows: list[dict[str, Any]] = []
    wins: list[str] = []
    slips: list[str] = []
    if f.target_sessions is not None:
        done, best = count(f, "session", week), count(f, "pr", week)
        met = done >= f.target_sessions
        detail = f"{plural(best, 'day')} with a new best" if best else f"{count(f, 'session', prior)} the week before"
        rows.append({"key": "workouts", "label": "Workouts", "value": f"{done} of {f.target_sessions}", "detail": detail, "tone": "good" if met else "neutral"})
        if met:
            wins.append(f"Hit your target of {plural(f.target_sessions, 'workout')}")
        elif done < f.target_sessions / 2:
            slips.append(f"{plural(done, 'workout')} out of {f.target_sessions} planned")
        if best:
            wins.append(f"Beat an old best on {plural(best, 'day')}")
    slept = _average(f, "sleep_min", week)
    if slept:
        minutes, nights = slept
        was = _average(f, "sleep_min", prior)
        gap = minutes - was[0] if was else None
        against = (
            "about the same as the week before"
            if gap is not None and abs(gap) < 10
            else f"{abs(gap)} min {'more' if gap > 0 else 'less'} a night"
            if gap
            else None
        )
        good = count(f, "night", week)
        rows.append(
            {
                "key": "sleep",
                "label": "Sleep",
                "value": _hours(minutes),
                "detail": against or f"average of {plural(nights, 'night')}",
                "tone": "good" if minutes >= GOOD_NIGHT_MIN else "warn" if minutes < 390 else "neutral",
            }
        )
        if good >= 5:
            wins.append(f"{good} nights of 7 hours or more")
        elif minutes < 390:
            slips.append(f"Averaged {_hours(minutes)} of sleep")
    walked = _average(f, "steps", week)
    if walked:
        good = count(f, "steps", week)
        rows.append(
            {"key": "steps", "label": "Steps", "value": f"{walked[0]:,}", "detail": f"a day, {plural(good, 'day')} over {STEP_GOAL:,}", "tone": "neutral"}
        )
        if good >= 6:
            wins.append(f"Walked {STEP_GOAL:,} steps on {good} days")
    spent = spending(f, week)
    if spent:
        total, by = spent
        usual = usual_spending(f, week)
        top = max(((k, v) for k, v in by.items() if k != "Uncategorized"), key=lambda kv: kv[1], default=None)
        tone, words = "neutral", None
        if usual is not None and usual > 0:
            ratio = total / usual
            words = "about your usual week"
            if ratio >= Decimal("1.15"):
                tone, words = "warn", f"{int((ratio - 1) * 100)}% more than your usual week"
                slips.append(f"Spent {int((ratio - 1) * 100)}% more than usual" + (f", mostly {top[0]}" if top else ""))
            elif ratio <= Decimal("0.85"):
                tone, words = "good", f"{int((1 - ratio) * 100)}% less than your usual week"
                wins.append(f"Spent {int((1 - ratio) * 100)}% less than usual")
        elif top:
            words = f"mostly {top[0]}"
        rows.append({"key": "spend", "label": "Spent", "money": money_str(total), "value": None, "detail": words or "bills not counted", "tone": tone})
    change = _weight_change(f, week)
    if change is not None:
        value = "No change" if change == 0 else f"{'+' if change > 0 else '-'}{abs(change)} lb"
        rows.append({"key": "weight", "label": "Weight trend", "value": value, "detail": "against the week before", "tone": "neutral"})
    finished = count(f, "task", week)
    late = sum(1 for t in f.open_tasks if t.get("due_state") == "overdue")
    rows.append(
        {
            "key": "tasks",
            "label": "Tasks",
            "value": f"{finished} done",
            "detail": f"{late} overdue now" if late else "nothing overdue",
            "tone": "warn" if late else "neutral",
        }
    )
    if finished >= 5:
        wins.append(f"Finished {finished} tasks")
    if late:
        slips.append(f"{plural(late, 'task')} overdue")
    for e in f.events:
        if e.kind in ("bucket", "place", "boss", "vow") and _in_week(e.day, week):
            wins.insert(0, e.label)
    xp = sum(e.xp for e in f.events if _in_week(e.day, week))
    return {"rows": rows, "wins": wins[:3], "slips": slips[:2], "xp": xp, "xp_before": sum(e.xp for e in f.events if _in_week(e.day, prior))}


def ahead(f: Facts, week: date) -> list[dict[str, Any]]:
    """What is already on the week to come, from today on."""
    end = (week + timedelta(days=6)).isoformat()
    start = max(week, f.today).isoformat()
    out: list[dict[str, Any]] = []
    if f.trip and f.trip["starts"] <= end and f.trip["ends"] >= start:
        out.append({"key": "trip", "text": f"Trip: {f.trip['name']}", "day": max(start, f.trip["starts"])})
    busy = [(d["date"], len(d["events"])) for d in f.calendar if start <= d["date"] <= end and d["events"]]
    if busy:
        most = max(busy, key=lambda b: b[1])
        out.append({"key": "calendar", "text": f"{plural(sum(n for _, n in busy), 'event')} on the calendar, busiest with {most[1]}", "day": most[0]})
    due = [b for b in f.bills if not b.get("paid") and start <= str(b.get("due") or "")[:10] <= end]
    if due:
        first = min(due, key=lambda b: str(b["due"]))
        out.append({"key": "bills", "text": f"{plural(len(due), 'bill')} due: {', '.join(b['name'] for b in due[:3])}", "day": str(first["due"])[:10]})
    todo = [t for t in f.open_tasks if t.get("due_date") and start <= t["due_date"] <= end]
    if todo:
        out.append({"key": "tasks", "text": f"{plural(len(todo), 'task')} due", "day": min(t["due_date"] for t in todo)})
    return out


def options(f: Facts, week: date) -> list[dict[str, Any]]:
    """Up to three decisions worth making after `week`, the one that slipped the most first. Each is a small step up from
    what the week really was, not a leap to perfect."""
    ranked: list[tuple[float, dict[str, Any]]] = []
    if any(d.get("sleep_min") for d in f.health if _in_week(d["day"], week)):
        nights = count(f, "night", week)
        if nights < 6:
            ranked.append(((7 - nights) / 7, {"kind": "sleep", "target": str(min(7, max(3, nights + 2))), "why": f"{nights} of 7 last week"}))
    if f.target_sessions:
        done = count(f, "session", week)
        aim = min(f.target_sessions, max(2, done + 1))
        ranked.append(((f.target_sessions - done) / f.target_sessions * 0.95, {"kind": "workouts", "target": str(aim), "why": f"{done} last week"}))
    spent, usual = spending(f, week), usual_spending(f, week)
    if spent and usual is not None and usual > 0 and spent[0] > 0:
        cap = (min(usual, spent[0]) * Decimal("0.9") / 10).quantize(Decimal("1"), rounding=ROUND_DOWN) * 10
        if cap >= 50:
            over = float(spent[0] / usual) - 1
            ranked.append((max(0.05, min(0.9, over)), {"kind": "spend", "target": money_str(cap), "why": "10% under your usual week"}))
    late = sum(1 for t in f.open_tasks if t.get("due_state") == "overdue")
    if f.open_tasks:
        ranked.append(
            (
                min(0.9, 0.1 + late * 0.2),
                {"kind": "tasks", "target": str(min(5, max(2, late))), "why": f"{late} overdue" if late else f"{len(f.open_tasks)} open"},
            )
        )
    if any(d.get("steps") for d in f.health if _in_week(d["day"], week)):
        good = count(f, "steps", week)
        if good < 6:
            ranked.append(((7 - good) / 7 * 0.6, {"kind": "steps", "target": str(min(6, good + 2)), "why": f"{good} of 7 last week"}))
    ranked.sort(key=lambda r: -r[0])
    return [o for _, o in ranked[:3]]


def clean_decision(kind: str, target: str | None, text: str | None) -> tuple[str, str | None, str]:
    """A decision fit to store, or ValueError with what is wrong."""
    if kind not in KINDS:
        raise ValueError("unknown kind of decision")
    if kind == "custom":
        words = " ".join((text or "").split())
        if not words:
            raise ValueError("write the decision first")
        if len(words) > MAX_TEXT:
            raise ValueError(f"keep it to {MAX_TEXT} characters")
        return kind, None, words
    try:
        value = Decimal(str(target))
    except ArithmeticError:
        raise ValueError("target must be a number") from None
    if not value.is_finite() or value <= 0 or value > 100000:
        raise ValueError("target is out of range")
    if kind == "spend":
        return kind, money_str(value), ""
    if value != value.to_integral_value() or value > (50 if kind == "tasks" else 14 if kind == "workouts" else 7):
        raise ValueError("target is out of range")
    return kind, str(int(value)), ""


def judge(f: Facts, decision: dict[str, Any]) -> dict[str, Any]:
    """The decision with how it is going: `status` is upcoming, going, kept, missed, or ask (his own words, week over)."""
    week = date.fromisoformat(decision["week"])
    over = f.today > week + timedelta(days=6)
    out = {k: decision[k] for k in ("week", "kind", "target", "text")} | {"done": None, "status": "going"}
    if f.today < week:
        return out | {"status": "upcoming"}
    kind = decision["kind"]
    if kind == "custom":
        if decision["kept"] is not None:
            return out | {"status": "kept" if decision["kept"] else "missed"}
        return out | {"status": "ask" if over else "going"}
    if kind == "spend":
        spent = spending(f, week)
        if spent is None:
            return out
        within = spent[0] <= money(decision["target"])
        return out | {"done": money_str(spent[0]), "status": "missed" if not within else "kept" if over else "going"}
    done = count(f, COUNTED[kind], week)
    reached = done >= int(decision["target"])
    return out | {"done": str(done), "status": "kept" if reached else "missed" if over else "going"}


def build_week(f: Facts, decisions: dict[str, dict[str, Any]]) -> dict[str, Any]:
    week = review_week(f.today)
    following = week + timedelta(weeks=1)
    last, chosen = decisions.get(week.isoformat()), decisions.get(following.isoformat())
    return {
        "week": week.isoformat(),
        "week_end": (week + timedelta(days=6)).isoformat(),
        "next_week": following.isoformat(),
        **recap(f, week),
        "ahead": ahead(f, following),
        "last": judge(f, last) if last else None,
        "decision": judge(f, chosen) if chosen else None,
        "options": options(f, week),
        # the card asks on Sunday and keeps asking through Tuesday, then lets the week go
        "due": chosen is None and f.today.weekday() in (6, 0, 1),
        "today": f.today.isoformat(),
    }


def push_text(data: dict[str, Any]) -> str:
    """The Sunday message. It goes through a notification service, so it carries no amounts."""
    said = [f"{r['label']}: {r['value']}" for r in data["rows"] if r["value"] and r["key"] in ("workouts", "sleep", "tasks")]
    lines = [", ".join(said)] if said else []
    if data["wins"]:
        lines.append(f"Best part: {data['wins'][0]}")
    lines.append("One decision left: open Sunday reset and pick it.")
    return "\n".join(lines)
