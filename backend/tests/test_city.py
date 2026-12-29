"""The city map: noisy walks down real streets light those streets and not the ones beside them, rides light nothing,
no position is ever stored, and only the owner's session can see any of it."""

import base64
import gzip
import json
import math
import random
from datetime import UTC, datetime, timedelta
from itertools import pairwise

import pytest

from app.db import Database
from app.services.city import City, CityMap, Fix, Walker, read_fixes
from app.util import iso, utcnow

from .conftest import api_client, live_settings

settings = live_settings()
START = datetime(2027, 3, 6, 15, 0, tzinfo=UTC)


@pytest.fixture(scope="module")
def city():
    return CityMap()


def lines_of(city):
    """line -> its corner points in meters, rebuilt from the grid's pieces."""
    pieces = {}
    for cell in city.grid.values():
        for line, along, x, y, dx, dy in cell:
            pieces.setdefault(line, {})[along, x, y] = (x + dx, y + dy)
    return {line: [(k[1], k[2]) for k in sorted(p)] + [p[max(p)]] for line, p in pieces.items()}


def back(city, x, y):
    return city.south + y / city.ky, city.west + x / city.kx


def walk(city, points, *, every=30.0, pace=1.4, noise=0.0, side=0.0, seed=1, start=START, **extra):
    """Positions along a path in meters: one each `every` meters, `side` meters off the middle of the street, with GPS noise."""
    rng, out, when, carry = random.Random(seed), [], start, 0.0
    total = sum(math.dist(a, b) for a, b in pairwise(points))
    marks, along = [i * every for i in range(int(total // every) + 1)] + [total], 0.0
    for (x0, y0), (x1, y1) in pairwise(points):
        length = math.dist((x0, y0), (x1, y1))
        if length == 0:
            continue
        ux, uy = (x1 - x0) / length, (y1 - y0) / length
        while marks and marks[0] <= along + length + 1e-6:
            d = marks.pop(0) - along
            x, y = x0 + ux * d - uy * side + rng.gauss(0, noise), y0 + uy * d + ux * side + rng.gauss(0, noise)
            when += timedelta(seconds=max(1.0, (along + d - carry) / pace))
            carry = along + d
            lat, lon = back(city, x, y)
            out.append(Fix(when, lat, lon, **extra))
        along += length
    return out


def finished(city, fixes):
    walker = Walker(city)
    return set().union(*(walker.step(f) for f in fixes)) if fixes else set()


@pytest.mark.parametrize(("noise", "side", "right", "wrong"), [(0.0, 0.0, 0.99, 0.02), (6.0, 7.0, 0.93, 0.08)])
def test_a_walk_down_a_street_lights_that_street(city, noise, side, right, wrong):
    shapes = lines_of(city)
    long_enough = [i for i in sorted(shapes) if 70 < city.lengths[i] < 400]
    picks = random.Random(7).sample(long_enough, 600)
    hits = extra = 0
    for i in picks:
        done = finished(city, walk(city, shapes[i], noise=noise, side=side, seed=i))
        hits += city.block_of[i] in done
        extra += len(done - {city.block_of[i]})
    assert hits / len(picks) >= right, hits / len(picks)
    assert extra / len(picks) <= wrong, extra / len(picks)


def test_a_position_every_100_meters_still_lights_most_of_a_walk(city):
    """An iPhone may keep its own spacing. Real walks: straight on through corners, eight blocks at a time."""
    shapes = lines_of(city)
    corners = {}
    for i, pts in shapes.items():
        corners.setdefault(pts[0], []).append((i, pts))
        corners.setdefault(pts[-1], []).append((i, pts[::-1]))
    rng, walked, lit, wrong = random.Random(11), 0, 0, 0
    for _ in range(80):
        path, used = None, set()
        at = rng.choice(sorted(corners))
        while len(used) < 8 and (ways := [w for w in corners.get(at, []) if w[0] not in used]):
            i, pts = rng.choice(ways) if path is None or rng.random() < 0.3 else max(ways, key=lambda w: math.dist(path[-2], w[1][-1]))
            path, at = (path or [pts[0]]) + pts[1:], pts[-1]
            used.add(i)
        if path is None or len(used) < 4:
            continue
        meant = {city.block_of[i] for i in used}
        done = finished(city, walk(city, path, every=100, noise=5, side=6, seed=len(path)))
        walked, lit, wrong = walked + len(meant), lit + len(meant & done), wrong + len(done - meant)
    assert walked > 300 and lit / walked > 0.75 and wrong / walked < 0.12, (walked, lit / walked, wrong / walked)


def a_block(city, low=140, high=180):
    shapes = lines_of(city)
    line = next(i for i in range(len(city.lengths)) if low < city.lengths[i] < high and len(shapes[i]) == 2)
    return line, shapes[line]


def test_half_a_block_is_not_a_block_and_the_other_half_the_same_day_finishes_it(city):
    line, points = a_block(city)
    (ax, ay), (bx, by) = points
    half = (ax + (bx - ax) * 0.45, ay + (by - ay) * 0.45)
    walker = Walker(city)
    first = walk(city, [points[0], half], every=20)
    assert not set().union(*(walker.step(f) for f in first))
    second = walk(city, [half, points[1]], every=20, start=first[-1].at + timedelta(minutes=20))
    assert city.block_of[line] in set().union(*(walker.step(f) for f in second))
    # the same two halves on two days: the first was forgotten
    walker = Walker(city)
    late = walk(city, [half, points[1]], every=20, start=first[-1].at + timedelta(days=1))
    assert city.block_of[line] not in set().union(*(walker.step(f) for f in first + late[: len(late) // 2 + 1]))


def test_rides_and_vague_positions_light_nothing(city):
    line, points = a_block(city)
    mine = city.block_of[line]
    assert mine in finished(city, walk(city, points))
    assert mine in finished(city, walk(city, points, pace=3.2))  # a run counts
    assert finished(city, walk(city, points, pace=8)) == set()  # a car
    assert finished(city, walk(city, points, speed=9.0)) == set()  # the phone says it is moving fast
    assert finished(city, walk(city, points, motion=frozenset({"driving"}))) == set()  # a bus in traffic, at walking pace
    assert finished(city, walk(city, points, accuracy=120.0)) == set()
    ends = walk(city, points, every=10_000)
    gap = [ends[0], Fix(ends[0].at + timedelta(minutes=20), ends[-1].lat, ends[-1].lon)]
    assert finished(city, gap) == set()  # nobody saw what happened in between


def test_a_dot_that_wanders_around_a_building_lights_nothing(city):
    _, points = a_block(city)
    (ax, ay), (bx, by) = points
    cx, cy = (ax + bx) / 2, (ay + by) / 2
    rng = random.Random(3)
    fixes = []
    for i in range(2000):
        lat, lon = back(city, cx + rng.gauss(0, 9), cy + rng.gauss(0, 9))
        fixes.append(Fix(START + timedelta(seconds=20 * i), lat, lon, 25.0))
    assert finished(city, fixes) == set()


def test_reads_both_apps_and_skips_what_it_cannot_use():
    own = {"_type": "location", "lat": 40.7, "lon": -73.9, "tst": 1800000000, "acc": 12, "vel": 18, "motionactivities": ["cycling"]}
    (fix,) = read_fixes(own)
    assert (fix.lat, fix.lon, fix.accuracy, fix.speed, fix.motion) == (40.7, -73.9, 12.0, 5.0, frozenset({"cycling"}))
    point = lambda ts, **p: {"type": "Feature", "geometry": {"type": "Point", "coordinates": [-73.9, 40.7]}, "properties": {"timestamp": ts, **p}}  # noqa: E731
    batch = {
        "locations": [point("2027-01-02T10:00:05Z", speed=-1, motion=["walking"]), point("2027-01-02T10:00:00Z"), point("nonsense"), {"type": "Feature"}, 7]
    }
    first, second = read_fixes(batch)
    assert first.at < second.at and second.speed is None and second.motion == frozenset({"walking"})
    for junk in (None, [], "x", {}, {"_type": "lwt"}, {**own, "lat": None}, {**own, "lat": float("nan")}, {**own, "tst": True}, {"locations": "no"}):
        assert read_fixes(junk) == []


@pytest.fixture
def client(tmp_path_factory):
    return api_client(tmp_path_factory, load=(), login=True)


def test_the_phone_lights_blocks_and_leaves_no_trail(client, city):
    from app.main import app

    line, points = a_block(city)
    key = city.keys[city.block_of[line]]
    db = app.state.fc.db
    client.get("/api/city")  # the demo walks
    db.execute("DELETE FROM city_blocks")
    token = client.post("/api/city/token").json()["token"]
    recent = utcnow() - timedelta(minutes=10)
    fixes = walk(city, points, start=recent)
    basic = {"Authorization": "Basic " + base64.b64encode(f"me:{token}".encode()).decode()}
    client.cookies.clear()  # the phone has no session
    for f in fixes:
        body = {"_type": "location", "lat": f.lat, "lon": f.lon, "tst": int(f.at.timestamp()), "acc": 8}
        r = client.post("/api/city/track", json=body, headers=basic)
        assert r.status_code == 200 and r.json() == []
    assert [r["key"] for r in db.fetchall("SELECT key FROM city_blocks")] == [key]
    batch = {"locations": [{"geometry": {"coordinates": [f.lon, f.lat]}, "properties": {"timestamp": iso(f.at)}} for f in fixes]}
    r = client.post("/api/city/track", json=batch, headers={"Authorization": f"Bearer {token}"})
    assert r.json() == {"result": "ok"}
    # nothing but the block and its day is in the database
    dump = "\n".join(db._conn.iterdump())
    for f in fixes:
        assert f"{f.lat:.3f}" not in dump and f"{f.lon:.3f}" not in dump
    assert token not in dump


def test_only_the_token_can_post_and_only_the_owner_can_look(client):
    assert client.post("/api/city/track", json={}).status_code == 401  # a session is not enough
    token = client.post("/api/city/token").json()["token"]
    ok = {"Authorization": f"Bearer {token}"}
    assert client.post("/api/city/track", json={}, headers=ok).status_code == 200
    assert client.post("/api/city/track", content=b"", headers=ok).json() == []
    assert client.post("/api/city/track", content=b"{", headers=ok).status_code == 400
    assert client.post("/api/city/track", content=b" " * 2_000_001, headers=ok).status_code == 413
    # the tracker's token and the arrive and leave token are separate
    assert client.post("/api/location", json={"zone": "home", "event": "arrive"}, headers=ok).status_code == 401
    client.delete("/api/city/token")
    assert client.post("/api/city/track", json={}, headers=ok).status_code == 401
    client.cookies.clear()
    assert [client.get(p).status_code for p in ("/api/city", "/api/city/map", "/api/city/places")] == [401] * 3
    client.get("/kiosk?token=test-kiosk-token", follow_redirects=False)
    assert client.get("/api/city").status_code in (401, 403)
    assert client.get("/api/city/places").status_code in (401, 403)


def test_the_page_counts_and_a_block_lit_by_hand(client, city):
    data = client.get("/api/city").json()["data"]
    assert data["map"] == city.version and data["blocks"] == len(city.keys) == sum(h["blocks"] for h in data["hoods"])
    assert data["lit_total"] == sum(len(v) for v in data["lit"].values()) == sum(h["lit"] for h in data["hoods"]) > 200
    streets = client.get("/api/city/map")
    assert len(streets.json()["blocks"]) == len(city.keys) and "immutable" in streets.headers["cache-control"]
    dark = next(i for i in range(len(city.keys)) if not any(i in v for v in data["lit"].values()))
    after = client.post("/api/city/block", json={"block": dark, "lit": True}).json()["data"]
    assert after["lit_total"] == data["lit_total"] + 1
    assert client.post("/api/city/block", json={"block": dark, "lit": False}).json()["data"]["lit_total"] == data["lit_total"]
    assert client.post("/api/city/block", json={"block": 10**7, "lit": True}).status_code == 404


def test_live_mode_starts_dark_and_a_new_map_keeps_what_was_walked(city):
    db = Database(":memory:")
    live = City(db, settings())
    assert live.summary()["lit_total"] == 0
    live.set_lit(5, True)
    db.execute("INSERT INTO city_blocks(key, day) VALUES('gone0000', '2027-01-01')")  # a block the map no longer has
    assert live.summary()["lit_total"] == 1 and json.dumps(live.summary())


def test_the_places_sit_on_the_island_and_say_what_they_are(city):
    data = json.loads(gzip.decompress(city.places))
    assert len(data["places"]) > 10_000
    assert all(0 <= g < len(data["groups"]) and 0 <= k < len(data["kinds"]) and name for _, _, g, k, name in data["places"])
    xs, ys = [x for x, _ in city.middles], [y for _, y in city.middles]
    assert all(min(xs) - 500 < x < max(xs) + 500 and min(ys) - 500 < y < max(ys) + 500 for x, y, *_ in data["places"] + data["pins"])
    office = next(p for p in data["pins"] if p[3] == "620 6th Avenue")
    near = [name for x, y, _, _, name in data["places"] if math.dist((x, y), office[:2]) < 40]
    assert "Marshalls" in near  # in the same building
