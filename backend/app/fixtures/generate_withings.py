"""Generate the Withings fixture (getmeas measure groups anchored on 2026-11-30). Run: python -m app.fixtures.generate_withings"""

from __future__ import annotations

import json
import random
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
ANCHOR = date(2026, 11, 30)
DAYS = 125
NY = ZoneInfo("America/New_York")
LB = 2.2046226218


def measure(value: float, mtype: int, unit: int) -> dict[str, Any]:
    return {"value": round(value * 10**-unit), "type": mtype, "unit": unit, "algo": 0, "fm": 3}


def main() -> None:
    rng = random.Random(11)
    groups: list[dict[str, Any]] = []
    grpid = 4_410_000_000
    for i in range(DAYS - 1, -1, -1):
        day = ANCHOR - timedelta(days=i)
        # a slow cut: 184 lb down to about 178 over four months, with daily noise; the scale is skipped some days
        if i != 0 and rng.random() < 0.18:
            continue
        progress = (DAYS - 1 - i) / (DAYS - 1)
        weight_lb = 184.0 - 6.0 * progress + rng.gauss(0, 0.9)
        weight = weight_lb / LB
        fat_pct = 21.0 - 2.6 * progress + rng.gauss(0, 0.5)
        fat_mass = weight * fat_pct / 100
        lean = weight - fat_mass
        muscle = lean * rng.uniform(0.91, 0.93)
        water = weight * rng.uniform(0.55, 0.58)
        bone = lean * rng.uniform(0.047, 0.05)
        at = datetime(day.year, day.month, day.day, 7, rng.randint(0, 25), rng.randint(0, 59), tzinfo=NY)
        ts = int(at.timestamp())
        grpid += rng.randint(1, 40)
        groups.append(
            {
                "grpid": grpid,
                "attrib": 0,
                "date": ts,
                "created": ts + 4,
                "modified": ts + 4,
                "category": 1,
                "deviceid": "f1c6a2d9e3b7c0a5f8e1d4c7b0a3f6e9d2c5b8a1f4e7d0c3b6a9f2e5d8c1b4a7",
                "hash_deviceid": "f1c6a2d9e3b7c0a5f8e1d4c7b0a3f6e9d2c5b8a1f4e7d0c3b6a9f2e5d8c1b4a7",
                "measures": [
                    measure(weight, 1, -3),
                    measure(lean, 5, -3),
                    measure(fat_pct, 6, -3),
                    measure(fat_mass, 8, -3),
                    measure(muscle, 76, -2),
                    measure(water, 77, -2),
                    measure(bone, 88, -2),
                    measure(rng.randint(56, 66), 11, 0),
                    measure(rng.uniform(6.5, 8.5), 170, -1),
                    measure(rng.uniform(6.4, 7.2), 91, -3),
                    measure(rng.randint(24, 30), 155, 0),
                    measure(1850 + rng.randint(-40, 40), 226, 0),
                ],
                "modelid": 16,
                "model": "Body Comp",
                "comment": None,
            }
        )
    # one ambiguous weigh-in (a guest stepped on): attrib 1, a different weight, must be ignored
    ts = int(datetime(ANCHOR.year, ANCHOR.month, ANCHOR.day, 19, 12, tzinfo=NY).timestamp())
    groups.append(
        {
            "grpid": grpid + 7,
            "attrib": 1,
            "date": ts,
            "created": ts + 3,
            "modified": ts + 3,
            "category": 1,
            "deviceid": "f1c6a2d9e3b7c0a5f8e1d4c7b0a3f6e9d2c5b8a1f4e7d0c3b6a9f2e5d8c1b4a7",
            "hash_deviceid": "f1c6a2d9e3b7c0a5f8e1d4c7b0a3f6e9d2c5b8a1f4e7d0c3b6a9f2e5d8c1b4a7",
            "measures": [measure(61.2, 1, -3)],
            "modelid": 16,
            "model": "Body Comp",
            "comment": None,
        }
    )
    groups.sort(key=lambda g: g["date"], reverse=True)
    (HERE / "withings").mkdir(exist_ok=True)
    (HERE / "withings" / "measures.json").write_text(json.dumps(groups, indent=1) + "\n")
    print(f"wrote {len(groups)} measure groups")


if __name__ == "__main__":
    main()
