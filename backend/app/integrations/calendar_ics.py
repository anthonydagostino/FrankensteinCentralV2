"""Google Calendar via secret iCal feeds (read-only), parsed with icalendar + recurring-ical-events."""

from __future__ import annotations

import asyncio
import hashlib
import logging
import re
from contextlib import suppress
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta, tzinfo
from typing import Any

import httpx
import recurring_ical_events
from icalendar import Calendar
from recurring_ical_events import CalendarQuery

from ..config_loader import DashboardConfig
from ..settings import Settings
from ..util import iso, local_tz, strip_html, utcnow
from .base import BaseIntegration, Degraded, describe_error, load_fixture, make_client, request

log = logging.getLogger("frankenstein.calendar")

URL_RE = re.compile(r"https?://[^\s<>\"')\]]+", re.I)
JOIN_HINTS = ("zoom.us", "meet.google.com", "teams.microsoft.com", "webex.com", "gotomeeting", "whereby.com")


def _as_aware(value: Any, tz: tzinfo) -> datetime | None:
    """Convert an icalendar DTSTART/DTEND value to an aware datetime in the local zone."""
    if value is None:
        return None
    if isinstance(value, datetime):
        dt: datetime = value
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=tz)
        return dt.astimezone(tz)
    if isinstance(value, date):
        return datetime.combine(value, time.min, tzinfo=tz)
    return None


def _first_url(*texts: str | None) -> str | None:
    candidates: list[str] = []
    for text in texts:
        if not text:
            continue
        candidates.extend(URL_RE.findall(text))
    if not candidates:
        return None
    for c in candidates:
        if any(h in c.lower() for h in JOIN_HINTS):
            return c.rstrip(".,;")
    return candidates[0].rstrip(".,;")


def read_feed(ics_text: str) -> CalendarQuery:
    """Parse one iCal feed. This is the slow part (seconds for a large calendar); the result can be expanded many times."""
    return recurring_ical_events.of(Calendar.from_ical(ics_text), components=["VEVENT"])


def expand_feed(feed: CalendarQuery, feed_name: str, color: str, window_start: datetime, window_end: datetime) -> list[dict[str, Any]]:
    """Event dicts of a parsed feed within the window. Canceled events are skipped."""
    tz = local_tz()
    events: list[dict[str, Any]] = []
    for ev in feed.between(window_start, window_end):
        status = str(ev.get("STATUS", "")).upper()
        if status == "CANCELLED":
            continue
        dtstart = ev.get("DTSTART")
        dtend = ev.get("DTEND")
        if dtstart is None:
            continue
        start_val = dtstart.dt
        all_day = isinstance(start_val, date) and not isinstance(start_val, datetime)
        start = _as_aware(start_val, tz)
        if start is None:
            continue
        if dtend is not None:
            end = _as_aware(dtend.dt, tz)
        else:
            duration = ev.get("DURATION")
            end = start + duration.dt if duration is not None else start + (timedelta(days=1) if all_day else timedelta(hours=1))
        if end is None or end <= start:
            end = start + (timedelta(days=1) if all_day else timedelta(hours=1))
        uid = str(ev.get("UID", ""))
        summary = str(ev.get("SUMMARY") or "(no title)")
        location = str(ev.get("LOCATION", "") or "")
        description = strip_html(str(ev.get("DESCRIPTION", "") or ""))
        events.append(
            {
                "id": f"{uid}:{start.isoformat()}",
                "uid": uid,
                "title": summary,
                "start": start,
                "end": end,
                "all_day": all_day,
                "calendar": feed_name,
                "color": color,
                "location": location or None,
                "description": description[:2000] or None,
                "join_url": _first_url(location, description),
                "tentative": status == "TENTATIVE",
            }
        )
    return events


def parse_feed(ics_text: str, feed_name: str, color: str, window_start: datetime, window_end: datetime) -> list[dict[str, Any]]:
    """Read and expand one iCal feed."""
    return expand_feed(read_feed(ics_text), feed_name, color, window_start, window_end)


