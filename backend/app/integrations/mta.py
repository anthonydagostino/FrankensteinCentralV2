"""New York City subway: next arrivals at chosen stations and service alerts on their lines, from the MTA's GTFS-RT feeds.

Read only and keyless: since 2024 the MTA feeds need no API key. Arrivals come from the protobuf trip update feeds
(one per line group), alerts from the JSON alerts feed. The protobuf is decoded here with a small wire format
reader rather than a generated binding: the five fields the board needs (route, trip, stop id, arrival and
departure times) have not moved in a decade of GTFS-RT, and a dependency without type stubs is not worth them.

Stations come from the MTA's own table (`mta_stations.json`, from data.ny.gov "MTA Subway Stations"): GTFS stop id
to name, daytime routes and the two direction labels the signs use ("Uptown", "Downtown", "Manhattan"). MTA_STOPS
takes those stop ids; the N and S platform ids are derived.
"""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Iterable, Iterator
from datetime import datetime, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Any

import httpx

from ..config_loader import DashboardConfig
from ..settings import Settings
from ..util import iso, utcnow
from .base import BaseIntegration, Degraded, load_fixture, make_client, request

log = logging.getLogger("frankenstein.subway")

FEED_BASE = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/"
ALERTS_URL = FEED_BASE + "camsys%2Fsubway-alerts.json"
# route -> feed slug (the 1 to 7 and the 42 St shuttle share one feed)
FEED_FOR_ROUTE = {
    **dict.fromkeys(["1", "2", "3", "4", "5", "6", "7", "GS"], "nyct%2Fgtfs"),
    **dict.fromkeys(["A", "C", "E", "H", "FS", "SR"], "nyct%2Fgtfs-ace"),
    **dict.fromkeys(["B", "D", "F", "M", "SF"], "nyct%2Fgtfs-bdfm"),
    "G": "nyct%2Fgtfs-g",
    "J": "nyct%2Fgtfs-jz",
    "Z": "nyct%2Fgtfs-jz",
    **dict.fromkeys(["N", "Q", "R", "W"], "nyct%2Fgtfs-nqrw"),
    "L": "nyct%2Fgtfs-l",
    "SI": "nyct%2Fgtfs-si",
}
HORIZON_MIN = 45
PER_DIRECTION = 4
MAX_ALERTS = 6
# alert types from the MTA's "mercury" extension that mean trouble right now, as opposed to a planned weekend change
DISRUPTION_TYPES = {"delays", "expect delays", "suspended", "part suspended", "reduced service", "service change", "reroute", "stops skipped"}
STATIONS_FILE = Path(__file__).with_name("mta_stations.json")


class UnknownStop(ValueError):
    """MTA_STOPS names a stop id that is not in the station table."""


@lru_cache(maxsize=1)
def stations() -> dict[str, dict[str, Any]]:
    """The station table, keyed by GTFS stop id (the parent, without the N or S suffix)."""
    loaded: dict[str, dict[str, Any]] = json.loads(STATIONS_FILE.read_text(encoding="utf-8"))
    return loaded


def resolve_stops(spec: str) -> list[dict[str, Any]]:
    """MTA_STOPS ("128,A28") to station rows with their id; unknown ids raise UnknownStop with a hint."""
    table = stations()
    out = []
    for raw in spec.split(","):
        sid = raw.strip().upper()
        if not sid:
            continue
        row = table.get(sid) or table.get(sid.rstrip("NS"))
        if row is None:
            raise UnknownStop(f"MTA_STOPS has no station {raw.strip()!r}; use GTFS stop ids from the MTA station table (34 St-Penn Station is 128 and A28)")
        out.append({"id": sid.rstrip("NS") if sid not in table else sid, **row})
    return out


def find_stations(query: str, limit: int = 8) -> list[dict[str, Any]]:
    """Stations whose name contains `query` (case insensitive), for the setup hint and the settings page."""
    needle = query.strip().lower()
    if not needle:
        return []
    hits = [{"id": sid, **row} for sid, row in stations().items() if needle in row["name"].lower()]
    hits.sort(key=lambda r: (r["name"], r["id"]))
    return hits[:limit]


