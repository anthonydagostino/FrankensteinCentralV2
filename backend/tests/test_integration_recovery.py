"""How each integration behaves when its service is half broken: keep what is known, throw away only what is dead."""

from __future__ import annotations

import asyncio
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest
import respx

from app.cache import Cache
from app.config_loader import get_dashboard_config
from app.db import Database
from app.integrations.base import Degraded, TokenRejected, load_fixture
from app.integrations.calendar_ics import CalendarIntegration, build_output
from app.integrations.docker_proxy import build_container
from app.integrations.firefly import FireflyIntegration
from app.integrations.mta import FEED_FOR_ROUTE, MTAIntegration, feed_route, stations
from app.integrations.mta import parse_alerts as subway_alerts
from app.integrations.njtransit import NJTransitIntegration
from app.integrations.oauth import NotConnected
from app.integrations.oura import TOKEN_URL as OURA_TOKEN_URL
from app.integrations.plex import DISCOVERY_TTL, PlexIntegration
from app.integrations.weather import WeatherIntegration, _shift_forecast_dates, parse_forecast
from app.integrations.withings import TOKEN_URL as WITHINGS_TOKEN_URL
from app.integrations.withings import build_withings
from app.services.fitness.settings import FitnessSettings
from app.services.modes.calendar_tags import from_cache
from app.services.modes.manager import ModeManager
from app.services.modes.reactions import DEFAULTS, is_urgent, validate_table
from app.services.modes.settings import ModeSettings, load_mode_settings
from app.services.scale import scale_insights
from app.util import NY, utcnow

from .conftest import live_settings
from .test_oura import connected_db as oura_db
from .test_plex_discovery import SHARED, _mock_server
from .test_smarthome import STATES, URL, live
from .test_transit import mock_api as mock_njt
from .test_transit import settings as njt_settings
from .test_withings import NOW, TODAY, at, connected_db, group, token_reply


# ------------------------------------------------------------------ OAuth: when to forget a sign-in
@respx.mock
@pytest.mark.parametrize("status", [601, 522])
async def test_withings_being_busy_keeps_the_sign_in(tmp_path, status):
    _, auth = connected_db(tmp_path, expires_in=60)
    respx.post(WITHINGS_TOKEN_URL).mock(return_value=httpx.Response(200, json={"status": status, "error": "busy"}))
    with pytest.raises(ConnectionError):
        await auth.access_token()
    assert auth.connected()


@respx.mock
async def test_a_wrong_oura_client_secret_keeps_the_sign_in_and_names_the_setting(tmp_path):
    _, auth = oura_db(tmp_path, expires_in=60)
    respx.post(OURA_TOKEN_URL).mock(return_value=httpx.Response(401, json={"error": "invalid_client"}))
    with pytest.raises(PermissionError, match="OURA_CLIENT_SECRET"):
        await auth.access_token()
    assert auth.connected()


@respx.mock
async def test_a_disconnect_during_a_refresh_stands(tmp_path):
    _, auth = connected_db(tmp_path, expires_in=60)

    def reply(_request):
        auth.clear()
        return httpx.Response(200, json=token_reply(2))

    respx.post(WITHINGS_TOKEN_URL).mock(side_effect=reply)
    with pytest.raises(NotConnected):
        await auth.access_token()
    assert not auth.connected()


@respx.mock
async def test_a_reconnect_during_a_refresh_wins_over_its_answer(tmp_path):
    _, auth = connected_db(tmp_path, expires_in=60)

    def reply(_request):
        auth.save_tokens(token_reply(9)["body"])
        return httpx.Response(200, json={"status": 401, "error": "used"})

    respx.post(WITHINGS_TOKEN_URL).mock(side_effect=reply)
    with pytest.raises(TokenRejected):
        await auth.access_token()
    assert auth.tokens()["refresh_token"] == "refresh-9"


@respx.mock
async def test_a_refresh_keeps_the_day_the_account_was_connected(tmp_path):
    _, auth = connected_db(tmp_path, expires_in=60)
    pair = auth.tokens()
    auth.save_tokens({**token_reply(1, 60)["body"]}, connected_at="2026-01-02T03:04:05+00:00")
    respx.post(WITHINGS_TOKEN_URL).mock(return_value=httpx.Response(200, json=token_reply(2)))
    await auth.access_token()
    assert pair and auth.tokens()["connected_at"] == "2026-01-02T03:04:05+00:00"


