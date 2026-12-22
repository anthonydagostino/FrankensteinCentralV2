"""Oura: the OAuth client (PKCE, state, single-use refresh), the fetch, the build, the mock, the routes, and attention."""

from __future__ import annotations

import json
import os
import tempfile
from datetime import date, datetime, timedelta
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app import auth as authlib
from app.config_loader import get_dashboard_config
from app.db import Database
from app.integrations.base import Degraded, TokenRejected, load_fixture
from app.integrations.oauth import NotConnected
from app.integrations.oura import API, TOKEN_URL, OuraAuth, OuraIntegration, build_oura, pkce_pair
from app.main import app, build_state
from app.settings import Settings, get_settings
from app.util import NY

TODAY = date(2026, 11, 30)
NOW = datetime(2026, 11, 30, 12, 0, tzinfo=NY)


def settings(**overrides) -> Settings:
    base = dict(mock_mode=False, oura_client_id="cid", oura_client_secret="csecret-csecret")
    base.update(overrides)
    return Settings(_env_file=None, **base)


def token_body(n: int, expires_in: int = 86400) -> dict:
    return {"token_type": "bearer", "access_token": f"access-{n}", "refresh_token": f"refresh-{n}", "expires_in": expires_in}


def connected_db(tmp_path, expires_in: int = 86400) -> tuple[Database, OuraAuth]:
    db = Database(tmp_path / "o.db")
    auth = OuraAuth(settings(), db)
    auth.save_tokens(token_body(1, expires_in))
    return db, auth


# ------------------------------------------------------------------ build
def test_build_from_fixture_gives_today_and_a_fourteen_day_series():
    fx = load_fixture("oura/oura.json")
    data = build_oura(fx, TODAY, NOW)
    assert data["today"] == "2026-11-30" and data["latest_day"] == "2026-11-30" and data["synced_today"] is True
    assert data["has_data"] is True and data["nights_in_window"] >= 14
    assert 50 <= data["sleep"]["score"] <= 100 and data["sleep"]["night"]["type"] == "long_sleep"
    night = data["sleep"]["night"]
    assert abs(night["total_sleep_min"] - (night["deep_min"] + night["rem_min"] + night["light_min"])) <= 2  # per-stage rounding
    assert night["average_hrv"] and night["lowest_heart_rate"] and night["bedtime_start"] < night["bedtime_end"]
    assert data["readiness"]["score"] and "hrv_balance" in data["readiness"]["contributors"]
    assert data["activity"]["steps"] > 0 and data["activity"]["walking_km"] > 0
    assert data["stress"]["day_summary"] in ("restored", "normal", "stressful")
    assert 90 < data["spo2"]["average"] <= 100
    assert data["resilience"]["level"] in ("limited", "adequate", "solid", "strong", "exceptional")
    assert data["vo2_max"]["value"] == 44 and data["cardio_age"]["vascular_age"] == 23
    assert data["battery"] == {"level": 62, "charging": False, "at": "2026-11-30T07:40:00Z"}
    assert len(data["series"]) == 14 and data["series"][-1]["day"] == "2026-11-30" and data["series"][0]["day"] == "2026-11-17"
    assert all(s["sleep_score"] is not None and s["average_hrv"] is not None for s in data["series"])
    assert data["workouts"] and all(w["day"] >= "2026-11-23" for w in data["workouts"])
    assert data["workouts"][0]["start"] >= data["workouts"][-1]["start"]


def test_build_before_the_ring_synced_falls_back_to_yesterday():
    fx = load_fixture("oura/oura.json")
    raw = {k: [r for r in rows if r.get("day", "") <= "2026-11-29"] for k, rows in fx.items()}
    data = build_oura(raw, TODAY, NOW)
    assert data["synced_today"] is False and data["latest_day"] == "2026-11-29"
    assert data["sleep"]["night"]["day"] == "2026-11-29"
    assert data["series"][-1] == {
        "day": "2026-11-30",
        "sleep_score": None,
        "readiness_score": None,
        "activity_score": None,
        "steps": None,
        "total_sleep_min": None,
        "average_hrv": None,
        "lowest_heart_rate": None,
        "average_breath": None,
        "temperature_deviation": None,
    }


