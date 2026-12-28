"""Phase 2: mode tags on calendar events, and untagged events that look like a trip.

Reads the calendar module's cached payload (the same days and events the calendar widget shows), so a feed that
fails to fetch leaves the last good events in place and the decision says it used stale data. Tags are matched in
the title or the description, ignoring case, as whole words: "#wfh" matches, "#wfhx" and "wfh" do not.
"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from typing import Any

from ...cache import Cache
from ...util import parse_iso
from .engine import CalendarMode, Mode
from .settings import ModeSettings

TAG_MODE: dict[str, Mode] = {"worktrip": "WORK_TRAVEL", "vacation": "VACATION", "away": "WEEKEND_AWAY", "office": "OFFICE", "wfh": "WFH"}
TRIP_WORDS = ("flight", "flights", "fly to", "airport", "hotel", "airbnb", "resort", "cruise", "trip", "train to", "getaway", "weekend in", "weekend at")
WORK_WORDS = ("conference", "summit", "offsite", "onsite", "on-site", "client", "customer", "workshop", "expo", "site visit")
MAX_SUGGESTIONS = 3


def _tag_pattern(tag: str) -> re.Pattern[str]:
    return re.compile(r"(?<![\w#])" + re.escape(tag) + r"(?![\w])", re.IGNORECASE)


def tag_modes(settings: ModeSettings) -> list[tuple[re.Pattern[str], Mode]]:
    """The configured tags in priority order (the order the engine uses when tagged events overlap)."""
    tags = settings.tags.model_dump()
    return [(_tag_pattern(tags[key]), mode) for key, mode in TAG_MODE.items() if tags.get(key)]


def _text(event: dict[str, Any]) -> str:
    return f"{event.get('title') or ''}\n{event.get('description') or ''}"


def _mode_for(event: dict[str, Any], patterns: list[tuple[re.Pattern[str], Mode]]) -> Mode | None:
    text = _text(event)
    for pattern, mode in patterns:
        if pattern.search(text):
            return mode
    return None


def _span(event: dict[str, Any]) -> tuple[datetime, datetime] | None:
    try:
        start, end = parse_iso(event["start"]), parse_iso(event["end"])
    except (KeyError, TypeError, ValueError):
        return None
    if start is None or end is None or end <= start:
        return None
    return start, end


def unique_events(data: dict[str, Any] | None) -> list[dict[str, Any]]:
    """The calendar payload lists a multi-day event under every day it covers; keep each event once."""
    if not data:
        return []
    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for day in data.get("days") or []:
        for event in day.get("events") or []:
            key = str(event.get("id") or f"{event.get('title')}@{event.get('start')}")
            if key in seen:
                continue
            seen.add(key)
            out.append(event)
    return out


def tagged_events(events: list[dict[str, Any]], settings: ModeSettings) -> list[CalendarMode]:
    """Every event carrying a mode tag, as the engine's CalendarMode. All-day events keep the exclusive end the feed gave."""
    patterns = tag_modes(settings)
    out: list[CalendarMode] = []
    for event in events:
        mode = _mode_for(event, patterns)
        span = _span(event)
        if mode is None or span is None:
            continue
        out.append(CalendarMode(mode=mode, title=str(event.get("title") or "(no title)"), start=span[0], end=span[1], all_day=bool(event.get("all_day"))))
    out.sort(key=lambda c: c.start)
    return out


def looks_like_trip(event: dict[str, Any]) -> Mode | None:
    """An untagged event that reads like travel: a trip word in the title, or an all-day event spanning two nights or more.

    Returns the mode worth suggesting (WORK_TRAVEL when work words appear, else VACATION) or None.
    """
    title = str(event.get("title") or "").lower()
    text = _text(event).lower()
    span = _span(event)
    if span is None:
        return None
    nights = (span[1].date() - span[0].date()).days if event.get("all_day") else 0  # dates: a clock change makes a day 23 hours
    if not (any(w in title for w in TRIP_WORDS) or (event.get("all_day") and nights >= 2 and event.get("location"))):
        return None
    return "WORK_TRAVEL" if any(w in text for w in WORK_WORDS) else "VACATION"


def trip_suggestions(events: list[dict[str, Any]], settings: ModeSettings, now: datetime) -> list[dict[str, Any]]:
    """Untagged events that look like trips and have not ended: a suggestion, never a switch."""
    patterns = tag_modes(settings)
    out: list[dict[str, Any]] = []
    for event in sorted(events, key=lambda e: str(e.get("start") or "")):
        if _mode_for(event, patterns) is not None:
            continue
        mode = looks_like_trip(event)
        span = _span(event)
        if mode is None or span is None or span[1] <= now:
            continue
        # an all-day event is a pair of dates in the feed's own zone; only a timed one is moved to the travel zone
        end_local = span[1] if event.get("all_day") else span[1].astimezone(settings.tz())
        # an all-day end is the exclusive next day; the override should run through the last real day
        through: date = (
            (end_local.date() - timedelta(days=1)) if event.get("all_day") and end_local.time().hour == 0 and end_local.time().minute == 0 else end_local.date()
        )
        out.append(
            {
                "id": str(event.get("id") or ""),
                "title": str(event.get("title") or "(no title)"),
                "start": event.get("start"),
                "end": event.get("end"),
                "all_day": bool(event.get("all_day")),
                "mode": mode,
                "through": through.isoformat(),
            }
        )
        if len(out) >= MAX_SUGGESTIONS:
            break
    return out


def from_cache(cache: Cache, settings: ModeSettings) -> tuple[list[CalendarMode], bool]:
    """The engine's calendar input from the calendar module's last good payload, with a stale flag.

    Stale means the last fetch failed (for one feed or for all of them) or the payload is older than the module's own staleness rule; a
    calendar that was never fetched, or is not configured, gives no events and is not called stale.
    """
    entry = cache.get("calendar")
    if entry is None or entry.data is None:
        return [], False
    stale = cache.is_stale("calendar") or (entry.status in ("error", "degraded") and entry.fetched_at is not None)
    return tagged_events(unique_events(entry.data), settings), stale


def suggestions_from_cache(cache: Cache, settings: ModeSettings, now: datetime) -> list[dict[str, Any]]:
    entry = cache.get("calendar")
    if entry is None or entry.data is None:
        return []
    return trip_suggestions(unique_events(entry.data), settings, now)
