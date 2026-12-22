"""The daily bank import: importer URL repair, both importer modes, the recorded attempt, and the clock parser."""

from __future__ import annotations

import json
import tempfile
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app import auth as authlib
from app.integrations.firefly import importer_base, trigger_importer
from app.main import app, build_state
from app.settings import Settings, get_settings
from app.state import SYNC_LAST_KEY, next_daily, parse_clock


def settings(**overrides) -> Settings:
    base = dict(mock_mode=False, firefly_importer_url="http://importer:8080", firefly_importer_secret="s3cret-s3cret", firefly_sync_at="06:10")
    base.update(overrides)
    return Settings(_env_file=None, **base)


def test_importer_url_gets_a_scheme_when_env_left_it_out():
    assert importer_base(settings(firefly_importer_url="192.168.1.185:8094/")) == "http://192.168.1.185:8094"
    assert importer_base(settings(firefly_importer_url="https://importer.lan")) == "https://importer.lan"
    assert importer_base(settings(firefly_importer_url="")) == ""


def test_parse_clock():
    assert parse_clock("06:10") == (6, 10)
    assert parse_clock("23:59") == (23, 59)
    for bad in ("", "6", "24:00", "06:60", "six", "06:10:00"):
        assert parse_clock(bad) is None, bad


NY = ZoneInfo("America/New_York")


@pytest.mark.parametrize("start", [datetime(2026, 10, 31, 6, 10, tzinfo=NY), datetime(2027, 3, 13, 6, 10, tzinfo=NY)])
def test_daily_jobs_run_once_a_day_on_time_across_a_clock_change(start):
    fired, now = [], start
    for _ in range(3):
        now = next_daily(now, 6, 10).astimezone(NY)
        fired.append(now)
    assert [(f.date() - start.date()).days for f in fired] == [1, 2, 3]
    assert all((f.hour, f.minute) == (6, 10) for f in fired)


def test_daily_job_inside_the_repeated_hour_runs_once():
    first = next_daily(datetime(2026, 11, 1, 0, 0, tzinfo=NY), 1, 30)
    assert first == datetime(2026, 11, 1, 5, 30, tzinfo=UTC)  # the first 1:30 AM, still daylight time
    again = next_daily((first + timedelta(minutes=45)).astimezone(NY), 1, 30)  # 1:15 AM the second time around
    assert again == datetime(2026, 11, 2, 6, 30, tzinfo=UTC)


async def test_sync_loop_waits_the_real_time_on_a_clock_change_night(monkeypatch, tmp_path):
    clock = [datetime(2026, 11, 1, 2, 0, tzinfo=UTC)]  # 10 PM on October 31 in New York
    monkeypatch.setattr("app.state.utcnow", lambda: clock[0])
    monkeypatch.setattr("app.state.local_now", lambda: clock[0].astimezone(NY))

    async def sleep(seconds):
        clock[0] += timedelta(seconds=seconds)

    monkeypatch.setattr("app.state.asyncio.sleep", sleep)
    state = build_state(settings(), db_path=str(tmp_path / "loop.db"))
    runs = []

    async def run_sync(reason="schedule"):
        runs.append(clock[0].astimezone(NY).isoformat())
        if len(runs) == 2:
            raise RuntimeError("stop")

    monkeypatch.setattr(state, "run_sync", run_sync)
    with pytest.raises(RuntimeError, match="stop"):
        await state.sync_loop()
    assert runs == ["2026-11-01T06:10:00-05:00", "2026-11-02T06:10:00-05:00"]


@respx.mock
async def test_autoimport_mode_posts_the_directory():
    route = respx.post("http://importer:8080/autoimport").mock(return_value=httpx.Response(200, json={"ok": True}))
    result = await trigger_importer(settings(firefly_importer_dir="/import"))
    assert result["ok"] and result["mode"] == "autoimport"
    sent = route.calls.last.request
    assert sent.url.params["directory"] == "/import" and sent.url.params["secret"] == "s3cret-s3cret"


@respx.mock
async def test_autoupload_mode_uploads_the_config_file(tmp_path):
    cfg = tmp_path / "firefly-import.json"
    cfg.write_text('{"flow": "simplefin"}')
    route = respx.post("http://importer:8080/autoupload").mock(return_value=httpx.Response(200, json={"ok": True}))
    result = await trigger_importer(settings(firefly_import_config=str(cfg)))
    assert result["ok"] and result["mode"] == "autoupload"
    body = route.calls.last.request.content
    assert b'name="json"' in body and b'{"flow": "simplefin"}' in body and b"s3cret-s3cret" in body
    assert "secret" not in str(route.calls.last.request.url)


async def test_autoupload_missing_file_is_a_clear_error(tmp_path):
    with pytest.raises(FileNotFoundError):
        await trigger_importer(settings(firefly_import_config=str(tmp_path / "nope.json")))


@pytest.fixture(scope="module")
def client():
    state = build_state(get_settings(), db_path=tempfile.mkdtemp() + "/sync.db")
    app.state.fc = state
    authlib._attempts.clear()
    yield TestClient(app)


def test_sync_status_and_mock_sync(client):
    client.post("/api/auth/login", json={"password": "x"})
    status = client.get("/api/finance/sync").json()
    assert status == {"configured": False, "at": "06:10", "last": None}  # mock mode: never scheduled
    assert client.post("/api/finance/sync").status_code == 400  # no importer in the test env: Sync now says what to set


@respx.mock
async def test_run_sync_records_success_and_failure(client, monkeypatch):
    state = app.state.fc
    monkeypatch.setattr(state, "settings", settings())
    respx.post("http://importer:8080/autoimport").mock(return_value=httpx.Response(200, json={"ok": True}))
    record = await state.run_sync(reason="test")
    assert record["ok"] and record["status_code"] == 200 and record["error"] is None and record["reason"] == "test"
    assert json.loads(state.db.get_setting(SYNC_LAST_KEY))["ok"] is True
    respx.post("http://importer:8080/autoimport").mock(side_effect=httpx.ConnectError("down"))
    record = await state.run_sync()
    assert record["ok"] is False and record["error"].startswith("ConnectError")
    assert state.sync_status()["last"]["ok"] is False
