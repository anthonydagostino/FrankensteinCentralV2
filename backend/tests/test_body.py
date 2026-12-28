"""The lift verdict and the health signals: pure rules over the Oura payload, exercised against a fixed series."""

from __future__ import annotations

import copy
import os

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.body import baselines, health_signals, training_verdict


def payload(**over):
    """A synced, recovered night over a steady week: HRV 50, resting HR 50, 7 h of sleep, 14.0 breaths."""
    series = [
        {
            "day": f"2026-11-{17 + i:02d}",
            "average_hrv": 50,
            "lowest_heart_rate": 50,
            "total_sleep_min": 420,
            "average_breath": 14.0,
            "readiness_score": 80,
            "sleep_score": 80,
        }
        for i in range(14)
    ]
    base = {
        "has_data": True,
        "synced_today": True,
        "series": series,
        "sleep": {"score": 82, "night": {"total_sleep_min": 432, "average_hrv": 50, "lowest_heart_rate": 50, "average_breath": 14.0}},
        "readiness": {"score": 84, "temperature_deviation": 0.1, "contributors": {"body_temperature": 95}},
        "spo2": {"average": 97.0},
    }
    data = copy.deepcopy(base)
    for k, v in over.items():
        if isinstance(v, dict) and isinstance(data.get(k), dict):
            data[k] = {**data[k], **v}
        else:
            data[k] = v
    return data


LOCKIN = {"next_session": {"name": "Legs A"}, "trained_today": False}


def test_baselines_leave_today_out():
    data = payload()
    data["series"][-1].update(average_hrv=10, lowest_heart_rate=90)  # today's numbers must not move the baseline
    b = baselines(data)
    assert b["hrv"] == 50 and b["rhr"] == 50 and b["sleep_min"] == 420 and b["breath"] == 14.0
    assert baselines({"series": []})["hrv"] is None


def test_recovered_night_says_lift():
    v = training_verdict(payload(), LOCKIN)
    assert v["verdict"] == "go" and v["title"] == "Lift today: Legs A" and v["session"] == "Legs A"
    assert "readiness 84" in v["reason"] and "slept 7h 12m" in v["reason"]


@pytest.mark.parametrize(
    ("over", "expected", "factor"),
    [
        ({"readiness": {"score": 65}}, "light", "readiness 65"),
        ({"readiness": {"score": 55}}, "rest", "readiness 55"),
        ({"sleep": {"night": {"total_sleep_min": 340, "average_hrv": 50, "lowest_heart_rate": 50, "average_breath": 14.0}}}, "light", "slept 5h 40m"),
        ({"sleep": {"night": {"total_sleep_min": 270, "average_hrv": 50, "lowest_heart_rate": 50, "average_breath": 14.0}}}, "rest", "slept 4h 30m"),
        (
            {"sleep": {"score": 55, "night": {"total_sleep_min": 432, "average_hrv": 50, "lowest_heart_rate": 50, "average_breath": 14.0}}},
            "light",
            "sleep score 55",
        ),
        ({"sleep": {"night": {"total_sleep_min": 432, "average_hrv": 40, "lowest_heart_rate": 50, "average_breath": 14.0}}}, "light", "HRV 40 vs 50"),
        ({"sleep": {"night": {"total_sleep_min": 432, "average_hrv": 50, "lowest_heart_rate": 56, "average_breath": 14.0}}}, "light", "resting HR 56 vs 50"),
    ],
)
def test_each_rule_moves_the_verdict(over, expected, factor):
    v = training_verdict(payload(**over), LOCKIN)
    assert v["verdict"] == expected, v
    assert factor in v["factors"]


def test_strain_alert_forces_rest_and_already_trained_is_said():
    sick = payload(
        readiness={"score": 80, "temperature_deviation": 0.7, "contributors": {}},
        sleep={"score": 82, "night": {"total_sleep_min": 432, "average_hrv": 38, "lowest_heart_rate": 57, "average_breath": 16.0}},
    )
    v = training_verdict(sick, LOCKIN)
    assert v["verdict"] == "rest" and "body under strain" in v["factors"]
    assert training_verdict(payload(), {**LOCKIN, "trained_today": True})["title"] == "Already trained today"


