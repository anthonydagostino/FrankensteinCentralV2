"""The character sheet: levels, class, badges and the month's boss, all worked out from the XP events (services/xp.py).

The boss loses health to what Anthony does (a workout hits hardest). Anthony's own health is the month's spend money: what
the plan's envelopes leave after everything spent, bills and pots apart. Winning takes both: the boss down, and the
budget still standing when the month ends.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from ..util import money, money_str
from .paycheck import month_bounds
from .xp import STATS, Event

LEVEL_STEP = 100  # going from level n to n + 1 takes n times this
STAT_STEP = 50
CLASS_DAYS = 30
WEEKS = 12

CLASSES = {
    "strength": ("Barbarian", "Lifts first, asks questions later"),
    "recovery": ("Monk", "Wins fights by sleeping well"),
    "stamina": ("Ranger", "Always on foot"),
    "gold": ("Merchant", "Every coin has a job"),
    "discipline": ("Paladin", "Does what the list says"),
    "adventure": ("Explorer", "The map is never finished"),
}
RANKS = (
    (150, "Eternal"),
    (135, "Transcendent"),
    (120, "Cosmic"),
    (105, "Celestial"),
    (90, "Immortal"),
    (75, "Titanic"),
    (60, "Mythic"),
    (50, "Legendary"),
    (42, "Champion"),
    (35, "Heroic"),
    (28, "Elite"),
    (20, "Veteran"),
    (10, "Seasoned"),
    (5, "Rising"),
    (1, "Novice"),
)
BADGES: tuple[tuple[str, str, str, tuple[int, ...]], ...] = (
    ("session", "Iron", "workouts", (10, 50, 100, 250, 500, 1000, 2000, 3500)),
    ("pr", "Record breaker", "days with a new best", (5, 25, 50, 100, 200, 350, 600, 1000)),
    ("night", "Well rested", "nights of 7 hours", (10, 50, 150, 365, 750, 1500, 2500, 3650)),
    ("steps", "Pathfinder", "days of 8,000 steps", (10, 50, 150, 365, 750, 1500, 2500, 3650)),
    ("no_spend", "Vault keeper", "days with nothing spent", (10, 50, 100, 200, 400, 800, 1500, 2500)),
    ("task", "Closer", "tasks finished", (10, 50, 150, 365, 750, 1500, 3000, 5000)),
    ("place", "Cartographer", "places visited", (3, 10, 25, 50, 75, 100, 150, 250)),
    ("bucket", "Dream chaser", "bucket list wins", (1, 5, 10, 20, 35, 50, 75, 100)),
    ("vow", "Kept my word", "weekly decisions kept", (4, 12, 26, 52, 104, 208, 400, 700)),
    ("quest_all", "Perfectionist", "days with every quest done", (3, 15, 50, 150, 365, 750, 1500, 2500)),
    ("bounty", "Bounty hunter", "bounties collected", (3, 15, 50, 100, 250, 500, 1000, 2000)),
    ("oath", "Oathkeeper", "yearly oaths kept", (2, 4, 7, 10, 15, 21, 30, 40)),
    ("chapter", "Storyteller", "chapters finished", (2, 4, 8, 12, 16, 20, 22, 24)),
    ("boss", "Boss slayer", "bosses beaten", (1, 3, 6, 12, 24, 48, 75, 100)),
)
TIERS = ("Bronze", "Silver", "Gold", "Diamond", "Master", "Grandmaster", "Mythic", "Immortal")

BOSS_HP = 300
BOSS_GROWTH = 15  # it comes back tougher for every time it was beaten, up to five times
BOSS_RANKS = 5
HITS = {"session": 10, "pr": 5, "night": 3, "steps": 2, "task": 2}
WEAK_TIMES = 2
WEAKNESS = ("task", "steps", "night", "task", "night", "steps", "night", "pr", "task", "night", "steps", "task")  # by month
HIT_WORDS = {  # for several, then for one
    "session": ("workouts", "workout"),
    "pr": ("days with a new best", "day with a new best"),
    "night": ("nights of 7 hours", "night of 7 hours"),
    "steps": ("days of 8,000 steps", "day of 8,000 steps"),
    "task": ("tasks finished", "task finished"),
}
BOSSES = (
    ("The Resolution Reaper", "Feeds on gym memberships nobody uses by the 20th."),
    ("Lord Frostbite", "Says it is too cold to go. Every single day."),
    ("The Mud Golem", "Slow, heavy, and somehow always on your shoes."),
    ("The Tax Wraith", "Appears when you forget a form."),
    ("The Pollen Hydra", "Two sneezes grow back for every one you stop."),
    ("The Rooftop Siren", "Her song costs $19 a drink."),
    ("The Heat Dragon", "Lives in the subway. Breathes on you personally."),
    ("The Humidity Kraken", "Makes the couch look like a plan."),
    ("The Calendar Lich", "Raises dead meetings."),
    ("Hollow Jack", "Pays in candy, collects in sleep."),
    ("The Gravy Titan", "One more plate, it whispers."),
    ("The Gift Goblin King", "Hoards receipts. Hates budgets."),
)


def level_of(xp: int, step: int) -> dict[str, int]:
    """The level for a total, with how far into it that total is."""
    level, floor = 1, 0
    while xp >= floor + level * step:
        floor += level * step
        level += 1
    return {"level": level, "xp": xp, "into": xp - floor, "needs": level * step}


def level_ups(events: list[Event]) -> list[dict[str, Any]]:
    total, level = 0, 1
    ups = []
    for e in sorted(events, key=lambda e: (e.day, e.key)):
        total += e.xp
        now = level_of(total, LEVEL_STEP)["level"]
        if now > level:
            level = now
            ups.append({"level": now, "day": e.day})
    return ups


def _badges(counts: Counter[str]) -> list[dict[str, Any]]:
    out = []
    for kind, name, words, steps in BADGES:
        n = counts[kind]
        reached = sum(1 for s in steps if n >= s)
        out.append(
            {
                "key": kind,
                "name": name,
                "words": words,
                "count": n,
                "tier": TIERS[reached - 1] if reached else None,
                "next": steps[reached] if reached < len(steps) else None,
                "next_tier": TIERS[reached] if reached < len(steps) else None,
            }
        )
    return out


def fight(events: list[Event], month: date, budget: dict[str, Any] | None, today: date, wins: int = 0) -> dict[str, Any]:
    """The boss of `month` as it stands. `budget` is the month's {planned, spent, unplanned}, or None when the plan has
    nothing for that month: then only the boss can fall. `wins` is how often this boss was beaten in earlier years."""
    full = BOSS_HP + BOSS_GROWTH * min(wins, BOSS_RANKS)
    start, end = month_bounds(month)
    inside = [e for e in events if start.isoformat() <= e.day <= end.isoformat()]
    counts = Counter(e.kind for e in inside)
    weak = WEAKNESS[start.month - 1]
    each = {k: n * WEAK_TIMES if k == weak else n for k, n in HITS.items()}
    hits = [
        {"kind": k, "words": HIT_WORDS[k][counts[k] == 1], "one": HIT_WORDS[k][1], "count": counts[k], "each": n, "damage": counts[k] * n, "weak": k == weak}
        for k, n in each.items()
    ]
    left = max(0, full - sum(counts[k] * n for k, n in each.items()))
    # its health at the end of every day so far, and the blow that ended it
    trail, health, last_blow = [], full, None
    for i in range((min(today, end) - start).days + 1):
        day = (start + timedelta(days=i)).isoformat()
        landed = [e for e in inside if e.day == day and e.kind in each]
        after = max(0, health - sum(each[e.kind] for e in landed))
        if after == 0 and health > 0:
            last_blow = {"day": day, "label": max(landed, key=lambda e: each[e.kind]).label}
        health = after
        trail.append(health)
    shield = None
    alive = True
    if budget is not None and money(budget["planned"]) > 0:
        planned = money(budget["planned"])
        remaining = planned - money(budget["spent"]) - money(budget["unplanned"])
        alive = remaining >= 0
        pct = int(max(Decimal(0), min(Decimal(100), remaining / planned * 100)))
        shield = {"planned": money_str(planned), "left": money_str(remaining), "pct": pct}
    over = today > end
    if over:
        status = "won" if left == 0 and alive else "lost"
    elif not alive:
        status = "knocked_out"
    else:
        status = "boss_down" if left == 0 else "fighting"
    name, line = BOSSES[start.month - 1]
    return {
        "month": start.strftime("%Y-%m"),
        "month_name": start.strftime("%B"),
        "name": name,
        "line": line,
        "hp": left,
        "hp_max": full,
        "rank": min(wins, BOSS_RANKS) + 1,
        "weak_to": HIT_WORDS[weak][0],
        "hits": hits,
        "trail": trail,
        "last_blow": last_blow,
        "shield": shield,
        "status": status,
        "days_left": max(0, (end - today).days),
    }


def beaten(past: dict[str, dict[str, Any]], month: date) -> int:
    """How often this month's boss was beaten in earlier years."""
    return sum(1 for k, v in past.items() if k[5:] == f"{month.month:02}" and k[:4] < f"{month.year}" and v["status"] == "won")