# ------------------------------------------------------------------------- protobuf
def _varint(buf: bytes, i: int) -> tuple[int, int]:
    shift = 0
    result = 0
    while True:
        if i >= len(buf):
            raise ValueError("truncated varint")
        b = buf[i]
        i += 1
        result |= (b & 0x7F) << shift
        if not b & 0x80:
            return result, i
        shift += 7
        if shift > 63:
            raise ValueError("varint too long")


def wire_fields(buf: bytes) -> Iterator[tuple[int, int, Any]]:
    """(field number, wire type, value) for each field in a protobuf message. Varints come back as int,
    length delimited fields as bytes, fixed width fields as their raw bytes."""
    i = 0
    n = len(buf)
    while i < n:
        key, i = _varint(buf, i)
        fnum, wtype = key >> 3, key & 7
        if wtype == 0:
            value, i = _varint(buf, i)
            yield fnum, wtype, value
        elif wtype == 1:
            yield fnum, wtype, buf[i : i + 8]
            i += 8
        elif wtype == 2:
            length, i = _varint(buf, i)
            if i + length > n:
                raise ValueError("truncated field")
            yield fnum, wtype, buf[i : i + length]
            i += length
        elif wtype == 5:
            yield fnum, wtype, buf[i : i + 4]
            i += 4
        else:
            raise ValueError(f"unsupported wire type {wtype}")


def _event_time(buf: bytes) -> int | None:
    """StopTimeEvent.time (field 2)."""
    for fnum, wtype, value in wire_fields(buf):
        if fnum == 2 and wtype == 0:
            return int(value)
    return None


def decode_trip_updates(feed: bytes, wanted: Iterable[str]) -> list[dict[str, Any]]:
    """TripUpdates in a FeedMessage as {route, trip, stops: [(stop_id, arrival, departure)]} with epoch seconds.

    Only trips and stops whose raw bytes contain a wanted platform id are decoded: a feed covers whole lines, the
    board a few platforms. A chance match in other bytes is harmless, because the board checks the decoded id."""
    needles = [w.encode() for w in wanted]
    out: list[dict[str, Any]] = []
    for fnum, wtype, entity in wire_fields(feed):
        if fnum != 2 or wtype != 2 or not any(n in entity for n in needles):  # FeedMessage.entity
            continue
        for f2, w2, update in wire_fields(entity):
            if f2 != 3 or w2 != 2:  # FeedEntity.trip_update
                continue
            route: str | None = None
            trip: str | None = None
            stops: list[tuple[str, int | None, int | None]] = []
            for f3, w3, value in wire_fields(update):
                if f3 == 1 and w3 == 2:  # TripUpdate.trip
                    for f4, w4, field in wire_fields(value):
                        if f4 == 5 and w4 == 2:
                            route = field.decode("utf-8", "replace")
                        elif f4 == 1 and w4 == 2:
                            trip = field.decode("utf-8", "replace")
                elif f3 == 2 and w3 == 2 and any(n in value for n in needles):  # TripUpdate.stop_time_update
                    stop_id: str | None = None
                    arrival: int | None = None
                    departure: int | None = None
                    for f4, w4, field in wire_fields(value):
                        if f4 == 4 and w4 == 2:
                            stop_id = field.decode("utf-8", "replace")
                        elif f4 == 2 and w4 == 2:
                            arrival = _event_time(field)
                        elif f4 == 3 and w4 == 2:
                            departure = _event_time(field)
                    if stop_id:
                        stops.append((stop_id, arrival, departure))
            if route:
                out.append({"route": route, "trip": trip, "stops": stops})
    return out


# ------------------------------------------------------------------------- shaping
def platforms(watched: list[dict[str, Any]]) -> list[str]:
    """Platform ids as the feeds name them: the station id plus N or S."""
    return [f"{st['id']}{d}" for st in watched for d in ("N", "S")]


def feed_route(station_id: str, route: str) -> str:
    """A route as the feeds name it. The station table and the signs call every shuttle S; the feeds keep the three apart,
    and only the stop says which one it is: 901 and 902 are the 42 St shuttle, the H stops Rockaway, the rest Franklin Av."""
    if route == "S":
        return "GS" if station_id.startswith("9") else "H" if station_id.startswith("H") else "FS"
    return "SI" if route == "SIR" else route