# ------------------------------------------------------------------ the scale
def readings(weights: list[float], last: date = TODAY) -> list[dict]:
    first = last - timedelta(days=len(weights) - 1)
    return [group(at(first + timedelta(days=n)), w) for n, w in enumerate(weights)]


def test_a_day_with_only_a_heart_rate_is_not_a_weigh_in():
    raw = readings([80.0] * 5, TODAY - timedelta(days=1))
    pulse = group(at(TODAY), 0, heart_rate=60)
    pulse["measures"] = [m for m in pulse["measures"] if m["type"] == 11]
    raw.append(pulse)
    data = build_withings(raw, TODAY, NOW)
    assert data["weighed_today"] is False and data["latest"]["weight_kg"] == 80.0
    assert scale_insights(data, None, FitnessSettings(), TODAY) is not None


def test_a_new_weight_that_holds_restarts_the_trend():
    moved = build_withings(readings([80.0] * 6 + [90.0, 90.2, 89.9, 90.1]), TODAY, NOW)
    assert moved["outliers"] == 0 and abs(moved["series"][-1]["trend_lb"] - 198.5) < 1
    misread = build_withings(readings([80.0] * 6 + [90.0, 80.1, 80.0]), TODAY, NOW)
    assert misread["outliers"] == 1 and abs(misread["series"][-1]["trend_lb"] - 176.4) < 1


# ------------------------------------------------------------------ calendar
calendar_settings = live_settings(gcal_ics_primary="https://cal.test/one.ics", gcal_ics_second="https://cal.test/two.ics")


@respx.mock
async def test_a_feed_that_fails_keeps_its_last_events():
    respx.get("https://cal.test/one.ics").mock(return_value=httpx.Response(200, text=load_fixture("calendar/personal.ics")))
    two = respx.get("https://cal.test/two.ics").mock(return_value=httpx.Response(200, text=load_fixture("calendar/second.ics")))
    integration = CalendarIntegration(calendar_settings(), get_dashboard_config())
    before = await integration.fetch()
    two.mock(return_value=httpx.Response(500))
    with pytest.raises(Degraded) as exc:
        await integration.fetch()
    names = [[e["title"] for d in data["days"] for e in d["events"]] for data in (before, exc.value.data)]
    assert names[0] and names[0] == names[1]


def event(start: datetime, end: datetime, title: str = "Party") -> dict:
    return {"id": title, "uid": title, "title": title, "start": start, "end": end, "all_day": False, "calendar": "c", "color": "#fff"} | dict.fromkeys(
        ("location", "description", "join_url", "tentative", "html_link", "status")
    )


def test_the_countdown_counts_real_minutes_across_a_clock_change_and_midnight_ends_the_day():
    now = datetime(2026, 11, 1, 0, 30, tzinfo=NY)  # the clocks go back at 2
    out = build_output([event(datetime(2026, 11, 1, 3, 0, tzinfo=NY), datetime(2026, 11, 2, 0, 0, tzinfo=NY))], now, 7)
    assert out["next_event"]["minutes_until"] == 210
    assert [e["multi_day"] for d in out["days"] for e in d["events"]] == [False]


def test_mode_tags_from_a_calendar_with_one_broken_feed_are_marked_stale():
    cache = Cache(None)
    cache.configure("calendar", 600, True, [])
    cache.set_degraded("calendar", {"days": []}, "Second: 500")
    assert from_cache(cache, ModeSettings()) == ([], True)


# ------------------------------------------------------------------ modes
def manager(tmp_path, now: datetime) -> tuple[ModeManager, list[datetime]]:
    clock = [now]
    return ModeManager(Database(tmp_path / "m.db"), clock=lambda: clock[0]), clock


def test_the_same_arrival_next_week_is_news(tmp_path):
    m, clock = manager(tmp_path, datetime(2027, 2, 1, 8, 50, tzinfo=NY))
    assert m.record_location("office", "arrive")["accepted"]
    clock[0] += timedelta(minutes=20)
    assert m.record_location("office", "arrive")["reason"] == "duplicate"
    clock[0] += timedelta(days=7)  # the phone never said it left
    assert m.record_location("office", "arrive")["accepted"]


