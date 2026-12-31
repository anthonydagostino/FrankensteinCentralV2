"""Turns Home Assistant's raw states into the Smart home page: lights, climate, vacuum, cameras, doors, recent changes.

Pure functions over the shapes `GET /api/states` returns, so the sample home and the real one take the same path.
Only named attributes are copied: a camera state carries an access token in `entity_picture`, which must stay here.
"""

from __future__ import annotations

from collections.abc import Iterable
from fnmatch import fnmatchcase
from typing import Any

from ..config_loader import SmartHomeConfig

HAZARDS = {"moisture": "Water leak", "smoke": "Smoke", "gas": "Gas", "carbon_monoxide": "Carbon monoxide"}
OPENINGS = ("door", "window", "garage_door", "opening")
SHOWN_SWITCHES = ("outlet", "switch")
GONE = ("unavailable", "unknown")
ACTIVITY_LIMIT = 8
LOW_BATTERY = 20
VACUUM_STATES = ("cleaning", "docked", "idle", "paused", "returning", "error")

# action -> (entity domain, Home Assistant service). Nothing outside this table can be called from the dashboard;
# locks are read only on purpose.
ACTIONS: dict[str, tuple[tuple[str, ...], str]] = {
    "on": (("light", "switch"), "turn_on"),
    "off": (("light", "switch"), "turn_off"),
    "brightness": (("light",), "turn_on"),
    "temperature": (("climate",), "set_temperature"),
    "mode": (("climate",), "set_hvac_mode"),
    "start": (("vacuum",), "start"),
    "pause": (("vacuum",), "pause"),
    "dock": (("vacuum",), "return_to_base"),
    "locate": (("vacuum",), "locate"),
    "scene": (("scene",), "turn_on"),
}


def _number(value: Any) -> float | None:
    try:
        n = float(value)
    except (TypeError, ValueError):
        return None
    return round(n, 1) if abs(n) < 1e9 else None  # also drops nan and inf


def _scaled(value: Any, factor: float) -> float | None:
    try:
        return float(value) * factor
    except (TypeError, ValueError):
        return None


def _mean(values: Iterable[float]) -> float | None:
    vals = list(values)
    return round(sum(vals) / len(vals), 1) if vals else None


def build_player(states: list[dict[str, Any]], wanted: str | None) -> dict[str, Any] | None:
    """The Spotify player. Its picture address carries a Home Assistant token, so no picture is passed on."""
    names = [str(s.get("entity_id") or "") for s in states]
    eid = wanted or next((n for n in names if n.startswith("media_player.spotify")), None)
    if eid not in names:
        return None
    raw = states[names.index(eid)]
    attrs = raw.get("attributes") or {}
    state, level = str(raw.get("state") or ""), _scaled(attrs.get("volume_level"), 100)
    said = {k: str(attrs[f"media_{k}"]) if attrs.get(f"media_{k}") else None for k in ("title", "artist", "playlist")}
    return {
        "id": eid,
        "available": state not in GONE,
        "state": state if state in ("playing", "paused") else "idle",
        **said,
        "volume": round(level) if level is not None else None,
        "source": attrs.get("source"),
        "sources": [str(s) for s in attrs.get("source_list") or []],
    }


