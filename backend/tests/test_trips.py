"""Places visited: the globe's pins. Rows are cities with coordinates, dates, companions and notes."""

from __future__ import annotations

import os

import pytest
from fastapi.testclient import TestClient

from app import auth as authlib
from app.main import app, build_state
from app.settings import get_settings
from app.state import AppState


@pytest.fixture(scope="module")
def state(tmp_path_factory: pytest.TempPathFactory) -> AppState:
    return build_state(get_settings(), db_path=str(tmp_path_factory.mktemp("db") / "trips.db"))


@pytest.fixture
def client(state: AppState) -> TestClient:
    app.state.fc = state
    authlib._attempts.clear()  # other modules' logins count against the 5 per minute limiter
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"password": "x"}).status_code == 200
    return c


def test_kiosk_can_read_but_not_write(state: AppState) -> None:
    app.state.fc = state
    kiosk = TestClient(app)
    kiosk.get("/kiosk?token=" + os.environ["KIOSK_TOKEN"], follow_redirects=False)
    assert kiosk.get("/api/trips").status_code == 200
    assert kiosk.post("/api/trips", json={"place": "Rome", "country": "Italy", "lat": 41.9, "lon": 12.5}).status_code in (401, 403)


def test_mock_mode_seeds_demo_visits_once(state: AppState) -> None:
    before = state.trips.all()
    assert len(before) >= 3
    state.trips.delete(before[0]["id"])
    state.trips.seed_demo()
    assert len(state.trips.all()) == len(before) - 1  # a deleted demo visit stays deleted


def test_envelope_lists_pins_and_countries(client: TestClient) -> None:
    body = client.get("/api/trips").json()
    assert body["module"] == "trips" and body["status"] == "ok"
    data = body["data"]
    assert data["places"] == len(data["visits"])
    assert "Mexico" in data["countries"]
    pin = data["visits"][0]
    assert {"place", "country", "lat", "lon", "started", "ended", "companions", "notes"} <= set(pin)


def test_add_a_city_not_a_country(client: TestClient) -> None:
    res = client.post(
        "/api/trips",
        json={
            "place": "Barcelona",
            "region": "Catalonia",
            "country": "Spain",
            "country_code": "es",
            "lat": 41.38879,
            "lon": 2.15899,
            "started": "2025-06-12",
            "ended": "2025-06-18",
            "companions": "Ayla",
            "notes": "Tapas.",
        },
    )
    assert res.status_code == 200, res.text
    visit = res.json()["visit"]
    assert visit["place"] == "Barcelona" and visit["country_code"] == "ES"
    assert visit["lat"] == 41.38879 and visit["lon"] == 2.15899


def test_rejects_bad_coordinates_and_dates(client: TestClient) -> None:
    assert client.post("/api/trips", json={"place": "Nowhere", "country": "X"}).status_code == 400
    assert client.post("/api/trips", json={"place": "Nowhere", "country": "X", "lat": 95, "lon": 0}).status_code == 400
    res = client.post("/api/trips", json={"place": "Rome", "country": "Italy", "lat": 41.9, "lon": 12.5, "started": "2025-06-18", "ended": "2025-06-12"})
    assert res.status_code == 400 and "before" in res.json()["detail"]
    res = client.post("/api/trips", json={"place": "Rome", "country": "Italy", "lat": 41.9, "lon": 12.5, "started": "June 2025"})
    assert res.status_code == 400


def test_patch_keeps_unmentioned_fields(client: TestClient) -> None:
    visit = client.post("/api/trips", json={"place": "Lisbon", "country": "Portugal", "lat": 38.7, "lon": -9.1, "companions": "Solo"}).json()["visit"]
    res = client.patch(f"/api/trips/{visit['id']}", json={"notes": "Pastéis de nata every morning.", "started": "2024-05-01"})
    assert res.status_code == 200
    updated = res.json()["visit"]
    assert updated["companions"] == "Solo" and updated["notes"].startswith("Pastéis") and updated["started"] == "2024-05-01"
    assert client.patch("/api/trips/999999", json={"notes": "x"}).status_code == 404


def test_delete(client: TestClient) -> None:
    visit = client.post("/api/trips", json={"place": "Tokyo", "country": "Japan", "lat": 35.7, "lon": 139.7}).json()["visit"]
    assert client.delete(f"/api/trips/{visit['id']}").status_code == 200
    assert client.delete(f"/api/trips/{visit['id']}").status_code == 404
    assert all(v["id"] != visit["id"] for v in client.get("/api/trips").json()["data"]["visits"])


def test_place_search_uses_fixture_in_mock_mode(client: TestClient) -> None:
    hits = client.get("/api/trips/places", params={"q": "barc"}).json()["places"]
    assert hits and hits[0]["name"] == "Barcelona" and hits[0]["country_code"] == "ES"
    assert isinstance(hits[0]["lat"], float) and isinstance(hits[0]["lon"], float)
    assert client.get("/api/trips/places", params={"q": "reykjav"}).json()["places"][0]["name"] == "Reykjavík"
    assert client.get("/api/trips/places", params={"q": "b"}).json() == {"places": [], "error": None}


def test_place_search_reports_a_failed_lookup(state: AppState, monkeypatch: pytest.MonkeyPatch) -> None:
    import asyncio

    from app.services import trips as mod

    monkeypatch.setattr(state.trips.settings, "mock_trips", False)
    monkeypatch.setattr(state.trips.settings, "mock_mode", False)

    async def boom(*_: object, **__: object) -> object:
        raise ConnectionError("Open-Meteo geocoding unreachable: ConnectError")

    monkeypatch.setattr(mod, "request", boom)
    out = asyncio.run(state.trips.search_places("barcelona"))
    assert out["places"] == [] and out["error"] and "coordinates" in out["error"]