def _route_label(route: str) -> str:
    """Feed route ids as the signs show them: GS is the 42 St shuttle (S), FS the Franklin Av shuttle, H the Rockaway shuttle."""
    return {"GS": "S", "FS": "S", "H": "S", "SR": "S", "SF": "S", "SI": "SIR"}.get(route, route)


def arrivals_board(updates: list[dict[str, Any]], watched: list[dict[str, Any]], now: datetime) -> list[dict[str, Any]]:
    """Per watched station, the next trains in each direction within HORIZON_MIN, soonest first."""
    now_ts = now.timestamp()
    per_platform: dict[str, list[dict[str, Any]]] = {p: [] for p in platforms(watched)}
    for update in updates:
        for stop_id, arrival, departure in update["stops"]:
            if stop_id not in per_platform:
                continue
            when = arrival or departure
            if when is None:
                continue
            minutes = (when - now_ts) / 60
            if minutes < -0.5 or minutes > HORIZON_MIN:
                continue
            per_platform[stop_id].append(
                {
                    "route": _route_label(update["route"]),
                    "minutes": max(0, int(minutes)),
                    "time": iso(datetime.fromtimestamp(when, tz=now.tzinfo)),
                    "trip": update["trip"],
                }
            )
    out = []
    for st in watched:
        directions = []
        for suffix, label_key in (("N", "north"), ("S", "south")):
            rows = sorted(per_platform[f"{st['id']}{suffix}"], key=lambda r: r["minutes"])
            directions.append({"label": st[label_key], "arrivals": rows[:PER_DIRECTION]})
        out.append({"id": st["id"], "name": st["name"], "routes": st["routes"], "borough": st["borough"], "directions": directions})
    return out


def _text(block: Any) -> str:
    """First English translation of a GTFS-RT TranslatedString (JSON form)."""
    if not isinstance(block, dict):
        return ""
    translations = block.get("translation") or []
    english = [t for t in translations if isinstance(t, dict) and t.get("language", "en") == "en"]
    pick = (english or translations or [{}])[0]
    return str(pick.get("text") or "").strip() if isinstance(pick, dict) else ""


def parse_alerts(payload: dict[str, Any], routes: set[str], now: datetime) -> list[dict[str, Any]]:
    """Active alerts touching any of `routes` (ids as the feeds name them), disruptions first, newest first. Planned work is kept but
    flagged so the UI can tuck it away."""
    now_ts = now.timestamp()
    out = []
    for entity in payload.get("entity") or []:
        alert = entity.get("alert") if isinstance(entity, dict) else None
        if not isinstance(alert, dict):
            continue
        periods = alert.get("active_period") or [{}]
        active = any(float(p.get("start", 0) or 0) <= now_ts <= float(p.get("end", 4e12) or 4e12) for p in periods if isinstance(p, dict))
        if not active:
            continue
        hit = sorted(
            {
                _route_label(str(ie["route_id"]))
                for ie in alert.get("informed_entity") or []
                if isinstance(ie, dict) and ie.get("route_id") and str(ie["route_id"]) in routes
            }
        )
        if not hit:
            continue
        mercury = alert.get("transit_realtime.mercury_alert") or {}
        kind = str(mercury.get("alert_type") or alert.get("effect") or "").strip()
        header = _text(alert.get("header_text"))
        if not header:
            continue
        disruption = any(word in kind.lower() for word in DISRUPTION_TYPES) and not kind.lower().startswith("planned")
        updated = mercury.get("updated_at") or mercury.get("created_at") or 0
        out.append(
            {
                "routes": hit,
                "kind": kind or None,
                "header": header[:280],
                "disruption": disruption,
                "updated_at": iso(datetime.fromtimestamp(float(updated), tz=now.tzinfo)) if updated else None,
            }
        )
    # disruptions first; within a group the newest first
    out.sort(key=lambda a: (bool(a["disruption"]), str(a["updated_at"] or "")), reverse=True)
    return out[:MAX_ALERTS]


def build_subway(board: list[dict[str, Any]], alerts: list[dict[str, Any]], now: datetime, feed_errors: list[str]) -> dict[str, Any]:
    return {
        "stations": board,
        "alerts": alerts,
        "disruptions": sum(1 for a in alerts if a["disruption"]),
        "feed_errors": feed_errors,
        "generated_at": iso(now),
    }


