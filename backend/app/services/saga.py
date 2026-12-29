"""What sits between a day's quest and the twenty year climb: a campaign in chapters, and four seasons a year.

A chapter counts only what happens after it began and has no deadline, so a sick week costs nothing. A season is a
quarter: its trophy is worked out from the ledger, so it needs no storage and pays no points of its own.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable
from datetime import date, timedelta
from typing import Any

from .xp import XP, Event

GOAL_WORDS = {  # for one, then for several
    "session": ("workout", "workouts"),
    "pr": ("day with a new best", "days with a new best"),
    "night": ("night of 7 hours", "nights of 7 hours"),
    "steps": ("day of 8,000 steps", "days of 8,000 steps"),
    "long_walk": ("day of 12,000 steps", "days of 12,000 steps"),
    "saved": ("day money moved to savings", "days money moved to savings"),
    "no_spend": ("day with nothing spent", "days with nothing spent"),
    "task": ("task finished", "tasks finished"),
    "place": ("place visited", "places visited"),
    "bucket": ("bucket list win", "bucket list wins"),
    "vow": ("weekly decision kept", "weekly decisions kept"),
    "quest_all": ("day with every quest done", "days with every quest done"),
    "bounty": ("bounty collected", "bounties collected"),
    "boss": ("monthly boss beaten", "monthly bosses beaten"),
}
BOOKS = ("The Village", "The Road North", "The Iron Peaks", "The Drowned City", "The War of Giants", "The Lightning Throne")
Chapter = tuple[str, str, str, str, tuple[tuple[str, int], ...]]
# title, how it opens, how it ends, the relic it leaves, what it takes. Four to a book.
CHAPTERS: tuple[Chapter, ...] = (
    (
        "It Lives",
        "A table, a storm, a very surprised village. First, learn to stand.",
        "The village stopped screaming around Thursday.",
        "The First Bolt",
        (("session", 5), ("night", 6), ("task", 4)),
    ),
    (
        "The Pitchfork Accord",
        "They will not stop chasing you until you can outwalk them.",
        "They ran out of breath. You offered water. It was a start.",
        "A Bent Pitchfork",
        (("steps", 8), ("session", 6), ("no_spend", 3)),
    ),
    (
        "The Blacksmith's Bet",
        "The smith says nobody lifts that anvil. The smith talks too much.",
        "The anvil moved. So did the smith's jaw.",
        "The Smith's Hammer",
        (("pr", 3), ("night", 10), ("task", 6)),
    ),
    (
        "What Lives in the Well",
        "Something under the village wakes once a month.",
        "The well is quiet. The water even tastes better.",
        "Well Stone",
        (("session", 12), ("steps", 12), ("boss", 1)),
    ),
    (
        "Leaving Home",
        "The road north is long and nobody packed snacks.",
        "The village waved until it was too small to see.",
        "A Packed Lunch, Still Warm",
        (("session", 15), ("saved", 2), ("night", 15)),
    ),
    (
        "The Bridge With Opinions",
        "It lets you cross only if you keep your word.",
        "The bridge apologized. Bridges rarely do.",
        "Bridge Token",
        (("long_walk", 6), ("task", 12), ("vow", 2)),
    ),
    (
        "The Inn of Early Mornings",
        "Beds are free. Rooms after nine in the morning are not.",
        "The innkeeper named a pancake after you.",
        "Room Key 7",
        (("pr", 8), ("no_spend", 10), ("night", 18)),
    ),
    (
        "Two Wolves",
        "One is hungry. The other is hungrier. Neither has a budget.",
        "They follow you now. They have good manners.",
        "Wolf Whistle",
        (("boss", 2), ("session", 25), ("bounty", 6)),
    ),
    (
        "The Foot of the Mountain",
        "From here everything is uphill, which is good for the calves.",
        "You looked back. The road looked short.",
        "Climbing Rope",
        (("place", 2), ("steps", 30), ("session", 25)),
    ),
    (
        "The Hermit Who Slept",
        "Three hundred years old, not a wrinkle. Asks about your bedtime.",
        "The hermit opened one eye and nodded.",
        "The Hermit's Pillow",
        (("night", 35), ("task", 25), ("quest_all", 8)),
    ),
    (
        "The Vein of Silver",
        "It can be mined. It can also be left there to grow.",
        "You left most of it. The mountain noticed.",
        "Raw Silver",
        (("pr", 12), ("saved", 4), ("long_walk", 12)),
    ),
    (
        "The King Under the Rock",
        "The King has been undefeated since rocks were invented.",
        "The King yielded the peak and asked for your program.",
        "Iron Crown Shard",
        (("boss", 2), ("vow", 5), ("session", 35)),
    ),
    (
        "The Tide Goes Out",
        "Once in a century the sea steps back and shows a city.",
        "You walked in with dry feet and a list.",
        "Glass Fish",
        (("session", 45), ("night", 45), ("no_spend", 20)),
    ),
    (
        "Streets of Coral",
        "Every street is a promise somebody forgot.",
        "You kept enough of them to light the lamps.",
        "Coral Lantern",
        (("steps", 60), ("bucket", 1), ("task", 35)),
    ),
    (
        "The Pearl Vault",
        "The lock opens for patience. It has seen every other trick.",
        "It clicked on an ordinary Tuesday.",
        "The Slow Pearl",
        (("pr", 18), ("quest_all", 20), ("saved", 6)),
    ),
    (
        "The Thing Below the City",
        "The reason the city drowned. It is awake, and it is rude.",
        "The sea came back gently and carried you out.",
        "Tooth of the Deep",
        (("boss", 3), ("bounty", 20), ("night", 55)),
    ),
    (
        "Drums on the Plain",
        "The giants are arguing. Every step is an earthquake.",
        "You walked between them. They stopped to look down.",
        "Giant's Button",
        (("session", 60), ("place", 3), ("steps", 70)),
    ),
    (
        "The Treaty Table",
        "The chairs are the size of houses. Everyone wants yours.",
        "They signed. You cleaned up after. Of course you did.",
        "The Treaty",
        (("night", 75), ("vow", 10), ("task", 50)),
    ),
    (
        "Bigger Than Yesterday",
        "The oldest giant challenges you to be larger. In every way.",
        "The giant measured you and quietly bought new boots.",
        "Giant's Tape Measure",
        (("pr", 25), ("long_walk", 30), ("no_spend", 35)),
    ),
    ("The Last Drum", "One giant did not sign.", "Silence, at last. Then, slowly, applause.", "Split Drumhead", (("boss", 4), ("session", 75), ("saved", 10))),
    (
        "The Stair of Storms",
        "One step a day. The top is in the weather.",
        "You stopped counting steps and started knowing them.",
        "A Jar of Thunder",
        (("night", 100), ("steps", 100), ("bounty", 35)),
    ),
    (
        "The Gatekeeper's Question",
        "What did you do with all that time?",
        "You showed the list. The gate opened without a sound.",
        "The Gate's Hinge",
        (("session", 100), ("task", 80), ("bucket", 2)),
    ),
    (
        "The Mirror Fight",
        "The last opponent knows every excuse you have.",
        "It ran out of excuses first.",
        "A Mirror With No Crack",
        (("pr", 35), ("vow", 16), ("quest_all", 45)),
    ),
    (
        "The Lightning Throne",
        "It made you. Now it would like a word.",
        "You did not sit. You fixed the wiring and went home for dinner.",
        "The Last Bolt",
        (("boss", 6), ("session", 120), ("night", 130)),
    ),
)
A_BOOK = 4


def _words(kind: str, need: int) -> str:
    return f"{need} {GOAL_WORDS[kind][need != 1]}"


def _finished_on(events: Iterable[Event], goals: tuple[tuple[str, int], ...], start: str) -> str | None:
    """The day the last goal was met, counting from `start`."""
    have: Counter[str] = Counter()
    for e in events:
        if e.day >= start:
            have[e.kind] += 1
            if all(have[k] >= n for k, n in goals):
                return e.day
    return None


def _after(day: str) -> str:
    return (date.fromisoformat(day) + timedelta(days=1)).isoformat()


def finish_days(events: list[Event], since: str, done: list[str]) -> list[str]:
    """The day each chapter ended. Those already in `done` stay as they are: a finished chapter is never taken back."""
    ordered = sorted(events, key=lambda e: (e.day, e.key))
    out = list(done)
    while len(out) < len(CHAPTERS):
        end = _finished_on(ordered, CHAPTERS[len(out)][4], _after(out[-1]) if out else since)
        if end is None:
            break
        out.append(end)
    return out


def chapter_events(done: list[str]) -> list[Event]:
    return [Event(f"chapter:{i}", "chapter", "discipline", day, XP["chapter"], f"Chapter {i}: {CHAPTERS[i - 1][0]}") for i, day in enumerate(done, 1)]


def campaign(events: list[Event], since: str, done: list[str]) -> dict[str, Any]:
    start = _after(done[-1]) if done else since
    have = Counter(e.kind for e in events if e.day >= start)
    now = None
    if len(done) < len(CHAPTERS):
        title, opening, _, relic, goals = CHAPTERS[len(done)]
        now = {
            "number": len(done) + 1,
            "title": title,
            "opening": opening,
            "relic": relic,
            "since": start,
            "goals": [{"kind": k, "words": _words(k, n), "have": min(have[k], n), "need": n, "done": have[k] >= n} for k, n in goals],
        }
    past = [
        {"number": i, "title": c[0], "opening": c[1], "ending": c[2], "relic": c[3], "day": day}
        for i, (c, day) in enumerate(zip(CHAPTERS, done, strict=False), 1)
    ]
    book = min(len(done) // A_BOOK, len(BOOKS) - 1)
    return {"total": len(CHAPTERS), "book": book + 1, "books": list(BOOKS), "a_book": A_BOOK, "now": now, "past": past, "xp": XP["chapter"]}


# ---- seasons
SEASONS = (("Winter", "The Long Dark"), ("Spring", "The Thaw"), ("Summer", "The Forge"), ("Fall", "The Harvest"))
CUPS = ((3000, "Bronze"), (6000, "Silver"), (9000, "Gold"), (12000, "Diamond"), (15000, "Mythic"))
GOLD_CUP = 3
PACE_FROM = 7  # days of a season before its pace says anything


def season_start(day: date) -> date:
    return date(day.year, (day.month - 1) // 3 * 3 + 1, 1)


def _next_start(start: date) -> date:
    return date(start.year + (start.month == 10), (start.month + 2) % 12 + 1, 1)


def _cup(xp: int) -> int:
    """0 for none, then 1 for Bronze and so on."""
    return sum(1 for at, _ in CUPS if xp >= at)


def _season(events: list[Event], start: date) -> dict[str, Any]:
    end = _next_start(start) - timedelta(days=1)
    mine = [e for e in events if start.isoformat() <= e.day <= end.isoformat()]
    counts = Counter(e.kind for e in mine)
    xp = sum(e.xp for e in mine)
    cup = _cup(xp)
    name, theme = SEASONS[(start.month - 1) // 3]
    best = [(k, counts[k]) for k in ("session", "night", "steps", "task") if counts[k]]
    return {
        "key": start.isoformat(),
        "season": name,
        "name": f"{name} {start.year}",
        "theme": theme,
        "start": start.isoformat(),
        "end": end.isoformat(),
        "xp": xp,
        "cup": cup,
        "cup_name": CUPS[cup - 1][1] if cup else None,
        "deeds": [f"{n} {GOAL_WORDS[k][n != 1]}" for k, n in best],
    }


def seasons(events: list[Event], today: date) -> dict[str, Any]:
    start = season_start(today)
    now = _season(events, start)
    end = date.fromisoformat(now["end"])
    gone, days = (today - start).days + 1, (end - start).days + 1
    pace = round(now["xp"] / gone * days) if gone >= PACE_FROM else None
    following = CUPS[now["cup"]] if now["cup"] < len(CUPS) else None
    past = []
    first = date.fromisoformat(min((e.day for e in events), default=today.isoformat()))
    at = season_start(first)
    while at < start:
        season = _season(events, at)
        if season["cup"]:
            past.append(season)
        at = _next_start(at)
    return {
        "now": now
        | {
            "days_left": (end - today).days,
            "next": following[1] if following else None,
            "next_xp": following[0] if following else None,
            "pace": CUPS[_cup(pace) - 1][1] if pace is not None and _cup(pace) else None,
            "cups": [{"name": name, "xp": need, "won": now["xp"] >= need} for need, name in CUPS],
        },
        "past": past[::-1],
        "gold": sum(1 for s in past if s["cup"] >= GOLD_CUP),
    }
