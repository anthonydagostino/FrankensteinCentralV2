"""Live adapters exercised against recorded fixtures with respx."""

from __future__ import annotations

import copy
import json
import re
import ssl
import threading
from datetime import timedelta

import httpx
import pytest
import respx

from app.config_loader import get_dashboard_config
from app.integrations.base import Degraded, TokenRejected, load_fixture, make_client, tls_context
from app.integrations.calendar_ics import CalendarIntegration
from app.integrations.docker_proxy import DockerIntegration
from app.integrations.firefly import FireflyIntegration, add_tags_to_group
from app.integrations.plex import PlexIntegration
from app.integrations.vaultwarden import VaultwardenIntegration
from app.integrations.weather import WeatherIntegration, _shift_forecast_dates
from app.util import utcnow

from .conftest import live_settings

settings = live_settings(
    firefly_url="http://firefly:8080",
    firefly_token="tok",
    plex_url="http://plex:32400",
    plex_token="ptok",
    vaultwarden_url="http://vault:80",
    docker_host="tcp://socket-proxy:2375",
    gcal_ics_primary="https://calendar.google.com/calendar/ical/abc/basic.ics",
)


@respx.mock
async def test_firefly_pagination_and_flatten():
    fx = load_fixture("firefly/firefly.json")
    groups = fx["transactions"]["data"]
    half = len(groups) // 2
    page1 = {"data": groups[:half], "meta": {"pagination": {"total_pages": 2, "current_page": 1}}}
    page2 = {"data": groups[half:], "meta": {"pagination": {"total_pages": 2, "current_page": 2}}}

    def tx_route(request):
        page = int(request.url.params.get("page", "1"))
        assert request.headers["Authorization"] == "Bearer tok"
        return httpx.Response(200, json=page1 if page == 1 else page2)

    respx.get("http://firefly:8080/api/v1/about").mock(return_value=httpx.Response(200, json=fx["about"]))
    respx.get("http://firefly:8080/api/v1/accounts").mock(
        side_effect=lambda r: httpx.Response(
            200, json=fx["accounts"] if r.url.params.get("type") == "asset" else {"data": [], "meta": {"pagination": {"total_pages": 1}}}
        )
    )
    respx.get("http://firefly:8080/api/v1/transactions").mock(side_effect=tx_route)
    respx.get("http://firefly:8080/api/v1/summary/basic").mock(return_value=httpx.Response(200, json=fx["summary"]))
    respx.get("http://firefly:8080/api/v1/insight/expense/category").mock(return_value=httpx.Response(200, json=fx["insight_category"]))
    respx.get("http://firefly:8080/api/v1/insight/expense/expense").mock(return_value=httpx.Response(200, json=fx["insight_expense"]))
    respx.get("http://firefly:8080/api/v1/budgets").mock(return_value=httpx.Response(200, json={**fx["budgets"], "meta": {"pagination": {"total_pages": 1}}}))
    respx.get(url__regex=r"http://firefly:8080/api/v1/budgets/\d+/limits").mock(
        side_effect=lambda r: httpx.Response(200, json={"data": fx["budget_limits"][r.url.path.split("/")[-2]]})
    )
    respx.get("http://firefly:8080/api/v1/bills").mock(return_value=httpx.Response(200, json={**fx["bills"], "meta": {"pagination": {"total_pages": 1}}}))
    respx.get("http://firefly:8080/api/v1/recurrences").mock(
        return_value=httpx.Response(200, json={**fx["recurrences"], "meta": {"pagination": {"total_pages": 1}}})
    )
    respx.get("http://firefly:8080/api/v1/piggy-banks").mock(
        return_value=httpx.Response(200, json={**fx["piggy_banks"], "meta": {"pagination": {"total_pages": 1}}})
    )
    respx.get(url__regex=r"http://firefly:8080/api/v1/piggy-banks/(?P<pid>\d+)/events").mock(
        side_effect=lambda _request, pid: httpx.Response(200, json={"data": fx["piggy_bank_events"].get(pid, []), "meta": {"pagination": {"total_pages": 1}}})
    )

    data = await FireflyIntegration(settings(), get_dashboard_config()).fetch()
    assert len(data["transactions"]) == len(groups)
    assert [r["title"] for r in data["recurrences"]] == ["DoD paycheck", "Fidelity investment", "Marcus savings"]
    assert data["recurrences"][0]["active"] and data["recurrences"][0]["amount"] == "2310.44" and data["recurrences"][0]["frequency"] == "weekly"
    goals = data["piggy_banks"]
    assert [g["name"] for g in goals] == ["Emergency fund", "Travel fund", "Learning fund"]
    assert goals[0]["saved"] == "4200.00" and goals[0]["target"] == "6000.00" and goals[0]["left"] == "1800.00" and goals[0]["pct"] == 70.0
    assert goals[0]["account_name"] == "Ally Savings" and goals[1]["target_date"] == "2027-06-01"
    assert data["about"]["version"] == "6.1.25"
    assert any(a["name"] == "Amex Platinum" for a in data["accounts"])
    assert data["summary"]["net_worth"] == "5375.03"


