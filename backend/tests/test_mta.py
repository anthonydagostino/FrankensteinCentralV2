"""New York City subway: the protobuf reader, the arrivals board, alerts, station lookup, and the live fetch paths."""

from __future__ import annotations

import json
from datetime import UTC, datetime

import httpx
import pytest
import respx

from app.config_loader import get_dashboard_config
from app.integrations.base import Degraded
from app.integrations.mta import (
    ALERTS_URL,
    FEED_BASE,
    MTAIntegration,
    UnknownStop,
    arrivals_board,
    decode_trip_updates,
    find_stations,
    parse_alerts,
    platforms,
    resolve_stops,
)
from app.settings import Settings

NOW = datetime(2026, 12, 8, 13, 0, tzinfo=UTC)
T0 = int(NOW.timestamp())


# ---------------------------------------------------------------- a tiny protobuf encoder, so the reader is tested against real wire bytes
def _varint(n: int) -> bytes:
    out = bytearray()
    while True:
        bit = n & 0x7F
        n >>= 7
        if n:
            out.append(bit | 0x80)
        else:
            out.append(bit)
            return bytes(out)


def field_varint(num: int, value: int) -> bytes:
    return _varint(num << 3) + _varint(value)


def field_bytes(num: int, value: bytes) -> bytes:
    return _varint((num << 3) | 2) + _varint(len(value)) + value


def stop_time(stop_id: str, arrival: int | None, departure: int | None = None) -> bytes:
    body = b""
    if arrival is not None:
        body += field_bytes(2, field_varint(2, arrival))
    if departure is not None:
        body += field_bytes(3, field_varint(2, departure))
    return body + field_bytes(4, stop_id.encode())


def trip_update(route: str, trip: str, stops: list[bytes]) -> bytes:
    descriptor = field_bytes(1, trip.encode()) + field_bytes(5, route.encode())
    return field_bytes(1, descriptor) + b"".join(field_bytes(2, s) for s in stops)


def feed(*updates: bytes) -> bytes:
    header = field_bytes(1, field_bytes(1, b"2.0") + field_varint(3, T0))
    entities = b"".join(field_bytes(2, field_bytes(1, f"e{i}".encode()) + field_bytes(3, u)) for i, u in enumerate(updates))
    # a vehicle position entity (field 4) and an unknown fixed64 field must be skipped, not choke the reader
    noise = field_bytes(2, field_bytes(1, b"v1") + field_bytes(4, field_bytes(1, b"x")) + _varint((9 << 3) | 1) + b"\x00" * 8)
    return header + entities + noise


SAMPLE = feed(
    trip_update("1", "a", [stop_time("127N", T0 + 60), stop_time("128N", T0 + 150, T0 + 160), stop_time("129N", T0 + 300)]),
    trip_update("3", "b", [stop_time("128N", T0 + 400)]),
    trip_update("2", "c", [stop_time("128S", None, T0 + 90)]),  # departure only
    trip_update("2", "d", [stop_time("128S", T0 - 120)]),  # already gone
    trip_update("1", "e", [stop_time("128S", T0 + 60 * 50)]),  # past the horizon
    trip_update("E", "f", [stop_time("A28S", T0 + 200)]),
)


def test_reader_decodes_routes_trips_and_stop_times():
    updates = decode_trip_updates(SAMPLE, [""])  # every id contains the empty string, so nothing is skipped
    assert [u["route"] for u in updates] == ["1", "3", "2", "2", "1", "E"]
    assert updates[0]["trip"] == "a"
    assert updates[0]["stops"][1] == ("128N", T0 + 150, T0 + 160)
    assert updates[2]["stops"] == [("128S", None, T0 + 90)]


def test_reader_rejects_truncated_input():
    with pytest.raises(ValueError):
        decode_trip_updates(SAMPLE[:-3], [""])


def test_board_groups_by_platform_and_direction_label():
    watched = resolve_stops("128,A28")
    updates = decode_trip_updates(SAMPLE, platforms(watched))
    assert [(u["trip"], [s[0] for s in u["stops"]]) for u in updates][:2] == [("a", ["128N"]), ("b", ["128N"])]
    board = arrivals_board(updates, watched, NOW)
    assert board == arrivals_board(decode_trip_updates(SAMPLE, [""]), watched, NOW)  # skipping changes no arrival
    penn = board[0]
    assert penn["name"] == "34 St-Penn Station" and penn["routes"] == ["1", "2", "3"]
    uptown, downtown = penn["directions"]
    assert uptown["label"] == "Uptown" and downtown["label"] == "Downtown"
    assert [(a["route"], a["minutes"]) for a in uptown["arrivals"]] == [("1", 2), ("3", 6)]
    # departure-only stop counts, the departed train and the one 50 minutes out do not
    assert [(a["route"], a["minutes"]) for a in downtown["arrivals"]] == [("2", 1)]
    assert board[1]["directions"][1]["arrivals"][0]["route"] == "E"
    assert board[1]["directions"][0]["arrivals"] == []


def test_resolve_stops_accepts_platform_ids_and_rejects_unknown():
    assert [s["id"] for s in resolve_stops(" 128n , A28S")] == ["128", "A28"]
    with pytest.raises(UnknownStop, match="no station"):
        resolve_stops("128,ZZ9")