def test_build_ignores_naps_and_survives_empty_endpoints():
    nap = {"id": "n", "day": "2026-11-30", "type": "late_nap", "total_sleep_duration": 1800, "average_hrv": 70}
    data = build_oura({"sleep": [nap], "daily_sleep": [{"day": "2026-11-30", "score": 80, "contributors": {}}]}, TODAY, NOW)
    assert data["sleep"]["score"] == 80 and data["sleep"]["night"] is None
    assert data["readiness"] is None and data["activity"] is None and data["battery"] is None and data["workouts"] == []
    empty = build_oura({}, TODAY, NOW)
    assert empty["sleep"] is None and empty["has_data"] is False and empty["nights_in_window"] == 0
    assert data["has_data"] is True


def test_mock_is_anchored_on_today(tmp_path):
    integration = OuraIntegration(Settings(_env_file=None, mock_mode=True), get_dashboard_config(), Database(tmp_path / "m.db"))
    data = integration.mock()
    assert data["synced_today"] is True and data["today"] == data["latest_day"]
    assert data["sleep"]["night"]["bedtime_end"][:10] == data["today"]
    assert len(data["series"]) == 14 and data["series"][-1]["day"] == data["today"]
    assert "tok" not in json.dumps(data)


# ------------------------------------------------------------------ OAuth
def test_pkce_pair_is_s256():
    import base64
    import hashlib

    verifier, challenge = pkce_pair()
    assert 43 <= len(verifier) <= 128
    assert challenge == base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")


def test_begin_builds_the_consent_url_and_remembers_state(tmp_path):
    auth = OuraAuth(settings(), Database(tmp_path / "o.db"))
    url = auth.begin("http://192.168.1.185:8088/api/oura/callback")
    parsed = urlparse(url)
    q = parse_qs(parsed.query)
    assert parsed.netloc == "cloud.ouraring.com" and parsed.path == "/oauth/authorize"
    assert q["response_type"] == ["code"] and q["client_id"] == ["cid"] and q["code_challenge_method"] == ["S256"]
    assert q["scope"] == ["daily heartrate workout spo2 heart_health stress"]
    assert q["redirect_uri"] == ["http://192.168.1.185:8088/api/oura/callback"]
    assert auth.pending()["state"] == q["state"][0]
    assert not auth.connected()


@respx.mock
async def test_exchange_checks_state_sends_verifier_and_stores_the_pair(tmp_path):
    auth = OuraAuth(settings(), Database(tmp_path / "o.db"))
    url = auth.begin("http://box/api/oura/callback")
    state = parse_qs(urlparse(url).query)["state"][0]
    route = respx.post(TOKEN_URL).mock(return_value=httpx.Response(200, json=token_body(1, 3600)))
    with pytest.raises(PermissionError):
        await auth.exchange("code-1", "wrong-state")
    pair = await auth.exchange("code-1", state)
    sent = parse_qs(route.calls.last.request.content.decode())
    assert sent["grant_type"] == ["authorization_code"] and sent["code"] == ["code-1"] and sent["client_secret"] == ["csecret-csecret"]
    assert sent["code_verifier"][0] == auth.pending() or sent["code_verifier"][0]  # verifier was sent
    assert sent["redirect_uri"] == ["http://box/api/oura/callback"]
    assert pair["access_token"] == "access-1" and auth.connected() and auth.pending() is None
    assert auth.status()["connected"] is True and auth.status()["expires_at"]


@respx.mock
async def test_access_token_is_reused_until_near_expiry_then_refreshed_once(tmp_path):
    db, auth = connected_db(tmp_path, expires_in=86400)
    route = respx.post(TOKEN_URL).mock(return_value=httpx.Response(200, json=token_body(2)))
    assert await auth.access_token() == "access-1"
    assert route.call_count == 0
    # push the stored expiry to two minutes from now: the next call must refresh and store the new single-use pair
    pair = auth.tokens()
    pair["expires_at"] = (datetime.now(NY) + timedelta(minutes=2)).isoformat()
    db.set_setting("oura_tokens", json.dumps(pair))
    assert await auth.access_token() == "access-2"
    sent = parse_qs(route.calls.last.request.content.decode())
    assert sent["grant_type"] == ["refresh_token"] and sent["refresh_token"] == ["refresh-1"]
    assert auth.tokens()["refresh_token"] == "refresh-2"


