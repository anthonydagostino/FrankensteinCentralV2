"""How the character looks: a body built from Lock-In's sets, and the scale, and clothes and a ride from net worth.

A muscle grows from the work it got over the whole history and from how much stronger its lifts became, so it moves
slowly and only forward for as long as the log stands. The clothes follow net worth today, so they can go back down.
"""

from __future__ import annotations

import math
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from ..util import money, money_str
from .fitness.calc import SetRow, session_e1rms
from .fitness.muscle_map import MuscleMap

REGIONS = {
    "shoulders": ("shoulders",),
    "chest": ("chest",),
    "back": ("back",),
    "arms": ("biceps", "triceps"),
    "core": ("abs",),
    "legs": ("quads", "hamstrings", "glutes", "calves"),
}
# This is a climb of ten years or more, so both parts are square-root-like: the first year shows, the last points are slow.
FULL_SETS = 7500  # sets per muscle that fill the work part: about 15 a week for ten years
FULL_GAIN = 1.5  # two and a half times as strong as the first session fills the strength part
WORK_SHARE = 60
GAIN_SHARE = 40
MIN_SESSIONS = 3

BUILD_DAYS = 28  # body fat and size are averages this long, so one dry morning counts for nothing
SIZE_FROM, SIZE_GOAL = 18, 25  # fat-free mass index: untrained, and about the ceiling of a natural body
LEAN_FROM, LEAN_GOAL = 30, 10  # percent body fat

OUTFITS = (
    (None, "Old gym clothes"),
    (Decimal(5000), "Tee and jeans"),
    (Decimal(15000), "Oxford shirt and chinos"),
    (Decimal(40000), "Blazer"),
    (Decimal(100000), "Tailored suit"),
    (Decimal(250000), "Black tie"),
    (Decimal(500000), "White dinner jacket"),
    (Decimal(1000000), "Velvet smoking jacket"),
    (Decimal(2000000), "Midnight suit with gold buttons"),
    (Decimal(3500000), "Royal coat"),
    (Decimal(5000000), "Emperor's fur coat"),
    (Decimal(7500000), "Silver armor"),
    (Decimal(10000000), "Golden armor"),
)
RIDES = (
    (None, "A skateboard"),
    (Decimal(10000), "A bicycle"),
    (Decimal(50000), "A scooter"),
    (Decimal(150000), "A motorcycle"),
    (Decimal(400000), "A sports car"),
    (Decimal(1000000), "A vintage convertible"),
    (Decimal(2500000), "A speedboat"),
    (Decimal(5000000), "A private jet"),
    (Decimal(10000000), "A rocket"),
)


def _part(value: float, start: float, goal: float) -> int:
    return math.floor(100 * max(0.0, min(1.0, (value - start) / (goal - start))) + 1e-6)


def measure(series: list[dict[str, Any]], height_m: float | None, today: date) -> dict[str, float | None] | None:
    """Body fat and fat-free mass index from the scale, averaged over the last four weeks. None without a reading."""
    since = (today - timedelta(days=BUILD_DAYS - 1)).isoformat()
    seen = [p for p in series if p["date"] >= since and not p.get("outlier") and p.get("fat_pct") is not None and p.get("weight_kg") is not None]
    if not seen:
        return None
    fat = sum(float(p["fat_pct"]) for p in seen) / len(seen)
    lean_kg = sum(float(p["weight_kg"]) * (1 - float(p["fat_pct"]) / 100) for p in seen) / len(seen)
    return {"fat_pct": round(fat, 1), "ffmi": round(lean_kg / height_m**2, 1) if height_m else None}


def build(measured: dict[str, Any] | None) -> dict[str, Any]:
    fat, ffmi = (measured or {}).get("fat_pct"), (measured or {}).get("ffmi")
    return {
        "fat_pct": fat,
        "ffmi": ffmi,
        "size": None if ffmi is None else _part(ffmi, SIZE_FROM, SIZE_GOAL),
        "lean": None if fat is None else _part(fat, LEAN_FROM, LEAN_GOAL),
    }


def body(rows: list[SetRow], muscle_map: MuscleMap) -> list[dict[str, Any]]:
    """Each region from 0 to 100, with the two facts behind it."""
    sets: dict[str, float] = {}
    for r in rows:
        entry = muscle_map.get(r.exercise) or {}
        for m in entry.get("primary", []):
            sets[m] = sets.get(m, 0.0) + 1
        for m in entry.get("secondary", []):
            sets[m] = sets.get(m, 0.0) + 0.5
    gains: dict[str, list[float]] = {}
    for exercise, points in session_e1rms(rows).items():
        if len(points) < MIN_SESSIONS:
            continue
        for m in (muscle_map.get(exercise) or {}).get("primary", []):
            gains.setdefault(m, []).append(max(e for _, e in points) / points[0][1] - 1)
    out = []
    for region, muscles in REGIONS.items():
        done = sum(sets.get(m, 0.0) for m in muscles)
        stronger = [g for m in muscles for g in gains.get(m, [])]
        gain = sum(stronger) / len(stronger) if stronger else 0.0
        work = min(1.0, done / len(muscles) / FULL_SETS) ** 0.5
        score = WORK_SHARE * work + GAIN_SHARE * min(1.0, max(0.0, gain) / FULL_GAIN) ** 0.7
        out.append({"key": region, "score": round(score), "sets": round(done), "gain_pct": round(gain * 100) if stronger else None})
    return out


def _ladder(steps: tuple[tuple[Decimal | None, str], ...], net_worth: str | None) -> dict[str, Any] | None:
    """The step a net worth has reached and what the next one takes, or None while the bank data is missing."""
    if net_worth is None:
        return None
    worth = money(net_worth)
    tier = max(i for i, (at, _) in enumerate(steps) if at is None or worth >= at)
    if tier + 1 == len(steps):
        return {"tier": tier, "name": steps[tier][1], "part": 0.0, "next": None, "to_next": None}
    start, (goal, following) = steps[tier][0] or Decimal(0), steps[tier + 1]
    goal = goal or Decimal(0)
    part = max(Decimal(0), (worth - start) / (goal - start))
    return {"tier": tier, "name": steps[tier][1], "part": math.floor(part * 1000) / 1000, "next": following, "to_next": money_str(goal - worth)}


def outfit(net_worth: str | None) -> dict[str, Any] | None:
    return _ladder(OUTFITS, net_worth)


def ride(net_worth: str | None) -> dict[str, Any] | None:
    return _ladder(RIDES, net_worth)
