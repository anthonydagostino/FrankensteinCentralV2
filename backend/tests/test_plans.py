"""Planned trips: the countdown, the packing list, the weather there, the mode that follows, and what the brief says."""

from __future__ import annotations

import os
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from app import auth as authlib
from app.main import app, build_state
from app.services.attention import build_attention
from app.services.brief import build_brief
from app.services.modes.engine import Inputs, decide
from app.services.modes.settings import ModeSettings
from app.services.plans import PACKING, clean_trip, trip_status
from app.settings import get_settings
from app.state import AppState

from .test_brief import cache_with, find, weather

NY = ZoneInfo("America/New_York")


@pytest.fixture(scope="module")
def state(tmp_path_factory: pytest.TempPathFactory) -> AppState:
    return build_state(get_settings(), db_path=str(tmp_path_factory.mktemp("db") / "plans.db"))


@pytest.fixture
def client(state: AppState) -> TestClient:
    app.state.fc = state
    authlib._attempts.clear()
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"password": "x"}).status_code == 200
    return c


def lisbon(starts: date, nights: int = 6, kind: str = "vacation") -> dict:
    return {
        "place": "Lisbon",
        "country": "Portugal",
        "lat": 38.7,
        "lon": -9.1,
        "starts": starts.isoformat(),
        "ends": (starts + timedelta(days=nights)).isoformat(),
        "kind": kind,
    }


def test_a_plan_is_validated_and_counted_down():
    t = clean_trip({**lisbon(date(2027, 1, 9)), "name": "", "depart": "  TAP 204   7:35 PM "})
    assert t["name"] == "Lisbon" and t["depart"] == "TAP 204 7:35 PM" and t["kind"] == "vacation"
    assert trip_status(t, date(2027, 1, 1)) == {"status": "upcoming", "days_until": 8, "day_of": None, "days_left": None, "nights": 6, "mode": "VACATION"}
    assert trip_status(t, date(2027, 1, 11)) == {"status": "away", "days_until": -2, "day_of": 3, "days_left": 4, "nights": 6, "mode": "VACATION"}
    assert trip_status(t, date(2027, 1, 16))["status"] == "past"
    for bad in ({**lisbon(date(2027, 1, 9)), "ends": "2027-01-01"}, {**lisbon(date(2027, 1, 9)), "kind": "cruise"}, {**lisbon(date(2027, 1, 9)), "lat": None}):
        with pytest.raises(ValueError):
            clean_trip(bad)


def test_the_destination_forecast_goes_through_the_weather_integration(state: AppState):
    # the live path: Plans asks the weather integration (fixture in mock mode) and the scheduler keeps it warm
    assert state.plans.weather is state.integrations["weather"]
    assert state.warm_trip_weather in state.scheduler.after_success.get("weather", [])


def test_mock_mode_seeds_one_demo_trip_with_a_packing_list(state: AppState):
    trips = state.plans.all()
    assert len(trips) == 1 and trips[0]["name"] == "Lisbon" and trips[0]["kind"] == "vacation"
    assert trips[0]["packing"] == {"total": len(PACKING["base"]) + len(PACKING["vacation"]), "packed": 2}
    assert state.plans.next_trip()["status"] == "upcoming" and state.plans.next_trip()["days_until"] == 5


def test_the_mode_follows_the_plan_without_a_calendar_event(state: AppState):
    starts = date.today() + timedelta(days=60)  # past the demo trip
    starts = max(starts, date(2027, 3, 8))  # and well after work starts
    starts += timedelta(days=-starts.weekday() % 7)  # a Monday
    settings = ModeSettings()

    def on(day: int, hour: int = 0, minute: int = 0) -> datetime:
        return datetime.combine(starts + timedelta(days=day), time(hour, minute), tzinfo=NY)

    trip = state.plans.add({**lisbon(starts, 3, "work"), "name": "Austin offsite"})
    try:
        cal = tuple(state.plans.calendar_modes())
        offsite = next(c for c in cal if c.title == "Austin offsite (planned trip)")
        assert offsite.mode == "WORK_TRAVEL" and offsite.all_day and offsite.start == on(0) and offsite.end == on(4)
        assert decide(Inputs(calendar=cal), on(1, 10), settings).mode == "WORK_TRAVEL"
        assert decide(Inputs(calendar=cal), on(3, 23, 30), settings).mode == "WORK_TRAVEL"
        assert decide(Inputs(calendar=cal), on(4, 9), settings).mode == "OFFICE"
        # the manager's input merges the plan with the calendar's tagged events
        events, _stale = state._mode_calendar()
        assert any(c.title == "Austin offsite (planned trip)" for c in events)
    finally:
        state.plans.delete(trip["id"])