@respx.mock
async def test_firefly_token_rejected():
    respx.get("http://firefly:8080/api/v1/about").mock(return_value=httpx.Response(401, json={"message": "Unauthenticated"}))
    with pytest.raises(TokenRejected) as exc:
        await FireflyIntegration(settings(), get_dashboard_config()).fetch()
    assert "regenerate" in str(exc.value)


@respx.mock
async def test_firefly_degraded_when_insights_fail():
    fx = load_fixture("firefly/firefly.json")
    respx.get("http://firefly:8080/api/v1/about").mock(return_value=httpx.Response(200, json=fx["about"]))
    respx.get("http://firefly:8080/api/v1/accounts").mock(return_value=httpx.Response(200, json=fx["accounts"]))
    respx.get("http://firefly:8080/api/v1/transactions").mock(return_value=httpx.Response(200, json={"data": [], "meta": {"pagination": {"total_pages": 1}}}))
    respx.get("http://firefly:8080/api/v1/summary/basic").mock(return_value=httpx.Response(500))
    respx.get(url__regex=r"http://firefly:8080/api/v1/insight/.*").mock(return_value=httpx.Response(500))
    respx.get("http://firefly:8080/api/v1/budgets").mock(return_value=httpx.Response(200, json={"data": [], "meta": {"pagination": {"total_pages": 1}}}))
    respx.get("http://firefly:8080/api/v1/bills").mock(return_value=httpx.Response(200, json={"data": [], "meta": {"pagination": {"total_pages": 1}}}))
    respx.get("http://firefly:8080/api/v1/recurrences").mock(return_value=httpx.Response(200, json={"data": [], "meta": {"pagination": {"total_pages": 1}}}))
    respx.get("http://firefly:8080/api/v1/piggy-banks").mock(return_value=httpx.Response(200, json={"data": [], "meta": {"pagination": {"total_pages": 1}}}))
    with pytest.raises(Degraded) as exc:
        await FireflyIntegration(settings(), get_dashboard_config()).fetch()
    assert "summary" in exc.value.message and exc.value.data["accounts"]