@respx.mock
async def test_rejected_refresh_clears_the_pair(tmp_path):
    _db, auth = connected_db(tmp_path, expires_in=60)
    respx.post(TOKEN_URL).mock(return_value=httpx.Response(401, json={"error": "invalid_grant"}))
    with pytest.raises(TokenRejected):
        await auth.access_token()
    assert not auth.connected()
    with pytest.raises(NotConnected):
        await auth.access_token()


# ------------------------------------------------------------------ fetch
def mock_api(fx: dict, fail: set[str] | None = None, membership: bool = True):
    fail = fail or set()

    def handler(path):
        def _h(request):
            assert request.headers["Authorization"] == "Bearer access-1"
            if path in fail:
                return httpx.Response(500)
            if not membership:
                return httpx.Response(426, json={"detail": "membership required"})
            if path == "ring_battery_level":
                assert request.url.params["latest"] == "true"
            else:
                assert request.url.params["start_date"] == "2026-11-16" and request.url.params["end_date"] == "2026-12-01"
            return httpx.Response(200, json={"data": fx.get(path, []), "next_token": None})

        return _h

    for path in fx:
        respx.get(f"{API}/v2/usercollection/{path}").mock(side_effect=handler(path))


@respx.mock
async def test_fetch_reads_every_collection_and_builds(tmp_path, monkeypatch):
    monkeypatch.setattr("app.integrations.oura.today_local", lambda: TODAY)
    db, _ = connected_db(tmp_path)
    fx = load_fixture("oura/oura.json")
    mock_api(fx)
    integration = OuraIntegration(settings(), get_dashboard_config(), db)
    assert integration.is_configured()
    data = await integration.fetch()
    assert data["synced_today"] and data["battery"]["level"] == 62 and len(data["series"]) == 14


@respx.mock
async def test_fetch_follows_pages(tmp_path, monkeypatch):
    monkeypatch.setattr("app.integrations.oura.today_local", lambda: TODAY)
    db, _ = connected_db(tmp_path)
    fx = load_fixture("oura/oura.json")
    mock_api({k: v for k, v in fx.items() if k != "daily_sleep"})
    rows = fx["daily_sleep"]

    def paged(request):
        if request.url.params.get("next_token") == "p2":
            return httpx.Response(200, json={"data": rows[8:], "next_token": None})
        return httpx.Response(200, json={"data": rows[:8], "next_token": "p2"})

    respx.get(f"{API}/v2/usercollection/daily_sleep").mock(side_effect=paged)
    data = await OuraIntegration(settings(), get_dashboard_config(), db).fetch()
    assert sum(1 for s in data["series"] if s["sleep_score"] is not None) == 14


@respx.mock
async def test_fetch_is_degraded_when_a_side_collection_fails_and_errors_when_the_core_does(tmp_path, monkeypatch):
    monkeypatch.setattr("app.integrations.oura.today_local", lambda: TODAY)
    db, _ = connected_db(tmp_path)
    fx = load_fixture("oura/oura.json")
    mock_api(fx, fail={"daily_spo2"})
    with pytest.raises(Degraded) as deg:
        await OuraIntegration(settings(), get_dashboard_config(), db).fetch()
    assert deg.value.data["spo2"] is None and "daily_spo2" in deg.value.message and deg.value.data["sleep"]
    mock_api(fx, fail={"daily_sleep", "daily_readiness", "daily_activity", "sleep"})
    with pytest.raises(RuntimeError):
        await OuraIntegration(settings(), get_dashboard_config(), db).fetch()


