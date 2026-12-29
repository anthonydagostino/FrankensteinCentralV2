#!/usr/bin/env python3
# /// script
# requires-python = ">=3.12"
# dependencies = ["pyarrow", "shapely", "numpy"]
# ///
"""Builds backend/app/data/manhattan.json.gz, the street map behind "The city": every walkable block in Manhattan,
and manhattan-places.json.gz, the restaurants, shops and sights on it.

    uv run scripts/build-city-map.py [--release 2026-12-16.0] [--cache DIR]

Streets are from Overture Maps (OpenStreetMap contributors, ODbL); the shoreline and the neighborhoods are the city's
2020 Neighborhood Tabulation Areas (NYC Open Data). A block is a street between two corners, and belongs to the
neighborhood its middle is in, or the nearest one for a street along a park. Blocks in cemeteries are left out, and
so are the islands nobody lives on (Governors, Randall's, Ellis, Liberty). Blocks keep their key (a hash of where they are) across rebuilds, so
what was walked stays lit.

Food and drink is what the health department inspected in the last two years (NYC Open Data), named and placed by the
matching Overture place where there is one. Shops and sights are Overture places it is at least 90% sure
of and that come from Meta or from the chain itself: the other feeds still list shops that closed years ago. Labels that
do not fit are dropped in file order, so the best known come first.
"""

from __future__ import annotations

import argparse
import difflib
import gzip
import hashlib
import itertools
import json
import math
import os
import re
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlparse

import numpy as np
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as pafs
import pyarrow.parquet as pq
import shapely
import shapely.ops
from shapely import STRtree
from shapely.geometry import LineString, Point, shape