@respx.mock
async def test_firefly_tag_writeback_keeps_splits_and_tags():
    group = {
        "data": {
            "id": "77",
            "attributes": {
                "group_title": None,
                "transactions": [
                    {
                        "transaction_journal_id": "1",
                        "type": "deposit",
                        "date": "2026-10-06T00:00:00-04:00",
                        "amount": "75.00",
                        "description": "CREDIT",
                        "source_id": "9",
                        "destination_id": "3",
                        "tags": ["existing"],
                    },
                    {
                        "transaction_journal_id": "2",
                        "type": "deposit",
                        "date": "2026-10-06T00:00:00-04:00",
                        "amount": "1.00",
                        "description": "OTHER",
                        "source_id": "9",
                        "destination_id": "3",
                        "tags": [],
                    },
                ],
            },
        }
    }
    respx.get("http://firefly:8080/api/v1/transactions/77").mock(return_value=httpx.Response(200, json=group))
    put = respx.put("http://firefly:8080/api/v1/transactions/77").mock(return_value=httpx.Response(200, json=group))
    changed = await add_tags_to_group(settings(), "77", 1, ["amex-credit", "benefit:plat_lululemon:2026-Q4"])
    assert changed
    body = json.loads(put.calls.last.request.content)
    assert len(body["transactions"]) == 2
    assert body["transactions"][0]["tags"] == ["existing", "amex-credit", "benefit:plat_lululemon:2026-Q4"]
    assert body["transactions"][1]["tags"] == []


@respx.mock
async def test_weather_nws_failure_is_degraded():
    respx.get("https://api.open-meteo.com/v1/forecast").mock(return_value=httpx.Response(200, json=load_fixture("weather/open_meteo.json")))
    respx.get("https://air-quality-api.open-meteo.com/v1/air-quality").mock(return_value=httpx.Response(200, json={"current": {"us_aqi": 30}}))
    respx.get("https://api.weather.gov/alerts/active").mock(return_value=httpx.Response(503))
    with pytest.raises(Degraded) as exc:
        await WeatherIntegration(settings(), get_dashboard_config()).fetch()
    data = exc.value.data
    assert data["locations"]["Toms River"]["current"]["temp"] == 58
    assert data["locations"]["Toms River"]["alerts"] == []


@respx.mock
async def test_weather_one_location_failing_keeps_its_last_forecast():
    config = get_dashboard_config()
    failing, healthy = config.weather.locations[0], config.weather.locations[1]
    forecast = _shift_forecast_dates(load_fixture("weather/open_meteo.json"), utcnow())
    respx.get("https://api.open-meteo.com/v1/forecast", params__contains={"latitude": str(failing.lat)}).mock(return_value=httpx.Response(503))
    respx.get("https://api.open-meteo.com/v1/forecast").mock(return_value=httpx.Response(200, json=forecast))
    respx.get("https://air-quality-api.open-meteo.com/v1/air-quality").mock(return_value=httpx.Response(200, json={"current": {"us_aqi": 30}}))
    respx.get("https://api.weather.gov/alerts/active").mock(return_value=httpx.Response(200, json={"features": []}))
    integration = WeatherIntegration(settings(), config)

    integration._forecast_cache[failing.name] = (utcnow() - timedelta(minutes=20), forecast)  # past the TTL, so it is asked for again
    with pytest.raises(Degraded) as exc:
        await integration.fetch()
    kept = exc.value.data["locations"][failing.name]
    assert kept["current"]["temp"] == 58
    assert len(kept["daily"]) == 7
    assert "503" in kept["forecast_error"]

    integration._forecast_cache[failing.name] = (utcnow() - timedelta(hours=7), forecast)  # too old to stand in
    with pytest.raises(Degraded) as exc:
        await integration.fetch()
    assert "current" not in exc.value.data["locations"][failing.name]
    assert "current" in exc.value.data["locations"][healthy.name]


@respx.mock
async def test_weather_total_outage_is_an_error_so_the_cache_shows_its_age():
    config = get_dashboard_config()
    respx.get("https://api.open-meteo.com/v1/forecast").mock(return_value=httpx.Response(503))
    respx.get("https://air-quality-api.open-meteo.com/v1/air-quality").mock(return_value=httpx.Response(503))
    respx.get("https://api.weather.gov/alerts/active").mock(return_value=httpx.Response(200, json={"features": []}))
    integration = WeatherIntegration(settings(), config)
    for loc in config.weather.locations:
        integration._forecast_cache[loc.name] = (utcnow() - timedelta(minutes=20), load_fixture("weather/open_meteo.json"))
    with pytest.raises(RuntimeError, match="503"):
        await integration.fetch()


