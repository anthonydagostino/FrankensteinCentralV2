"""Places visited: a pin per city on the dashboard globe, with when, who and what.

Rows live in SQLite (visits). A visit is a city (or town), not a country: Barcelona gets a pin on Barcelona. The
coordinates come from a place lookup (Open-Meteo's free geocoder, a fixture in mock mode) or are typed in. In mock
mode a few demo visits are offered once so the globe is not empty on first run; a demo visit Anthony deletes stays
deleted.
"""

from __future__ import annotations

import logging
import re
from datetime import date
from typing import Any

from ..db import Database
from ..integrations.base import load_fixture, make_client, request
from ..settings import Settings
from ..util import iso, utcnow

log = logging.getLogger(__name__)

GEOCODER = "https://geocoding-api.open-meteo.com/v1/search"
MAX_TEXT = 80
MAX_NOTES = 2000
SEEDED_KEY = "trips_seeded"

DEMO = [
    {
        "place": "Barcelona",
        "region": "Catalonia",
        "country": "Spain",
        "country_code": "ES",
        "lat": 41.38879,
        "lon": 2.15899,
        "started": "2025-06-12",
        "ended": "2025-06-18",
        "companions": "Ayla",
        "notes": "Sagrada Família, a day at Barceloneta, tapas on Carrer de Blai.",
    },
    {
        "place": "Cancún",
        "region": "Quintana Roo",
        "country": "Mexico",
        "country_code": "MX",
        "lat": 21.17429,
        "lon": -86.84656,
        "started": "2024-03-02",
        "ended": "2024-03-07",
        "companions": "Eddie, Sam",
        "notes": "Chichén Itzá, snorkeling at Isla Mujeres.",
    },
    {
        "place": "Nashville",
        "region": "Tennessee",
        "country": "United States",
        "country_code": "US",
        "lat": 36.16589,
        "lon": -86.78444,
        "started": "2024-10-18",
        "ended": "2024-10-20",
        "companions": "College friends",
        "notes": "Broadway honky-tonks, hot chicken at Prince's.",
    },
]


# what a visit holds besides its id and creation time; the insert and the update are built from this
COLUMNS = ("place", "region", "country", "country_code", "lat", "lon", "started", "ended", "companions", "notes")


def _text(value: Any, field: str, limit: int = MAX_TEXT, required: bool = False) -> str:
    text = " ".join(str(value or "").split())
    if required and not text:
        raise ValueError(f"{field} is required")
    if len(text) > limit:
        raise ValueError(f"{field} must be {limit} characters or fewer")
    return text


def _lines(value: Any, field: str, limit: int) -> str:
    """Like _text, for a field typed in a box with several lines: the line breaks stay."""
    text = "\n".join(" ".join(line.split()) for line in str(value or "").splitlines()).strip()
    if len(text) > limit:
        raise ValueError(f"{field} must be {limit} characters or fewer")
    return text


def _day(value: Any, field: str) -> str | None:
    if value in (None, ""):
        return None
    try:
        return date.fromisoformat(str(value)).isoformat()
    except ValueError as exc:
        raise ValueError(f"{field} must be a date like 2025-06-12") from exc


def clean_visit(body: dict[str, Any]) -> dict[str, Any]:
    """Validated columns for an insert or a full update."""
    try:
        lat, lon = float(body.get("lat")), float(body.get("lon"))  # type: ignore[arg-type]
    except (TypeError, ValueError) as exc:
        raise ValueError("lat and lon are required (pick a place from the search)") from exc
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise ValueError("lat must be within -90..90 and lon within -180..180")
    started, ended = _day(body.get("started"), "started"), _day(body.get("ended"), "ended")
    if started and ended and ended < started:
        raise ValueError("ended is before started")
    code = _text(body.get("country_code"), "country_code", 2).upper() or None
    return {
        "place": _text(body.get("place"), "place", required=True),
        "region": _text(body.get("region"), "region") or None,
        "country": _text(body.get("country"), "country", required=True),
        "country_code": code if code and re.fullmatch(r"[A-Z]{2}", code) else None,
        "lat": round(lat, 5),
        "lon": round(lon, 5),
        "started": started,
        "ended": ended,
        "companions": _text(body.get("companions"), "companions", 200),
        "notes": _lines(body.get("notes"), "notes", MAX_NOTES),
    }


