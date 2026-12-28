"""The climb: ten forms over ten to twenty years, and the nine trials that have to be finished for the last one.

Every trial is something real, and each has a ceiling: getting leaner than the goal, or bigger than a natural body gets,
earns nothing more. The form is the average of the trials, except the last one, which takes all nine.
"""

from __future__ import annotations

import math
from collections import Counter
from datetime import date, timedelta
from typing import Any

from .avatar import LEAN_GOAL, OUTFITS, RIDES, SIZE_GOAL
from .loot import HOMES
from .xp import STATS, Event

FORMS = (
    "Spare Parts",
    "The Spark",
    "The Awakened",
    "The Stitched Soldier",
    "The Iron Monster",
    "The Stormborn",
    "The Colossus",
    "The Demigod",
    "The Titan",
    "The Final Form",
)
LEVEL_GOAL = 150
STAT_GOAL = 40
BOSS_GOAL = 100
NIGHT_GOAL = 3650
WORLD_MILES = 24901  # once around the equator
PACE_DAYS = 28
FAR_YEARS = 60  # further out than this is not a date, it is a pace that has to change


def _around(left: float, per_day: float, today: date) -> int | None:
    """The year a count gets there at the pace of the last four weeks."""
    if left <= 0 or per_day <= 0 or left / per_day > FAR_YEARS * 365:
        return None
    return (today + timedelta(days=math.ceil(left / per_day))).year


def build_climb(
    events: list[Event],
    today: date,
    level: int,
    level_step: int,
    stats: dict[str, int],
    look: dict[str, Any],
    road: dict[str, Any] | None,
    health: list[dict[str, Any]],
    steps_a_mile: int,
) -> dict[str, Any]:
    since = (today - timedelta(days=PACE_DAYS - 1)).isoformat()
    counts = Counter(e.kind for e in events)
    lately = [e for e in events if e.day >= since]
    xp_left = level_step * LEVEL_GOAL * (LEVEL_GOAL - 1) // 2 - sum(e.xp for e in events)
    miles = float(road["miles"]) if road else 0.0
    walked = sum(d.get("steps") or 0 for d in health if d["day"] >= since) / steps_a_mile
    nights = sum(1 for e in lately if e.kind == "night")
    muscle = sum(r["score"] for r in look["body"]) / len(look["body"])
    build, outfit = look["build"], look["outfit"]
    reached = sum(min(stats.get(s, 1), STAT_GOAL) for s in STATS) / len(STATS)

    def trial(key: str, name: str, goal: str, have: str | None, part: float, missing: str | None = None, around: int | None = None) -> dict[str, Any]:
        pct = 0 if missing else max(0, min(100, math.floor(part * 100 + 1e-9)))
        return {"key": key, "name": name, "goal": goal, "have": have, "pct": pct, "done": pct == 100, "missing": missing, "around": around}

    no_scale = "Weigh in on the smart scale to count this one"
    trials = [
        trial(
            "level",
            "The long grind",
            f"Level {LEVEL_GOAL}",
            f"Level {level}",
            level / LEVEL_GOAL,
            None,
            _around(xp_left, sum(e.xp for e in lately) / PACE_DAYS, today),
        ),
        trial("muscle", "Every muscle built", "All six muscle groups at 100", f"{math.floor(muscle)} on average", muscle / 100),
        trial(
            "size",
            "Titan's frame",
            f"A muscle index of {SIZE_GOAL}, about as much as a natural body holds",
            None if build["ffmi"] is None else f"{build['ffmi']} now",
            (build["size"] or 0) / 100,
            no_scale if build["ffmi"] is None else None,
        ),
        trial(
            "lean",
            "Carved from stone",
            f"{LEAN_GOAL}% body fat, averaged over four weeks. Lower earns nothing more",
            None if build["fat_pct"] is None else f"{build['fat_pct']}% now",
            (build["lean"] or 0) / 100,
            no_scale if build["fat_pct"] is None else None,
        ),
        trial(
            "fortune",
            "The ten million vault",
            "$10 million net worth",
            None if outfit is None else f"Step {outfit['tier']} of {len(OUTFITS) - 1}",
            0 if outfit is None else (outfit["tier"] + outfit["part"]) / (len(OUTFITS) - 1),
            "Waiting for the bank data" if outfit is None else None,
        ),
        trial("stats", "Master of all six", f"Every stat at level {STAT_GOAL}", f"Level {math.floor(reached)} on average", reached / STAT_GOAL),
        trial("bosses", "Bane of a hundred", f"{BOSS_GOAL} monthly bosses beaten", f"{counts['boss']} beaten", counts["boss"] / BOSS_GOAL),
        trial(
            "nights",
            "Ten years of sleep",
            f"{NIGHT_GOAL:,} nights of 7 hours",
            f"{counts['night']:,} nights",
            counts["night"] / NIGHT_GOAL,
            None,
            _around(NIGHT_GOAL - counts["night"], nights / PACE_DAYS, today),
        ),
        trial(
            "world",
            "Around the world",
            f"{WORLD_MILES:,} miles on foot",
            f"{math.floor(miles):,} miles",
            miles / WORLD_MILES,
            None,
            _around(WORLD_MILES - miles, walked / PACE_DAYS, today),
        ),
    ]
    total = sum(t["pct"] for t in trials) / len(trials)
    form = len(FORMS) if all(t["done"] for t in trials) else min(len(FORMS) - 1, int(total // 10) + 1)
    worn, ride = (outfit or {}).get("tier", -1), (look["ride"] or {}).get("tier", -1)
    return {
        "pct": round(total, 1),
        "form": form,
        "forms": list(FORMS),
        "trials": trials,
        "homes": [{"name": name, "need": at, "owned": level >= at} for at, name in HOMES],
        "outfits": [{"name": name, "need": None if at is None else str(at), "owned": worn >= i} for i, (at, name) in enumerate(OUTFITS)],
        "rides": [{"name": name, "need": None if at is None else str(at), "owned": ride >= i} for i, (at, name) in enumerate(RIDES)],
    }