W, S, E, N = -74.27, 40.49, -73.69, 40.92
KX, KY = 111_320 * math.cos(math.radians(40.7)), 110_950  # meters per degree here
BOROUGH = "Manhattan"
WALKED = {
    "residential",
    "living_street",
    "unclassified",
    "tertiary",
    "secondary",
    "primary",
    "trunk",
    "pedestrian",
}
AREAS = "https://data.cityofnewyork.us/resource/9nt8-h7nd.geojson?$limit=500"
CLOSED = {"5", "7", "8"}  # Rikers Island, cemeteries, airports
INSPECTED = (
    "https://data.cityofnewyork.us/resource/43nn-pn8j.json?"
    + urllib.parse.urlencode(
        {
            "$select": "camis,dba,cuisine_description,latitude,longitude,max(inspection_date) as seen",
            "$where": "boro='Manhattan'",
            "$group": "camis,dba,cuisine_description,latitude,longitude",
            "$limit": 50000,
        }
    )
)
GROUPS = [
    "Food",
    "Coffee and sweets",
    "Bars",
    "Shops, gyms, hotels",
    "Sights and parks",
]
SWEET = {
    "Coffee/Tea",
    "Bakery Products/Desserts",
    "Donuts",
    "Frozen Desserts",
    "Bagels/Pretzels",
    "Juice, Smoothies, Fruit Salads",
}
CUISINES = {
    "Coffee/Tea": "Coffee",
    "Bakery Products/Desserts": "Bakery",
    "Juice, Smoothies, Fruit Salads": "Juice",
    "Frozen Desserts": "Ice cream",
    "Bagels/Pretzels": "Bagels",
    "Sandwiches/Salads/Mixed Buffet": "Sandwiches",
    "Soups/Salads/Sandwiches": "Sandwiches",
    "Other": "Restaurant",
    "Jewish/Kosher": "Kosher",
    "Asian/Asian Fusion": "Asian fusion",
    "New American": "American",
    "New French": "French",
}
BARS = {
    "bar": "Bar",
    "lounge": "Lounge",
    "brewery": "Brewery",
    "winery": "Wine bar",
    "alcoholic_beverage_venue": "Bar",
}
# category -> its group, what to call it, and its turn for a label
KINDS = {
    "museum": (4, "Museum", 0),
    "stadium_arena": (4, "Arena", 0),
    "zoo": (4, "Zoo", 0),
    "park": (4, "Park", 1),
    "monument": (4, "Monument", 1),
    "library": (4, "Library", 1),
    "theatre_venue": (4, "Theater", 1),
    "movie_theater": (4, "Movies", 1),
    "music_venue": (4, "Music", 2),
    "comedy_club": (4, "Comedy club", 2),
    "public_plaza": (4, "Plaza", 2),
    "art_gallery": (4, "Gallery", 3),
    "department_store": (3, "Department store", 1),
    "hotel": (3, "Hotel", 2),
    "gym": (3, "Gym", 2),
    "fitness_studio": (3, "Gym", 3),
    "shopping_mall": (3, "Mall", 1),
    "farmers_market": (3, "Farmers market", 2),
    "market": (3, "Market", 2),
    "food_and_beverage_store": (3, "Food store", 2),
    "pharmacy_and_drug_store": (3, "Pharmacy", 2),
    "books_music_and_video_store": (3, "Books and music", 2),
    "discount_store": (3, "Discount store", 2),
    "fashion_and_apparel_store": (3, "Clothes", 3),
    "electronics_store": (3, "Electronics", 3),
    "hardware_home_and_garden_store": (3, "Home and hardware", 3),
    "sporting_goods_store": (3, "Sports store", 3),
    "toys_and_games_store": (3, "Toys and games", 3),
    "flowers_and_gifts_store": (3, "Gifts", 3),
    "second_hand_store": (3, "Second hand", 3),
    "personal_care_and_beauty_store": (3, "Beauty", 3),
    "convenience_store": (3, "Convenience store", 3),
}
LIVE = {"meta", "DAC", "AllThePlaces", "Uberall"}
GONE = re.compile(
    r"radio ?shack|payless|sports authority|bally total|bed bath|modell|toys.?r.?us|lord & taylor|barneys|american apparel|forever 21|rite aid",
    re.IGNORECASE,
)
GREEN = re.compile(
    r"^(?!\d).*\b(park|garden|playground|square|woods|meadow|lawn|plaza|green|circle)\b$",
    re.IGNORECASE,
)
LANDMARKS = [
    (-73.9857, 40.7484, "Empire State Building"),
    (-73.9855, 40.7580, "Times Square"),
    (-73.9772, 40.7527, "Grand Central"),
    (-73.9935, 40.7506, "Penn Station"),
    (-73.9934, 40.7503, "Madison Square Garden"),
    (-73.9787, 40.7587, "Rockefeller Center"),
    (-73.9836, 40.7536, "Bryant Park"),
    (-73.9822, 40.7532, "New York Public Library"),
    (-73.9762, 40.7585, "St. Patrick's Cathedral"),
    (-73.9776, 40.7614, "MoMA"),
    (-73.9754, 40.7516, "Chrysler Building"),
    (-73.9680, 40.7489, "United Nations"),
    (-73.9897, 40.7411, "Flatiron Building"),
    (-73.9878, 40.7422, "Madison Square Park"),
    (-73.9904, 40.7359, "Union Square"),
    (-73.9973, 40.7308, "Washington Square Park"),
    (-73.9817, 40.7265, "Tompkins Square Park"),
    (-74.0061, 40.7424, "Chelsea Market"),
    (-74.0049, 40.7480, "The High Line"),
    (-74.0089, 40.7396, "Whitney Museum"),
    (-74.0101, 40.7420, "Little Island"),
    (-74.0022, 40.7538, "The Vessel"),
    (-74.0134, 40.7127, "One World Trade Center"),
    (-74.0133, 40.7115, "9/11 Memorial"),
    (-74.0112, 40.7069, "New York Stock Exchange"),
    (-74.0060, 40.7128, "City Hall"),
    (-74.0170, 40.7033, "The Battery"),
    (-73.9632, 40.7794, "The Met"),
    (-73.9590, 40.7830, "Guggenheim Museum"),
    (-73.9740, 40.7813, "Museum of Natural History"),
    (-73.9836, 40.7725, "Lincoln Center"),
    (-73.9819, 40.7681, "Columbus Circle"),
    (-73.9665, 40.7812, "Central Park"),
    (-73.9626, 40.8075, "Columbia University"),
    (-73.9501, 40.8100, "Apollo Theater"),
    (-73.9318, 40.8649, "The Cloisters"),
]
PINS = [(-73.9945, 40.7400, "Palantir office", "620 6th Avenue")]  # shown at every zoom
OUT = Path(__file__).resolve().parent.parent / "backend/app/data/manhattan.json.gz"
PLACES = OUT.with_name("manhattan-places.json.gz")