def test_routes_cover_trips_items_and_the_forecast_there(client: TestClient, state: AppState):
    body = client.get("/api/plans").json()
    assert body["module"] == "plans" and body["status"] == "ok"
    nxt = body["data"]["next"]
    assert nxt["name"] == "Lisbon" and nxt["status"] == "upcoming" and nxt["mode"] == "VACATION"
    assert nxt["weather"] is not None and "daily" in nxt["weather"] and nxt["weather"]["current"] is None
    # add a trip, tick an item, add one, delete one
    starts = (date.today() + timedelta(days=40)).isoformat()
    r = client.post(
        "/api/plans", json={"place": "Montauk", "country": "United States", "lat": 41.03, "lon": -71.95, "starts": starts, "ends": starts, "kind": "weekend"}
    )
    assert r.status_code == 200
    trip = r.json()["trip"]
    assert trip["name"] == "Montauk" and trip["packing"]["total"] == len(PACKING["base"]) + len(PACKING["weekend"]) and trip["packing"]["packed"] == 0
    first = trip["items"][0]
    assert client.patch(f"/api/plans/items/{first['id']}", json={"packed": True}).json()["item"]["packed"] is True
    added = client.post(f"/api/plans/{trip['id']}/items", json={"item": "Beach towel"}).json()["item"]
    assert added["item"] == "Beach towel" and added["position"] == trip["packing"]["total"]
    assert client.delete(f"/api/plans/items/{added['id']}").status_code == 200
    after = client.get("/api/plans").json()["data"]
    montauk = next(t for t in after["trips"] if t["id"] == trip["id"])
    assert montauk["packing"] == {"total": trip["packing"]["total"], "packed": 1}
    assert client.patch(f"/api/plans/{trip['id']}", json={"back": "LIRR 4:10 PM"}).json()["trip"]["back"] == "LIRR 4:10 PM"
    assert client.post("/api/plans", json={"place": "Nowhere"}).status_code == 400
    assert client.patch("/api/plans/items/999999", json={"packed": True}).status_code == 404
    assert client.delete(f"/api/plans/{trip['id']}").status_code == 200
    assert client.delete(f"/api/plans/{trip['id']}").status_code == 404
    # the kiosk reads but cannot write
    kiosk = TestClient(app)
    kiosk.get("/kiosk?token=" + os.environ["KIOSK_TOKEN"], follow_redirects=False)
    assert kiosk.get("/api/plans").status_code == 200
    assert kiosk.post("/api/plans", json=lisbon(date(2027, 5, 1))).status_code in (401, 403)


def plan(starts: date, today: date, packed: int, total: int = 10, daily: list[dict] | None = None, **extra) -> dict:
    t = {**clean_trip({**lisbon(starts), **extra}), "id": 1}
    return {**t, **trip_status(t, today), "packing": {"total": total, "packed": packed}, "weather": {"daily": daily or [], "current": None}}