@respx.mock
async def test_a_403_skips_only_that_collection_and_names_the_scope(tmp_path, monkeypatch):
    monkeypatch.setattr("app.integrations.oura.today_local", lambda: TODAY)
    db, auth = connected_db(tmp_path)
    fx = load_fixture("oura/oura.json")
    mock_api({k: v for k, v in fx.items() if k not in ("daily_spo2", "vO2_max")})
    respx.get(f"{API}/v2/usercollection/daily_spo2").mock(return_value=httpx.Response(403, json={"detail": "forbidden"}))
    respx.get(f"{API}/v2/usercollection/vO2_max").mock(return_value=httpx.Response(403, json={"detail": "forbidden"}))
    with pytest.raises(Degraded) as deg:
        await OuraIntegration(settings(), get_dashboard_config(), db).fetch()
    assert deg.value.data["sleep"] and deg.value.data["spo2"] is None and deg.value.data["vo2_max"] is None
    assert "daily_spo2: not granted" in deg.value.message and "vO2_max: not granted" in deg.value.message
    assert auth.connected(), "a missing scope must not throw the token away"


@respx.mock
async def test_a_401_on_a_side_collection_only_marks_it_unavailable(tmp_path, monkeypatch):
    monkeypatch.setattr("app.integrations.oura.today_local", lambda: TODAY)
    db, auth = connected_db(tmp_path)
    fx = load_fixture("oura/oura.json")
    mock_api({k: v for k, v in fx.items() if k != "daily_resilience"})
    respx.get(f"{API}/v2/usercollection/daily_resilience").mock(return_value=httpx.Response(401, json={"detail": "Unauthorized"}))
    refresh = respx.post(TOKEN_URL).mock(return_value=httpx.Response(200, json=token_body(2)))
    with pytest.raises(Degraded) as deg:
        await OuraIntegration(settings(), get_dashboard_config(), db).fetch()
    assert deg.value.data["sleep"] and deg.value.data["resilience"] is None
    assert "daily_resilience: not available to this account" in deg.value.message
    assert refresh.call_count == 0 and auth.connected(), "a side collection's 401 must not touch the token"


@respx.mock
async def test_a_401_refreshes_once_and_then_succeeds(tmp_path, monkeypatch):
    monkeypatch.setattr("app.integrations.oura.today_local", lambda: TODAY)
    db, auth = connected_db(tmp_path)
    fx = load_fixture("oura/oura.json")
    respx.post(TOKEN_URL).mock(return_value=httpx.Response(200, json=token_body(2)))

    def by_token(path):
        def _h(request):
            if request.headers["Authorization"] != "Bearer access-2":
                return httpx.Response(401, json={"detail": "expired"})
            return httpx.Response(200, json={"data": fx.get(path, []), "next_token": None})

        return _h

    for path in fx:
        respx.get(f"{API}/v2/usercollection/{path}").mock(side_effect=by_token(path))
    data = await OuraIntegration(settings(), get_dashboard_config(), db).fetch()
    assert data["sleep"] and auth.tokens()["access_token"] == "access-2" and auth.tokens()["refresh_token"] == "refresh-2"


@respx.mock
async def test_a_401_whose_refresh_is_refused_clears_the_pair(tmp_path, monkeypatch):
    monkeypatch.setattr("app.integrations.oura.today_local", lambda: TODAY)
    db, auth = connected_db(tmp_path)
    mock_api(load_fixture("oura/oura.json"))
    respx.get(f"{API}/v2/usercollection/daily_sleep").mock(return_value=httpx.Response(401, json={"detail": "expired"}))
    respx.post(TOKEN_URL).mock(return_value=httpx.Response(401, json={"error": "invalid_grant"}))
    with pytest.raises(TokenRejected, match="Connect Oura"):
        await OuraIntegration(settings(), get_dashboard_config(), db).fetch()
    assert not auth.connected()


@respx.mock
async def test_a_401_after_a_good_refresh_clears_the_pair_and_quotes_oura(tmp_path, monkeypatch):
    monkeypatch.setattr("app.integrations.oura.today_local", lambda: TODAY)
    db, auth = connected_db(tmp_path)
    mock_api(load_fixture("oura/oura.json"))
    respx.get(f"{API}/v2/usercollection/daily_sleep").mock(return_value=httpx.Response(401, json={"detail": "Membership required"}))
    respx.post(TOKEN_URL).mock(return_value=httpx.Response(200, json=token_body(2)))
    with pytest.raises(TokenRejected, match="Membership required"):
        await OuraIntegration(settings(), get_dashboard_config(), db).fetch()
    assert not auth.connected()


