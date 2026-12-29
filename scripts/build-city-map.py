#!/usr/bin/env python3
# /// script
# requires-python = ">=3.12"
# dependencies = ["pyarrow", "shapely", "numpy"]
# ///
"""Builds backend/app/data/manhattan.json.gz, the street map behind "The city": every walkable block in Manhattan.

    uv run scripts/build-city-map.py [--release 2026-12-16.0] [--cache DIR]

Streets are from Overture Maps (OpenStreetMap contributors, ODbL); the shoreline and the neighborhoods are the city's
2020 Neighborhood Tabulation Areas (NYC Open Data). A block is a street between two corners, and belongs to the
neighborhood its middle is in, or the nearest one for a street along a park. Blocks in cemeteries are left out, and
so are the islands nobody lives on (Governors, Randall's, Ellis, Liberty). Blocks keep their key (a hash of where they are) across rebuilds, so
what was walked stays lit.
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import itertools
import json
import math
import os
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
from shapely.geometry import LineString, shape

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
OUT = Path(__file__).resolve().parent.parent / "backend/app/data/manhattan.json.gz"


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