def fetch(
    release: str, theme: str, kind: str, columns: list[str], cache: Path
) -> list[dict]:
    path = cache / f"{kind}.parquet"
    if not path.exists():
        options: dict = {"anonymous": True, "region": "us-west-2"}
        if proxy := os.environ.get("HTTPS_PROXY"):
            p = urlparse(proxy)
            options["proxy_options"] = {
                "scheme": p.scheme,
                "host": p.hostname,
                "port": p.port,
                **(
                    {"username": p.username, "password": p.password}
                    if p.username
                    else {}
                ),
            }
        if ca := os.environ.get("SSL_CERT_FILE"):
            options["tls_ca_file_path"] = ca
        data = ds.dataset(
            f"overturemaps-us-west-2/release/{release}/theme={theme}/type={kind}",
            filesystem=pafs.S3FileSystem(**options),
            format="parquet",
        )
        box = lambda a: pc.field("bbox", a)
        rows = data.to_table(
            columns=columns,
            filter=(box("xmin") < E)
            & (box("xmax") > W)
            & (box("ymin") < N)
            & (box("ymax") > S),
        )
        pq.write_table(rows, path)
    return pq.read_table(path, columns=columns).to_pylist()


def tidy(name: str) -> str:
    """JOE'S PIZZA #12 INC -> Joe's Pizza"""
    name = re.sub(
        r"\(.*?\)|#\s*\d+|,?\s+(inc|llc|corp|ltd)\b\.?", "", name, flags=re.IGNORECASE
    )
    name = " ".join(name.split()).strip(" -,*")
    if name != name.upper():
        return name
    return re.sub(
        r"[^\W\d_]+(?:['\u2019][^\W\d_]+)*", lambda m: m[0].capitalize(), name.lower()
    )


def plain(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower().replace("&", "and"))


def alike(a: str, b: str) -> bool:
    if min(len(a), len(b)) >= 4 and (a.startswith(b) or b.startswith(a)):
        return True
    return difflib.SequenceMatcher(None, a, b).ratio() > 0.8