class Trips:
    def __init__(self, db: Database, settings: Settings) -> None:
        self.db = db
        self.settings = settings
        if settings.is_mocked("trips"):
            self.seed_demo()

    def seed_demo(self) -> None:
        """In mock mode, offer the demo visits once: a database that has been seeded is never seeded again."""
        if self.db.get_setting(SEEDED_KEY):
            return
        for v in DEMO:
            self.add(v)
        self.db.set_setting(SEEDED_KEY, iso(utcnow()) or "1")

    def all(self) -> list[dict[str, Any]]:
        rows = self.db.fetchall("SELECT * FROM visits ORDER BY COALESCE(started, created_at) DESC, id DESC")
        return [dict(r) for r in rows]

    def summary(self) -> dict[str, Any]:
        visits = self.all()
        countries = sorted({v["country"] for v in visits})
        return {"visits": visits, "places": len(visits), "countries": countries}

    def get(self, visit_id: int) -> dict[str, Any]:
        rows = self.db.fetchall("SELECT * FROM visits WHERE id = ?", (visit_id,))
        if not rows:
            raise KeyError(visit_id)
        return dict(rows[0])

    def add(self, body: dict[str, Any]) -> dict[str, Any]:
        v = clean_visit(body)
        names, marks = ", ".join(COLUMNS), ", ".join("?" * len(COLUMNS))
        cur = self.db.execute(f"INSERT INTO visits ({names}, created_at) VALUES ({marks}, ?)", (*(v[c] for c in COLUMNS), iso(utcnow())))  # noqa: S608 - our own names
        return self.get(int(cur.lastrowid or 0))

    def update(self, visit_id: int, body: dict[str, Any]) -> dict[str, Any]:
        """Change the fields given; None empties one."""
        current = self.get(visit_id)
        v = clean_visit({**current, **body})
        assignments = ", ".join(f"{c} = ?" for c in COLUMNS)
        self.db.execute(f"UPDATE visits SET {assignments} WHERE id = ?", (*(v[c] for c in COLUMNS), visit_id))  # noqa: S608 - our own names
        return self.get(visit_id)

    def delete(self, visit_id: int) -> None:
        self.get(visit_id)
        self.db.execute("DELETE FROM visits WHERE id = ?", (visit_id,))

    # ---- place lookup
    async def search_places(self, query: str, limit: int = 8) -> dict[str, Any]:
        """Cities matching a name as {places: [{name, region, country, country_code, lat, lon}], error}.

        A blank or one letter query is an empty list; a failed lookup is an empty list with the reason in `error`, so
        the form can say "the lookup is down, enter coordinates" instead of "no match".
        """
        q = " ".join(query.split())
        if len(q) < 2:
            return {"places": [], "error": None}
        if self.settings.is_mocked("trips"):
            rows = [r for r in load_fixture("trips/places.json") if _norm(q) in _norm(r["name"])]
            return {"places": [_hit(r) for r in rows[:limit]], "error": None}
        try:
            async with make_client(timeout=8) as client:
                resp = await request(
                    client,
                    "GET",
                    GEOCODER,
                    params={"name": q, "count": limit, "language": "en", "format": "json"},
                    retries=1,
                    service="Open-Meteo geocoding",
                )
            resp.raise_for_status()
            return {"places": [_hit(r) for r in resp.json().get("results") or []], "error": None}
        except Exception as exc:  # the search box must never take the dashboard down with it
            log.warning("place lookup failed: %s", exc.__class__.__name__)
            return {"places": [], "error": f"Place lookup failed ({exc.__class__.__name__}). Enter the coordinates instead."}


def _norm(text: str) -> str:
    import unicodedata

    return "".join(c for c in unicodedata.normalize("NFKD", text.lower()) if not unicodedata.combining(c))


def _hit(r: dict[str, Any]) -> dict[str, Any]:
    return {
        "name": r.get("name"),
        "region": r.get("admin1"),
        "country": r.get("country"),
        "country_code": r.get("country_code"),
        "lat": r.get("latitude"),
        "lon": r.get("longitude"),
    }