# ------------------------------------------------------------------------- integration
class MTAIntegration(BaseIntegration):
    name = "subway"
    interval_seconds = 60
    required_env = ["MTA_STOPS"]

    def __init__(self, settings: Settings, config: DashboardConfig) -> None:
        super().__init__(settings, config)

    def watched(self) -> list[dict[str, Any]]:
        return resolve_stops(self.settings.mta_stops)

    @staticmethod
    def feeds_for(watched: list[dict[str, Any]]) -> dict[str, list[str]]:
        """feed slug -> routes (feed ids), for the stations' daytime routes (unknown letters are skipped, not fatal)."""
        feeds: dict[str, list[str]] = {}
        for st in watched:
            for route in (feed_route(st["id"], r) for r in st["routes"]):
                slug = FEED_FOR_ROUTE.get(route)
                if slug and route not in feeds.get(slug, []):
                    feeds.setdefault(slug, []).append(route)
        return feeds

    async def _feed(self, client: httpx.AsyncClient, slug: str) -> bytes:
        resp = await request(client, "GET", FEED_BASE + slug, retries=1, service="MTA")
        if resp.status_code >= 400:
            raise httpx.HTTPStatusError(f"MTA feed {slug} answered HTTP {resp.status_code}", request=resp.request, response=resp)
        return resp.content

    async def _alerts(self, client: httpx.AsyncClient) -> dict[str, Any]:
        resp = await request(client, "GET", ALERTS_URL, retries=1, service="MTA")
        if resp.status_code >= 400:
            raise httpx.HTTPStatusError(f"MTA alerts answered HTTP {resp.status_code}", request=resp.request, response=resp)
        body = resp.json()
        return body if isinstance(body, dict) else {}

    async def fetch(self) -> dict[str, Any]:
        watched = self.watched()
        feeds = self.feeds_for(watched)
        now = utcnow()
        async with make_client(timeout=15.0) as client:
            feed_results, (alerts_result,) = await asyncio.gather(
                asyncio.gather(*(self._feed(client, slug) for slug in feeds), return_exceptions=True),
                asyncio.gather(self._alerts(client), return_exceptions=True),
            )
        updates: list[dict[str, Any]] = []
        errors: list[str] = []
        for slug, result in zip(feeds, feed_results, strict=True):
            if isinstance(result, BaseException):
                errors.append(f"{'/'.join(feeds[slug])}: {result.__class__.__name__}")
                continue
            try:
                updates.extend(decode_trip_updates(result, platforms(watched)))
            except ValueError as exc:
                errors.append(f"{'/'.join(feeds[slug])}: {exc}")
        routes = {r for rs in feeds.values() for r in rs}
        alerts: list[dict[str, Any]] = []
        if isinstance(alerts_result, BaseException):
            errors.append(f"alerts: {alerts_result.__class__.__name__}")
        else:
            alerts = parse_alerts(alerts_result, routes, now)
        data = build_subway(arrivals_board(updates, watched, now), alerts, now, errors)
        if errors and len(errors) == len(feeds) + 1:
            raise ConnectionError("MTA feeds unreachable: " + "; ".join(errors))
        if errors:
            raise Degraded(data, "Some MTA feeds failed: " + "; ".join(errors))
        return data

    def mock(self) -> dict[str, Any]:
        """Fixture arrivals as minute offsets from now, so the mock board always shows trains ahead."""
        fx = load_fixture("mta/subway.json")
        now = utcnow().replace(second=0, microsecond=0)
        table = stations()
        board = []
        for st in fx["stations"]:
            row = table[st["id"]]
            directions = []
            for suffix, key in (("N", "north"), ("S", "south")):
                arrivals = [
                    {
                        "route": a["route"],
                        "minutes": int(a["in_minutes"]),
                        "time": iso(now + timedelta(minutes=int(a["in_minutes"]))),
                        "trip": f"mock-{st['id']}{suffix}-{i}",
                    }
                    for i, a in enumerate(st.get(key) or [])
                ][:PER_DIRECTION]
                directions.append({"label": row[key], "arrivals": arrivals})
            board.append({"id": st["id"], "name": row["name"], "routes": row["routes"], "borough": row["borough"], "directions": directions})
        alerts = [{**a, "updated_at": iso(now - timedelta(minutes=int(a.pop("minutes_ago", 20))))} for a in fx.get("alerts") or []]
        return build_subway(board, alerts, now, [])