def places_of(release: str, cache: Path, ground: list) -> list[tuple]:
    """(turn, -how well known, x, y, group, kind, name), best first."""
    columns = [
        "geometry",
        "confidence",
        "names",
        "brand",
        "websites",
        "socials",
        "phones",
        "operating_status",
        "basic_category",
        "taxonomy",
        "sources",
    ]
    land = shapely.union_all(ground)
    shapely.prepare(land)
    food = []
    found = [
        (-1, 0, *meters(Point(lon, lat)).coords[0], 4, "Landmark", name)
        for lon, lat, name in LANDMARKS
    ]
    for r in fetch(release, "places", "place", columns, cache):
        name, kind = (r["names"] or {}).get("primary"), r["basic_category"]
        if not name or r["operating_status"] in (
            "permanently_closed",
            "temporarily_closed",
        ):
            continue
        edible = ((r["taxonomy"] or {}).get("hierarchy") or [""])[0] == "food_and_drink"
        if not edible and (
            kind not in KINDS
            or r["confidence"] < 0.9
            or GONE.match(name)
            or (kind == "park" and not GREEN.search(name))
            or not LIVE & {x["dataset"] for x in r["sources"]}
        ):
            continue
        p = meters(shapely.from_wkb(r["geometry"]))
        if not land.contains(p):
            continue
        known = (
            sum(len(r[c] or []) for c in ("websites", "socials", "phones"))
            + (2 if r["brand"] else 0)
            + r["confidence"]
        )
        if edible:
            food.append((name, plain(name), kind, known, p))
        else:
            group, label, turn = KINDS[kind]
            if group == 4 and any(
                math.dist((p.x, p.y), f[2:4]) < 250 and alike(plain(name), plain(f[6]))
                for f in found[: len(LANDMARKS)]
            ):
                continue
            found.append((turn, -known, p.x, p.y, group, label, tidy(name)))
    path = cache / "inspected.json"
    if not path.exists():
        with urllib.request.urlopen(INSPECTED, timeout=90) as reply:
            path.write_bytes(reply.read())
    listed = json.loads(path.read_text())
    newest = max(r["seen"] for r in listed)
    since = f"{int(newest[:4]) - 2}{newest[4:]}"
    near = STRtree([f[4] for f in food])
    for r in listed:
        if not float(r.get("latitude") or 0):
            continue
        p = meters(Point(float(r["longitude"]), float(r["latitude"])))
        name, cuisine = (
            tidy(r.get("dba") or ""),
            r.get("cuisine_description") or "Other",
        )
        mine = plain(name)
        if not mine or not land.dwithin(p, 30):
            continue
        match = max(
            (
                food[i]
                for i in near.query(p, predicate="dwithin", distance=90)
                if alike(mine, food[i][1])
            ),
            key=lambda f: (f[3], f[0]),
            default=None,
        )
        if r["seen"] < since and not (r["seen"] < "1901" and match):
            continue  # 1900 is a new permit, not inspected yet: shown only when Overture knows the place too
        group, label = (1 if cuisine in SWEET else 0), CUISINES.get(cuisine, cuisine)
        if match:
            name, p = tidy(match[0]), match[4]
            if match[2] in BARS and group == 0:
                group, label = 2, BARS[match[2]]
        found.append((2, -(match[3] if match else 0), p.x, p.y, group, label, name))
    out, taken = [], defaultdict(list)
    for f in sorted(found):
        x, y, key = f[2], f[3], plain(f[6])
        if not 1 < len(f[6]) <= 45 or any(
            math.dist((x, y), q) < 60 for q in taken[key]
        ):
            continue  # the same place twice
        taken[key].append((x, y))
        out.append(f)
    spots: set[tuple[int, int]] = set()
    spread = []
    for f in out:  # places in one building share its point: set them side by side
        x, y, n = f[2], f[3], 0
        while (round(x / 4), round(y / 4)) in spots:
            n += 1
            x, y = (
                f[2] + 2.5 * math.sqrt(n) * math.cos(n * 2.4),
                f[3] + 2.5 * math.sqrt(n) * math.sin(n * 2.4),
            )
        spots.add((round(x / 4), round(y / 4)))
        spread.append((*f[:2], round(x), round(y), *f[4:]))
    return spread


def meters(geom):
    return shapely.transform(
        geom, lambda c: np.column_stack([(c[:, 0] - W) * KX, (c[:, 1] - S) * KY])
    )


def whole(rules, *names: str) -> bool:
    return any(
        not r.get("between") and set(names) & set(r.get("values") or [])
        for r in rules or []
    )