def test_an_empty_home_zone_is_refused_and_zone_names_are_tidied(tmp_path):
    db = Database(tmp_path / "s.db")
    with pytest.raises(ValueError, match="cannot be empty"):
        ModeSettings(timezone="")
    assert ModeSettings(travel_timezone="").travel_timezone is None
    assert ModeSettings.model_validate({"zones": {"home": " Home "}}).zones.home == "home"
    assert load_mode_settings(db).timezone == "America/New_York"


def test_changing_one_cell_of_a_reaction_keeps_the_rest_of_its_row():
    saved = {**DEFAULTS, **validate_table({"OFFICE": {"hidden": ["weather"]}})}
    after = validate_table({"OFFICE": {"workout_hint": "midday"}}, saved)["OFFICE"]
    assert after.hidden == ["weather"] and after.workout_hint == "midday" and after.tiles == DEFAULTS["OFFICE"].tiles


@pytest.mark.parametrize(("title", "urgent"), [("Lunch in Downtown", False), ("Residue on the filter", False), ("2 bills due", True), ("Plex is down", True)])
def test_urgent_words_are_whole_words(title, urgent):
    assert is_urgent({"severity": "warning", "title": title, "source": "x"}) is urgent


# ------------------------------------------------------------------ subway
def test_every_station_route_has_a_feed():
    for sid, row in stations().items():
        for route in row["routes"]:
            assert FEED_FOR_ROUTE.get(feed_route(sid, route)), f"{sid} {route}"


def test_the_three_shuttles_and_staten_island_read_their_own_feeds():
    integration = MTAIntegration(live_settings(mta_stops="901,S01,H15,S31")(), get_dashboard_config())
    feeds = integration.feeds_for(integration.watched())
    assert feeds == {"nyct%2Fgtfs": ["GS"], "nyct%2Fgtfs-ace": ["FS", "A", "H"], "nyct%2Fgtfs-si": ["SI"]}


def test_an_alert_for_another_shuttle_is_not_shown():
    now = datetime(2026, 12, 9, 17, 0, tzinfo=UTC)
    alert = {"informed_entity": [{"route_id": "H"}], "header_text": {"translation": [{"text": "No Rockaway shuttle", "language": "en"}]}}
    payload = {"entity": [{"alert": alert}]}
    assert subway_alerts(payload, {"GS"}, now) == []
    assert subway_alerts(payload, {"H"}, now)[0]["routes"] == ["S"]


# ------------------------------------------------------------------ Plex, NJ Transit, Docker, Home Assistant
@respx.mock
async def test_plex_keeps_its_server_when_plex_tv_is_down():
    account = respx.get("https://plex.tv/api/v2/resources").mock(return_value=httpx.Response(200, json=[SHARED]))
    respx.get("https://73-1-2-3.1ada.plex.direct:12345/identity").mock(side_effect=httpx.ConnectError("dns"))
    _mock_server("https://73.1.2.3:12345")
    integration = PlexIntegration(live_settings(plex_url="", plex_token="acct")(), get_dashboard_config(), client_id_provider=lambda: "cid")
    await integration.fetch()
    integration._resolved = (utcnow() - timedelta(seconds=DISCOVERY_TTL + 1), *integration._resolved[1:])
    account.mock(return_value=httpx.Response(503))
    assert (await integration.fetch())["server"]["name"] == "Absolute Cinema"


@respx.mock
async def test_a_plex_list_that_fails_shows_the_one_before():
    base = "http://plex:32400"
    _mock_server(base)
    integration = PlexIntegration(live_settings(plex_url=base, plex_token="ptok")(), get_dashboard_config(), client_id_provider=lambda: "cid")
    before = await integration.fetch()
    integration._rails = (utcnow() - timedelta(days=1), integration._rails[1])
    respx.get(f"{base}/library/onDeck").mock(return_value=httpx.Response(500))
    with pytest.raises(Degraded) as exc:
        await integration.fetch()
    assert before["on_deck"] and exc.value.data["on_deck"] == before["on_deck"]


@respx.mock
async def test_an_empty_station_list_is_asked_for_again(tmp_path):
    mock_njt([], stations=[{"STATIONNAME": "", "STATION_2CHAR": ""}])
    integration = NJTransitIntegration(njt_settings(tmp_path), get_dashboard_config())
    with pytest.raises(ConnectionError, match="no station list"):
        await integration.fetch()
    mock_njt([])
    assert (await integration.fetch())["from"]["code"] == "UV"


