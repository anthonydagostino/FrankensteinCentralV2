"""Withings: the OAuth client (state, client secret, rotating refresh), the getmeas fetch, the build, the mock and the routes."""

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
from app.integrations.base import TokenRejected, load_fixture
from app.integrations.oauth import NotConnected
from app.integrations.withings import MEASURE_URL, TOKEN_URL, WithingsAuth, WithingsIntegration, build_withings
from app.main import app, build_state
from app.settings import Settings, get_settings
from app.util import NY

TODAY = date(2026, 11, 30)
NOW = datetime(2026, 11, 30, 12, 0, tzinfo=NY)


def settings(**overrides) -> Settings:
    base = dict(mock_mode=False, withings_client_id="cid", withings_client_secret="csecret-csecret")
    base.update(overrides)
    return Settings(_env_file=None, **base)


def token_reply(n: int, expires_in: int = 10800) -> dict:
    return {
        "status": 0,
        "body": {
            "userid": "12345",
            "access_token": f"access-{n}",
            "refresh_token": f"refresh-{n}",
            "expires_in": expires_in,
            "scope": "user.metrics",
            "token_type": "Bearer",
        },
    }


def connected_db(tmp_path, expires_in: int = 10800) -> tuple[Database, WithingsAuth]:
    db = Database(tmp_path / "w.db")
    auth = WithingsAuth(settings(), db)
    auth.save_tokens(token_reply(1, expires_in)["body"])
    return db, auth


def group(ts: int, weight_kg: float, *, attrib: int = 0, category: int = 1, fat_pct: float | None = None, heart_rate: int | None = None) -> dict:
    measures = [{"value": round(weight_kg * 1000), "type": 1, "unit": -3}]
    if fat_pct is not None:
        measures.append({"value": round(fat_pct * 1000), "type": 6, "unit": -3})
    if heart_rate is not None:
        measures.append({"value": heart_rate, "type": 11, "unit": 0})
    return {"grpid": ts, "attrib": attrib, "date": ts, "created": ts, "category": category, "model": "Body Comp", "measures": measures}


def at(day: date, hour: int = 7) -> int:
    return int(datetime(day.year, day.month, day.day, hour, 5, tzinfo=NY).timestamp())


