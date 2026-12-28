"""Planned trips: where you are going, when, what to pack, the weather there, and the mode that follows.

A plan is a place with dates and a kind (work, weekend, vacation). From it the dashboard derives a countdown, a
packing list seeded from a template for the kind, the forecast at the destination for the days you are there
(Open-Meteo, the same source as the home forecast; the fixture in mock mode), and a tagged span for the life mode
engine, so the mode switches to WORK_TRAVEL, WEEKEND_AWAY or VACATION on the first morning and back when you are
home, with nothing to put on the calendar. Rows live in SQLite (planned_trips, trip_items).
"""

from __future__ import annotations

import json
import logging
from datetime import date, datetime, timedelta
from typing import Any

from ..config_loader import Location
from ..db import Database
from ..integrations.base import load_fixture, make_client
from ..integrations.weather import _shift_forecast_dates, parse_forecast
from ..settings import Settings
from ..util import iso, local_tz, today_local, utcnow
from .modes.engine import CalendarMode, Mode
from .trips import _day, _lines, _text

log = logging.getLogger(__name__)

KIND_MODE: dict[str, Mode] = {"work": "WORK_TRAVEL", "weekend": "WEEKEND_AWAY", "vacation": "VACATION"}
PACKING: dict[str, list[str]] = {
    "base": ["Phone charger", "Portable battery", "Toiletries", "Medications", "Headphones"],
    "work": ["Laptop and charger", "Work badge", "Shirts for each day", "Dress shoes", "Notebook"],
    "weekend": ["Change of clothes", "Sneakers", "Sunglasses", "Snacks for the drive"],
    "vacation": ["Passport", "Swimsuit", "Sunscreen", "Adapter plug", "Copies of bookings"],
}
COLUMNS = ("name", "place", "region", "country", "country_code", "lat", "lon", "starts", "ends", "kind", "depart", "back", "notes")
SEEDED_KEY = "plans_seeded"
CONFIG_KEYS = "plans_config_keys"  # the config trips already added, so an edit or a delete on the dashboard sticks
WEATHER_TTL = timedelta(hours=1)
PACK_WINDOW_DAYS = 2  # the brief and the strip ask about packing this many days before departure


def clean_trip(body: dict[str, Any]) -> dict[str, Any]:
    try:
        lat, lon = float(body.get("lat")), float(body.get("lon"))  # type: ignore[arg-type]
    except (TypeError, ValueError) as exc:
        raise ValueError("lat and lon are required (pick a place from the search)") from exc
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise ValueError("lat must be within -90..90 and lon within -180..180")
    starts, ends = _day(body.get("starts"), "starts"), _day(body.get("ends"), "ends")
    if not starts or not ends:
        raise ValueError("starts and ends are required")
    if ends < starts:
        raise ValueError("ends is before starts")
    kind = str(body.get("kind") or "vacation").lower()
    if kind not in KIND_MODE:
        raise ValueError("kind must be work, weekend or vacation")
    place = _text(body.get("place"), "place", required=True)
    code = _text(body.get("country_code"), "country_code", 2).upper() or None
    return {
        "name": _text(body.get("name"), "name") or place,
        "place": place,
        "region": _text(body.get("region"), "region") or None,
        "country": _text(body.get("country"), "country") or None,
        "country_code": code,
        "lat": round(lat, 5),
        "lon": round(lon, 5),
        "starts": starts,
        "ends": ends,
        "kind": kind,
        "depart": _text(body.get("depart"), "depart", 120),
        "back": _text(body.get("back"), "back", 120),
        "notes": _lines(body.get("notes"), "notes", 2000),
    }


def trip_status(trip: dict[str, Any], today: date) -> dict[str, Any]:
    """Countdown facts: upcoming, away or past, with days until, day of, days left and nights."""
    starts, ends = date.fromisoformat(trip["starts"]), date.fromisoformat(trip["ends"])
    nights = (ends - starts).days
    if today < starts:
        status = "upcoming"
    elif today <= ends:
        status = "away"
    else:
        status = "past"
    return {
        "status": status,
        "days_until": (starts - today).days,
        "day_of": (today - starts).days + 1 if status == "away" else None,
        "days_left": (ends - today).days if status == "away" else None,
        "nights": nights,
        "mode": KIND_MODE[trip["kind"]],
    }