def test_the_container_list_is_newer_than_the_inspection():
    row = {"Id": "a" * 64, "Names": ["/web"], "State": "running", "Status": "Up 2 minutes (healthy)"}
    inspected = {"State": {"Health": {"Status": "starting"}, "StartedAt": "2026-12-09T10:00:00Z"}}
    assert build_container(row, inspected, {}, utcnow())["health"] == "healthy"
    assert build_container({**row, "Status": "Up 2 minutes"}, inspected, {}, utcnow())["health"] == "starting"


@respx.mock
async def test_devices_still_show_when_the_room_list_times_out():
    respx.get(f"{URL}/api/states").respond(json=STATES)
    respx.post(f"{URL}/api/template").mock(side_effect=httpx.ReadTimeout("slow"))
    assert (await live().fetch())["lights"][0]["room"] is None


# ------------------------------------------------------------------ weather
def test_a_forecast_read_before_midnight_starts_today():
    now = utcnow()
    raw = _shift_forecast_dates(load_fixture("weather/open_meteo.json"), now - timedelta(days=1))
    raw["daily"]["temperature_2m_min"][0] = 10  # yesterday froze, today does not
    raw["daily"]["temperature_2m_min"][1] = 50
    out = parse_forecast(raw, now)
    assert out["daily"][0]["date"] == now.astimezone(NY).date().isoformat() and "freeze" not in out["badges"]


@respx.mock
async def test_a_failed_air_quality_reading_is_asked_for_again():
    config = get_dashboard_config()
    loc, now = config.weather.locations[0], utcnow()
    air = respx.get("https://air-quality-api.open-meteo.com/v1/air-quality").mock(return_value=httpx.Response(503))
    integration = WeatherIntegration(live_settings()(), config)
    async with httpx.AsyncClient() as client:
        assert await integration._aqi(client, loc, now) is None
        air.mock(return_value=httpx.Response(200, json={"current": {"us_aqi": 31}}))
        assert await integration._aqi(client, loc, now) == 31
        air.mock(return_value=httpx.Response(503))
        assert await integration._aqi(client, loc, now + timedelta(hours=2)) == 31  # the last reading stands in
        assert await integration._aqi(client, loc, now + timedelta(hours=9)) is None


# ------------------------------------------------------------------ Firefly
@respx.mock
async def test_a_budget_without_its_limits_says_so():
    fx = load_fixture("firefly/firefly.json")
    api = "http://firefly:8080/api/v1"
    empty = {"data": [], "meta": {"pagination": {"total_pages": 1}}}
    respx.get(url__startswith=f"{api}/insight").mock(return_value=httpx.Response(200, json=[]))
    respx.get(f"{api}/summary/basic").mock(return_value=httpx.Response(200, json=fx["summary"]))
    respx.get(f"{api}/about").mock(return_value=httpx.Response(200, json=fx["about"]))
    respx.get(url__regex=rf"{api}/budgets/\d+/limits").mock(return_value=httpx.Response(500))
    budgets = respx.get(f"{api}/budgets").mock(
        return_value=httpx.Response(200, json={"data": [{"id": "1", "attributes": {"name": "Food", "active": True}}], "meta": empty["meta"]})
    )
    respx.get(url__startswith=api).mock(return_value=httpx.Response(200, json=empty))
    settings = live_settings(firefly_url="http://firefly:8080", firefly_token="tok")()
    with pytest.raises(Degraded, match="limits"):
        await FireflyIntegration(settings, get_dashboard_config()).fetch()
    assert budgets.calls.last.request.url.params["start"].endswith("-01")


def test_two_requests_at_once_refresh_the_token_once(tmp_path):
    async def both() -> int:
        _, auth = connected_db(tmp_path, expires_in=60)
        with respx.mock() as mock:
            route = mock.post(WITHINGS_TOKEN_URL).mock(return_value=httpx.Response(200, json=token_reply(2)))
            assert await asyncio.gather(auth.access_token(), auth.access_token()) == ["access-2", "access-2"]
            return route.call_count

    assert asyncio.run(both()) == 1
