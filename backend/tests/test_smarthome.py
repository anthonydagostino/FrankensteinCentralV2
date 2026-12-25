"""The Smart home page: what Home Assistant's states become, what may be pressed, and who may look."""

from __future__ import annotations

import json

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app import auth as authlib
from app.cache import Cache
from app.config_loader import ConfigError, SmartHomeConfig, get_dashboard_config, load_smarthome_config
from app.integrations.base import TokenRejected
from app.integrations.home_assistant import HomeAssistantIntegration, parse_rooms
from app.main import app, build_state
from app.services.attention import build_attention
from app.services.smarthome import build_home, service_call, setup_view
from app.settings import Settings, get_settings
from app.util import utcnow

URL = "http://ha.test:8123"
AT = "2026-12-20T15:00:00+00:00"


def state(entity_id: str, value: str, **attributes) -> dict:
    return {"entity_id": entity_id, "state": value, "last_changed": AT, "attributes": attributes}


STATES = [
    state("light.lamp", "on", friendly_name="Lamp", supported_color_modes=["brightness"], brightness=128),
    state("light.gone", "unavailable", friendly_name="Gone", supported_color_modes=["onoff"]),
    state("switch.robo_child_lock", "off", friendly_name="Child lock"),
    state("switch.plug", "on", friendly_name="Plug", device_class="outlet"),
    state("vacuum.robo", "error", friendly_name="Robo"),
    state("sensor.robo_battery", "15", friendly_name="Robo battery", device_class="battery"),
    state("sensor.robo_vacuum_error", "main_brush_jammed"),
    state("climate.wall", "heat", friendly_name="Wall", hvac_modes=["off", "heat"], min_temp=55, max_temp=85, temperature=68, current_temperature=67.5),
    state(
        "camera.room", "idle", friendly_name="Room", entity_picture="/api/camera_proxy/camera.room?token=SECRETCAMERATOKEN", access_token="SECRETCAMERATOKEN"
    ),
    state("binary_sensor.sink", "on", friendly_name="Sink", device_class="moisture"),
    state("binary_sensor.window", "on", friendly_name="Window", device_class="window"),
    state("sensor.hub_chip", "120", friendly_name="Chip", device_class="temperature"),
    state("sensor.room_humidity", "nan", friendly_name="Humidity", device_class="humidity"),
    state("lock.door", "unlocked", friendly_name="Door"),
]


def live() -> HomeAssistantIntegration:
    settings = Settings(_env_file=None, mock_mode=False, homeassistant_url=URL + "/", homeassistant_token="ha-token-123456")
    return HomeAssistantIntegration(settings, get_dashboard_config())


def client(tmp_path, monkeypatch=None, **env: str) -> TestClient:
    app.state.fc = build_state(Settings(_env_file=None, **env) if env else get_settings(), db_path=str(tmp_path / "s.db"))
    authlib._attempts.clear()
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"password": "x"}).status_code == 200
    return c


def test_states_become_devices_and_nothing_secret_comes_along():
    home = build_home(STATES, {"light.lamp": "Bedroom"}, SmartHomeConfig())
    lamp, gone = home["lights"]
    assert lamp["room"] == "Bedroom" and lamp["brightness"] == 50 and lamp["dimmable"]
    assert not gone["available"] and not gone["dimmable"]
    assert [s["id"] for s in home["switches"]] == ["switch.plug"]  # a vacuum's own settings are not switches to flip
    robo = home["vacuums"][0]
    assert robo["battery"] == 15 and robo["state"] == "error" and robo["error"] == "main brush jammed"
    assert home["low_batteries"][0]["level"] == 15
    # the thermostat gives the temperature; a chip in no room and a sensor saying nan are left out
    assert home["summary"] == {"temperature": 67.5, "humidity": None, "lights_on": 1, "lights_total": 1, "open": ["Window"], "unlocked": ["Door"]}
    assert home["sensors"] == []
    assert "SECRETCAMERATOKEN" not in json.dumps(home)


def test_hidden_and_added_devices_follow_the_yaml():
    config = SmartHomeConfig(hide=["light.*"], show_switches=["switch.robo_child_lock"])
    home = build_home(STATES, {}, config)
    assert home["lights"] == [] and len(home["switches"]) == 2


def test_only_offered_presses_are_accepted():
    home = build_home(STATES, {}, SmartHomeConfig())
    assert service_call(home, "light.lamp", "brightness", 40) == ("light", "turn_on", {"entity_id": "light.lamp", "brightness_pct": 40})
    assert service_call(home, "", "lights_off", None) == ("light", "turn_off", {"entity_id": ["light.lamp"]})
    assert service_call(home, "vacuum.robo", "dock", None)[1] == "return_to_base"
    assert service_call(home, "climate.wall", "temperature", 70)[2]["temperature"] == 70
    for bad in [
        ("lock.door", "unlock", None),
        ("lock.door", "on", None),
        ("light.unknown", "on", None),
        ("switch.robo_child_lock", "on", None),
        ("vacuum.robo", "on", None),
        ("light.lamp", "brightness", 0),
        ("light.lamp", "brightness", "nan"),
        ("climate.wall", "temperature", 95),
        ("climate.wall", "mode", "cool"),
    ]:
        with pytest.raises(ValueError):
            service_call(home, *bad)


def test_a_leak_is_critical_and_a_stuck_vacuum_is_a_warning():
    cache = Cache()
    cache.set_ok("smarthome", build_home(STATES, {}, SmartHomeConfig()))
    items = {i["title"]: i for i in build_attention(cache, None, None, utcnow())}
    assert items["Water leak: Sink"]["severity"] == "critical" and items["Water leak: Sink"]["link"] == "/smart-home"
    assert items["Robo is stuck"]["severity"] == "warning" and items["Robo is stuck"]["detail"] == "main brush jammed"


