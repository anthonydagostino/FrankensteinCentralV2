"""How the character looks: a body built from Lock-In's sets, and clothes from net worth.

A muscle grows from the work it got over the whole history and from how much stronger its lifts became, so it moves
slowly and only forward for as long as the log stands. The clothes follow net worth today, so they can go back down.
"""

from __future__ import annotations

import math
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
SETS_SCALE = 350  # sets per muscle that bring the work part to about two thirds; it keeps slowing after that
FULL_GAIN = 0.5  # half again as strong as the first session fills the strength part
WORK_SHARE = 60
GAIN_SHARE = 40
MIN_SESSIONS = 3

OUTFITS = (
    (None, "Old gym clothes"),
    (Decimal(5000), "Tee and jeans"),
    (Decimal(15000), "Oxford shirt and chinos"),
    (Decimal(40000), "Blazer"),
    (Decimal(100000), "Tailored suit"),
    (Decimal(250000), "Black tie"),
)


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
        work = 1 - math.exp(-done / len(muscles) / SETS_SCALE)
        score = WORK_SHARE * work + GAIN_SHARE * min(1.0, max(0.0, gain) / FULL_GAIN)
        out.append({"key": region, "score": round(score), "sets": round(done), "gain_pct": round(gain * 100) if stronger else None})
    return out


def outfit(net_worth: str | None) -> dict[str, Any] | None:
    """The clothes for a net worth and what the next ones take, or None while the bank data is missing."""
    if net_worth is None:
        return None
    worth = money(net_worth)
    tier = max(i for i, (at, _) in enumerate(OUTFITS) if at is None or worth >= at)
    following = OUTFITS[tier + 1] if tier + 1 < len(OUTFITS) else None
    return {
        "tier": tier,
        "name": OUTFITS[tier][1],
        "next": following[1] if following else None,
        "to_next": money_str(following[0] - worth) if following and following[0] is not None else None,
    }