def build_home(states: list[dict[str, Any]], areas: dict[str, str], config: SmartHomeConfig) -> dict[str, Any]:
    """The page's data. Kinds with no device come back as empty lists."""
    out: dict[str, Any] = {
        k: [] for k in ("lights", "switches", "climate", "vacuums", "locks", "cameras", "scenes", "sensors", "openings", "hazards", "power", "meters")
    }
    activity: list[dict[str, Any]] = []
    batteries: list[dict[str, Any]] = []
    by_id = {str(s.get("entity_id") or ""): s for s in states}

    for eid, raw in by_id.items():
        domain, _, slug = eid.partition(".")
        if any(fnmatchcase(eid, pattern) for pattern in config.hide):
            continue
        attrs = raw.get("attributes") or {}
        state = str(raw.get("state") or "")
        device_class = attrs.get("device_class")
        changed = raw.get("last_changed")
        base = {
            "id": eid,
            "name": str(attrs.get("friendly_name") or slug.replace("_", " ").capitalize()),
            "room": areas.get(eid),
            "available": state not in GONE,
            "changed": changed,
        }
        said: str | None = None
        if domain == "light":
            modes = attrs.get("supported_color_modes") or []
            level = _number(attrs.get("brightness"))
            out["lights"].append(
                {
                    **base,
                    "on": state == "on",
                    "dimmable": any(m != "onoff" for m in modes),
                    "brightness": max(1, round(level / 255 * 100)) if level is not None and state == "on" else None,
                }
            )
            said = f"turned {state}"
        elif domain == "switch" and (device_class in SHOWN_SWITCHES or eid in config.show_switches):
            out["switches"].append({**base, "on": state == "on"})
            said = f"turned {state}"
        elif domain == "climate":
            out["climate"].append(
                {
                    **base,
                    "mode": state,
                    "modes": [str(m) for m in attrs.get("hvac_modes") or []],
                    "action": attrs.get("hvac_action"),
                    "current": _number(attrs.get("current_temperature")),
                    "target": _number(attrs.get("temperature")),
                    "low": _number(attrs.get("target_temp_low")),
                    "high": _number(attrs.get("target_temp_high")),
                    "min": _number(attrs.get("min_temp")),
                    "max": _number(attrs.get("max_temp")),
                    "step": _number(attrs.get("target_temp_step")) or 1,
                    "humidity": _number(attrs.get("current_humidity")),
                }
            )
            said = f"set to {state.replace('_', ' ')}"
        elif domain == "vacuum":
            # Home Assistant moved the battery and the last clean from vacuum attributes to sensors named after it
            def beside(suffix: str, vacuum: str = slug) -> Any:
                value = (by_id.get(f"sensor.{vacuum}_{suffix}") or {}).get("state")
                return None if value in GONE else value

            error = beside("vacuum_error")
            out["vacuums"].append(
                {
                    **base,
                    "state": state if state in VACUUM_STATES else "idle",
                    "battery": _number(attrs.get("battery_level") if attrs.get("battery_level") is not None else beside("battery")),
                    "progress": _number(beside("cleaning_progress")),
                    "last_clean": beside("last_clean_end"),
                    "error": str(error).replace("_", " ") if error and str(error) != "none" else None,
                }
            )
            said = {"cleaning": "started cleaning", "docked": "is on its dock", "returning": "is heading home", "paused": "paused", "error": "is stuck"}.get(
                state
            )
        elif domain == "lock":
            out["locks"].append({**base, "locked": state == "locked", "state": state})
            said = state
        elif domain == "camera":
            out["cameras"].append(base)
        elif domain == "scene":
            out["scenes"].append({"id": eid, "name": base["name"]})
        elif domain == "binary_sensor" and device_class in OPENINGS:
            out["openings"].append({**base, "open": state == "on"})
            said = "opened" if state == "on" else "closed"
        elif domain == "binary_sensor" and device_class in HAZARDS:
            out["hazards"].append({**base, "on": state == "on", "label": HAZARDS[device_class]})
            said = "raised an alarm" if state == "on" else None
        elif domain == "sensor" and device_class in ("temperature", "humidity") and base["room"]:
            # only sensors placed in a room: a hub also reports chip and freezer temperatures
            value = _number(state)
            if value is not None:
                out["sensors"].append({**base, "kind": device_class, "value": value, "unit": attrs.get("unit_of_measurement")})
        elif domain == "sensor" and device_class == "power":
            # kilowatts become watts before the rounding, so a 64 W television read in kW keeps its 64
            unit = str(attrs.get("unit_of_measurement") or "W")
            watts = _number(_scaled(state, 1000 if unit.lower() == "kw" else 1))
            if watts is not None:
                out["power"].append({**base, "watts": watts})
        elif domain == "sensor" and device_class == "energy":
            unit = str(attrs.get("unit_of_measurement") or "kWh")
            kwh = _scaled(state, 0.001 if unit.lower() == "wh" else 1)
            if kwh is not None and abs(kwh) < 1e9:
                out["meters"].append(
                    {
                        **base,
                        "kwh": round(kwh, 3),
                        "daily": attrs.get("last_reset") is not None and attrs.get("state_class") != "total_increasing",
                        "last_reset": attrs.get("last_reset"),
                    }
                )
        elif domain == "sensor" and device_class == "battery":
            level = _number(state)
            if level is not None and level <= LOW_BATTERY:
                batteries.append({"id": eid, "name": base["name"], "level": level})
        if said and base["available"] and changed:
            activity.append({"id": eid, "kind": domain, "text": f"{base['name']} {said}", "at": changed})

    for rows in out.values():
        rows.sort(key=lambda r: (r.get("room") is None, r.get("room") or "", r["name"].lower()))
    activity.sort(key=lambda a: str(a["at"]), reverse=True)

    lights = [x for x in out["lights"] if x["available"]]
    inside = [c["current"] for c in out["climate"] if c["current"] is not None] or [s["value"] for s in out["sensors"] if s["kind"] == "temperature"]
    damp = [s["value"] for s in out["sensors"] if s["kind"] == "humidity"] or [c["humidity"] for c in out["climate"] if c["humidity"] is not None]
    return {
        **out,
        "player": build_player(states, config.music.player),
        "energy": energy_now(out["power"], config.energy.main),
        "low_batteries": batteries,
        "activity": activity[:ACTIVITY_LIMIT],
        "summary": {
            "temperature": _mean(inside),
            "humidity": _mean(damp),
            "lights_on": sum(1 for x in lights if x["on"]),
            "lights_total": len(lights),
            "open": [o["name"] for o in out["openings"] if o["available"] and o["open"]],
            "unlocked": [x["name"] for x in out["locks"] if x["available"] and not x["locked"]],
        },
    }