def demo_trip(today: date) -> dict[str, Any]:
    starts = today + timedelta(days=5)
    return {
        "name": "Lisbon",
        "place": "Lisbon",
        "region": "Lisboa",
        "country": "Portugal",
        "country_code": "PT",
        "lat": 38.71667,
        "lon": -9.13333,
        "starts": starts.isoformat(),
        "ends": (starts + timedelta(days=6)).isoformat(),
        "kind": "vacation",
        "depart": "TAP 204 from Newark, 7:35 PM",
        "back": "TAP 203 lands Newark 2:10 PM",
        "notes": "Alfama, a day in Sintra, pastéis in Belém.",
    }


class Plans:
    def __init__(self, db: Database, settings: Settings, weather: Any | None = None) -> None:
        self.db = db
        self.settings = settings
        self.weather = weather  # the weather integration, for the forecast at the destination
        self._weather_cache: dict[int, tuple[datetime, dict[str, Any]]] = {}
        if settings.is_mocked("trips"):
            self.seed_demo()

    def seed_config(self, trips: list[Any]) -> list[dict[str, Any]]:
        """Add each trip from config/dashboard.yaml the first time its key is seen; never twice, never after a delete."""
        done = set(self.db.get_json(CONFIG_KEYS, list) or [])
        added = []
        for t in trips:
            if t.key in done:
                continue
            body = {c: getattr(t, c) for c in COLUMNS}
            body["starts"], body["ends"] = t.starts.isoformat(), t.ends.isoformat()
            try:
                trip = self.add(body)
            except ValueError as exc:
                log.warning("config trip %s skipped: %s", t.key, exc)
                continue
            for item in t.items:
                self.add_item(trip["id"], item)
            done.add(t.key)
            added.append(self.get(trip["id"]))
            log.info("planned trip %s added from config", t.key)
        self.db.set_setting(CONFIG_KEYS, json.dumps(sorted(done)))
        return added

    def seed_demo(self) -> None:
        if self.db.get_setting(SEEDED_KEY):
            return
        trip = self.add(demo_trip(today_local()))
        for item in self.items(trip["id"])[:2]:
            self.set_item(item["id"], True)
        self.db.set_setting(SEEDED_KEY, iso(utcnow()) or "1")

    # ---- trips
    def all(self) -> list[dict[str, Any]]:
        rows = self.db.fetchall("SELECT * FROM planned_trips ORDER BY starts, id")
        return [self._with_items(dict(r)) for r in rows]

    def get(self, trip_id: int) -> dict[str, Any]:
        row = self.db.fetchone("SELECT * FROM planned_trips WHERE id = ?", (trip_id,))
        if row is None:
            raise KeyError(trip_id)
        return self._with_items(dict(row))

    def _with_items(self, trip: dict[str, Any]) -> dict[str, Any]:
        items = self.items(trip["id"])
        trip["items"] = items
        trip["packing"] = {"total": len(items), "packed": sum(1 for i in items if i["packed"])}
        return trip

    def add(self, body: dict[str, Any]) -> dict[str, Any]:
        t = clean_trip(body)
        names, marks = ", ".join(COLUMNS), ", ".join("?" * len(COLUMNS))
        cur = self.db.execute(f"INSERT INTO planned_trips ({names}, created_at) VALUES ({marks}, ?)", (*(t[c] for c in COLUMNS), iso(utcnow())))  # noqa: S608 - our own names
        trip_id = int(cur.lastrowid or 0)
        for pos, item in enumerate(PACKING["base"] + PACKING[t["kind"]]):
            self.db.execute("INSERT INTO trip_items (trip_id, item, packed, position) VALUES (?, ?, 0, ?)", (trip_id, item, pos))
        return self.get(trip_id)

    def update(self, trip_id: int, body: dict[str, Any]) -> dict[str, Any]:
        """Change the fields given; None empties one."""
        current = self.get(trip_id)
        t = clean_trip({**current, **body})
        assignments = ", ".join(f"{c} = ?" for c in COLUMNS)
        self.db.execute(f"UPDATE planned_trips SET {assignments} WHERE id = ?", (*(t[c] for c in COLUMNS), trip_id))  # noqa: S608 - our own names
        self._weather_cache.pop(trip_id, None)
        return self.get(trip_id)

    def delete(self, trip_id: int) -> None:
        self.get(trip_id)
        self.db.execute("DELETE FROM trip_items WHERE trip_id = ?", (trip_id,))
        self.db.execute("DELETE FROM planned_trips WHERE id = ?", (trip_id,))
        self._weather_cache.pop(trip_id, None)

    # ---- packing
    def items(self, trip_id: int) -> list[dict[str, Any]]:
        rows = self.db.fetchall("SELECT id, trip_id, item, packed, position FROM trip_items WHERE trip_id = ? ORDER BY position, id", (trip_id,))
        return [{**dict(r), "packed": bool(r["packed"])} for r in rows]

    def add_item(self, trip_id: int, text: str) -> dict[str, Any]:
        self.get(trip_id)
        item = _text(text, "item", 120, required=True)
        row = self.db.fetchone("SELECT COALESCE(MAX(position), -1) + 1 AS pos FROM trip_items WHERE trip_id = ?", (trip_id,))
        cur = self.db.execute("INSERT INTO trip_items (trip_id, item, packed, position) VALUES (?, ?, 0, ?)", (trip_id, item, int(row["pos"]) if row else 0))
        return self._item(int(cur.lastrowid or 0))

    def set_item(self, item_id: int, packed: bool) -> dict[str, Any]:
        self._item(item_id)
        self.db.execute("UPDATE trip_items SET packed = ? WHERE id = ?", (int(packed), item_id))
        return self._item(item_id)

    def delete_item(self, item_id: int) -> None:
        self._item(item_id)
        self.db.execute("DELETE FROM trip_items WHERE id = ?", (item_id,))

    def _item(self, item_id: int) -> dict[str, Any]:
        row = self.db.fetchone("SELECT id, trip_id, item, packed, position FROM trip_items WHERE id = ?", (item_id,))
        if row is None:
            raise KeyError(item_id)
        return {**dict(row), "packed": bool(row["packed"])}

    # ---- what the rest of the dashboard reads
    def calendar_modes(self) -> list[CalendarMode]:
        """Every plan as a tagged all-day span for the mode engine: midnight on the first day to midnight after the last."""
        tz = local_tz()
        out = []
        for r in self.db.fetchall("SELECT name, place, starts, ends, kind FROM planned_trips ORDER BY starts, id"):
            start = datetime.combine(date.fromisoformat(r["starts"]), datetime.min.time(), tzinfo=tz)
            end = datetime.combine(date.fromisoformat(r["ends"]) + timedelta(days=1), datetime.min.time(), tzinfo=tz)
            out.append(CalendarMode(mode=KIND_MODE[r["kind"]], title=f"{r['name']} (planned trip)", start=start, end=end, all_day=True))
        return out

    def next_trip(self, today: date | None = None) -> dict[str, Any] | None:
        """The trip you are on, else the next one coming; None when nothing is planned."""
        today = today or today_local()
        for trip in self.all():
            if date.fromisoformat(trip["ends"]) >= today:
                return {**trip, **trip_status(trip, today)}
        return None

    def summary(self, today: date | None = None) -> dict[str, Any]:
        """Plans with their countdown facts and the cached forecast at the destination (view() refreshes it)."""
        today = today or today_local()
        trips = [{**t, **trip_status(t, today)} for t in self.all()]
        nxt = next((t for t in trips if t["status"] != "past"), None)
        if nxt is not None:
            cached = self._weather_cache.get(nxt["id"])
            nxt = {**nxt, "weather": cached[1] if cached else None}
        return {"trips": trips, "next": nxt}

    async def view(self, now: datetime | None = None) -> dict[str, Any]:
        """The summary with the destination forecast fetched for the next trip when the cache is older than an hour."""
        now = now or utcnow()
        nxt = self.next_trip(now.astimezone(local_tz()).date())
        if nxt is not None:
            await self.weather_there(nxt, now)
        return self.summary(now.astimezone(local_tz()).date())

    async def weather_there(self, trip: dict[str, Any], now: datetime) -> dict[str, Any] | None:
        """The forecast at the destination for the days of the trip that fall inside the next week."""
        cached = self._weather_cache.get(int(trip["id"]))
        if cached and now - cached[0] < WEATHER_TTL:
            return cached[1]
        units = self.weather.config.weather.units if self.weather is not None else "imperial"
        try:
            if self.weather is None or self.weather.is_mocked():
                raw = _shift_forecast_dates(load_fixture("weather/open_meteo.json"), now)
            else:
                loc = Location(name=f"trip:{trip['id']}", lat=float(trip["lat"]), lon=float(trip["lon"]))
                async with make_client() as client:
                    raw = await self.weather._forecast(client, loc, now)
            parsed = parse_forecast(raw, now, units)
        except Exception as exc:  # the trip card still shows without the forecast
            log.warning("trip forecast failed: %s", exc.__class__.__name__)
            return cached[1] if cached else None
        daily = [d for d in parsed.get("daily") or [] if trip["starts"] <= d["date"] <= trip["ends"]]
        away = trip["starts"] <= now.astimezone(local_tz()).date().isoformat() <= trip["ends"]
        result = {"current": parsed.get("current") if away else None, "daily": daily, "units": units, "fetched_at": iso(now)}
        self._weather_cache[int(trip["id"])] = (now, result)
        return result
