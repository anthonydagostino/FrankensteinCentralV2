"""What happens around the character: the day's quests, the week's bounties, buffs and curses, streaks, the duel with
last week, records, the long road and the chronicle. All of it is worked out from the XP events and the ring's days.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Iterable
from datetime import date, timedelta
from typing import Any

from .xp import GOOD_NIGHT_MIN, STATS, XP, Event

QUEST_KINDS = ("quest", "quest_all", "bounty")  # what this file pays out
EARNED = (*QUEST_KINDS, "chapter", "oath")  # left out of what quests and bounties count
LATE_DAYS = 8  # a quest is recounted for this long, since a workout or a walk can sync late
LATE_WEEKS = 3
REST_AFTER = 3  # this many training days in a row and the next day's quest is to rest
LOW_READINESS = 65
STEPS_PER_MILE = 2100

# id: (kind counted, how many, words)
DAILY = {
    "workout": ("session", 1, "Finish a workout"),
    "record": ("pr", 1, "Beat an old best"),
    "rest": ("session", 0, "Rest day: let the muscle grow"),
    "steps": ("steps", 1, "Walk 8,000 steps"),
    "long_walk": ("long_walk", 1, "Walk 12,000 steps"),
    "task": ("task", 1, "Finish a task"),
    "two_tasks": ("task", 2, "Finish 2 tasks"),
}
BOUNTIES = {
    "sessions": ("session", 4, "Finish 4 workouts"),
    "records": ("pr", 2, "Beat an old best on 2 days"),
    "nights": ("night", 5, "Sleep 7 hours on 5 nights"),
    "walks": ("steps", 5, "Walk 8,000 steps on 5 days"),
    "long_walks": ("long_walk", 2, "Walk 12,000 steps on 2 days"),
    "tasks": ("task", 5, "Finish 5 tasks"),
    "quiet": ("no_spend", 2, "Spend nothing on 2 days (counted 3 days later)"),
}
BOUNTY_ROTA = (("sessions", "nights", "tasks"), ("records", "walks", "quiet"), ("sessions", "long_walks", "nights"), ("walks", "tasks", "quiet"))


def monday(d: date) -> date:
    return d - timedelta(days=d.weekday())


def by_day(events: Iterable[Event]) -> dict[str, Counter[str]]:
    out: dict[str, Counter[str]] = defaultdict(Counter)
    for e in events:
        out[e.day][e.kind] += 1
    return out


# ---- quests
def pick_quests(day: date, days: dict[str, Counter[str]], readiness: int | None) -> list[str]:
    """Three for the day: one for the body, one on foot, one off the list. A tired body or three training days in a
    row turns the first into rest, so the game never talks anyone into overtraining."""
    n = day.toordinal()
    trained = all(days.get((day - timedelta(days=i)).isoformat(), Counter())["session"] for i in range(1, REST_AFTER + 1))
    resting = trained or (readiness is not None and readiness < LOW_READINESS)
    return [
        "rest" if resting else "record" if n % 4 == 0 else "workout",
        "long_walk" if n % 3 == 0 and not resting else "steps",
        "two_tasks" if n % 2 == 0 else "task",
    ]


def quest_rows(day: date, ids: list[str], days: dict[str, Counter[str]], today: date) -> list[dict[str, Any]]:
    have = days.get(day.isoformat(), Counter())
    out = []
    for i in ids:
        if i not in DAILY:
            continue
        kind, need, words = DAILY[i]
        done = have[kind]
        kept = done == 0 and day < today if i == "rest" else done >= need
        out.append({"key": i, "words": words, "have": min(done, need), "need": need, "done": kept, "failed": i == "rest" and done > 0, "xp": XP["quest"]})
    return out


def quest_events(picks: dict[str, list[str]], days: dict[str, Counter[str]], today: date) -> list[Event]:
    out = []
    for day, ids in picks.items():
        rows = quest_rows(date.fromisoformat(day), ids, days, today)
        out += [Event(f"quest:{day}:{r['key']}", "quest", "discipline", day, XP["quest"], f"Quest: {r['words']}") for r in rows if r["done"]]
        if rows and all(r["done"] for r in rows):
            out.append(Event(f"quest_all:{day}", "quest_all", "discipline", day, XP["quest_all"], "Every quest in a day"))
    return out


def bounty_rows(week: date, days: dict[str, Counter[str]]) -> list[dict[str, Any]]:
    have: Counter[str] = Counter()
    for i in range(7):
        have.update(days.get((week + timedelta(days=i)).isoformat(), Counter()))
    out = []
    for key in BOUNTY_ROTA[(week.toordinal() // 7) % len(BOUNTY_ROTA)]:
        kind, need, words = BOUNTIES[key]
        out.append({"key": key, "words": words, "have": min(have[kind], need), "need": need, "done": have[kind] >= need, "xp": XP["bounty"]})
    return out


def bounty_events(weeks: Iterable[date], days: dict[str, Counter[str]], today: date) -> list[Event]:
    """Paid on the day the last one was earned, so a week that is still going pays at once."""
    out = []
    for week in weeks:
        for row in bounty_rows(week, days):
            if not row["done"]:
                continue
            key = str(row["key"])
            kind, need, words = BOUNTIES[key]
            total, paid = 0, week
            for i in range(7):
                paid = week + timedelta(days=i)
                total += days.get(paid.isoformat(), Counter())[kind]
                if total >= need:
                    break
            out.append(Event(f"bounty:{week}:{key}", "bounty", "discipline", min(paid, today).isoformat(), XP["bounty"], f"Bounty: {words}"))
    return out


# ---- streaks
def runs(marks: set[date], step: int, last: date) -> tuple[int, int]:
    """(the run still alive, the longest run) of marks `step` days apart. Today not being done yet breaks nothing."""
    best = now = 0
    previous = None
    for d in sorted(marks):
        now = now + 1 if previous is not None and (d - previous).days == step else 1
        best, previous = max(best, now), d
    alive = previous is not None and (last - previous).days <= step
    return (now if alive else 0), best


def streaks(events: list[Event], today: date, target_sessions: int | None) -> list[dict[str, Any]]:
    on: dict[str, set[date]] = defaultdict(set)
    weeks: Counter[date] = Counter()
    for e in events:
        d = date.fromisoformat(e.day)
        on[e.kind].add(d)
        if e.kind == "session":
            weeks[monday(d)] += 1
    goal = max(1, min(4, target_sessions or 3))
    out = []
    for key, words, marks, step, last in (
        ("training", f"weeks with {goal} workouts", {w for w, n in weeks.items() if n >= goal}, 7, monday(today)),
        ("steps", "days of 8,000 steps", on["steps"], 1, today),
        ("night", "nights of 7 hours", on["night"], 1, today),
        ("task", "days with a task done", on["task"], 1, today),
        ("quest", "days with all quests done", on["quest_all"], 1, today),
    ):
        now, best = runs(marks, step, last)
        out.append({"key": key, "words": words, "now": now, "best": best})
    return out


# ---- buffs and curses
def effects(
    events: list[Event], health: list[dict[str, Any]], today: date, overdue: int, shield: dict[str, Any] | None, tired: bool, trip: bool = False
) -> list[dict[str, Any]]:
    """What is helping and what is hurting right now, each with the way to keep it or to lift it."""
    days = by_day(events)

    def count(kind: str, back: int) -> int:
        return sum(days.get((today - timedelta(days=i)).isoformat(), Counter())[kind] for i in range(back))

    out: list[dict[str, Any]] = []

    def add(key: str, good: bool, name: str, why: str, tip: str) -> None:
        out.append({"key": key, "good": good, "name": name, "why": why, "tip": tip})

    last = next((d for d in reversed(health) if d["day"] >= (today - timedelta(days=1)).isoformat() and d.get("sleep_min")), None)
    if last and last["sleep_min"] >= GOOD_NIGHT_MIN and (last.get("readiness") or 0) >= 80:
        add("rested", True, "Well rested", f"Readiness {last['readiness']} after a full night", "A good day to go heavy")
    if (n := count("pr", 7)) >= 2:
        add("sharp", True, "Sharpened", f"New bests on {n} days this week", "Keep the weights moving up")
    if (n := count("session", 7)) >= 4:
        add("fire", True, "On fire", f"{n} workouts in 7 days", "Eat enough to grow from it")
    if (n := count("steps", 7)) >= 5:
        add("swift", True, "Swift feet", f"{n} days over 8,000 steps this week", "Two more days keep it going")
    if (n := count("task", 7)) >= 5:
        add("focus", True, "Clear mind", f"{n} tasks finished this week", "Pick tomorrow's one thing tonight")
    if shield and shield["pct"] >= 60:
        add("purse", True, "Full purse", "Most of the month's budget is still there", "The boss hates this")
    if tired:
        add("debt", False, "Sleep debt", "Under 6.5 hours a night this week", "Two full nights lift it")
    sessions = [e.day for e in events if e.kind == "session"]
    if sessions and not trip:
        away = (today - date.fromisoformat(max(sessions))).days
        if away >= 5:
            add("rust", False, "Rust", f"{away} days since the last workout", "Any workout lifts it")
    if overdue:
        add("hex", False, "The overdue hex", f"{overdue} {'task is' if overdue == 1 else 'tasks are'} past due", "Finish it or move the date")
    if shield and shield["pct"] < 15:
        add("bleed", False, "Bleeding gold", "The month's budget is almost gone", "A day with nothing spent slows it")
    return out


# ---- against last week
def duel(events: list[Event], today: date) -> dict[str, Any]:
    """This week against last week up to the same weekday, stat by stat. Only the points of the deeds themselves."""
    start = monday(today)
    now: Counter[str] = Counter()
    before: Counter[str] = Counter()
    for e in events:
        d = date.fromisoformat(e.day)
        if start <= d <= today:
            now[e.stat] += e.xp
        elif start - timedelta(days=7) <= d <= today - timedelta(days=7):
            before[e.stat] += e.xp
    rounds: list[dict[str, Any]] = [{"stat": s, "you": now[s], "shadow": before[s]} for s in STATS if now[s] or before[s]]
    return {"rounds": rounds, "you": sum(r["you"] > r["shadow"] for r in rounds), "shadow": sum(r["you"] < r["shadow"] for r in rounds)}


def records(events: list[Event], health: list[dict[str, Any]], lifts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    totals: Counter[str] = Counter()
    weeks: Counter[str] = Counter()
    for e in events:
        totals[e.day] += e.xp
        weeks[monday(date.fromisoformat(e.day)).isoformat()] += e.xp
    if totals:
        day, n = max(totals.items(), key=lambda kv: (kv[1], kv[0]))
        out.append({"name": "Biggest day", "value": f"{n:,} XP", "day": day})
        week, n = max(weeks.items(), key=lambda kv: (kv[1], kv[0]))
        out.append({"name": "Biggest week", "value": f"{n:,} XP", "day": week})
    if lifts:
        top = max(lifts, key=lambda w: w["best_lb"])
        out.append({"name": f"Strongest lift, estimated max: {top['lift']}", "value": f"{top['best_lb']} lb", "day": top["best_day"]})
    for field, name, unit in (("steps", "Most steps", "steps"), ("sleep_min", "Longest night", ""), ("sleep_score", "Best sleep score", "")):
        seen = [d for d in health if d.get(field)]
        if seen:
            top = max(seen, key=lambda d: d[field])
            n = top[field]
            out.append({"name": name, "value": f"{n // 60}h {n % 60}m" if field == "sleep_min" else f"{n:,} {unit}".strip(), "day": top["day"]})
    return out


# ---- the long road
ROAD = (
    (0, "The laboratory", "Where the lightning struck."),
    (10, "Village of Pitchforks", "They wave now. Mostly."),
    (25, "Crooked Mill", "It never burned down. That was the other movie."),
    (50, "The Whispering Marsh", "Mostly it whispers about your shoes."),
    (100, "Raven's Toll Bridge", "The raven takes exact change."),
    (175, "The Glass Desert", "Hydrate."),
    (275, "Moonlit Harbor", "The ferry leaves when it feels like it."),
    (400, "The Sleeping Giant", "Eight hours a night for a thousand years."),
    (600, "Iron Peaks", "Every rock here has been deadlifted."),
    (850, "The Northern Lights", "Free, and better than the city's."),
    (1200, "The Edge of the Map", "Somebody has to draw the rest."),
    (1800, "Castle on the Far Shore", "The long way home."),
    (2700, "The Bone Coast", "Souvenirs are free. Do not ask whose."),
    (3800, "The Thousand Steps", "It is more than a thousand. Everybody checks."),
    (5200, "The Clockwork City", "Everyone here is early."),
    (7000, "The Dragon's Spine", "It breathes. Walk softly."),
    (9200, "The Upside Down Lake", "Fish overhead. Bring a hat."),
    (12000, "Halfway Around", "The laboratory is now closer if you keep going."),
    (15000, "The Singing Dunes", "They know one song. It is about you."),
    (18500, "The Forest of Old Gods", "They ask for your autograph, quietly."),
    (22000, "The Last Lighthouse", "Somebody left the light on."),
    (24901, "The laboratory, again", "All the way around the world, on foot."),
)


def road(health: list[dict[str, Any]]) -> dict[str, Any] | None:
    steps = sum(d.get("steps") or 0 for d in health)
    if not steps:
        return None
    miles = steps / STEPS_PER_MILE
    here = max(i for i, (at, _, _) in enumerate(ROAD) if miles >= at)
    stops = [{"miles": at, "name": name, "line": line, "reached": i <= here} for i, (at, name, line) in enumerate(ROAD)]
    return {"steps": steps, "miles": round(miles, 1), "here": here, "since": min(d["day"] for d in health if d.get("steps")), "stops": stops}


# ---- the chronicle
FIRSTS = {
    "session": ("The first workout", "The table was cold. The bar was colder."),
    "pr": ("The first record broken", "Yesterday's best became today's warmup."),
    "night": ("The first full night", "Even monsters need seven hours."),
    "steps": ("The first long walk", "The villagers noticed."),
    "saved": ("The first coin in the vault", "It looked lonely. More were sent."),
    "bucket": ("The first dream crossed off", "One less someday."),
    "quest_all": ("The first perfect day", "Three quests, no excuses."),
    "bounty": ("The first bounty", "The posters came down."),
    "vow": ("The first promise kept", "Said it on Sunday. Did it by Sunday."),
}


LEVEL_LINES = (
    "The stitches held.",
    "The mirror took a step back.",
    "Doors feel smaller lately.",
    "Lightning asked for an autograph.",
    "The villagers put down one pitchfork.",
    "Even the shadow looks bigger.",
    "Someone wrote a song about it. It is short.",
)


def chronicle(
    events: list[Event], ups: list[dict[str, Any]], badges: tuple[tuple[str, str, str, tuple[int, ...]], ...], tiers: tuple[str, ...]
) -> list[dict[str, Any]]:
    """The story so far, newest first: firsts, levels, badges, places and bosses."""
    out: list[dict[str, Any]] = []

    def add(day: str, kind: str, title: str, line: str) -> None:
        out.append({"day": day, "kind": kind, "title": title, "line": line})

    marks = {(kind, at): (name, tier, words) for kind, name, words, steps in badges for at, tier in zip(steps, tiers, strict=True)}
    seen: Counter[str] = Counter()
    for e in sorted(events, key=lambda e: (e.day, e.key)):
        seen[e.kind] += 1
        if seen[e.kind] == 1 and e.kind in FIRSTS:
            add(e.day, "first", *FIRSTS[e.kind])
        if e.kind in ("place", "bucket"):
            add(e.day, e.kind, e.label, "Marked on the map." if e.kind == "place" else "A dream, done.")
        if e.kind == "boss":
            add(e.day, "boss", e.label, "The village slept well that night.")
        if e.kind == "chapter":
            add(e.day, "chapter", e.label, "Another page of the saga, written.")
        if e.kind == "oath":
            add(e.day, "oath", e.label, "Carved in stone, and true.")
        if mark := marks.get((e.kind, seen[e.kind])):
            name, tier, words = mark
            add(e.day, "badge", f"{name}, {tier}", f"{seen[e.kind]} {words}.")
    for up in ups:
        if up["level"] <= 5 or up["level"] % 5 == 0:
            add(up["day"], "level", f"Level {up['level']}", LEVEL_LINES[up["level"] % len(LEVEL_LINES)])
    return sorted(out, key=lambda x: x["day"], reverse=True)[:80]