def energy_now(power: list[dict[str, Any]], main: str | None) -> dict[str, Any]:
    """What the apartment draws right now and what draws the most. With a whole-home sensor the plugs are not added
    on top of it; without one the plugs are all there is."""
    live = [p for p in power if p["available"]]
    whole = next((p for p in live if p["id"] == main), None) if main else None
    if whole is None and len(live) >= 3:
        # among three or more, a sensor that reads at least the sum of the others is the whole home, whatever it is called
        biggest = max(live, key=lambda p: p["watts"])
        if biggest["watts"] >= sum(p["watts"] for p in live if p is not biggest) and biggest["watts"] > 0:
            whole = biggest
    devices = sorted((p for p in live if p is not whole), key=lambda p: -p["watts"])
    watts = whole["watts"] if whole else (sum(p["watts"] for p in devices) if devices else None)
    return {
        "watts_now": round(watts, 1) if watts is not None else None,
        "main": whole["id"] if whole else None,
        "top": [{"id": p["id"], "name": p["name"], "room": p["room"], "watts": p["watts"]} for p in devices[:4]],
    }


KIND_LIST = {"light": "lights", "switch": "switches", "vacuum": "vacuums", "camera": "cameras", "climate": "climate", "sensor": "sensors", "lock": "locks"}


def setup_view(config: SmartHomeConfig, home: dict[str, Any] | None, configured: bool, sample: bool) -> dict[str, Any]:
    """What is still missing before the page is live. Sample devices never count as connected."""
    real = home if home and not sample else {}
    return {
        "configured": configured,
        "sample": sample,
        "planned": [{**p.model_dump(), "ready": bool(real.get(KIND_LIST[p.kind]))} for p in config.planned],
        "views": [v.model_dump() for v in config.views],
        "edit": "config/smarthome.yaml",
    }


def service_call(home: dict[str, Any], entity_id: str, action: str, value: str | float | None) -> tuple[str, str, dict[str, Any]]:
    """(domain, service, body) for one press, or ValueError. The device must be one the page shows, so a hidden or
    unknown entity cannot be driven, and values are checked against what the device reports."""
    if action == "lights_off":
        ids = [x["id"] for x in home["lights"] if x["on"] and x["available"]]
        if not ids:
            raise ValueError("No light is on")
        return "light", "turn_off", {"entity_id": ids}
    if action not in ACTIONS:
        raise ValueError(f"Unknown action {action}")
    domains, service = ACTIONS[action]
    domain = entity_id.partition(".")[0]
    rows = home.get({"light": "lights", "switch": "switches", "vacuum": "vacuums", "scene": "scenes"}.get(domain, domain)) or []
    device = next((r for r in rows if r["id"] == entity_id), None) if domain in domains else None
    if device is None:
        raise ValueError(f"No device here can do that ({action})")
    body: dict[str, Any] = {"entity_id": entity_id}
    if action == "brightness":
        level = _number(value)
        if level is None or not 1 <= level <= 100:
            raise ValueError("Brightness must be 1 to 100")
        body["brightness_pct"] = round(level)
    elif action == "temperature":
        target = _number(value)
        low, high = device["min"], device["max"]
        if target is None or (low is not None and target < low) or (high is not None and target > high):
            raise ValueError("That temperature is outside what the thermostat allows")
        body["temperature"] = target
    elif action == "mode":
        if value not in device["modes"]:
            raise ValueError("The thermostat does not have that mode")
        body["hvac_mode"] = value
    return domain, service, body