def test_unknown_until_the_ring_syncs():
    v = training_verdict(payload(synced_today=False), LOCKIN)
    assert v["verdict"] == "unknown" and "Sync the ring" in v["title"]
    assert training_verdict(None, LOCKIN)["verdict"] == "unknown"
    assert training_verdict({"has_data": False}, None)["verdict"] == "unknown"


def test_health_clear_watch_alert_and_stale():
    assert health_signals(payload()) == {"status": "clear", "signals": [], "advice": None}
    one = health_signals(payload(readiness={"score": 84, "temperature_deviation": 0.6, "contributors": {}}))
    assert one["status"] == "watch" and one["signals"][0]["key"] == "temperature" and "+0.6°" in one["signals"][0]["label"]
    two = health_signals(
        payload(
            readiness={"score": 84, "temperature_deviation": 0.6, "contributors": {}},
            sleep={"score": 82, "night": {"total_sleep_min": 432, "average_hrv": 50, "lowest_heart_rate": 56, "average_breath": 14.0}},
        )
    )
    assert two["status"] == "alert" and [s["key"] for s in two["signals"]] == ["temperature", "resting_hr"] and "Vitamin C" in two["advice"]
    fever = health_signals(payload(readiness={"score": 84, "temperature_deviation": 1.1, "contributors": {}}))
    assert fever["status"] == "alert" and "fever range" in fever["signals"][0]["detail"]
    breath = health_signals(
        payload(
            sleep={"score": 82, "night": {"total_sleep_min": 432, "average_hrv": 50, "lowest_heart_rate": 50, "average_breath": 15.8}}, spo2={"average": 94.0}
        )
    )
    assert [s["key"] for s in breath["signals"]] == ["breathing", "spo2"] and breath["status"] == "alert"
    contrib = health_signals(payload(readiness={"score": 84, "temperature_deviation": 0.2, "contributors": {"body_temperature": 40}}))
    assert contrib["signals"][0]["key"] == "temperature_contributor"
    assert health_signals(payload(synced_today=False))["status"] == "stale"
    assert health_signals(None)["status"] == "unknown"


def test_envelope_carries_the_readings_and_the_verdict_route_takes_the_kiosk_token(client):
    client.post("/api/auth/login", json={"password": "x"})
    data = client.get("/api/oura").json()["data"]
    assert data["verdict"]["verdict"] in ("go", "light", "rest") and data["health"]["status"] in ("clear", "watch", "alert")
    assert data["verdict"]["session"] == "Legs A"
    anon = TestClient(app)
    assert anon.get("/api/oura/verdict").status_code == 401
    assert anon.get("/api/oura/verdict", headers={"Authorization": "Bearer wrong"}).status_code == 401
    r = anon.get("/api/oura/verdict", headers={"Authorization": "Bearer " + os.environ["KIOSK_TOKEN"]})
    assert r.status_code == 200 and r.json()["ok"] and r.json()["verdict"]["title"]


def export(days: list[str], tonnage: list[float] | None = None) -> dict:
    """A Lock-In export with one completed session per day, each a single set whose weight x reps is the tonnage."""
    tonnage = tonnage or [10000.0] * len(days)
    sessions = [{"id": f"s-{d}", "date": d, "completedAt": 1, "deleted": False} for d in days]
    sets = [{"id": f"x-{d}", "sessionId": f"s-{d}", "weightLb": t / 10, "reps": 10, "deleted": False} for d, t in zip(days, tonnage, strict=True)]
    return {"sessions": sessions, "sets": sets}


def lockin(days: list[str], tonnage: list[float] | None = None, today: str = "2026-11-30", planned: int = 6, **over) -> dict:
    return {
        "next_session": {"name": "Legs A"},
        "trained_today": today in days,
        "today": today,
        "sessions_planned": planned,
        "_export": export(days, tonnage),
        **over,
    }