def test_the_brief_asks_to_pack_then_says_the_day_and_the_weather_there():
    cache = cache_with(weather=weather())
    morning = datetime(2027, 1, 8, 8, 0, tzinfo=NY)
    sunny = [
        {"date": "2027-01-09", "hi": 61, "lo": 48, "pop": 10, "label": "Partly cloudy"},
        {"date": "2027-01-11", "hi": 58, "lo": 47, "pop": 70, "label": "Rain"},
    ]
    # the day before: an action with what is left, the leg and the forecast at the destination
    act = find(
        build_brief(
            cache, None, None, [], morning.astimezone(UTC), "NYC", trip=plan(date(2027, 1, 9), morning.date(), 7, daily=sunny, depart="TAP 204, 7:35 PM")
        ),
        "trip",
    )
    assert act["kind"] == "action" and act["tone"] == "warn" and act["title"] == "Pack for Lisbon: 3 of 10 left"
    assert act["detail"] == "Lisbon tomorrow, 6 nights. TAP 204, 7:35 PM. Lisbon on Sat: 48° to 61°, partly cloudy."
    # three days out nothing is said; everything packed is a charge reminder
    assert find(build_brief(cache, None, None, [], morning.astimezone(UTC), "NYC", trip=plan(date(2027, 1, 12), morning.date(), 0)), "trip") is None
    done = find(build_brief(cache, None, None, [], morning.astimezone(UTC), "NYC", trip=plan(date(2027, 1, 10), morning.date(), 10)), "trip")
    assert done["title"] == "Packed for Lisbon, charge the portable battery" and done["tone"] == "info"
    # away: a note with the day count, today's weather there and the way home
    day3 = datetime(2027, 1, 11, 8, 0, tzinfo=NY)
    note = find(
        build_brief(
            cache, None, None, [], day3.astimezone(UTC), "NYC", trip=plan(date(2027, 1, 9), day3.date(), 10, daily=sunny, back="TAP 203 lands 2:10 PM")
        ),
        "trip",
    )
    assert note["kind"] == "note" and note["title"] == "Day 3 of 7 in Lisbon"
    assert note["detail"] == "Lisbon today: 47° to 58°, rain, rain likely. Home Friday. TAP 203 lands 2:10 PM."
    last = datetime(2027, 1, 15, 8, 0, tzinfo=NY)
    assert (
        find(build_brief(cache, None, None, [], last.astimezone(UTC), "NYC", trip=plan(date(2027, 1, 9), last.date(), 10)), "trip")["title"]
        == "Last day in Lisbon, home today"
    )
    # the strip carries the packing chip in the two days before, never once everything is packed
    chips = build_attention(cache_with(), None, None, morning.astimezone(UTC), trip=plan(date(2027, 1, 9), morning.date(), 7))
    assert [c["title"] for c in chips if c["source"] == "plans"] == ["Pack for Lisbon: 3 left"]
    assert not [
        c for c in build_attention(cache_with(), None, None, morning.astimezone(UTC), trip=plan(date(2027, 1, 9), morning.date(), 10)) if c["source"] == "plans"
    ]


def test_config_trips_are_added_once_and_stay_deleted(tmp_path):
    from app.config_loader import PlannedTripConfig
    from app.db import Database
    from app.services.plans import CONFIG_KEYS, Plans

    db = Database(str(tmp_path / "cfg.db"))
    settings = get_settings()
    cfg = [
        PlannedTripConfig(
            key="dc", place="Washington", lat=38.9, lon=-77.0, starts=date(2027, 1, 24), ends=date(2027, 1, 29), kind="work", items=["Laptop bag"]
        )
    ]
    plans = Plans(db, settings)
    added = plans.seed_config(cfg)
    assert [t["name"] for t in added] == ["Washington"]
    trip = added[0]
    assert trip["kind"] == "work" and "Laptop bag" in [i["item"] for i in trip["items"]]
    assert trip["packing"]["total"] == len(PACKING["base"]) + len(PACKING["work"]) + 1
    # a restart adds nothing; a delete on the dashboard is not undone by the next restart
    assert Plans(db, settings).seed_config(cfg) == []
    plans.delete(trip["id"])
    assert Plans(db, settings).seed_config(cfg) == [] and db.get_json(CONFIG_KEYS, list) == ["dc"]
    # a new key is picked up; a bad one is skipped and reported, not fatal
    more = [*cfg, PlannedTripConfig(key="bad", place="Nowhere", lat=0, lon=0, starts=date(2027, 3, 2), ends=date(2027, 3, 1))]
    assert Plans(db, settings).seed_config(more) == []
    more = [*cfg, PlannedTripConfig(key="lisbon", place="Lisbon", lat=38.7, lon=-9.1, starts=date(2027, 5, 1), ends=date(2027, 5, 8))]
    assert [t["place"] for t in Plans(db, settings).seed_config(more)] == ["Lisbon"]


def test_the_shipped_config_trips_validate():
    from pathlib import Path

    from app.config_loader import load_dashboard_config

    cfg = load_dashboard_config(Path(__file__).resolve().parents[2] / "config" / "dashboard.yaml")
    keys = [t.key for t in cfg.trips]
    assert len(keys) == len(set(keys))
    for t in cfg.trips:
        assert t.ends >= t.starts and t.place
