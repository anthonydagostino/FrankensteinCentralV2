"""Home Assistant over its REST API: every device in the apartment through one address and one token.

`GET /api/states` has the devices, `POST /api/template` says which room each is in (the REST API has no areas), and
`POST /api/services/...` drives them. Camera pictures are fetched here and handed on, so the token stays on the server.
"""

from __future__ import annotations

import copy
from datetime import timedelta
from typing import Any

import httpx

from ..config_loader import DashboardConfig, SmartHomeConfig, get_smarthome_config
from ..services.smarthome import build_home, service_call
from ..settings import Settings
from ..util import iso, local_tz, utcnow
from .base import BaseIntegration, bearer_headers, load_fixture, make_client, request

SERVICE = "Home Assistant"
ROOMS_TEMPLATE = "{% for s in states %}{% set a = area_name(s.entity_id) %}{% if a %}{{ s.entity_id }}|{{ a }}\n{% endif %}{% endfor %}"
PICTURES = ("image/jpeg", "image/png", "image/webp")


def parse_rooms(text: str) -> dict[str, str]:
    """entity id -> room name from the rendered template."""
    pairs = (line.strip().partition("|") for line in text.splitlines())
    return {eid: room for eid, _, room in pairs if "." in eid and room}


class SampleHome:
    """A made-up apartment that answers presses, so the page can be used before there is anything to connect."""

    def __init__(self, config: SmartHomeConfig) -> None:
        self.config = config.model_copy(update={"hide": [], "show_switches": []})
        raw = copy.deepcopy(load_fixture("smarthome/home.json"))
        self.areas: dict[str, str] = raw["areas"]
        self.states: list[dict[str, Any]] = raw["states"]
        started = utcnow()
        for s in self.states:
            s["last_changed"] = iso(started - timedelta(minutes=s.pop("minutes_ago", 600)))
            if s["entity_id"].endswith("_last_clean_end"):
                s["state"] = s["last_changed"]
            if s["attributes"].get("last_reset") == "midnight":
                s["attributes"]["last_reset"] = iso(started.astimezone(local_tz()).replace(hour=0, minute=0, second=0, microsecond=0))

    def view(self) -> dict[str, Any]:
        return {**build_home(self.states, self.areas, self.config), "sample": True, "url": None}

    def call(self, service: str, body: dict[str, Any]) -> None:
        ids = body["entity_id"] if isinstance(body["entity_id"], list) else [body["entity_id"]]
        if ids == ["scene.movie_night"]:
            self.call("turn_off", {"entity_id": [s["entity_id"] for s in self.states if s["entity_id"].startswith("light.")]})
            self.call("turn_on", {"entity_id": "light.bedside_lamp", "brightness_pct": 20})
            return
        if ids == ["scene.good_morning"]:
            self.call("turn_on", {"entity_id": [s["entity_id"] for s in self.states if s["entity_id"].startswith("light.")], "brightness_pct": 80})
            return
        states = {"turn_on": "on", "turn_off": "off", "start": "cleaning", "pause": "paused", "return_to_base": "returning"}
        for s in self.states:
            if s["entity_id"] not in ids:
                continue
            attrs = s["attributes"]
            new = body.get("hvac_mode") or states.get(service, s["state"])
            if new != s["state"]:
                s["state"], s["last_changed"] = new, iso(utcnow())
            if "temperature" in body:
                attrs["temperature"] = body["temperature"]
            if s["entity_id"].startswith("light.") and new == "on" and attrs.get("supported_color_modes") != ["onoff"]:
                attrs["brightness"] = round(body["brightness_pct"] * 2.55) if "brightness_pct" in body else attrs.get("brightness") or 255


class HomeAssistantIntegration(BaseIntegration):
    name = "smarthome"
    interval_seconds = 15
    required_env = ["HOMEASSISTANT_URL", "HOMEASSISTANT_TOKEN"]

    def __init__(self, settings: Settings, config: DashboardConfig) -> None:
        super().__init__(settings, config)
        self.home = get_smarthome_config()
        self.sample = SampleHome(self.home)

    def _client(self) -> httpx.AsyncClient:
        return make_client(base_url=self.settings.homeassistant_url.rstrip("/"), headers=bearer_headers(self.settings.homeassistant_token))

    async def fetch(self) -> dict[str, Any]:
        async with self._client() as client:
            resp = await request(client, "GET", "/api/states", service=SERVICE)
            resp.raise_for_status()
            # rooms need an administrator's token; without one the devices still show, just not grouped
            rooms = await request(client, "POST", "/api/template", service=SERVICE, retries=0, raise_on_auth=False, json={"template": ROOMS_TEMPLATE})
        areas = parse_rooms(rooms.text) if rooms.status_code == 200 else {}
        home = build_home(resp.json(), areas, self.home)
        there = self.settings.camera_socket.is_socket()
        for camera in home["cameras"]:
            camera["live"] = there and self.home.webcam is not None and camera["name"].casefold() == self.home.webcam.casefold()
        return {**home, "sample": False, "url": self.settings.homeassistant_public_url or None}

    def mock(self) -> dict[str, Any]:
        return self.sample.view()

    async def control(self, home: dict[str, Any], entity_id: str, action: str, value: str | float | None, sample: bool) -> None:
        """Press one control. ValueError when the page does not offer it."""
        domain, service, body = service_call(home, entity_id, action, value)
        if sample:
            self.sample.call(service, body)
            return
        async with self._client() as client:
            # never retried: a second "start" is not the same as one
            resp = await request(client, "POST", f"/api/services/{domain}/{service}", service=SERVICE, retries=0, json=body)
            resp.raise_for_status()

    async def picture(self, entity_id: str) -> tuple[bytes, str]:
        """The camera's current frame and its type."""
        async with self._client() as client:
            resp = await request(client, "GET", f"/api/camera_proxy/{entity_id}", service=SERVICE, retries=0)
            resp.raise_for_status()
        kind = resp.headers.get("content-type", "").partition(";")[0].strip().lower()
        if kind not in PICTURES:
            raise ConnectionError(f"{SERVICE} sent no picture")
        return resp.content, kind