@respx.mock
async def test_weather_sends_user_agent_to_nws():
    respx.get("https://api.open-meteo.com/v1/forecast").mock(return_value=httpx.Response(200, json=load_fixture("weather/open_meteo.json")))
    respx.get("https://air-quality-api.open-meteo.com/v1/air-quality").mock(return_value=httpx.Response(200, json={"current": {"us_aqi": 30}}))
    nws = respx.get("https://api.weather.gov/alerts/active").mock(return_value=httpx.Response(200, json=load_fixture("weather/nws_alerts.json")))
    data = await WeatherIntegration(settings(nws_user_agent="(Test, me@example.com)"), get_dashboard_config()).fetch()
    assert nws.calls.last.request.headers["User-Agent"] == "(Test, me@example.com)"
    assert data["locations"]["Toms River"]["alerts"][0]["event"] == "Wind Advisory"


@respx.mock
async def test_calendar_one_feed_failing_is_degraded():
    route = respx.get("https://calendar.google.com/calendar/ical/abc/basic.ics").mock(
        return_value=httpx.Response(200, text=load_fixture("calendar/personal.ics"), headers={"ETag": "v1"})
    )
    respx.get("https://calendar.google.com/calendar/ical/def/basic.ics").mock(return_value=httpx.Response(500))
    integration = CalendarIntegration(settings(gcal_ics_second="https://calendar.google.com/calendar/ical/def/basic.ics"), get_dashboard_config())
    with pytest.raises(Degraded) as exc:
        await integration.fetch()
    assert exc.value.data["days"]
    # conditional request on the second pass
    route.mock(return_value=httpx.Response(304))
    with pytest.raises(Degraded):
        await integration.fetch()
    assert route.calls.last.request.headers["If-None-Match"] == "v1"


@respx.mock
async def test_calendar_parses_a_feed_again_only_when_it_changed(monkeypatch):
    from app.integrations import calendar_ics

    parsed_in: list[str] = []
    real = calendar_ics.read_feed

    def spy(text: str):
        parsed_in.append(threading.current_thread().name)
        return real(text)

    monkeypatch.setattr(calendar_ics, "read_feed", spy)
    text = load_fixture("calendar/personal.ics")
    route = respx.get("https://calendar.google.com/calendar/ical/abc/basic.ics")
    integration = CalendarIntegration(settings(), get_dashboard_config())

    async def titles(body: str) -> list[str]:
        route.mock(return_value=httpx.Response(200, text=body))
        return [e["title"] for d in (await integration.fetch())["days"] for e in d["events"]]

    first = await titles(text)
    assert first and len(parsed_in) == 1
    assert parsed_in[0] != threading.main_thread().name  # requests are answered meanwhile
    assert await titles(re.sub(r"DTSTAMP:\d{8}", "DTSTAMP:20301231", text)) == first and len(parsed_in) == 1  # only the stamps moved
    renamed = await titles(text.replace(f"SUMMARY:{first[0]}", "SUMMARY:Renamed"))
    assert "Renamed" in renamed and len(parsed_in) == 2
    # a broken download is reported, and is not mistaken for the known feed afterwards
    route.mock(return_value=httpx.Response(200, text="BEGIN:VCALENDAR\nnot a calendar", headers={"ETag": "broken"}))
    with pytest.raises(RuntimeError):
        await integration.fetch()
    assert await titles(text) == first
    assert "If-None-Match" not in route.calls.last.request.headers


async def test_clients_share_one_tls_context_per_verify_setting():
    assert tls_context() is tls_context()
    assert tls_context().verify_mode == ssl.CERT_REQUIRED
    assert tls_context(False).verify_mode == ssl.CERT_NONE
    async with make_client() as a, make_client(verify=False) as b:
        assert a._transport._pool._ssl_context is tls_context(True)
        assert b._transport._pool._ssl_context is tls_context(False)