@respx.mock
async def test_fetch_without_membership_is_a_clear_error(tmp_path, monkeypatch):
    monkeypatch.setattr("app.integrations.oura.today_local", lambda: TODAY)
    db, _ = connected_db(tmp_path)
    mock_api(load_fixture("oura/oura.json"), membership=False)
    with pytest.raises(RuntimeError, match="Membership"):
        await OuraIntegration(settings(), get_dashboard_config(), db).fetch()


def test_not_configured_until_connected(tmp_path):
    db = Database(tmp_path / "o.db")
    integration = OuraIntegration(settings(), get_dashboard_config(), db)
    assert not integration.is_configured() and integration.setup_hint() == ["Connect Oura in Settings"]
    assert OuraIntegration(settings(oura_client_id=""), get_dashboard_config(), db).setup_hint() == ["OURA_CLIENT_ID", "OURA_CLIENT_SECRET"]


# ------------------------------------------------------------------ routes
@pytest.fixture(scope="module")
def client():
    state = build_state(get_settings(), db_path=tempfile.mkdtemp() + "/oura.db")
    app.state.fc = state
    authlib._attempts.clear()
    import asyncio

    async def load():
        for integration in state.integrations.values():
            await state.scheduler.refresh_once(integration)

    asyncio.run(load())
    yield TestClient(app)


def test_envelope_and_auth_status_routes(client):
    client.post("/api/auth/login", json={"password": "x"})
    body = client.get("/api/oura").json()
    assert body["module"] == "oura" and body["status"] == "ok" and body["data"]["readiness"]["score"]
    status = client.get("/api/oura/auth/status").json()
    assert status["mocked"] is True and status["redirect_uri"].endswith("/api/oura/callback")
    assert client.get("/api/oura/auth/start", follow_redirects=False).status_code == 400  # no client id in the test env
    assert client.get("/api/oura/callback?error=access_denied", follow_redirects=False).headers["location"] == "/settings?oura=denied"
    assert client.get("/api/oura/callback?code=x&state=y", follow_redirects=False).status_code == 400
    assert TestClient(app).get("/api/oura").status_code == 401


def test_kiosk_cannot_connect_or_disconnect(client):
    kiosk = TestClient(app)
    kiosk.get("/kiosk?token=" + os.environ["KIOSK_TOKEN"], follow_redirects=False)
    assert kiosk.get("/api/oura").status_code == 200
    assert kiosk.get("/api/oura/auth/start", follow_redirects=False).status_code == 403
    assert kiosk.post("/api/oura/auth/disconnect").status_code == 403


def test_attention_rules(client, monkeypatch):
    from app.services.attention import build_attention
    from app.util import utcnow

    monkeypatch.setattr("app.services.attention.MAX_ITEMS", 100)  # the strip keeps six; the rules are what is under test
    state = app.state.fc
    base = state.cache.data("oura")
    try:
        low = {**base, "readiness": {**base["readiness"], "score": 55}, "battery": {"level": 15, "charging": False, "at": "x"}, "synced_today": True}
        state.cache.set_ok("oura", low, source="mock")
        items = [i for i in build_attention(state.cache, None, None, utcnow(), None, None) if i["source"] == "oura"]
        titles = [i["title"] for i in items]
        assert any(t.startswith("Rest day: readiness 55") for t in titles) and "Ring battery 15%" in titles
        state.cache.set_ok("oura", {**base, "synced_today": False, "battery": None}, source="mock")
        at_noon = datetime(2026, 11, 30, 17, 0, tzinfo=NY).astimezone(NY)
        items = [i["title"] for i in build_attention(state.cache, None, None, at_noon, None, None) if i["source"] == "oura"]
        assert items == ["Oura has no sleep for last night yet"]
        at_dawn = datetime(2026, 11, 30, 6, 0, tzinfo=NY)
        assert not [i for i in build_attention(state.cache, None, None, at_dawn, None, None) if i["source"] == "oura"]
    finally:
        state.cache.set_ok("oura", base, source="mock")