def bestiary(today: date, now: dict[str, Any], past: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    """All twelve bosses, with how the latest meeting with each one went."""
    latest = {k[5:]: past[k]["status"] for k in sorted(past)} | {today.strftime("%m"): now["status"]}
    wins = Counter(k[5:] for k, v in past.items() if v["status"] == "won")
    return [
        {
            "month": f"{i:02}",
            "month_name": date(2000, i, 1).strftime("%B"),
            "name": name,
            "line": line,
            "weak_to": HIT_WORDS[WEAKNESS[i - 1]][0],
            "status": latest.get(f"{i:02}"),
            "wins": wins[f"{i:02}"],
        }
        for i, (name, line) in enumerate(BOSSES, 1)
    ]


def calendar(events: list[Event], today: date, weeks: int = 26) -> list[dict[str, Any]]:
    """XP a day for half a year, from a Monday to today."""
    totals: Counter[str] = Counter()
    for e in events:
        totals[e.day] += e.xp
    start = today - timedelta(days=today.weekday(), weeks=weeks - 1)
    return [{"day": (d := (start + timedelta(days=i)).isoformat()), "xp": totals[d]} for i in range((today - start).days + 1)]


def build_character(events: list[Event], today: date, boss: dict[str, Any], past: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """The whole sheet. `past` are the finished fights, by month."""
    by_stat: dict[str, int] = defaultdict(int)
    lately: dict[str, int] = defaultdict(int)
    week: dict[str, int] = defaultdict(int)
    monday = today - timedelta(days=today.weekday())
    first = monday - timedelta(weeks=WEEKS - 1)
    weekly = {(first + timedelta(weeks=i)).isoformat(): 0 for i in range(WEEKS)}
    recent_from = (today - timedelta(days=CLASS_DAYS - 1)).isoformat()
    for e in events:
        by_stat[e.stat] += e.xp
        if e.day >= recent_from:
            lately[e.stat] += e.xp
        if e.day >= monday.isoformat():
            week[e.stat] += e.xp
        if e.day >= first.isoformat():
            d = date.fromisoformat(e.day)
            start = (d - timedelta(days=d.weekday())).isoformat()
            if start in weekly:
                weekly[start] += e.xp
    level = level_of(sum(e.xp for e in events), LEVEL_STEP)
    lead = max(STATS, key=lambda s: (lately[s] or 0, by_stat[s]))
    name, motto = CLASSES[lead]
    if not events:
        name, motto = "Wanderer", "No story yet"
    return {
        "level": level,
        "rank": next(word for at, word in RANKS if level["level"] >= at),
        "class": {"name": name, "motto": motto, "stat": lead if events else None},
        "last_level_up": ups[-1] if (ups := level_ups(events)) else None,
        "stats": [{"key": s, **level_of(by_stat[s], STAT_STEP), "week": week[s]} for s in STATS],
        "week_xp": sum(week.values()),
        "weeks": [{"week_start": k, "xp": v} for k, v in weekly.items()],
        "badges": _badges(Counter(e.kind for e in events)),
        "recent": [
            {"day": e.day, "kind": e.kind, "stat": e.stat, "xp": e.xp, "label": e.label}
            for e in sorted(events, key=lambda e: (e.day, e.xp, e.key), reverse=True)[:8]
        ],
        "boss": boss,
        "past": [past[k] for k in sorted(past, reverse=True)][:12],
        "today": today.isoformat(),
    }