@respx.mock
async def test_plex_fetch_uses_header_token_and_proxies_posters():
    respx.get("http://plex:32400/identity").mock(return_value=httpx.Response(200, json=load_fixture("plex/identity.json")))
    sessions = respx.get("http://plex:32400/status/sessions").mock(return_value=httpx.Response(200, json=load_fixture("plex/sessions.json")))
    respx.get("http://plex:32400/library/recentlyAdded").mock(return_value=httpx.Response(200, json=load_fixture("plex/recently_added.json")))
    respx.get("http://plex:32400/library/onDeck").mock(return_value=httpx.Response(200, json=load_fixture("plex/on_deck.json")))
    respx.get("http://plex:32400/library/sections").mock(return_value=httpx.Response(200, json=load_fixture("plex/sections.json")))
    respx.get(url__regex=r"http://plex:32400/library/sections/\d+/all").mock(return_value=httpx.Response(200, json={"MediaContainer": {"totalSize": 5}}))
    data = await PlexIntegration(settings(), get_dashboard_config(), client_id_provider=lambda: "cid").fetch()
    req = sessions.calls.last.request
    assert req.headers["X-Plex-Token"] == "ptok" and "X-Plex-Token" not in str(req.url)
    assert data["sessions"][0]["transcoding"] is True and data["sessions"][1]["transcoding"] is False
    assert data["libraries"][0]["count"] == 5
    assert "ptok" not in json.dumps(data)


@respx.mock
async def test_vaultwarden_down():
    respx.get("http://vault:80/alive").mock(return_value=httpx.Response(500))
    respx.get("http://vault:80/api/version").mock(return_value=httpx.Response(200, text='"1.33.2"'))
    data = await VaultwardenIntegration(settings(), get_dashboard_config()).fetch()
    assert data["online"] is False and data["version"] == "1.33.2"


@respx.mock
async def test_docker_via_proxy():
    items = load_fixture("docker/containers.json")
    inspect = load_fixture("docker/inspect.json")
    respx.get("http://socket-proxy:2375/containers/json").mock(return_value=httpx.Response(200, json=items))
    respx.get("http://socket-proxy:2375/info").mock(return_value=httpx.Response(200, json=load_fixture("docker/info.json")))
    respx.get(url__regex=r"http://socket-proxy:2375/containers/[0-9a-f]+/json").mock(
        side_effect=lambda r: httpx.Response(200, json=inspect[r.url.path.split("/")[2]])
    )
    integration = DockerIntegration(settings(), get_dashboard_config())
    data = await integration.fetch()
    assert data["summary"]["running"] == 7 and data["summary"]["unhealthy"] == 1
    names = [c["display_name"] for g in data["groups"] for c in g["containers"]]
    assert "build-helper" not in names and "pihole" in names
    # restart count increase shows up on the next pass
    bumped = copy.deepcopy(inspect)
    bumped[items[8]["Id"]]["RestartCount"] = 15
    integration._inspect_cache.clear()
    respx.get(url__regex=r"http://socket-proxy:2375/containers/[0-9a-f]+/json").mock(
        side_effect=lambda r: httpx.Response(200, json=bumped[r.url.path.split("/")[2]])
    )
    data = await integration.fetch()
    watchtower = next(c for g in data["groups"] for c in g["containers"] if c["name"] == "watchtower")
    assert watchtower["restart_count"] == 15 and watchtower["restart_increased"] is True