def blocks_of(segments: list[dict]) -> list[tuple[str, LineString]]:
    """Cuts every walkable street at its corners: a point where three or more street ends meet."""
    kept = []
    for s in segments:
        if (
            s["subtype"] != "road"
            or s["class"] not in WALKED
            or s["subclass"] == "link"
            or whole(s["road_flags"], "is_bridge", "is_tunnel", "is_link")
        ):
            continue
        if any(
            r["access_type"] == "denied"
            and "foot" in ((r.get("when") or {}).get("mode") or [])
            for r in s["access_restrictions"] or []
        ):
            continue
        kept.append(s)
    ends: Counter = Counter()
    for s in kept:
        for c in s["connectors"] or []:
            ends[c["connector_id"]] += 1 if c["at"] in (0, 1) else 2
    raw = []  # (name, start node, end node, line)
    for s in kept:
        line = meters(shapely.from_wkb(s["geometry"]))
        cuts = sorted(
            {
                (c["at"], c["connector_id"])
                for c in s["connectors"] or []
                if c["at"] in (0, 1) or ends[c["connector_id"]] >= 3
            }
        )
        name = (s["names"] or {}).get("primary") or ""
        for (a, i), (b, j) in itertools.pairwise(cuts):
            if b > a:
                raw.append(
                    [name, i, j, shapely.ops.substring(line, a, b, normalized=True)]
                )
    # a street split in the data without a corner (a speed limit changes) is still one block
    at = defaultdict(list)
    for k, r in enumerate(raw):
        at[r[1]].append(k)
        at[r[2]].append(k)
    for node, ks in at.items():
        ks = list(dict.fromkeys(ks))
        if len(ks) != 2 or ends[node] != 2 or raw[ks[0]] is None or raw[ks[1]] is None:
            continue
        a, b = raw[ks[0]], raw[ks[1]]
        if a[0] != b[0]:
            continue
        ca, cb = list(a[3].coords), list(b[3].coords)
        ca, sa = (ca, a[1]) if a[2] == node else (ca[::-1], a[2])
        cb, eb = (cb, b[2]) if b[1] == node else (cb[::-1], b[1])
        raw[ks[0]] = [a[0], sa, eb, LineString(ca + cb[1:])]
        raw[ks[1]] = None
        at[eb] = [ks[0] if k == ks[1] else k for k in at[eb]]
    return [(r[0], r[3]) for r in raw if r is not None and r[3].length >= 12]


def bearing(line: LineString) -> float:
    (x0, y0), (x1, y1) = line.coords[0], line.coords[-1]
    return math.atan2(y1 - y0, x1 - x0) % math.pi


def pair_up(lines: list[tuple[str, LineString]]) -> list[int]:
    """The two sides of a divided avenue are one block: same name, same direction, side by side within 40 m."""
    parent = list(range(len(lines)))

    def root(i: int) -> int:
        while parent[i] != i:
            i = parent[i] = parent[parent[i]]
        return i

    tree = STRtree([g for _, g in lines])
    for i, (name, line) in enumerate(lines):
        if not name:
            continue
        mid = line.interpolate(0.5, normalized=True)
        for j in tree.query(mid.buffer(40)):
            other_name, other = lines[j]
            if j == i or other_name != name or mid.distance(other) > 40:
                continue
            turn = abs(bearing(line) - bearing(other))
            along = other.project(mid, normalized=True)
            if (
                min(turn, math.pi - turn) < 0.35
                and 0.1 < along < 0.9
                and 0.5 < line.length / other.length < 2
                and not line.touches(other)
            ):
                parent[root(i)] = root(int(j))
    return [root(i) for i in range(len(lines))]


