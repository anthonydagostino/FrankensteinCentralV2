"""Experience points: what counts, how much, and the ledger that keeps them.

Every source is read through its cache and turned into events with a stable key. The ledger (table xp_log) keeps them,
because most sources forget: the ring's cache holds two weeks and the Firefly window moves every January. A source is
the authority on the part it can still see, so a workout deleted in Lock-In takes its points back, while a night the
ring no longer lists keeps them.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

from ..db import Database
from ..util import local_tz, parse_iso
from .finance import spend_sign
from .paycheck import day_of, matches

STATS = ("strength", "recovery", "stamina", "gold", "discipline", "adventure")

GOOD_NIGHT_MIN = 420
GREAT_SLEEP_SCORE = 85
STEP_GOAL = 8000
LONG_WALK = 12000
SETTLE_DAYS = 3  # card charges post late, so a day is only called spend free once this many days have passed
QUIET_RUN = 7  # a longer run of days without a charge is a bank feed that stopped, not a frugal week

XP = {
    "session": 50,
    "pr": 40,
    "night": 30,
    "sleep_score": 20,
    "steps": 20,
    "long_walk": 15,
    "saved": 40,
    "no_spend": 15,
    "task": 15,
    "vow": 75,
    "bucket": 150,
    "place": 100,
    "boss": 500,
    "quest": 10,
    "quest_all": 20,
    "bounty": 60,
    "chapter": 300,
}
HIGH_PRIORITY_BONUS = 10


@dataclass(frozen=True)
class Event:
    key: str
    kind: str
    stat: str
    day: str
    xp: int
    label: str


def _event(kind: str, ident: Any, stat: str, day: str, label: str, bonus: int = 0) -> Event:
    return Event(f"{kind}:{ident}", kind, stat, day, XP[kind] + bonus, label)


def local_day(stamp: str | None) -> str | None:
    """The local date of a stored timestamp (a plain date passes through)."""
    if not stamp:
        return None
    if len(stamp) == 10:
        return stamp
    at = parse_iso(stamp)
    return at.astimezone(local_tz()).date().isoformat() if at else None


# ---- one reader per source
def lockin_events(export: dict[str, Any], fitness: dict[str, Any] | None) -> list[Event]:
    """A finished session, and once a day for beating an old best (a lift's first session is a baseline, not a record)."""
    out = [
        _event("session", s["id"], "strength", str(s["date"])[:10], "Workout done")
        for s in export.get("sessions") or []
        if s.get("id") and s.get("date") and s.get("completedAt") is not None and not s.get("deleted")
    ]
    records: dict[str, list[str]] = {}
    for ex in ((fitness or {}).get("strength") or {}).get("exercises") or []:
        for point in [p for p in ex["points"] if p["pr"]][1:]:
            records.setdefault(point["date"], []).append(ex["name"])
    for day, names in records.items():
        more = f" and {len(names) - 1} more" if len(names) > 1 else ""
        out.append(_event("pr", day, "strength", day, f"New best: {names[0]}{more}"))
    return out


def health_events(days: Iterable[dict[str, Any]]) -> list[Event]:
    out = []
    for d in days:
        day, slept, score, steps = d["day"], d.get("sleep_min") or 0, d.get("sleep_score") or 0, d.get("steps") or 0
        if slept >= GOOD_NIGHT_MIN:
            out.append(_event("night", day, "recovery", day, "Slept 7 hours or more"))
        if score >= GREAT_SLEEP_SCORE:
            out.append(_event("sleep_score", day, "recovery", day, f"Sleep score {score}"))
        if steps >= STEP_GOAL:
            out.append(_event("steps", day, "stamina", day, f"Walked {steps:,} steps"))
        if steps >= LONG_WALK:
            out.append(_event("long_walk", day, "stamina", day, "A long walking day"))
    return out


def money_events(rows: list[dict[str, Any]], lines: list[Any], savings: dict[str, Any] | None, cards: set[str], today: date) -> list[Event]:
    """Days money moved to savings, and days nothing was spent apart from the plan's bills. Never an amount in a label."""
    dated = [(d, t) for t in rows if (d := day_of(t)) is not None]
    if not dated:
        return []
    out = []
    bills = [line for line in lines if line.group == "fixed"]
    spent_on: set[date] = set()
    saved_on: set[date] = set()
    name = str((savings or {}).get("name") or "").lower()
    for d, t in dated:
        to_savings = savings is not None and (
            (t.get("type") == "transfer" and str(t.get("destination_id")) == str(savings["id"]))
            or (t.get("type") == "withdrawal" and bool(name) and name in str(t.get("destination_name") or "").lower())
        )
        if to_savings:
            saved_on.add(d)
        elif spend_sign(t, cards) > 0 and not any(matches(b, t) for b in bills):
            spent_on.add(d)
    out += [_event("saved", d.isoformat(), "gold", d.isoformat(), "Moved money to savings") for d in sorted(saved_on)]
    newest = min(max(d for d, _ in dated), today - timedelta(days=SETTLE_DAYS))
    quiet: list[date] = []
    day = min(d for d, _ in dated)
    while day <= newest + timedelta(days=1):
        if day <= newest and day not in spent_on:
            quiet.append(day)
        else:
            if len(quiet) <= QUIET_RUN:
                out += [_event("no_spend", q.isoformat(), "gold", q.isoformat(), "A day with nothing spent") for q in quiet]
            quiet = []
        day += timedelta(days=1)
    return out


def task_events(tasks: list[dict[str, Any]]) -> list[Event]:
    return [
        _event("task", t["id"], "discipline", day, f"Finished: {t['title']}", HIGH_PRIORITY_BONUS if t.get("priority") == "high" else 0)
        for t in tasks
        if t["status"] == "done" and (day := local_day(t.get("done_at")))
    ]


def bucket_events(items: list[dict[str, Any]]) -> list[Event]:
    return [_event("bucket", i["id"], "adventure", day, f"Bucket list: {i['title']}") for i in items if i["done"] and (day := local_day(i.get("done_at")))]


def place_events(visits: list[dict[str, Any]], today: date) -> list[Event]:
    out = []
    for v in visits:
        day = v.get("started") or local_day(v.get("created_at"))
        if day and day <= today.isoformat():
            out.append(_event("place", v["id"], "adventure", day, f"Visited {v['place']}"))
    return out


# ---- the ledger
def always(_: Event) -> bool:
    return True


def never(_: Event) -> bool:
    return False


class Ledger:
    def __init__(self, db: Database) -> None:
        self.db = db

    def rows(self, source: str | None = None) -> list[Event]:
        return [
            Event(r["key"], r["kind"], r["stat"], r["day"], int(r["xp"]), r["label"])
            for r in self.db.fetchall("SELECT * FROM xp_log WHERE ? IS NULL OR source = ? ORDER BY day, key", (source, source))
        ]

    def settle(self, source: str, fresh: list[Event], covers: Callable[[Event], bool]) -> None:
        """Bring one source up to date. A stored row the source still covers but no longer reports is taken back."""
        stored = {e.key: e for e in self.rows(source)}
        now = {e.key: e for e in fresh}
        gone = [(k,) for k, e in stored.items() if k not in now and covers(e)]
        new = [(e.key, source, e.kind, e.stat, e.day, e.xp, e.label) for k, e in now.items() if stored.get(k) != e]
        if gone:
            self.db.executemany("DELETE FROM xp_log WHERE key = ?", gone)
        if new:
            self.db.executemany("INSERT OR REPLACE INTO xp_log(key, source, kind, stat, day, xp, label) VALUES(?,?,?,?,?,?,?)", new)


class HealthDays:
    """One row a day from the ring, kept for good: its own cache only reaches back two weeks."""

    FIELDS = (("sleep_min", "total_sleep_min"), ("sleep_score", "sleep_score"), ("readiness", "readiness_score"), ("steps", "steps"))

    def __init__(self, db: Database) -> None:
        self.db = db

    @classmethod
    def from_series(cls, series: list[dict[str, Any]]) -> list[dict[str, Any]]:
        days = [{"day": s["day"], **{ours: s.get(theirs) for ours, theirs in cls.FIELDS}} for s in series if s.get("day")]
        return [d for d in days if any(d[ours] is not None for ours, _ in cls.FIELDS)]

    def record(self, days: list[dict[str, Any]]) -> None:
        """A missing reading never wipes one that was seen before."""
        stored = {d["day"]: d for d in self.all()}
        merged = []
        for d in days:
            old = stored.get(d["day"], {})
            row = {"day": d["day"], **{ours: d[ours] if d[ours] is not None else old.get(ours) for ours, _ in self.FIELDS}}
            if row != old:
                merged.append(row)
        if merged:
            self.db.executemany(
                "INSERT OR REPLACE INTO health_days(day, sleep_min, sleep_score, readiness, steps) VALUES(?,?,?,?,?)",
                [(r["day"], r["sleep_min"], r["sleep_score"], r["readiness"], r["steps"]) for r in merged],
            )

    def all(self) -> list[dict[str, Any]]:
        return [dict(r) for r in self.db.fetchall("SELECT * FROM health_days ORDER BY day")]