def build_output(all_events: list[dict[str, Any]], now: datetime, lookahead_days: int) -> dict[str, Any]:
    """Group de-duplicated events by local day, pick the next event, and count events per date for the month grid."""
    tz = local_tz()
    local_now = now.astimezone(tz)
    today = local_now.date()

    # de-duplicate across feeds: same UID and same start
    seen: set[tuple[str, str]] = set()
    unique: list[dict[str, Any]] = []
    for ev in sorted(all_events, key=lambda e: (e["start"], e["title"])):
        key = (ev["uid"], ev["start"].isoformat())
        if key in seen:
            continue
        seen.add(key)
        unique.append(ev)

    days: list[dict[str, Any]] = []
    density: dict[str, int] = {}
    for offset in range(lookahead_days):
        day = today + timedelta(days=offset)
        day_start = datetime.combine(day, time.min, tzinfo=tz)
        day_end = day_start + timedelta(days=1)
        day_events = [e for e in unique if e["start"] < day_end and e["end"] > day_start]
        day_events.sort(key=lambda e: (not e["all_day"], e["start"]))
        label = "Today" if offset == 0 else "Tomorrow" if offset == 1 else day.strftime("%A")
        serialized = [
            {
                "id": e["id"],
                "title": e["title"],
                "start": iso(e["start"]),
                "end": iso(e["end"]),
                "all_day": e["all_day"],
                "multi_day": (e["all_day"] and (e["end"] - e["start"]) > timedelta(days=1))
                or (not e["all_day"] and (e["end"] - timedelta(microseconds=1)).date() != e["start"].date()),
                "calendar": e["calendar"],
                "color": e["color"],
                "location": e["location"],
                "description": e["description"],
                "join_url": e["join_url"],
                "tentative": e["tentative"],
                "in_progress": e["start"] <= local_now < e["end"],
            }
            for e in day_events
        ]
        if day_events:
            density[day.isoformat()] = len(day_events)
        days.append({"date": day.isoformat(), "label": label, "events": serialized})

    next_event = None
    current = next((e for e in unique if not e["all_day"] and e["start"] <= local_now < e["end"]), None)
    upcoming = next((e for e in unique if not e["all_day"] and e["start"] > local_now), None)
    chosen = current or upcoming
    if chosen is not None:
        minutes = int((chosen["start"].astimezone(UTC) - now.astimezone(UTC)).total_seconds() // 60)
        next_event = {
            "title": chosen["title"],
            "start": iso(chosen["start"]),
            "end": iso(chosen["end"]),
            "minutes_until": max(minutes, 0),
            "in_progress": chosen is current,
            "calendar": chosen["calendar"],
            "color": chosen["color"],
            "join_url": chosen["join_url"],
            "location": chosen["location"],
        }

    return {"now": iso(local_now), "next_event": next_event, "days": days, "month_density": density}


@dataclass
class ParsedFeed:
    """The last version of a feed that parsed, with what is needed to recognize it again."""

    etag: str
    last_modified: str
    digest: str
    query: CalendarQuery


def feed_digest(ics_text: str) -> str:
    """Fingerprint of a feed without its DTSTAMP lines: a server may stamp every download with the current time."""
    return hashlib.sha256(re.sub(r"(?m)^DTSTAMP.*$", "", ics_text).encode()).hexdigest()


class CalendarIntegration(BaseIntegration):
    name = "calendar"
    interval_seconds = 5 * 60

    def __init__(self, settings: Settings, config: DashboardConfig) -> None:
        super().__init__(settings, config)
        self._parsed: dict[str, ParsedFeed] = {}  # by feed name

    def _feeds(self) -> list[tuple[str, str, str]]:
        out = []
        for feed in self.config.calendar.feeds:
            url = self.settings.lookup(feed.env)
            if url:
                out.append((feed.name, feed.color, url))
        return out

    def is_configured(self) -> bool:
        return bool(self._feeds())

    def setup_hint(self) -> list[str]:
        return [f.env for f in self.config.calendar.feeds] or ["GCAL_ICS_PRIMARY"]

    def _window(self, now: datetime) -> tuple[datetime, datetime]:
        tz = local_tz()
        local = now.astimezone(tz)
        start = datetime.combine(local.date() - timedelta(days=1), time.min, tzinfo=tz)
        end = local + timedelta(days=self.config.calendar.lookahead_days + 1)
        return start, end

    async def _download(self, client: httpx.AsyncClient, name: str, url: str) -> httpx.Response:
        headers = {}
        if known := self._parsed.get(name):
            if known.etag:
                headers["If-None-Match"] = known.etag
            if known.last_modified:
                headers["If-Modified-Since"] = known.last_modified
        resp = await request(client, "GET", url, headers=headers, service=f"calendar feed {name}")
        if not (resp.status_code == 304 and known):
            resp.raise_for_status()
        return resp

    def _query(self, name: str, resp: httpx.Response) -> CalendarQuery:
        """The parsed feed for a download, parsed again only when the feed changed."""
        known = self._parsed.get(name)
        if known and resp.status_code == 304:
            return known.query
        digest = feed_digest(resp.text)
        query = known.query if known and known.digest == digest else read_feed(resp.text)
        self._parsed[name] = ParsedFeed(resp.headers.get("ETag", ""), resp.headers.get("Last-Modified", ""), digest, query)
        return query

    def _read(
        self, feeds: list[tuple[str, str, str]], downloads: list[httpx.Response | BaseException], start: datetime, end: datetime
    ) -> tuple[list[dict[str, Any]], list[str]]:
        """Events and errors of all feeds. Runs in a worker thread, so a large calendar does not hold up requests."""
        events: list[dict[str, Any]] = []
        errors: list[str] = []
        for (name, color, _), result in zip(feeds, downloads, strict=True):
            try:
                if isinstance(result, BaseException):
                    raise result
                events.extend(expand_feed(self._query(name, result), name, color, start, end))
            except Exception as exc:
                errors.append(f"{name}: {describe_error(exc, 'calendar feed')}")
                if known := self._parsed.get(name):  # the last good copy of this calendar stands in, like the others' would
                    with suppress(Exception):
                        events.extend(expand_feed(known.query, name, color, start, end))
        return events, errors

    async def fetch(self) -> dict[str, Any]:
        now = utcnow()
        feeds = self._feeds()
        async with make_client(timeout=20.0) as client:
            downloads = await asyncio.gather(*(self._download(client, name, url) for name, _, url in feeds), return_exceptions=True)
        events, errors = await asyncio.to_thread(self._read, feeds, downloads, *self._window(now))
        data = build_output(events, now, self.config.calendar.lookahead_days)
        data["feeds"] = [{"name": n, "color": c} for n, c, _ in feeds]
        if errors and len(errors) == len(feeds):
            raise RuntimeError("; ".join(errors))
        if errors:
            raise Degraded(data, "; ".join(errors))
        return data

    def mock(self) -> dict[str, Any]:
        now = utcnow()
        w_start, w_end = self._window(now)
        feeds = self.config.calendar.feeds or []
        fixture_files = ["calendar/personal.ics", "calendar/second.ics"]
        events: list[dict[str, Any]] = []
        feed_meta = []
        for idx, fname in enumerate(fixture_files):
            if idx < len(feeds):
                name, color = feeds[idx].name, feeds[idx].color
            else:
                name, color = ("Personal", "#4ade80") if idx == 0 else ("Second", "#60a5fa")
            feed_meta.append({"name": name, "color": color})
            events.extend(parse_feed(load_fixture(fname), name, color, w_start, w_end))
        data = build_output(events, now, self.config.calendar.lookahead_days)
        data["feeds"] = feed_meta
        return data