@respx.mock
async def test_anonymous_403_is_not_a_token_rejection():
    """docker-socket-proxy answers 403 for a locked down endpoint; no credentials were sent so it is a plain HTTP error."""
    items = load_fixture("docker/containers.json")
    respx.get("http://socket-proxy:2375/containers/json").mock(return_value=httpx.Response(200, json=items))
    respx.get("http://socket-proxy:2375/info").mock(return_value=httpx.Response(403, text="Forbidden"))
    respx.get(url__regex=r"http://socket-proxy:2375/containers/[0-9a-f]+/json").mock(return_value=httpx.Response(403))
    with pytest.raises(Degraded) as exc:
        await DockerIntegration(settings(), get_dashboard_config()).fetch()
    assert "HTTP 403" in exc.value.message and "token" not in exc.value.message
    assert exc.value.data["summary"]["running"] == 7


@respx.mock
async def test_docker_inspect_refreshes_when_list_state_changes():
    items = copy.deepcopy(load_fixture("docker/containers.json"))
    inspect = load_fixture("docker/inspect.json")
    respx.get("http://socket-proxy:2375/containers/json").mock(side_effect=lambda _r: httpx.Response(200, json=items))
    respx.get("http://socket-proxy:2375/info").mock(return_value=httpx.Response(200, json=load_fixture("docker/info.json")))
    route = respx.get(url__regex=r"http://socket-proxy:2375/containers/[0-9a-f]+/json").mock(
        side_effect=lambda r: httpx.Response(200, json=inspect[r.url.path.split("/")[2]])
    )
    integration = DockerIntegration(settings(), get_dashboard_config())
    await integration.fetch()
    first = route.call_count
    await integration.fetch()
    assert route.call_count == first, "inspect payloads are served from the cache inside the TTL"
    items[0]["State"] = "exited"
    items[0]["Status"] = "Exited (1) 2 seconds ago"
    data = await integration.fetch()
    assert route.call_count == first + 1, "only the container whose state changed is inspected again"
    changed = next(c for g in data["groups"] for c in g["containers"] if c["id"] == items[0]["Id"])
    assert changed["state"] == "exited"


@respx.mock
async def test_firefly_page_cap_is_reported_as_degraded(monkeypatch):
    from app.integrations import firefly as ff

    monkeypatch.setattr(ff, "MAX_PAGES", 2)
    fx = load_fixture("firefly/firefly.json")
    group = fx["transactions"]["data"][0]
    empty = {"data": [], "meta": {"pagination": {"total_pages": 1}}}
    respx.get("http://firefly:8080/api/v1/about").mock(return_value=httpx.Response(200, json=fx["about"]))
    respx.get("http://firefly:8080/api/v1/accounts").mock(return_value=httpx.Response(200, json=empty))
    respx.get("http://firefly:8080/api/v1/transactions").mock(
        side_effect=lambda r: httpx.Response(200, json={"data": [group], "meta": {"pagination": {"total_pages": 5, "current_page": int(r.url.params["page"])}}})
    )
    respx.get("http://firefly:8080/api/v1/summary/basic").mock(return_value=httpx.Response(200, json=fx["summary"]))
    respx.get(url__regex=r"http://firefly:8080/api/v1/insight/.*").mock(return_value=httpx.Response(200, json=[]))
    respx.get("http://firefly:8080/api/v1/budgets").mock(return_value=httpx.Response(200, json=empty))
    respx.get("http://firefly:8080/api/v1/bills").mock(return_value=httpx.Response(200, json=empty))
    respx.get("http://firefly:8080/api/v1/recurrences").mock(return_value=httpx.Response(200, json=empty))
    respx.get("http://firefly:8080/api/v1/piggy-banks").mock(return_value=httpx.Response(200, json=empty))
    with pytest.raises(Degraded) as exc:
        await FireflyIntegration(settings(), get_dashboard_config()).fetch()
    assert "truncated at 2 pages" in exc.value.message
    assert len(exc.value.data["transactions"]) == 2 * len(group["attributes"]["transactions"])


def test_firefly_bad_amount_does_not_fail_the_refresh():
    from app.integrations.firefly import flatten_transactions, normalize_accounts

    rows = flatten_transactions([{"id": 1, "attributes": {"transactions": [{"transaction_journal_id": 9, "amount": "n/a", "date": "2026-01-02"}]}}])
    assert rows[0]["amount"] == "0.00"
    accounts = normalize_accounts([{"id": 3, "attributes": {"name": "x", "current_balance": None}}])
    assert accounts[0]["balance"] == "0.00"