def hrv_series(this_week: int, last_week: int) -> list[dict]:
    return [
        {
            "day": f"2026-11-{17 + i:02d}",
            "average_hrv": last_week if i < 7 else this_week,
            "lowest_heart_rate": 50,
            "total_sleep_min": 420,
            "average_breath": 14.0,
        }
        for i in range(14)
    ]


def test_load_counts_days_in_a_row_sessions_and_tonnage_windows():
    from app.services.body import hrv_trend, training_load

    days = ["2026-11-27", "2026-11-28", "2026-11-29"]  # three in a row ending yesterday
    load = training_load(lockin(days))
    assert load == {"days_in_a_row": 3, "sessions_7d": 3, "planned": 6, "tonnage_weeks": [0, 0, 30000], "rising": False}
    assert training_load({"today": "2026-11-30"}) is None and training_load(None) is None
    # three rising seven-day windows, the last at least 15 percent over the first
    build = ["2026-11-10", "2026-11-11", "2026-11-18", "2026-11-19", "2026-11-26", "2026-11-28"]
    rising = training_load(lockin(build, [5000, 5000, 6000, 6000, 7000, 7000]))
    assert rising["tonnage_weeks"] == [10000, 12000, 14000] and rising["rising"] is True and rising["days_in_a_row"] == 0
    flat = training_load(lockin(build, [7000, 7000, 7000, 7000, 7000, 7000]))
    assert flat["rising"] is False
    assert hrv_trend({"series": hrv_series(44, 50)}) == {"week": 44, "last_week": 50, "change_pct": -12}
    assert hrv_trend({"series": hrv_series(44, 50)[:9]}) is None and hrv_trend(None) is None


def test_the_third_day_in_a_row_and_an_over_plan_week_make_it_light():
    row = lockin(["2026-11-27", "2026-11-28", "2026-11-29"])
    v = training_verdict(payload(), row)
    assert v["verdict"] == "light" and "3 days in a row" in v["factors"] and v["load"]["days_in_a_row"] == 3
    assert v["reason"].startswith("Day 4 in a row: do Legs A at 80 percent, or move it to tomorrow.")
    over = lockin(["2026-11-24", "2026-11-25", "2026-11-27", "2026-11-28"], planned=3)
    v = training_verdict(payload(), over)
    assert v["verdict"] == "light" and "4 sessions in 7 days, 3 planned" in v["factors"]
    # trained today: the load says nothing more; the day is done
    done = lockin(["2026-11-28", "2026-11-29", "2026-11-30"])
    v = training_verdict(payload(), done)
    assert v["title"] == "Already trained today" and "3 days in a row" not in v["factors"]


def test_three_rising_weeks_with_hrv_falling_is_a_deload_week():
    build = ["2026-11-10", "2026-11-11", "2026-11-18", "2026-11-19", "2026-11-26", "2026-11-28"]
    tired = payload(series=hrv_series(44, 50))
    v = training_verdict(tired, lockin(build, [5000, 5000, 6000, 6000, 7000, 7000]))
    assert v["deload_due"] is True and v["verdict"] == "light" and "load up three weeks, HRV -12%" in v["factors"]
    assert v["reason"].startswith("Three weeks of rising load with HRV falling, so this is a deload week: do Legs A at 80 percent")
    assert v["hrv_trend"] == {"week": 44, "last_week": 50, "change_pct": -12}
    # HRV holding, or Lock-In already in a deload phase: no nudge
    assert training_verdict(payload(series=hrv_series(50, 50)), lockin(build, [5000, 5000, 6000, 6000, 7000, 7000]))["deload_due"] is False
    assert training_verdict(tired, lockin(build, [5000, 5000, 6000, 6000, 7000, 7000], phase={"deload": True}))["deload_due"] is False
    # the ring not synced still reports the load
    v = training_verdict(payload(synced_today=False), lockin(build, [5000, 5000, 6000, 6000, 7000, 7000]))
    assert v["verdict"] == "unknown" and v["load"]["rising"] is True
