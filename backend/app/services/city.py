"""The city: every block in Manhattan starts dark, and a block walked end to end lights up for good.

The phone sends its position while it moves (OwnTracks or Overland). Each position is matched to the street it is on
and then thrown away: what is kept is a list of lit blocks, each with the day it lit up. There is no trail, no time of
day and no coordinate in the database or the log. The last position and the half walked blocks live in memory only.

The map (app/data/manhattan.json.gz, built by scripts/build-city-map.py) is in whole meters from its southwest corner. A
block is a street between two corners; the two sides of a divided avenue are one block with two lines.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import math
import threading
from collections import Counter, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from ..db import Database
from ..settings import Settings
from ..util import iso, local_tz, parse_iso, utcnow
from .phone_token import PhoneToken

MAP_FILE = Path(__file__).resolve().parent.parent / "data" / "manhattan.json.gz"
PLACES_FILE = MAP_FILE.with_name("manhattan-places.json.gz")  # restaurants, shops and sights, only ever drawn
TOKEN_KEY = "city_track_token"  # noqa: S105 - a settings key, not a secret
SEEDED_KEY = "city_demo_seeded"

CELL = 64  # meters; the grid that finds the streets near a point
REACH = 30.0  # how far from the middle of the street a walker can be: half a wide avenue and some GPS error
STEP = 8.0  # the path between two positions is checked this often
PARTS = 8  # a block is lit once this many parts of it, less a few, were walked
NEEDED = 5
MAX_ACCURACY = 50.0  # a position vaguer than this says nothing about which street it is
MAX_WALK = 3.6  # meters a second between two positions, a run at 7:30 a mile; faster is a bus, a bike or a car
MAX_SPEED = 4.5  # the phone's own reading of its speed, which is jumpier
MAX_GAP_SECONDS = 300
MAX_GAP_METERS = 250.0
PART_LIFE = timedelta(hours=1)  # a block has to be finished this soon after its first step, or a phone at rest would slowly wander it lit
RIDING = {"driving", "automotive", "cycling"}


@dataclass(frozen=True)
class Fix:
    """One position from the phone."""

    at: datetime
    lat: float
    lon: float
    accuracy: float = 10.0
    speed: float | None = None  # meters a second
    motion: frozenset[str] = frozenset()


class CityMap:
    def __init__(self, path: Path = MAP_FILE) -> None:
        self.packed = path.read_bytes()
        self.places = PLACES_FILE.read_bytes()
        self.version = hashlib.sha256(self.packed + self.places).hexdigest()[:12]
        data = json.loads(gzip.decompress(self.packed))
        self.west, self.south = data["origin"]
        self.kx, self.ky = data["meters_per_degree"]
        self.hoods: list[str] = data["hoods"]
        joined = data["keys"]
        self.keys = [joined[i : i + 8] for i in range(0, len(joined), 8)]
        self.index = {k: i for i, k in enumerate(self.keys)}
        self.hood_of: list[int] = [b[1] for b in data["blocks"]]
        self.totals = Counter(self.hood_of)
        self.block_of: list[int] = []  # line -> block
        self.lengths: list[float] = []
        self.middles: list[tuple[int, int]] = []  # block -> its first line's start, for the demo
        self.grid: dict[tuple[int, int], list[tuple[int, float, int, int, int, int]]] = defaultdict(list)
        for b, block in enumerate(data["blocks"]):
            self.middles.append((block[2][0], block[2][1]))
            for flat in block[2:]:
                line, along = len(self.block_of), 0.0
                x, y = flat[0], flat[1]
                for i in range(2, len(flat), 2):
                    dx, dy = flat[i], flat[i + 1]
                    piece = (line, along, x, y, dx, dy)
                    for cx in range(min(x, x + dx) // CELL, max(x, x + dx) // CELL + 1):
                        for cy in range(min(y, y + dy) // CELL, max(y, y + dy) // CELL + 1):
                            self.grid[cx, cy].append(piece)
                    x, y, along = x + dx, y + dy, along + math.hypot(dx, dy)
                self.block_of.append(b)
                self.lengths.append(max(along, 1.0))

    def place(self, lat: float, lon: float) -> tuple[float, float]:
        return (lon - self.west) * self.kx, (lat - self.south) * self.ky

    def nearest(self, x: float, y: float) -> tuple[int, float] | None:
        """The line within reach of a point, and how far along it (0 to 1) the point is."""
        best, found = REACH * REACH, None
        gx, gy = int(x // CELL), int(y // CELL)
        for cx in (gx - 1, gx, gx + 1):
            for cy in (gy - 1, gy, gy + 1):
                for line, along, x0, y0, dx, dy in self.grid.get((cx, cy), ()):
                    square = dx * dx + dy * dy
                    t = min(1.0, max(0.0, ((x - x0) * dx + (y - y0) * dy) / square)) if square else 0.0
                    ex, ey = x - x0 - t * dx, y - y0 - t * dy
                    away = ex * ex + ey * ey
                    if away < best:
                        best, found = away, (line, (along + t * math.sqrt(square)) / self.lengths[line])
        return found


@dataclass
class Walker:
    """Turns positions into walked blocks. Everything it remembers is in memory, and only enough to join two positions."""

    city: CityMap
    last: tuple[datetime, float, float] | None = None
    parts: dict[int, tuple[int, datetime]] = field(default_factory=dict)  # line -> the parts walked, and since when
    on: tuple[int, int] | None = None  # the line and the part of it the walker was on a step ago

    def step(self, fix: Fix) -> set[int]:
        """The blocks finished by walking here from the last position."""
        if self.last is not None and fix.at <= self.last[0]:
            return set()
        x, y = self.city.place(fix.lat, fix.lon)
        if fix.accuracy < 0 or fix.accuracy > MAX_ACCURACY:
            return set()  # too vague to use, but the walk goes on from the last good one
        if (fix.speed is not None and fix.speed > MAX_SPEED) or fix.motion & RIDING:
            self.last, self.on = None, None
            return set()
        if self.last is None:
            self.last, self.on = (fix.at, x, y), None
            return set()
        then, x0, y0 = self.last
        seconds, far = (fix.at - then).total_seconds(), math.hypot(x - x0, y - y0)
        if seconds > MAX_GAP_SECONDS or far > MAX_GAP_METERS or far / seconds > MAX_WALK:
            self.last, self.on = (fix.at, x, y), None
            return set()
        if far < max(10.0, min(fix.accuracy, 25.0)):
            return set()  # standing still: the dot wanders, the walker does not
        done: set[int] = set()
        steps = max(1, math.ceil(far / STEP))
        for i in range(1, steps + 1):
            hit = self.city.nearest(x0 + (x - x0) * i / steps, y0 + (y - y0) * i / steps)
            if hit is None:
                self.on = None
                continue
            line, part = hit[0], min(PARTS - 1, int(hit[1] * PARTS))
            mask, when = self.parts.get(line, (0, fix.at))
            if fix.at - when > PART_LIFE:
                mask, when = 0, fix.at
            start = self.on[1] if self.on and self.on[0] == line else part
            for p in range(min(start, part), max(start, part) + 1):
                mask |= 1 << p
            self.parts[line], self.on = (mask, when), (line, part)
            if mask.bit_count() >= NEEDED:
                done.add(self.city.block_of[line])
        self.last = (fix.at, x, y)
        if len(self.parts) > 500:
            self.parts = {k: v for k, v in self.parts.items() if fix.at - v[1] <= PART_LIFE}
        return done


def _number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value):
        return None
    return float(value)


def _words(value: Any) -> frozenset[str]:
    items = value if isinstance(value, list) else [value]
    return frozenset(str(v).lower() for v in items if isinstance(v, str))


def read_fixes(body: Any) -> list[Fix]:
    """The positions in what OwnTracks (one location) or Overland (a batch of GeoJSON points) posted. Anything else is skipped."""
    if not isinstance(body, dict):
        return []
    out: list[Fix] = []
    if body.get("_type") == "location":
        lat, lon, at = _number(body.get("lat")), _number(body.get("lon")), _number(body.get("tst"))
        kmh = _number(body.get("vel"))
        if lat is not None and lon is not None and at is not None and 0 < at < 4e9:
            speed = kmh / 3.6 if kmh is not None and kmh >= 0 else None
            accuracy = _number(body.get("acc"))
            motion = _words(body.get("motionactivities"))
            out.append(Fix(datetime.fromtimestamp(at, UTC), lat, lon, 10.0 if accuracy is None else accuracy, speed, motion))
    for item in body["locations"] if isinstance(body.get("locations"), list) else []:
        try:
            lon, lat = (_number(v) for v in item["geometry"]["coordinates"][:2])
            props = item.get("properties") or {}
            when = parse_iso(props.get("timestamp"))
        except (KeyError, TypeError, ValueError, AttributeError):
            continue
        if lat is None or lon is None or when is None or when.tzinfo is None:
            continue
        accuracy, speed = _number(props.get("horizontal_accuracy")), _number(props.get("speed"))
        out.append(
            Fix(
                when.astimezone(UTC),
                lat,
                lon,
                10.0 if accuracy is None else accuracy,
                speed if speed is not None and speed >= 0 else None,
                _words(props.get("motion")),
            )
        )
    return sorted(out, key=lambda f: f.at)


class City:
    """The lit blocks in SQLite and the walker in memory. The map loads the first time something needs it, so call these
    from a worker thread; the lock keeps two posts from walking at once."""

    def __init__(self, db: Database, settings: Settings) -> None:
        self.db = db
        self.settings = settings
        self.token = PhoneToken(db, TOKEN_KEY)
        self._lock = threading.RLock()
        self._map: CityMap | None = None
        self._walker: Walker | None = None
        self.last_heard: datetime | None = None

    def map(self) -> CityMap:
        with self._lock:
            if self._map is None:
                self._map = CityMap()
                if self.settings.mock_mode and self.db.get_setting(SEEDED_KEY) is None:
                    self._seed(self._map)
            return self._map

    def _light(self, rows: Iterable[tuple[str, str, str]]) -> None:
        self.db.executemany("INSERT OR IGNORE INTO city_blocks(key, day, how) VALUES(?, ?, ?)", rows)

    def _seed(self, city: CityMap) -> None:
        """Demo walks for mock mode, offered once: most blocks around a few places, spread over the last two months."""
        today = utcnow().astimezone(local_tz()).date()
        rows = []
        for (lat, lon), radius, ago in (
            ((40.7359, -73.9911), 900, 50),
            ((40.7265, -73.9815), 700, 21),
            ((40.8248, -73.9475), 650, 6),
            ((40.7812, -73.9665), 500, 0),
        ):
            x0, y0 = city.place(lat, lon)
            for i, (x, y) in enumerate(city.middles):
                chance = int(city.keys[i], 16) % 100
                if math.hypot(x - x0, y - y0) < radius and chance < 72:
                    rows.append((city.keys[i], (today - timedelta(days=ago + chance % 5 if ago else 0)).isoformat(), "walk"))
        self._light(rows)
        self.db.set_setting(SEEDED_KEY, "1")

    # ---- the phone
    def track(self, body: Any) -> int:
        """Walk through what the phone posted. Returns how many blocks lit up."""
        fixes = read_fixes(body)
        with self._lock:
            city = self.map()
            if self._walker is None:
                self._walker = Walker(city)
            now, fresh = utcnow(), []
            for fix in fixes:
                if fix.at > now + timedelta(minutes=5):
                    continue
                day = fix.at.astimezone(local_tz()).date().isoformat()
                fresh += [(city.keys[b], day, "walk") for b in self._walker.step(fix)]
            if fixes:
                self.last_heard = now
            if not fresh:
                return 0
            before = self._count()
            self._light(fresh)
            return self._count() - before

    def _count(self) -> int:
        row = self.db.fetchone("SELECT COUNT(*) AS n FROM city_blocks")
        return int(row["n"]) if row else 0

    # ---- by hand
    def set_lit(self, block: int, lit: bool) -> None:
        """Light a block walked before the phone was watching, or put one out that was never walked."""
        city = self.map()
        if not 0 <= block < len(city.keys):
            raise ValueError("no such block")
        if lit:
            self._light([(city.keys[block], utcnow().astimezone(local_tz()).date().isoformat(), "hand")])
        else:
            self.db.execute("DELETE FROM city_blocks WHERE key = ?", (city.keys[block],))

    # ---- the page
    def summary(self) -> dict[str, Any]:
        city = self.map()
        lit: dict[str, list[int]] = defaultdict(list)
        by_hood: Counter[int] = Counter()
        for row in self.db.fetchall("SELECT key, day FROM city_blocks ORDER BY day"):
            i = city.index.get(row["key"])
            if i is None:
                continue  # a block the current map no longer has
            lit[row["day"]].append(i)
            by_hood[city.hood_of[i]] += 1
        week = (utcnow().astimezone(local_tz()).date() - timedelta(days=6)).isoformat()
        rec = self.token.record()
        return {
            "map": city.version,
            "blocks": len(city.keys),
            "lit_total": sum(by_hood.values()),
            "lit_week": sum(len(v) for day, v in lit.items() if day >= week),
            "lit": lit,
            "hoods": [{"name": n, "lit": by_hood[i], "blocks": city.totals[i]} for i, n in enumerate(city.hoods)],
            "tracker": {"token_set": rec is not None, "since": (rec or {}).get("since"), "last_heard": iso(self.last_heard) if self.last_heard else None},
        }
