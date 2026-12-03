"""Generate the Oura fixtures (anchored on 2026-11-30). Run: python -m app.fixtures.generate_oura"""

from __future__ import annotations

import json
import random
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
ANCHOR = date(2026, 11, 30)
DAYS = 16


def main() -> None:
    rng = random.Random(7)
    out: dict[str, list[dict[str, Any]]] = {
        k: []
        for k in (
            "daily_sleep",
            "daily_readiness",
            "daily_activity",
            "sleep",
            "daily_stress",
            "daily_spo2",
            "daily_resilience",
            "workout",
            "vO2_max",
            "daily_cardiovascular_age",
            "ring_battery_level",
        )
    }
    for i in range(DAYS - 1, -1, -1):
        day = ANCHOR - timedelta(days=i)
        d = day.isoformat()
        weekend = day.weekday() >= 5
        total = rng.randint(6 * 3600 + 20 * 60, 8 * 3600 + 10 * 60)
        deep = int(total * rng.uniform(0.14, 0.22))
        rem = int(total * rng.uniform(0.18, 0.26))
        light = total - deep - rem
        awake = rng.randint(15 * 60, 45 * 60)
        start = datetime(day.year, day.month, day.day, 23, rng.randint(5, 55)) - timedelta(days=1) + timedelta(minutes=rng.choice([0, 30, 60]))
        end = start + timedelta(seconds=total + awake)
        hrv = rng.randint(38, 62)
        rhr = rng.randint(48, 56)
        sleep_score = max(55, min(94, int(60 + (total - 6.5 * 3600) / 3600 * 14 + rng.randint(-6, 6))))
        readiness_score = max(50, min(95, int(sleep_score * 0.6 + hrv * 0.5 + rng.randint(-8, 8))))
        steps = rng.randint(4500, 13000) if not weekend else rng.randint(7000, 16000)
        active_cal = int(steps * 0.045) + rng.randint(50, 250)
        out["daily_sleep"].append(
            {
                "id": f"ds-{d}",
                "day": d,
                "score": sleep_score,
                "timestamp": f"{d}T00:00:00-05:00",
                "contributors": {
                    "deep_sleep": rng.randint(60, 95),
                    "efficiency": rng.randint(75, 97),
                    "latency": rng.randint(50, 95),
                    "rem_sleep": rng.randint(60, 95),
                    "restfulness": rng.randint(45, 85),
                    "timing": rng.randint(55, 95),
                    "total_sleep": rng.randint(55, 95),
                },
            }
        )
        out["daily_readiness"].append(
            {
                "id": f"dr-{d}",
                "day": d,
                "score": readiness_score,
                "timestamp": f"{d}T00:00:00-05:00",
                "temperature_deviation": round(rng.uniform(-0.5, 0.4), 2),
                "temperature_trend_deviation": round(rng.uniform(-0.3, 0.3), 2),
                "contributors": {
                    "activity_balance": rng.randint(60, 95),
                    "body_temperature": rng.randint(70, 100),
                    "hrv_balance": rng.randint(55, 95),
                    "previous_day_activity": rng.randint(55, 95),
                    "previous_night": rng.randint(55, 95),
                    "recovery_index": rng.randint(50, 95),
                    "resting_heart_rate": rng.randint(60, 98),
                    "sleep_balance": rng.randint(60, 95),
                    "sleep_regularity": rng.randint(55, 92),
                },
            }
        )
        out["daily_activity"].append(
            {
                "id": f"da-{d}",
                "day": d,
                "score": max(50, min(96, int(steps / 150) + rng.randint(-8, 8))),
                "timestamp": f"{d}T04:00:00-05:00",
                "steps": steps,
                "active_calories": active_cal,
                "total_calories": 2100 + active_cal,
                "target_calories": 500,
                "equivalent_walking_distance": int(steps * 0.78),
                "meters_to_target": max(0, 9000 - int(steps * 0.78)),
                "high_activity_time": rng.randint(0, 40) * 60,
                "medium_activity_time": rng.randint(20, 90) * 60,
                "low_activity_time": rng.randint(120, 300) * 60,
                "sedentary_time": rng.randint(400, 620) * 60,
                "resting_time": 8 * 3600,
                "non_wear_time": rng.randint(0, 40) * 60,
                "inactivity_alerts": rng.randint(0, 4),
                "average_met_minutes": round(rng.uniform(1.2, 1.9), 2),
                "contributors": {
                    "meet_daily_targets": rng.randint(40, 95),
                    "move_every_hour": rng.randint(50, 100),
                    "recovery_time": rng.randint(70, 100),
                    "stay_active": rng.randint(45, 95),
                    "training_frequency": rng.randint(50, 100),
                    "training_volume": rng.randint(50, 100),
                },
            }
        )
        out["sleep"].append(
            {
                "id": f"s-{d}",
                "day": d,
                "type": "long_sleep",
                "bedtime_start": start.strftime("%Y-%m-%dT%H:%M:%S-05:00"),
                "bedtime_end": end.strftime("%Y-%m-%dT%H:%M:%S-05:00"),
                "total_sleep_duration": total,
                "time_in_bed": total + awake,
                "deep_sleep_duration": deep,
                "rem_sleep_duration": rem,
                "light_sleep_duration": light,
                "awake_time": awake,
                "latency": rng.randint(5, 25) * 60,
                "efficiency": rng.randint(82, 95),
                "average_hrv": hrv,
                "average_heart_rate": round(rhr + rng.uniform(4, 9), 1),
                "lowest_heart_rate": rhr,
                "average_breath": round(rng.uniform(13.5, 15.5), 1),
                "restless_periods": rng.randint(20, 60),
                "period": 0,
                "low_battery_alert": False,
            }
        )
        if weekend and rng.random() < 0.4:
            out["sleep"].append(
                {
                    "id": f"nap-{d}",
                    "day": d,
                    "type": "late_nap",
                    "bedtime_start": f"{d}T15:10:00-05:00",
                    "bedtime_end": f"{d}T15:50:00-05:00",
                    "total_sleep_duration": 2200,
                    "time_in_bed": 2400,
                    "deep_sleep_duration": 0,
                    "rem_sleep_duration": 0,
                    "light_sleep_duration": 2200,
                    "awake_time": 200,
                    "latency": 120,
                    "efficiency": 90,
                    "average_hrv": hrv + 5,
                    "average_heart_rate": rhr + 8.0,
                    "lowest_heart_rate": rhr + 4,
                    "average_breath": 14.0,
                    "restless_periods": 3,
                    "period": 1,
                    "low_battery_alert": False,
                }
            )
        summary = rng.choices(["restored", "normal", "stressful"], weights=[3, 5, 2])[0]
        out["daily_stress"].append(
            {"id": f"st-{d}", "day": d, "day_summary": summary, "stress_high": rng.randint(20, 140) * 60, "recovery_high": rng.randint(30, 200) * 60}
        )
        out["daily_spo2"].append(
            {"id": f"sp-{d}", "day": d, "spo2_percentage": {"average": round(rng.uniform(95.5, 98.4), 1)}, "breathing_disturbance_index": rng.randint(2, 9)}
        )
        out["daily_resilience"].append(
            {
                "id": f"rs-{d}",
                "day": d,
                "level": rng.choice(["adequate", "solid", "solid", "strong"]),
                "contributors": {
                    "sleep_recovery": round(rng.uniform(55, 92), 1),
                    "daytime_recovery": round(rng.uniform(45, 85), 1),
                    "stress": round(rng.uniform(50, 90), 1),
                },
            }
        )
        if i % 2 == 0:
            kind = rng.choice(
                [("weightlifting", "Legs A", 410, None), ("walking", None, 180, 3200.0), ("running", None, 420, 5100.0), ("weightlifting", "Push B", 380, None)]
            )
            ws = datetime(day.year, day.month, day.day, 18, 30)
            out["workout"].append(
                {
                    "id": f"w-{d}",
                    "day": d,
                    "activity": kind[0],
                    "label": kind[1],
                    "calories": kind[2],
                    "distance": kind[3],
                    "intensity": rng.choice(["moderate", "hard"]),
                    "source": "manual" if kind[1] else "autodetected",
                    "start_datetime": ws.strftime("%Y-%m-%dT%H:%M:%S-05:00"),
                    "end_datetime": (ws + timedelta(minutes=rng.randint(35, 75))).strftime("%Y-%m-%dT%H:%M:%S-05:00"),
                }
            )
    out["vO2_max"].append(
        {
            "id": "vo2-1",
            "day": (ANCHOR - timedelta(days=3)).isoformat(),
            "timestamp": f"{(ANCHOR - timedelta(days=3)).isoformat()}T04:00:00-05:00",
            "vo2_max": 44,
        }
    )
    out["daily_cardiovascular_age"].append({"id": "cv-1", "day": (ANCHOR - timedelta(days=1)).isoformat(), "vascular_age": 23, "pulse_wave_velocity": 6.1})
    out["ring_battery_level"].append({"timestamp": f"{ANCHOR.isoformat()}T07:40:00Z", "timestamp_unix": 0, "charging": False, "in_charger": False, "level": 62})
    (HERE / "oura").mkdir(exist_ok=True)
    (HERE / "oura" / "oura.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    print("wrote", HERE / "oura" / "oura.json", {k: len(v) for k, v in out.items()})


if __name__ == "__main__":
    main()