def test_a_planned_device_is_ready_only_when_a_real_one_shows_up():
    config = load_smarthome_config(get_settings().config_dir / "smarthome.yaml")
    assert {p.name: p.owned for p in config.planned}["Roborock"] is True
    home = build_home(STATES, {}, config)
    ready = {p["kind"]: p["ready"] for p in setup_view(config, home, True, False)["planned"]}
    assert ready["vacuum"] and ready["camera"]
    assert not any(p["ready"] for p in setup_view(config, home, True, True)["planned"])
    assert not any(p["ready"] for p in setup_view(config, None, False, False)["planned"])


def test_a_close_up_must_fit_in_the_picture(tmp_path):
    bad = tmp_path / "smarthome.yaml"
    bad.write_text("views:\n  - {name: Window, zoom: [0.8, 0, 0.5]}\n")
    with pytest.raises(ConfigError, match="inside the picture"):
        load_smarthome_config(bad)
    assert load_smarthome_config(tmp_path / "none.yaml").planned == []


@respx.mock
async def test_live_refresh_reads_states_and_rooms():
    respx.get(f"{URL}/api/states").respond(json=STATES)
    rooms = respx.post(f"{URL}/api/template").respond(text="light.lamp|Bedroom\nclimate.wall|Living room\n\n")
    data = await live().fetch()
    assert data["lights"][0]["room"] == "Bedroom" and data["sample"] is False
    assert rooms.calls.last.request.headers["Authorization"] == "Bearer ha-token-123456"
    # a token that is not an administrator's: devices without rooms, not an error
    rooms.respond(401)
    assert (await live().fetch())["lights"][0]["room"] is None
    respx.get(f"{URL}/api/states").respond(401)
    with pytest.raises(TokenRejected):
        await live().fetch()
    assert parse_rooms("garbage\nlight.a|\nlight.b|Den") == {"light.b": "Den"}


@respx.mock
async def test_a_press_is_sent_once_and_a_picture_must_be_a_picture():
    ha = live()
    home = build_home(STATES, {}, SmartHomeConfig())
    start = respx.post(f"{URL}/api/services/vacuum/start").respond(500)
    with pytest.raises(httpx.HTTPStatusError):
        await ha.control(home, "vacuum.robo", "start", None, sample=False)
    assert start.call_count == 1 and json.loads(start.calls.last.request.content) == {"entity_id": "vacuum.robo"}
    frame = respx.get(f"{URL}/api/camera_proxy/camera.room").respond(content=b"jpg", headers={"content-type": "image/jpeg"})
    assert await ha.picture("camera.room") == (b"jpg", "image/jpeg")
    frame.respond(text="<html>", headers={"content-type": "text/html"})
    with pytest.raises(ConnectionError):
        await ha.picture("camera.room")


def test_the_sample_home_answers_presses(tmp_path):
    c = client(tmp_path)
    before = c.get("/api/smart-home").json()
    assert before["status"] == "ok" and before["data"]["sample"] is True and before["data"]["vacuums"][0]["battery"] == 92
    press = lambda **body: c.post("/api/smart-home/control", json=body).status_code  # noqa: E731
    assert press(entity_id="vacuum.roborock", action="start") == 200
    assert press(entity_id="light.kitchen", action="on") == 200
    assert press(entity_id="light.kitchen", action="explode") == 400
    after = c.get("/api/smart-home").json()["data"]
    assert after["vacuums"][0]["state"] == "cleaning" and after["activity"][0]["text"] == "Kitchen turned on"
    assert press(action="lights_off") == 200
    assert c.get("/api/smart-home").json()["data"]["summary"]["lights_on"] == 0
    assert press(entity_id="scene.movie_night", action="scene") == 200
    assert c.get("/api/smart-home").json()["data"]["summary"]["lights_on"] == 1


def test_not_connected_yet_still_has_a_setup_list_and_a_preview(tmp_path):
    c = client(tmp_path, mock_mode=False, data_dir=str(tmp_path))
    env = c.get("/api/smart-home").json()
    assert env["status"] == "disabled" and env["setup_hint"] == ["HOMEASSISTANT_URL", "HOMEASSISTANT_TOKEN"]
    setup = c.get("/api/smart-home/setup").json()["data"]
    assert setup["configured"] is False and setup["planned"][0]["name"] == "Roborock"
    assert c.get("/api/smart-home?preview=1").json()["data"]["sample"] is True
    assert c.post("/api/smart-home/control", json={"entity_id": "light.desk", "action": "off"}).status_code == 409
    assert c.post("/api/smart-home/control", json={"entity_id": "light.desk", "action": "off", "preview": True}).status_code == 200


def test_the_kiosk_can_read_but_not_press_or_watch(tmp_path):
    c = client(tmp_path)
    assert c.get("/api/smart-home/camera/camera.room").headers["content-type"].startswith("image/svg")
    assert c.get("/api/smart-home/camera/camera.other").status_code == 404
    assert c.get("/api/smart-home/camera/camera.room/live").status_code == 404  # the sample apartment has no video
    c.post("/api/auth/logout")
    assert c.get("/api/smart-home").status_code == 401
    c.get(f"/kiosk?token={get_settings().kiosk_token}", follow_redirects=False)
    assert c.get("/api/smart-home").status_code == 200
    assert c.get("/api/smart-home/camera/camera.room").status_code == 403
    assert c.get("/api/smart-home/camera/camera.room/live").status_code == 403
    assert c.post("/api/smart-home/control", json={"entity_id": "light.desk", "action": "off"}).status_code == 403