def main() -> None:
    arg = argparse.ArgumentParser()
    arg.add_argument("--release", default="2026-12-16.0")
    arg.add_argument("--cache", type=Path, default=Path("/tmp/nyc-map"))
    a = arg.parse_args()
    a.cache.mkdir(parents=True, exist_ok=True)
    lines = blocks_of(
        fetch(
            a.release,
            "transportation",
            "segment",
            [
                "subtype",
                "class",
                "subclass",
                "names",
                "connectors",
                "road_flags",
                "access_restrictions",
                "geometry",
            ],
            a.cache,
        )
    )
    path = a.cache / "nta.geojson"
    if not path.exists():
        with urllib.request.urlopen(AREAS, timeout=60) as reply:
            path.write_bytes(reply.read())
    shapes, closed, ground, beyond = [], [], [], []
    for f in json.loads(path.read_text())["features"]:
        p, area = f["properties"], meters(shape(f["geometry"]))
        if p["boroname"] != BOROUGH:
            beyond.append(area)
            continue
        ground.append(area)
        if p["ntatype"] == "0":
            shapes.append((p["ntaname"], area))
        elif p["ntatype"] in CLOSED:
            closed.append(area)
    # the islands people live on: Manhattan and Roosevelt, not Governors, Randall's, Ellis or Liberty
    homes = shapely.union_all([g for _, g in shapes])
    ground = [
        poly
        for poly in shapely.union_all(ground).buffer(15).buffer(-15).geoms
        if poly.intersection(homes).area > 50_000
    ]
    mids = [line.interpolate(0.5, normalized=True) for _, line in lines]
    # in Manhattan: in one of its areas, or on a pier or a border street right beside one
    keep = np.zeros(len(lines), bool)
    keep[STRtree(mids).query(ground, predicate="dwithin", distance=30)[1]] = True
    keep[STRtree(mids).query([*closed, *beyond], predicate="contains")[1]] = False
    lines = [x for x, k in zip(lines, keep, strict=True) if k]
    group = pair_up(lines)
    members = defaultdict(list)
    for i, g in enumerate(group):
        members[g].append(i)
    order = sorted(members.values(), key=lambda m: lines[m[0]][1].coords[0])
    centers = [lines[m[0]][1].interpolate(0.5, normalized=True) for m in order]
    tree = STRtree([g for *_, g in shapes])
    mine = [int(tree.nearest(c)) for c in centers]
    used = sorted(set(mine), key=lambda h: shapes[h][0])
    renumber = {h: i for i, h in enumerate(used)}

    names: dict[str, int] = {}
    keys, seen = [], set()
    blocks = []
    for m, h, c in zip(order, mine, centers, strict=True):
        base = f"{round(c.x / 5)},{round(c.y / 5)}"
        key = hashlib.sha1(base.encode()).hexdigest()[:8]
        while key in seen:
            key = hashlib.sha1((key + base).encode()).hexdigest()[:8]
        seen.add(key)
        keys.append(key)
        name = lines[m[0]][0]
        shapes_out = []
        for i in m:
            pts = [(round(x), round(y)) for x, y in lines[i][1].simplify(2).coords]
            flat = [*pts[0]]
            for (x0, y0), (x1, y1) in itertools.pairwise(pts):
                flat += [x1 - x0, y1 - y0]
            shapes_out.append(flat)
        blocks.append([names.setdefault(name, len(names)), renumber[h], *shapes_out])
    land = []
    for poly in (g.simplify(10) for g in ground):
        if poly.area > 20_000:
            pts = [(round(x), round(y)) for x, y in poly.exterior.coords]
            land.append(
                [
                    *pts[0],
                    *(
                        v
                        for p, q in itertools.pairwise(pts)
                        for v in (q[0] - p[0], q[1] - p[1])
                    ),
                ]
            )
    places = places_of(a.release, a.cache, ground)
    kinds = sorted({p[5] for p in places})
    pins = [meters(Point(lon, lat)) for lon, lat, *_ in PINS]
    raw = json.dumps(
        {
            "groups": GROUPS,
            "kinds": kinds,
            "places": [[x, y, g, kinds.index(k), n] for _, _, x, y, g, k, n in places],
            "pins": [
                [round(p.x), round(p.y), *text]
                for p, (_, _, *text) in zip(pins, PINS, strict=True)
            ],
        },
        separators=(",", ":"),
        ensure_ascii=False,
    ).encode()
    PLACES.write_bytes(gzip.compress(raw, 9, mtime=0))
    print(
        f"{len(places)} places {dict(Counter(GROUPS[p[4]] for p in places))}, {PLACES.stat().st_size / 1e6:.2f} MB compressed"
    )
    out = {
        "source": f"Overture Maps {a.release}, OpenStreetMap contributors (ODbL), NYC Open Data",
        "origin": [W, S],
        "meters_per_degree": [round(KX, 3), KY],
        "hoods": [shapes[h][0] for h in used],
        "names": list(names),
        "keys": "".join(keys),
        "blocks": blocks,
        "land": land,
    }
    raw = json.dumps(out, separators=(",", ":"), ensure_ascii=False).encode()
    OUT.write_bytes(gzip.compress(raw, 9, mtime=0))
    print(
        f"{len(blocks)} blocks, {len(lines)} lines, {len(used)} neighborhoods, {len(raw) / 1e6:.1f} MB, {OUT.stat().st_size / 1e6:.2f} MB compressed"
    )
    per = Counter(b[1] for b in blocks)
    print(", ".join(f"{shapes[h][0]} {per[renumber[h]]}" for h in used))


if __name__ == "__main__":
    main()
