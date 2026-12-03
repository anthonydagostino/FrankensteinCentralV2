"""The lift verdict and the health signals: pure rules over the Oura payload, exercised against a fixed series."""

from __future__ import annotations

import copy
import os
import tempfile

import pytest
from fastapi.testclient import TestClient

from app import auth as authlib
from app.main import app, build_state
from app.services.body import baselines, health_signals, training_verdict
from app.settings import get_settings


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


@pytest.fixture(scope="module")
def client():
    state = build_state(get_settings(), db_path=tempfile.mkdtemp() + "/body.db")
    app.state.fc = state
    authlib._attempts.clear()
    import asyncio

    async def load():
        for integration in state.integrations.values():
            await state.scheduler.refresh_once(integration)

    asyncio.run(load())
    yield TestClient(app)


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