@respx.mock
async def test_plex_rails_with_errors_are_not_cached():
    respx.get("http://plex:32400/identity").mock(return_value=httpx.Response(200, json=load_fixture("plex/identity.json")))
    respx.get("http://plex:32400/status/sessions").mock(return_value=httpx.Response(200, json=load_fixture("plex/sessions.json")))
    respx.get("http://plex:32400/library/recentlyAdded").mock(return_value=httpx.Response(200, json=load_fixture("plex/recently_added.json")))
    on_deck = respx.get("http://plex:32400/library/onDeck").mock(return_value=httpx.Response(500))
    respx.get("http://plex:32400/library/sections").mock(return_value=httpx.Response(200, json=load_fixture("plex/sections.json")))
    respx.get(url__regex=r"http://plex:32400/library/sections/\d+/all").mock(return_value=httpx.Response(200, json={"MediaContainer": {"totalSize": 5}}))
    integration = PlexIntegration(settings(), get_dashboard_config(), client_id_provider=lambda: "cid")
    with pytest.raises(Degraded):
        await integration.fetch()
    on_deck.mock(return_value=httpx.Response(200, json=load_fixture("plex/on_deck.json")))
    data = await integration.fetch()
    assert data["on_deck"], "the failed rail is retried on the next refresh instead of staying degraded for RAILS_TTL"
    assert integration._rails is not None
    calls = on_deck.call_count
    await integration.fetch()
    assert on_deck.call_count == calls, "a clean rails result is cached"


@respx.mock
async def test_vaultwarden_backup_status_is_cached(tmp_path):
    (tmp_path / "db.sqlite3").write_text("x")
    respx.get("http://vault:80/alive").mock(return_value=httpx.Response(200))
    respx.get("http://vault:80/api/version").mock(return_value=httpx.Response(200, text='"1.33.2"'))
    integration = VaultwardenIntegration(settings(vaultwarden_backup_dir=str(tmp_path)), get_dashboard_config())
    data = await integration.fetch()
    assert data["backup"]["newest_file"] == "db.sqlite3" and data["backup"]["age_hours"] == 0.0
    (tmp_path / "newer.sqlite3").write_text("y")
    assert (await integration.fetch())["backup"]["newest_file"] == "db.sqlite3", "the directory is rescanned at most every BACKUP_TTL"
    integration._backup = None
    assert (await integration.fetch())["backup"]["newest_file"] == "newer.sqlite3"


@respx.mock
async def test_vaultwarden_can_accept_a_self_signed_certificate(monkeypatch):
    """VAULTWARDEN_VERIFY_TLS=false reaches the card's client and the probe for that one address, nothing else."""
    from app.integrations import probes as probes_mod
    from app.integrations import vaultwarden as vault_mod

    seen: list[bool] = []
    real = vault_mod.make_client

    def spy(*args, **kwargs):
        seen.append(kwargs.get("verify", True))
        return real(*args, **kwargs)

    monkeypatch.setattr(vault_mod, "make_client", spy)
    respx.get("https://vault.lan:8222/alive").mock(return_value=httpx.Response(200))
    respx.get("https://vault.lan:8222/api/version").mock(return_value=httpx.Response(200, text='"1.33.2"'))
    cfg = settings(vaultwarden_url="https://vault.lan:8222", vaultwarden_verify_tls=False)
    data = await VaultwardenIntegration(cfg, get_dashboard_config()).fetch()
    assert data["online"] is True and seen == [False]
    targets = {t["name"]: t["verify"] for t in probes_mod.ProbesIntegration(cfg, get_dashboard_config())._targets()}
    assert targets["Vaultwarden"] is False and targets["Firefly III"] is True