def test_find_stations_by_name():
    hits = find_stations("penn station")
    assert {h["id"] for h in hits} == {"128", "A28"}
    assert find_stations("") == []


def alert(routes: list[str], text: str, kind: str, start: int, end: int | None = None, updated: int | None = None) -> dict:
    period: dict = {"start": start}
    if end:
        period["end"] = end
    return {
        "id": f"a-{text[:8]}",
        "alert": {
            "active_period": [period],
            "informed_entity": [{"agency_id": "MTASBWY", "route_id": r} for r in routes],
            "header_text": {"translation": [{"text": text, "language": "en"}, {"text": "<p>html</p>", "language": "en-html"}]},
            "transit_realtime.mercury_alert": {"alert_type": kind, "created_at": start, "updated_at": updated or start},
        },
    }


ALERTS = {
    "entity": [
        alert(["2", "5"], "Downtown [2] trains are running with delays.", "Delays", T0 - 600),
        alert(["C"], "Uptown [C] trains skip 50 St this weekend.", "Planned - Stops Skipped", T0 - 86400),
        alert(["1"], "Tomorrow's work.", "Planned - Part Suspended", T0 + 3600),
        alert(["L"], "L trains are delayed.", "Delays", T0 - 60),
        alert(["3"], "Old delay, over.", "Delays", T0 - 7200, T0 - 3600),
        alert(["A", "GS"], "Shuttle and A delays.", "Expect Delays", T0 - 120, updated=T0 - 30),
    ]
}


def test_alerts_filter_to_the_routes_watched_and_rank_disruptions_first():
    rows = parse_alerts(ALERTS, {"1", "2", "3", "A", "C", "E", "S"}, NOW)
    assert [r["header"][:12] for r in rows] == ["Shuttle and ", "Downtown [2]", "Uptown [C] t"]
    assert rows[0]["routes"] == ["A", "S"] and rows[0]["disruption"] is True
    assert rows[1]["routes"] == ["2"]  # the 5 is not watched
    assert rows[2]["disruption"] is False and rows[2]["kind"] == "Planned - Stops Skipped"


def settings(**overrides) -> Settings:
    base = dict(mock_mode=False, mta_stops="128,A28")
    base.update(overrides)
    return Settings(_env_file=None, **base)


def test_feeds_for_dedupes_by_line_group():
    integ = MTAIntegration(settings(), get_dashboard_config())
    assert integ.feeds_for(integ.watched()) == {"nyct%2Fgtfs": ["1", "2", "3"], "nyct%2Fgtfs-ace": ["A", "C", "E"]}


@respx.mock
@pytest.mark.asyncio
async def test_fetch_merges_feeds_and_alerts(monkeypatch):
    monkeypatch.setattr("app.integrations.mta.utcnow", lambda: NOW)
    respx.get(FEED_BASE + "nyct%2Fgtfs").mock(return_value=httpx.Response(200, content=SAMPLE))
    respx.get(FEED_BASE + "nyct%2Fgtfs-ace").mock(return_value=httpx.Response(200, content=SAMPLE))
    respx.get(ALERTS_URL).mock(return_value=httpx.Response(200, json=ALERTS))
    data = await MTAIntegration(settings(), get_dashboard_config()).fetch()
    assert [s["id"] for s in data["stations"]] == ["128", "A28"]
    assert data["stations"][1]["directions"][1]["arrivals"][0]["route"] == "E"
    assert data["disruptions"] == 2 and data["feed_errors"] == []


@respx.mock
@pytest.mark.asyncio
async def test_one_dead_feed_degrades_and_all_dead_errors(monkeypatch):
    monkeypatch.setattr("app.integrations.mta.utcnow", lambda: NOW)
    respx.get(FEED_BASE + "nyct%2Fgtfs").mock(return_value=httpx.Response(200, content=SAMPLE))
    respx.get(FEED_BASE + "nyct%2Fgtfs-ace").mock(return_value=httpx.Response(503))
    respx.get(ALERTS_URL).mock(return_value=httpx.Response(200, json=ALERTS))
    with pytest.raises(Degraded) as deg:
        await MTAIntegration(settings(), get_dashboard_config()).fetch()
    assert deg.value.data["stations"][0]["directions"][0]["arrivals"]
    assert "A/C/E" in deg.value.message
    respx.get(FEED_BASE + "nyct%2Fgtfs").mock(side_effect=httpx.ConnectError("down"))
    respx.get(ALERTS_URL).mock(side_effect=httpx.ConnectError("down"))
    with pytest.raises(ConnectionError, match="unreachable"):
        await MTAIntegration(settings(), get_dashboard_config()).fetch()


def test_mock_board_is_ahead_of_now_and_uses_the_real_station_names():
    data = MTAIntegration(settings(mock_mode=True), get_dashboard_config()).mock()
    penn = data["stations"][0]
    assert penn["name"] == "34 St-Penn Station"
    assert all(a["minutes"] >= 0 for d in penn["directions"] for a in d["arrivals"])
    assert data["disruptions"] == 1
    json.dumps(data)  # serializable
