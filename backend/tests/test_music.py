"""Music at set times: what may be saved, when it plays, when it stays quiet, and the order Spotify needs."""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app import auth as authlib
from app.config_loader import MusicConfig, SmartHomeConfig, get_dashboard_config
from app.db import Database
from app.integrations.home_assistant import HomeAssistantIntegration
from app.main import app, build_state
from app.services.music import Music, next_at, read_link
from app.services.smarthome import build_home, build_player
from app.settings import Settings, get_settings

NY = ZoneInfo("America/New_York")
LINK = "https://open.spotify.com/playlist/37i9dQZF1DX0UrRvztWcAU?si=abc123"
URI = "spotify:playlist:37i9dQZF1DX0UrRvztWcAU"
ALARM = {"label": "Morning", "link": LINK, "at": "07:00", "days": [0, 1, 2, 3, 4], "volume": 30, "shuffle": True, "fade": False, "minutes": None}
PLAYER = "media_player.spotify_me"


class FakeHome:
    """Home Assistant with one Spotify account. The speaker is found only after `slow` looks."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, Any]] = []
        self.state, self.source, self.volume = "idle", None, None
        self.sources = ["OptiPlex", "iPhone"]
        self.slow, self.moving, self.down = 0, "", False

    def is_mocked(self) -> bool:
        return False

    def is_configured(self) -> bool:
        return True

    async def states(self, _sample: bool) -> list[dict[str, Any]]:
        if self.down:
            raise httpx.ConnectError("no")
        if self.moving:
            self.slow -= 1
            if self.slow < 0:
                self.source, self.moving = self.moving, ""
        attrs = {"source": self.source, "source_list": self.sources, "volume_level": self.volume}
        return [{"entity_id": PLAYER, "state": self.state, "attributes": attrs}]

    async def service(self, _domain: str, service: str, body: dict[str, Any], _sample: bool) -> None:
        self.calls.append((service, {k: v for k, v in body.items() if k != "entity_id"}))
        if service == "select_source":
            self.moving = body["source"]
        elif service == "volume_set":
            self.volume = body["volume_level"]
        elif service == "play_media":
            self.state = "playing"
        elif service == "media_pause":
            self.state = "paused"

    def names(self) -> list[str]:
        out = [name for name, _ in self.calls]
        self.calls.clear()
        return out


class Room:
    """The schedule with a clock, a front door and a monitor the test can move."""

    def __init__(self, path: Any) -> None:
        self.now = datetime(2027, 1, 4, 6, 59, 50, tzinfo=NY)  # a Monday
        self.away: str | None = None
        self.screens: list[str] = []
        self.pushed: list[tuple[str, str]] = []
        self.home = FakeHome()
        self.music = Music(
            Database(str(path / "m.db")),
            self.home,  # type: ignore[arg-type]
            MusicConfig(),
            clock=lambda: self.now,
            away=lambda: self.away,
            screen=self.screens.append,
            notify=self.note,
            sleep=self.nap,
        )

    async def note(self, title: str, body: str) -> None:
        self.pushed.append((title, body))

    async def nap(self, _seconds: float) -> None:
        return None

    async def at(self, *clock: int, day: int = 4) -> list[str]:
        self.now = datetime(2027, 1, day, *clock, tzinfo=NY)
        await self.music.tick()
        return self.home.names()

    def result(self) -> str | None:
        return self.music.alarms()[0]["last_result"]


@pytest.fixture
def room(tmp_path):
    return Room(tmp_path)


def test_links_are_read_and_anything_else_is_refused():
    assert read_link(LINK) == ("playlist", URI)
    assert read_link("https://open.spotify.com/intl-de/album/37i9dQZF1DX0UrRvztWcAU")[0] == "album"
    assert read_link("liked")[0] == "user_saved_tracks"
    for bad in ("", "https://evil.test/playlist/37i9dQZF1DX0UrRvztWcAU", "spotify:playlist:short", "https://open.spotify.com/user/me", LINK + "\nx"):
        with pytest.raises(ValueError):
            read_link(bad)


@pytest.mark.parametrize(
    "bad", [{"label": " "}, {"at": "7:00"}, {"at": "24:00"}, {"days": []}, {"days": [7]}, {"volume": 0}, {"volume": 101}, {"minutes": 721}]
)
def test_a_bad_alarm_is_not_saved(room, bad):
    with pytest.raises(ValueError):
        room.music.save(ALARM | bad)
    assert room.music.alarms() == []


def test_the_next_time_skips_the_weekend_and_an_alarm_that_is_off():
    friday = datetime(2027, 1, 8, 7, 0, tzinfo=NY)
    alarm = {"enabled": True, "at": "07:00", "days": [0, 4]}
    assert next_at(alarm, friday) == datetime(2027, 1, 11, 7, 0, tzinfo=NY)
    assert next_at(alarm, friday - timedelta(minutes=1)) == friday
    assert next_at(alarm | {"enabled": False}, friday) is None


async def test_it_plays_once_in_the_order_spotify_needs(room):
    room.music.save(ALARM)
    room.home.slow = 3
    assert await room.at(6, 59, 50) == []
    await room.music.tick()
    room.now = datetime(2027, 1, 4, 7, 0, 5, tzinfo=NY)
    await room.music.tick()
    did = [c for c in room.home.calls if c[0] != "update_entity"]
    assert did == [
        ("select_source", {"source": "OptiPlex"}),
        ("volume_set", {"volume_level": 0.3}),
        ("shuffle_set", {"shuffle": True}),
        ("play_media", {"media_content_type": "playlist", "media_content_id": URI}),
    ]
    assert room.result() == "Played" and room.screens == ["on"]
    room.home.names()
    room.home.state = "idle"
    assert await room.at(7, 0, 20) == [] and await room.at(7, 5) == []
    assert "play_media" in await room.at(7, 0, 5, day=5)


async def test_a_restart_catches_up_for_ten_minutes_and_no_longer(room):
    room.music.save(ALARM)
    assert await room.at(7, 11) == [] and room.result() is None
    assert "play_media" in await room.at(7, 9, day=5)


async def test_saved_after_its_time_waits_for_the_next_day(room):
    room.now = datetime(2027, 1, 4, 7, 2, tzinfo=NY)
    room.music.save(ALARM)
    assert await room.at(7, 3) == []
    assert "play_media" in await room.at(7, 0, day=5)


async def test_it_stays_quiet_when_nobody_is_home_or_music_is_on(room):
    room.music.save(ALARM)
    room.away = "your phone is not home"
    assert await room.at(7, 0) == [] and room.result() == "Skipped: your phone is not home"
    room.away, room.home.state, room.home.source = None, "playing", "iPhone"
    assert await room.at(7, 0, day=5) == [] and "already playing on iPhone" in room.result()
    assert room.pushed == [] and room.screens == []
    await room.music.start(1, sample=False)  # a person pressing play may take over
    assert room.home.source == "OptiPlex"


async def test_a_missing_speaker_gets_five_minutes_and_then_the_phone_hears_about_it(room):
    room.music.save(ALARM)
    room.home.sources = ["iPhone"]
    assert await room.at(7, 0) == [] and room.result() is None and room.pushed == []
    room.home.down = True
    await room.at(7, 5)
    assert room.result().startswith("Did not play.") and len(room.pushed) == 1
    room.home.down, room.home.sources = False, ["OptiPlex"]
    assert await room.at(7, 6) == [] and len(room.pushed) == 1
    room.home.sources = []
    await room.at(7, 0, day=5)
    room.home.sources = ["OptiPlex"]
    assert "play_media" in await room.at(7, 2, day=5)


async def test_it_fades_in_stops_on_time_and_puts_the_monitor_back(room):
    room.now = datetime(2027, 1, 4, 5, 0, tzinfo=NY)
    room.music.save(ALARM | {"at": "06:00", "fade": True, "minutes": 30})
    await room.at(6, 0)
    assert room.home.volume == 0.05
    assert await room.at(6, 0, 30) == []
    seen = []
    for minute in range(1, 7):
        await room.at(6, minute)
        seen.append(round(room.home.volume * 100))
    assert seen == [10, 15, 20, 25, 30, 30]
    assert await room.at(6, 29) == []
    assert await room.at(6, 30) == ["media_pause"] and room.screens == ["on", "off"]
    assert await room.at(6, 31) == []


async def test_a_hand_on_the_volume_ends_the_fade(room):
    room.music.save(ALARM | {"fade": True})
    await room.at(7, 0)
    room.home.volume = 0.6
    await room.at(7, 1)
    await room.at(7, 3)
    assert room.home.volume == 0.6


async def test_music_past_bedtime_wakes_the_monitor_again_and_music_elsewhere_leaves_it_alone(room):
    room.music.save(ALARM | {"at": "22:30", "minutes": 60})
    await room.at(22, 30)
    assert room.screens == ["on"]
    await room.at(23, 0, 30)
    assert room.screens == ["on"]
    await room.at(23, 1, 5)
    await room.at(23, 2)
    assert room.screens == ["on", "on"]
    assert await room.at(23, 30) == ["media_pause"] and room.screens[-1] == "off"
    room.music.save(ALARM | {"at": "22:30", "minutes": 60, "speaker": "iPhone"}, 1)
    room.screens.clear()
    await room.at(22, 30, day=5)
    assert room.home.source == "iPhone" and room.screens == []


async def test_stopping_leaves_music_that_moved_to_the_phone_alone(room):
    room.music.save(ALARM | {"minutes": 10})
    await room.at(7, 0)
    room.home.source = "iPhone"
    assert await room.at(7, 10) == []


def test_the_player_shows_no_picture_because_its_address_holds_a_token():
    attrs = {"entity_picture": "/api/media_player_proxy/x?token=SECRETPICTURE", "media_title": "Song", "volume_level": 0.42, "source": "OptiPlex"}
    states = [{"entity_id": "media_player.tv", "state": "on"}, {"entity_id": PLAYER, "state": "playing", "attributes": attrs}]
    home = build_home(states, {}, SmartHomeConfig())
    assert home["player"]["id"] == PLAYER and home["player"]["volume"] == 42 and home["player"]["title"] == "Song"
    assert "SECRETPICTURE" not in json.dumps(home)
    assert build_player(states, "media_player.gone") is None
    with pytest.raises(ValueError):
        MusicConfig(night=("11pm", "07:00"))


@respx.mock
async def test_playlists_come_from_home_assistant_by_name():
    settings = Settings(_env_file=None, mock_mode=False, homeassistant_url="http://ha.test:8123", homeassistant_token="ha-token-123456")
    children = [{"title": "Slow mornings", "media_content_id": URI}]
    route = respx.post("http://ha.test:8123/api/services/media_player/browse_media").mock(
        return_value=httpx.Response(200, json={"service_response": {PLAYER: {"children": children}}})
    )
    found = await HomeAssistantIntegration(settings, get_dashboard_config()).playlists(PLAYER, sample=False)
    assert found == [{"name": "Slow mornings", "link": URI}]
    assert "return_response" in str(route.calls[0].request.url)


def client(tmp_path) -> TestClient:
    app.state.fc = build_state(get_settings(), db_path=str(tmp_path / "s.db"))
    authlib._attempts.clear()
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"password": "x"}).status_code == 200
    return c


def test_the_sample_player_answers_and_alarms_can_be_edited(tmp_path):
    c = client(tmp_path)
    data = c.get("/api/music").json()["data"]
    assert [a["label"] for a in data["alarms"]] == ["Morning", "Wind down"] and data["player"]["state"] == "paused"
    first = data["alarms"][0]["id"]
    assert c.post(f"/api/music/alarms/{first}/play").status_code == 200
    data = c.get("/api/music").json()["data"]
    assert data["player"]["state"] == "playing" and data["player"]["playlist"] == "Slow mornings" and data["player"]["volume"] == 5 and data["stops_at"]
    for action, value in (("next", None), ("volume", 40), ("speaker", "iPhone"), ("pause", None)):
        assert c.post("/api/music/control", json={"action": action, "value": value}).status_code == 200
    player = c.get("/api/music").json()["data"]["player"]
    assert player["volume"] == 40 and player["source"] == "iPhone" and player["state"] == "paused"
    for action, value in (("explode", None), ("volume", 140), ("volume", None), ("speaker", "Bathroom")):
        assert c.post("/api/music/control", json={"action": action, "value": value}).status_code == 400
    assert len(c.get("/api/music/playlists").json()["data"]) == 4
    assert c.put(f"/api/music/alarms/{first}", json=ALARM | {"label": "Early"}).status_code == 200
    assert c.post("/api/music/alarms", json=ALARM | {"link": "nope"}).status_code == 400
    assert c.delete(f"/api/music/alarms/{first}").status_code == 200
    assert c.delete(f"/api/music/alarms/{first}").status_code == 404
    assert [a["label"] for a in c.get("/api/music").json()["data"]["alarms"]] == ["Wind down"]


def test_the_kiosk_can_look_but_not_touch(tmp_path):
    c = client(tmp_path)
    c.cookies.clear()
    c.get(f"/kiosk?token={get_settings().kiosk_token}", follow_redirects=False)
    assert c.get("/api/music").status_code == 200
    for sent in (c.post("/api/music/control", json={"action": "play"}), c.delete("/api/music/alarms/1"), c.get("/api/music/playlists")):
        assert sent.status_code == 403


def test_an_office_day_still_wakes_him_up_until_the_phone_leaves(tmp_path):
    client(tmp_path)
    state = app.state.fc
    assert state._music_away() is None
    state.db.execute("INSERT INTO location_events(zone, event, at, received_at) VALUES(?,?,?,?)", ("home", "leave", "2027-01-04T12:30:00+00:00", "x"))
    assert state._music_away() == "your phone is not home"
