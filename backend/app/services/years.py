"""The year on the character sheet: the oaths sworn for it, and a page for each year that has passed.

An oath is one of a few fixed sizes, so its reward cannot be won with an easy number. It can be sworn from December
until the end of January and is then carved in stone.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date, timedelta
from typing import Any

from ..db import Database
from ..util import iso, utcnow
from .adventure import runs
from .character import LEVEL_STEP, level_of
from .saga import GOAL_WORDS
from .xp import STATS, Event

MAX_OATHS = 3
SIZES = (("steady", 400), ("brave", 800), ("heroic", 1500))
OATHS: dict[str, tuple[str, tuple[int, int, int]]] = {
    "session": ("Iron", (120, 160, 200)),
    "pr": ("Growth", (20, 35, 50)),
    "night": ("Rest", (180, 240, 300)),
    "steps": ("The Road", (150, 220, 300)),
    "no_spend": ("The Closed Purse", (60, 100, 140)),
    "saved": ("The Vault", (12, 24, 40)),
    "task": ("Finished Things", (100, 200, 350)),
    "vow": ("My Word", (26, 38, 48)),
    "place": ("The Map", (3, 6, 10)),
    "bucket": ("Dreams", (2, 4, 8)),
}
OPENS_MONTH = 12
CLOSES_MONTH = 1
ONCE_A_DAY = {"session", "pr", "night", "steps", "no_spend", "saved"}  # these can only grow by one a day (a second workout is rare)
PACE_FROM = 21  # days of a year before its pace says anything
Oath = tuple[int, str, str]  # year, kind, size


def open_year(today: date) -> int | None:
    """The year oaths can be sworn for right now."""
    return today.year + 1 if today.month >= OPENS_MONTH else today.year if today.month <= CLOSES_MONTH else None


def _need(kind: str, size: str) -> int:
    return OATHS[kind][1][[s for s, _ in SIZES].index(size)]


def _kept_on(events: list[Event], oath: Oath) -> str | None:
    year, kind, size = oath
    days = sorted(e.day for e in events if e.kind == kind and e.day[:4] == str(year))
    need = _need(kind, size)
    return days[need - 1] if len(days) >= need else None


def oath_events(events: list[Event], oaths: list[Oath]) -> list[Event]:
    pays = dict(SIZES)
    return [
        Event(f"oath:{o[0]}:{o[1]}", "oath", "discipline", day, pays[o[2]], f"Oath kept: {_need(o[1], o[2])} {GOAL_WORDS[o[1]][1]} in {o[0]}")
        for o in oaths
        if (day := _kept_on(events, o))
    ]


class Oaths:
    def __init__(self, db: Database) -> None:
        self.db = db

    def all(self) -> list[Oath]:
        return [(int(r["year"]), r["kind"], r["size"]) for r in self.db.fetchall("SELECT year, kind, size FROM oaths ORDER BY year, created_at")]

    def _check(self, year: int, kind: str, today: date, kept: set[str]) -> None:
        if year != open_year(today):
            raise ValueError("oaths can be sworn from December 1 to January 31")
        if f"oath:{year}:{kind}" in kept:
            raise ValueError("this one is already kept")

    def swear(self, year: int, kind: str, size: str, today: date, kept: set[str]) -> None:
        self._check(year, kind, today, kept)
        if kind not in OATHS or size not in dict(SIZES):
            raise ValueError("no such oath")
        others = [o for o in self.all() if o[0] == year and o[1] != kind]
        if len(others) >= MAX_OATHS:
            raise ValueError(f"{MAX_OATHS} oaths are enough for one year")
        self.db.execute(
            "INSERT INTO oaths(year, kind, size, created_at) VALUES(?,?,?,?) ON CONFLICT(year, kind) DO UPDATE SET size = excluded.size",
            (year, kind, size, iso(utcnow())),
        )

    def drop(self, year: int, kind: str, today: date, kept: set[str]) -> None:
        self._check(year, kind, today, kept)
        self.db.execute("DELETE FROM oaths WHERE year = ? AND kind = ?", (year, kind))


def _days_in(year: int) -> int:
    return (date(year + 1, 1, 1) - date(year, 1, 1)).days


def _row(events: list[Event], oath: Oath, today: date, paid: dict[str, str]) -> dict[str, Any]:
    year, kind, size = oath
    need, day = _need(kind, size), paid.get(f"oath:{year}:{kind}")
    have = sum(1 for e in events if e.kind == kind and e.day[:4] == str(year))
    gone = (today - date(year, 1, 1)).days + 1
    left = _days_in(year) - gone
    if day:
        status = "kept"
    elif year < today.year:
        status = "broken"
    elif year > today.year:
        status = "ahead"
    elif gone < PACE_FROM:
        status = "going"
    elif kind in ONCE_A_DAY and need - have > left + 1:
        status = "out_of_reach"
    else:
        status = "on_pace" if have >= need * gone / _days_in(year) else "behind"
    return {
        "year": year,
        "kind": kind,
        "size": size,
        "name": OATHS[kind][0],
        "words": f"{need} {GOAL_WORDS[kind][1]}",
        "have": min(have, need),
        "need": need,
        "xp": dict(SIZES)[size],
        "status": status,
        "day": day,
        # what it takes from here, for the year that is going
        "a_week": round((need - have) / max(1.0, left / 7), 1) if status in ("on_pace", "behind") else None,
    }


def oath_board(events: list[Event], oaths: list[Oath], today: date) -> dict[str, Any]:
    paid = {e.key: e.day for e in events if e.kind == "oath"}
    rows = [_row(events, o, today, paid) for o in oaths]
    since = (today - timedelta(days=365)).isoformat()
    lately = Counter(e.kind for e in events if since < e.day <= today.isoformat())
    return {
        "open_year": open_year(today),
        "max": MAX_OATHS,
        "now": [r for r in rows if r["year"] >= today.year],
        "past": [r for r in rows if r["year"] < today.year][::-1],
        "choices": [
            {
                "kind": kind,
                "name": name,
                "words": GOAL_WORDS[kind][lately[kind] != 1],
                "last_year": lately[kind],
                "sizes": [{"size": s, "need": n, "xp": x} for (s, x), n in zip(SIZES, needs, strict=True)],
            }
            for kind, (name, needs) in OATHS.items()
        ],
    }


# ---- the yearbook
TITLES = {
    "strength": "The Year of Iron",
    "recovery": "The Year of Deep Sleep",
    "stamina": "The Year of the Long Walk",
    "gold": "The Year of the Full Vault",
    "discipline": "The Year of Finished Things",
    "adventure": "The Year of Far Away",
}
COUNTED = ("session", "pr", "night", "steps", "no_spend", "saved", "task", "place", "bucket", "boss", "chapter")
ROW_WORDS = GOAL_WORDS | {"chapter": ("chapter finished", "chapters finished")}
STREAKS = {"steps": "days of 8,000 steps in a row", "night": "nights of 7 hours in a row", "task": "days in a row with a task done"}


def yearbook(events: list[Event], today: date) -> list[dict[str, Any]]:
    """A page a year, newest first. A count is held against the year before only when that year was watched from its
    first month, and for the year still going only up to the same day, so a new source is not mistaken for progress."""
    by_year: dict[int, list[Event]] = defaultdict(list)
    first: dict[str, str] = {}
    for e in sorted(events, key=lambda e: (e.day, e.key)):
        by_year[int(e.day[:4])].append(e)
        first.setdefault(e.kind, e.day)
    total, pages = 0, []
    for year in sorted(by_year):
        mine = by_year[year]
        months = [0] * 12
        days: Counter[str] = Counter()
        stats: Counter[str] = Counter()
        on: dict[str, set[date]] = defaultdict(set)
        for e in mine:
            months[int(e.day[5:7]) - 1] += e.xp
            days[e.day] += e.xp
            stats[e.stat] += e.xp
            on[e.kind].add(date.fromisoformat(e.day))
        going = year == today.year
        upto = today.isoformat()[5:] if going else "12-31"
        counts = Counter(e.kind for e in mine)
        before = Counter(e.kind for e in by_year.get(year - 1, []) if e.day[5:] <= upto)
        rows = []
        for kind in COUNTED:
            fair = first.get(kind, "9999") <= f"{year - 1}-01-31"
            if counts[kind] or (fair and before[kind]):
                rows.append({"kind": kind, "count": counts[kind], "words": ROW_WORDS[kind][counts[kind] != 1], "before": before[kind] if fair else None})
        xp = sum(months)
        start = level_of(total, LEVEL_STEP)["level"]
        total += xp
        best_day = max(days, key=lambda d: (days[d], d))
        streaks = [(runs(on[k], 1, date(year, 12, 31))[1], words) for k, words in STREAKS.items() if on[k]]
        length, words = max(streaks, default=(0, ""), key=lambda s: s[0])
        lead = max(STATS, key=lambda s: stats[s])
        pages.append(
            {
                "year": year,
                "going": going,
                "title": TITLES[lead],
                "stat": lead,
                "xp": xp,
                "level_from": start,
                "level_to": level_of(total, LEVEL_STEP)["level"],
                "months": months,
                "active_days": len(days),
                "best_day": {"day": best_day, "xp": days[best_day]},
                "streak": f"{length} {words}" if length > 1 else None,
                "rows": rows,
            }
        )
    return pages[::-1]