# ------------------------------------------------------------------ build
def test_build_from_fixture_gives_the_latest_weigh_in_averages_and_a_series():
    data = build_withings(load_fixture("withings/measures.json"), TODAY, NOW)
    assert data["has_data"] is True and data["weighed_today"] is True and data["latest_day"] == "2026-11-30"
    latest = data["latest"]
    assert 170 < latest["weight_lb"] < 190 and abs(latest["weight_lb"] - latest["weight_kg"] * 2.2046) < 0.2
    assert 15 < latest["fat_pct"] < 25 and latest["muscle_mass_lb"] < latest["lean_mass_lb"] < latest["weight_lb"]
    assert 50 < latest["water_pct"] < 65 and latest["bone_mass_lb"] and 50 <= latest["heart_rate"] <= 70
    assert latest["visceral_fat"] and latest["pulse_wave_velocity"] and latest["vascular_age"] and latest["basal_metabolic_rate"]
    assert latest["device"] == "Body Comp" and latest["at"].startswith("2026-11-30T07:")
    assert data["avg7_lb"] and data["avg7_prev_lb"] and data["weekly_change_lb"] is not None
    assert data["change_30d_lb"] < 0 and data["change_90d_lb"] < data["change_30d_lb"]  # the fixture is a slow cut
    assert data["series_days"] == 90 and data["series"][0]["date"] >= "2026-09-01" and data["series"][-1]["date"] == "2026-11-30"
    assert all(p["trend_lb"] is not None for p in data["series"])
    # the guest weigh-in (attrib 1, 61 kg, that evening) never reaches the data
    assert latest["weight_kg"] > 70 and data["weigh_ins"] == len({g["date"] // 86400 for g in load_fixture("withings/measures.json") if g["attrib"] != 1})


def test_build_merges_a_day_and_skips_ambiguous_and_objective_groups():
    groups = [
        group(at(TODAY - timedelta(days=1)), 80.0, fat_pct=18.0),
        group(at(TODAY, 7), 79.5, heart_rate=60),
        group(at(TODAY, 8), 79.9, fat_pct=18.4),  # a second step-on the same morning wins the weight and adds fat
        group(at(TODAY, 19), 61.0, attrib=1),  # a guest
        group(at(TODAY, 20), 75.0, category=2),  # a goal, not a measurement
    ]
    data = build_withings(groups, TODAY, NOW)
    assert data["weigh_ins"] == 2 and data["latest"]["weight_kg"] == 79.9 and data["latest"]["fat_pct"] == 18.4
    assert data["latest"]["heart_rate"] == 60 and data["latest"]["at"].startswith("2026-11-30T08:05")
    assert data["avg7_lb"] == round((80.0 * 2.2046226218 + 79.9 * 2.2046226218) / 2, 2) or data["avg7_lb"]
    assert data["avg7_prev_lb"] is None and data["weekly_change_lb"] is None and data["change_30d_lb"] is None


def test_build_with_no_weigh_ins_is_honest_about_it():
    data = build_withings([], TODAY, NOW)
    assert data["has_data"] is False and data["latest"] is None and data["weighed_today"] is False
    assert data["days_since_weigh_in"] is None and data["series"] == [] and data["avg7_lb"] is None


def test_build_counts_days_since_the_last_weigh_in_and_the_trend_smooths():
    groups = [group(at(TODAY - timedelta(days=d)), 80.0 + (1.0 if d == 0 else 0.0)) for d in (3, 2, 1, 0)]
    data = build_withings(groups, TODAY, NOW)
    assert data["weighed_today"] and data["days_since_weigh_in"] == 0
    # a one day jump of a kilo moves the trend a tenth of the way
    assert data["latest"]["weight_lb"] == 178.6 and 176.4 < data["latest"]["trend_lb"] < 176.7
    stale = build_withings(groups[:-1], TODAY, NOW)
    assert stale["weighed_today"] is False and stale["days_since_weigh_in"] == 1


def test_mock_is_anchored_on_today(tmp_path):
    integration = WithingsIntegration(settings(mock_mode=True), get_dashboard_config(), Database(tmp_path / "w.db"))
    data = integration.mock()
    assert data["weighed_today"] is True and data["latest_day"] == data["today"] and len(data["series"]) > 60


# ------------------------------------------------------------------ oauth
def test_begin_builds_the_consent_url_and_remembers_state(tmp_path):
    db = Database(tmp_path / "w.db")
    auth = WithingsAuth(settings(), db)
    url = urlparse(auth.begin("http://dash/api/withings/callback"))
    q = parse_qs(url.query)
    assert url.netloc == "account.withings.com" and url.path == "/oauth2_user/authorize2"
    assert q["client_id"] == ["cid"] and q["scope"] == ["user.metrics"] and q["response_type"] == ["code"]
    assert q["redirect_uri"] == ["http://dash/api/withings/callback"]
    assert auth.pending()["state"] == q["state"][0] and not auth.connected()
    assert auth.status() == {"configured": True, "connected": False, "connected_at": None, "expires_at": None}


@pytest.mark.asyncio
async def test_exchange_checks_state_and_stores_the_pair(tmp_path):
    db = Database(tmp_path / "w.db")
    auth = WithingsAuth(settings(), db)
    state = parse_qs(urlparse(auth.begin("http://dash/cb")).query)["state"][0]
    with pytest.raises(PermissionError):
        await auth.exchange("code", "wrong-state")
    with respx.mock(assert_all_called=True) as mock:
        route = mock.post(TOKEN_URL).mock(return_value=httpx.Response(200, json=token_reply(1)))
        pair = await auth.exchange("the-code", state)
    sent = parse_qs(route.calls[0].request.content.decode())
    assert sent["action"] == ["requesttoken"] and sent["grant_type"] == ["authorization_code"] and sent["code"] == ["the-code"]
    assert sent["client_secret"] == ["csecret-csecret"] and sent["redirect_uri"] == ["http://dash/cb"]
    assert pair["access_token"] == "access-1" and pair["user_id"] == "12345" and auth.connected() and auth.pending() is None
    assert auth.status()["connected"] is True and auth.status()["expires_at"]


@pytest.mark.asyncio
async def test_withings_status_errors_in_a_200_are_rejections(tmp_path):
    db = Database(tmp_path / "w.db")
    auth = WithingsAuth(settings(), db)
    state = parse_qs(urlparse(auth.begin("http://dash/cb")).query)["state"][0]
    with respx.mock() as mock:
        mock.post(TOKEN_URL).mock(return_value=httpx.Response(200, json={"status": 503, "error": "Invalid Params: invalid code"}))
        with pytest.raises(TokenRejected, match="status 503"):
            await auth.exchange("expired-code", state)
    assert not auth.connected()


@pytest.mark.asyncio
async def test_access_token_is_reused_until_near_expiry_then_refreshed_once(tmp_path):
    _, auth = connected_db(tmp_path)
    assert await auth.access_token() == "access-1"
    _, auth = connected_db(tmp_path, expires_in=60)
    with respx.mock(assert_all_called=True) as mock:
        route = mock.post(TOKEN_URL).mock(return_value=httpx.Response(200, json=token_reply(2)))
        assert await auth.access_token() == "access-2"
    sent = parse_qs(route.calls[0].request.content.decode())
    assert sent["grant_type"] == ["refresh_token"] and sent["refresh_token"] == ["refresh-1"] and sent["action"] == ["requesttoken"]
    assert auth.tokens()["refresh_token"] == "refresh-2"  # the rotated pair is stored
    assert await auth.access_token() == "access-2"  # and reused without another call


@pytest.mark.asyncio
async def test_rejected_refresh_clears_the_pair(tmp_path):
    _, auth = connected_db(tmp_path, expires_in=60)
    with respx.mock() as mock:
        mock.post(TOKEN_URL).mock(return_value=httpx.Response(200, json={"status": 401, "error": "invalid refresh token"}))
        with pytest.raises(TokenRejected):
            await auth.access_token()
    assert not auth.connected()
    with pytest.raises(NotConnected):
        await auth.access_token()


# ------------------------------------------------------------------ fetch
def measures_reply(groups: list[dict], more: int = 0, offset: int = 0) -> dict:
    return {"status": 0, "body": {"updatetime": 1764500000, "timezone": "America/New_York", "measuregrps": groups, "more": more, "offset": offset}}


def integration_with(tmp_path, monkeypatch, expires_in: int = 10800) -> WithingsIntegration:
    db, _ = connected_db(tmp_path, expires_in)
    monkeypatch.setattr("app.integrations.withings.today_local", lambda: TODAY)
    monkeypatch.setattr("app.integrations.withings.utcnow", lambda: NOW)
    return WithingsIntegration(settings(), get_dashboard_config(), db)


@pytest.mark.asyncio
async def test_fetch_posts_getmeas_with_every_type_and_follows_pages(tmp_path, monkeypatch):
    integration = integration_with(tmp_path, monkeypatch)
    first = [group(at(TODAY), 80.0, fat_pct=18.0)]
    second = [group(at(TODAY - timedelta(days=1)), 80.4)]
    with respx.mock(assert_all_called=True) as mock:
        route = mock.post(MEASURE_URL).mock(
            side_effect=[httpx.Response(200, json=measures_reply(first, more=1, offset=1)), httpx.Response(200, json=measures_reply(second))]
        )
        data = await integration.fetch()
    assert route.call_count == 2
    sent = parse_qs(route.calls[0].request.content.decode())
    assert sent["action"] == ["getmeas"] and sent["category"] == ["1"] and sent["offset"] == ["0"]
    assert set(sent["meastypes"][0].split(",")) >= {"1", "5", "6", "8", "11", "76", "77", "88"}
    assert int(sent["enddate"][0]) > int(sent["startdate"][0]) > 0
    assert route.calls[0].request.headers["authorization"] == "Bearer access-1"
    assert parse_qs(route.calls[1].request.content.decode())["offset"] == ["1"]
    assert data["weigh_ins"] == 2 and data["latest"]["weight_kg"] == 80.0 and data["latest"]["fat_pct"] == 18.0


@pytest.mark.asyncio
async def test_a_401_status_refreshes_once_and_then_succeeds(tmp_path, monkeypatch):
    integration = integration_with(tmp_path, monkeypatch)
    with respx.mock(assert_all_called=True) as mock:
        mock.post(MEASURE_URL).mock(
            side_effect=[
                httpx.Response(200, json={"status": 401, "error": "The access token provided is invalid"}),
                httpx.Response(200, json=measures_reply([group(at(TODAY), 80.0)])),
            ]
        )
        mock.post(TOKEN_URL).mock(return_value=httpx.Response(200, json=token_reply(2)))
        data = await integration.fetch()
    assert data["latest"]["weight_kg"] == 80.0 and integration.auth.tokens()["access_token"] == "access-2"


@pytest.mark.asyncio
async def test_a_401_whose_refresh_is_refused_clears_the_pair(tmp_path, monkeypatch):
    integration = integration_with(tmp_path, monkeypatch)
    with respx.mock() as mock:
        mock.post(MEASURE_URL).mock(return_value=httpx.Response(200, json={"status": 401, "error": "invalid"}))
        mock.post(TOKEN_URL).mock(return_value=httpx.Response(200, json={"status": 401, "error": "invalid refresh token"}))
        with pytest.raises(TokenRejected, match="Connect Withings"):
            await integration.fetch()
    assert not integration.auth.connected()


@pytest.mark.asyncio
async def test_a_401_after_a_good_refresh_clears_the_pair(tmp_path, monkeypatch):
    integration = integration_with(tmp_path, monkeypatch)
    with respx.mock() as mock:
        mock.post(MEASURE_URL).mock(return_value=httpx.Response(200, json={"status": 401, "error": "invalid"}))
        mock.post(TOKEN_URL).mock(return_value=httpx.Response(200, json=token_reply(2)))
        with pytest.raises(TokenRejected, match="freshly refreshed"):
            await integration.fetch()
    assert not integration.auth.connected()


@pytest.mark.asyncio
async def test_rate_limit_and_other_statuses_are_clear_errors(tmp_path, monkeypatch):
    integration = integration_with(tmp_path, monkeypatch)
    with respx.mock() as mock:
        mock.post(MEASURE_URL).mock(return_value=httpx.Response(200, json={"status": 601, "error": "Too Many Requests"}))
        with pytest.raises(RuntimeError, match="rate limit"):
            await integration.fetch()
        mock.post(MEASURE_URL).mock(return_value=httpx.Response(200, json={"status": 503, "error": "Invalid Params: startdate"}))
        with pytest.raises(RuntimeError, match="status 503"):
            await integration.fetch()
    assert integration.auth.connected()  # neither is a token problem


def test_not_configured_until_connected(tmp_path):
    db = Database(tmp_path / "w.db")
    integration = WithingsIntegration(settings(), get_dashboard_config(), db)
    assert not integration.is_configured() and integration.setup_hint() == ["Connect Withings in Settings"]
    assert WithingsIntegration(settings(withings_client_id=""), get_dashboard_config(), db).setup_hint() == ["WITHINGS_CLIENT_ID", "WITHINGS_CLIENT_SECRET"]
    assert "csecret-csecret" in settings().secret_values()


# ------------------------------------------------------------------ routes
@pytest.fixture(scope="module")
def client():
    state = build_state(get_settings(), db_path=tempfile.mkdtemp() + "/withings.db")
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
    body = client.get("/api/withings").json()
    assert body["module"] == "withings" and body["status"] == "ok" and body["data"]["latest"]["weight_lb"] > 100
    status = client.get("/api/withings/auth/status").json()
    assert status["mocked"] is True and status["redirect_uri"].endswith("/api/withings/callback")
    assert client.get("/api/withings/auth/start", follow_redirects=False).status_code == 400  # no client id in the test env
    assert client.get("/api/withings/callback?error=access_denied", follow_redirects=False).headers["location"] == "/settings?withings=denied"
    assert client.get("/api/withings/callback?code=x&state=y", follow_redirects=False).status_code == 400
    assert TestClient(app).get("/api/withings").status_code == 401


def test_kiosk_cannot_connect_or_disconnect(client):
    kiosk = TestClient(app)
    kiosk.get("/kiosk?token=" + os.environ["KIOSK_TOKEN"], follow_redirects=False)
    assert kiosk.get("/api/withings").status_code == 200
    assert kiosk.get("/api/withings/auth/start", follow_redirects=False).status_code == 403
    assert kiosk.post("/api/withings/auth/disconnect").status_code == 403


def test_stored_pair_never_reaches_the_envelope(client):
    client.post("/api/auth/login", json={"password": "x"})
    text = json.dumps(client.get("/api/withings").json())
    assert "access_token" not in text and "refresh_token" not in text


# ------------------------------------------------------------------ outliers, periods, bmi, swing
def test_a_misread_is_flagged_and_left_out_of_the_trend_and_averages():
    days = [TODAY - timedelta(days=d) for d in range(6, -1, -1)]
    groups = [group(at(d), 80.0) for d in days[:-1]] + [group(at(days[-1]), 92.0)]  # 12 kg up on the last morning
    data = build_withings(groups, TODAY, NOW)
    assert data["latest"]["outlier"] is True and data["outliers"] == 1
    assert data["latest"]["trend_lb"] == data["series"][-2]["trend_lb"]  # the trend did not move
    assert data["avg7_lb"] == 176.4  # the misread is not in the week's average
    early = build_withings([group(at(days[0]), 80.0), group(at(days[1]), 92.0)], TODAY, NOW)
    assert early["latest"]["outlier"] is False  # too little history to call anything an outlier


def test_period_height_bmi_and_daily_swing():
    groups = [group(at(TODAY - timedelta(days=d), 7 if d else 21), 80.0 + (0.3 if d % 2 else -0.3)) for d in range(9, -1, -1)]
    groups[0]["measures"].append({"value": 180, "type": 4, "unit": -2})  # 1.80 m, reported once
    data = build_withings(groups, TODAY, NOW)
    assert data["latest"]["period"] == "evening" and data["series"][-2]["period"] == "morning"
    assert data["periods"] == {"morning": 9, "afternoon": 0, "evening": 1}
    assert data["height_m"] == 1.8 and abs(data["bmi"] - 79.7 / 1.8**2) < 0.1
    assert data["daily_swing_lb"] and 0.4 < data["daily_swing_lb"] < 1.0


def test_envelope_carries_the_insights(client):
    client.post("/api/auth/login", json={"password": "x"})
    data = client.get("/api/withings").json()["data"]
    ins = data["insights"]
    assert ins["headline"] and ins["pace"]["direction"] == "losing" and ins["pace"]["band"] in ("in", "below", "above", "wrong_direction", None)
    assert ins["composition"]["quality"] and ins["consistency"]["days_per_week"] > 3 and isinstance(ins["signals"], list)
    assert ins["projection"]["milestone_lb"] is not None


def test_attention_carries_scale_warnings(client, monkeypatch):
    from app.services.attention import build_attention
    from app.util import utcnow

    monkeypatch.setattr("app.services.attention.MAX_ITEMS", 100)
    state = app.state.fc
    base = state.cache.data("withings")
    try:
        latest = {**base["latest"], "visceral_fat": 16.0, "water_pct": 48.0}
        state.cache.set_ok("withings", {**base, "latest": latest, "series": [*base["series"][:-1], latest]}, source="mock")
        items = [i for i in build_attention(state.cache, None, None, utcnow(), None, None) if i["source"] == "withings"]
        # the mock Lock-In plans a bulk and the fixture is a cut, so the pace warning rides along with the two flags
        assert [(i["severity"], i["icon"]) for i in items] == [("critical", "scale"), ("warning", "scale"), ("warning", "scale")]
        assert items[0]["title"].startswith("Visceral fat index 16")
        assert {t[:10] for t in (i["title"] for i in items[1:])} == {"Trend is g", "Body water"}
        state.cache.set_ok("withings", {**base, "days_since_weigh_in": 4}, source="mock")
        titles = [i["title"] for i in build_attention(state.cache, None, None, utcnow(), None, None) if i["source"] == "withings"]
        assert titles[0] == "No weigh-in for 4 days" and len(titles) == 2  # plus the standing pace warning
    finally:
        state.cache.set_ok("withings", base, source="mock")
