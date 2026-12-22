"""The decision: inputs plus the current time in, one mode with its reason, source and expiry out. Pure.

Order, first match wins: an active manual override, an active tagged calendar event, a fresh phone location, the
weekday schedule, HOME.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal

from ...util import iso
from .settings import ModeSettings

Mode = Literal["HOME", "OFFICE", "WFH", "WORK_TRAVEL", "WEEKEND_AWAY", "VACATION", "SICK"]
MODES: tuple[Mode, ...] = ("HOME", "OFFICE", "WFH", "WORK_TRAVEL", "WEEKEND_AWAY", "VACATION", "SICK")
MANUAL_ONLY: tuple[Mode, ...] = ("SICK",)
# when tagged events overlap, the first of these wins
CALENDAR_PRIORITY: tuple[Mode, ...] = ("WORK_TRAVEL", "VACATION", "WEEKEND_AWAY", "OFFICE", "WFH")
Source = Literal["manual", "calendar", "location", "schedule", "default"]
Event = Literal["arrive", "leave"]


@dataclass(frozen=True)
class Override:
    mode: Mode
    set_at: datetime
    expires_at: datetime | None  # None: until cleared
    until: str = "until_cleared"  # 4h | end_of_day | date | until_cleared, for the badge

    def payload(self) -> dict[str, Any]:
        return {"mode": self.mode, "set_at": iso(self.set_at), "expires_at": iso(self.expires_at), "until": self.until}


@dataclass(frozen=True)
class CalendarMode:
    """A calendar event that carries a mode tag (phase 2 produces these)."""

    mode: Mode
    title: str
    start: datetime
    end: datetime
    all_day: bool = False


@dataclass(frozen=True)
class LocationEvent:
    zone: str
    event: Event
    at: datetime


@dataclass(frozen=True)
class Inputs:
    override: Override | None = None
    calendar: tuple[CalendarMode, ...] = ()
    calendar_stale: bool = False
    locations: tuple[LocationEvent, ...] = ()  # oldest first, the recent window only


@dataclass(frozen=True)
class Decision:
    mode: Mode
    reason: str
    source: Source
    expires_at: datetime | None
    next_change_at: datetime | None
    details: dict[str, Any] = field(default_factory=dict)

    def payload(self) -> dict[str, Any]:
        return {
            "mode": self.mode,
            "reason": self.reason,
            "source": self.source,
            "expires_at": iso(self.expires_at),
            "next_change_at": iso(self.next_change_at),
            "details": self.details,
        }


def plus(dt: datetime, delta: timedelta) -> datetime:
    """Add real elapsed time. Adding to a zoned datetime moves the wall clock, which is wrong across a DST change."""
    return dt.astimezone(UTC) + delta


def clock_text(dt: datetime, settings: ModeSettings) -> str:
    """8:52 AM, in the rules' zone."""
    local = dt.astimezone(settings.tz())
    return local.strftime("%I:%M %p").lstrip("0")


def when_text(dt: datetime, now: datetime, settings: ModeSettings) -> str:
    """'1:00 PM' today, else 'Tue 1:00 PM' this week, else 'Jan 26'."""
    local = dt.astimezone(settings.tz())
    today = now.astimezone(settings.tz()).date()
    if local.date() == today:
        return clock_text(dt, settings)
    if abs((local.date() - today).days) < 7:
        return local.strftime("%a ") + clock_text(dt, settings)
    return local.strftime("%b %-d")


# ---- the five steps


def _override(inputs: Inputs, now: datetime, settings: ModeSettings) -> Decision | None:
    o = inputs.override
    if o is None or (o.expires_at is not None and o.expires_at <= now):
        return None
    if o.expires_at is None:
        reason = f"set by hand at {clock_text(o.set_at, settings)}, until cleared"
    else:
        reason = f"set by hand at {clock_text(o.set_at, settings)}, until {when_text(o.expires_at, now, settings)}"
    return Decision(o.mode, reason, "manual", o.expires_at, o.expires_at, {"until": o.until, "set_at": iso(o.set_at)})


def _calendar(inputs: Inputs, now: datetime, _settings: ModeSettings) -> Decision | None:
    active = [c for c in inputs.calendar if c.start <= now < c.end]
    if not active:
        return None
    active.sort(key=lambda c: (CALENDAR_PRIORITY.index(c.mode) if c.mode in CALENDAR_PRIORITY else 99, c.end))
    pick = active[0]
    others = [c for c in active if c is not pick and c.end > pick.end]
    reason = f"on the calendar: {pick.title}" + (", using stale calendar data" if inputs.calendar_stale else "")
    details: dict[str, Any] = {"title": pick.title, "start": iso(pick.start), "end": iso(pick.end), "all_day": pick.all_day, "stale": inputs.calendar_stale}
    if others:
        details["also"] = [{"mode": c.mode, "title": c.title} for c in others]
    return Decision(pick.mode, reason, "calendar", pick.end, pick.end, details)


def _weekend_window(at: datetime, settings: ModeSettings) -> bool:
    """Friday 3 PM through Sunday (settings), judged on the arrival's local time."""
    local = at.astimezone(settings.tz())
    start = settings.at(local.date(), settings.weekend_from)
    wd = local.weekday()
    if wd == settings.weekend_from_weekday:
        return local >= start
    # the days after the start weekday up to (not including) the end weekday
    span = (settings.weekend_until_weekday - settings.weekend_from_weekday) % 7
    return 0 < (wd - settings.weekend_from_weekday) % 7 < span


def _weekend_end(at: datetime, settings: ModeSettings) -> datetime:
    local = at.astimezone(settings.tz())
    days = (settings.weekend_until_weekday - local.weekday()) % 7 or 7
    return settings.at(local.date() + timedelta(days=days), settings.weekend_until)


def _location(inputs: Inputs, now: datetime, settings: ModeSettings) -> Decision | None:
    """The mode a fresh phone location implies, judged from the last arrival and what followed it."""
    events = inputs.locations
    if not events:
        return None
    zones = settings.zones
    arrivals = [i for i, e in enumerate(events) if e.event == "arrive"]
    if not arrivals:
        return None
    idx = arrivals[-1]
    arrival = events[idx]
    after = events[idx + 1 :]
    if arrival.zone == zones.home:
        return None  # arriving home ends any location-based mode
    expiry = plus(arrival.at, timedelta(hours=settings.location_expiry_hours))
    local_arrival = arrival.at.astimezone(settings.tz())
    if arrival.zone == zones.weekend and _weekend_window(arrival.at, settings):
        end = _weekend_end(arrival.at, settings)
        if now >= end:
            return None
        reason = f"arrived at {zones.weekend} {when_text(arrival.at, now, settings)}, until {when_text(end, now, settings)}"
        return Decision("WEEKEND_AWAY", reason, "location", end, end, {"zone": arrival.zone, "arrived_at": iso(arrival.at)})
    if arrival.zone == zones.office:
        day = local_arrival.date()
        if not settings.is_workday(day):
            return None
        left = next((e for e in after if e.event == "leave" and e.zone == zones.office), None)
        if left is not None:
            expiry = min(expiry, settings.at(left.at.astimezone(settings.tz()).date(), settings.leave_office_until))
        if now >= expiry:
            return None
        if left is not None:
            reason = f"left the office at {clock_text(left.at, settings)}, home not seen yet"
        else:
            reason = f"arrived at {clock_text(arrival.at, settings)}"
        details = {"zone": arrival.zone, "arrived_at": iso(arrival.at), "left_at": iso(left.at) if left else None}
        return Decision("OFFICE", reason, "location", expiry, expiry, details)
    return None


def _last_known_home(inputs: Inputs, settings: ModeSettings) -> LocationEvent | None:
    """The latest location event when it says the phone is at home and has not left since."""
    if not inputs.locations:
        return None
    last = inputs.locations[-1]
    return last if last.zone == settings.zones.home and last.event == "arrive" else None


def _schedule(inputs: Inputs, now: datetime, settings: ModeSettings) -> Decision | None:
    local = now.astimezone(settings.tz())
    day = local.date()
    if not settings.is_workday(day):
        return None
    start, end, check = settings.at(day, settings.office_start), settings.at(day, settings.office_end), settings.at(day, settings.wfh_check)
    if not start <= now < end:
        return None
    home = _last_known_home(inputs, settings)
    if home is not None and home.at <= check <= now:
        reason = f"still home at {clock_text(check, settings)}"
        return Decision("WFH", reason, "schedule", end, end, {"home_since": iso(home.at)})
    reason = f"workday, {clock_text(start, settings)} to {clock_text(end, settings)}" + (", phone location unknown" if not inputs.locations else "")
    nxt = check if (home is not None and now < check) else end
    return Decision("OFFICE", reason, "schedule", end, nxt, {"assumed": True})


def next_workday_start(now: datetime, settings: ModeSettings) -> datetime | None:
    """The next office_start on a workday after now, within a year; None before the work start date is reachable."""
    local = now.astimezone(settings.tz())
    day = local.date()
    for _ in range(400):
        candidate = settings.at(day, settings.office_start)
        if settings.is_workday(day) and candidate > now:
            return candidate
        day += timedelta(days=1)
    return None


def _default(_inputs: Inputs, now: datetime, settings: ModeSettings) -> Decision:
    nxt = next_workday_start(now, settings)
    local = now.astimezone(settings.tz())
    if local.date() < settings.work_start_date:
        reason = f"nothing says otherwise (work starts {settings.work_start_date.strftime('%b %-d')})"
    elif settings.is_workday(local.date()) and now >= settings.at(local.date(), settings.office_end):
        reason = "evening, workday over"
    else:
        reason = "nothing says otherwise"
    return Decision("HOME", reason, "default", None, nxt, {})


def decide(inputs: Inputs, now: datetime, settings: ModeSettings) -> Decision:
    """The current mode. `now` must be aware."""
    if now.tzinfo is None:
        raise ValueError("now must be an aware datetime")
    now = now.astimezone(UTC)  # instant comparisons everywhere, whatever zone the inputs carry
    for step in (_override, _calendar, _location, _schedule):
        decision = step(inputs, now, settings)
        if decision is not None:
            return _with_next_change(decision, inputs, now, settings)
    return _with_next_change(_default(inputs, now, settings), inputs, now, settings)


STEP_NAMES = ("override", "calendar", "location", "schedule", "default")


def explain(inputs: Inputs, now: datetime, settings: ModeSettings) -> tuple[Decision, list[dict[str, Any]]]:
    """`decide`, plus what every step said, in order, so the simulator can show why the winner won. Saves nothing."""
    if now.tzinfo is None:
        raise ValueError("now must be an aware datetime")
    now = now.astimezone(UTC)
    trace: list[dict[str, Any]] = []
    winner = _default(inputs, now, settings)
    decided = False
    for name, step in zip(STEP_NAMES, (_override, _calendar, _location, _schedule, _default), strict=True):
        result = step(inputs, now, settings)
        trace.append(
            {"step": name, "mode": result.mode if result else None, "reason": result.reason if result else None, "won": not decided and result is not None}
        )
        if result is not None and not decided:
            winner, decided = result, True
    return _with_next_change(winner, inputs, now, settings), trace


def _with_next_change(decision: Decision, inputs: Inputs, now: datetime, settings: ModeSettings) -> Decision:
    """The earliest moment the answer could change: the rule's own expiry, the next tagged event, a schedule edge."""
    candidates = [decision.next_change_at]
    candidates.extend(c.start for c in inputs.calendar if c.start > now)
    if decision.source in ("location", "schedule", "default"):
        local = now.astimezone(settings.tz())
        day = local.date()
        for d in (day, day + timedelta(days=1)):
            if settings.is_workday(d):
                edges = [settings.at(d, settings.office_start), settings.at(d, settings.office_end)]
                if _last_known_home(inputs, settings) is not None:
                    edges.append(settings.at(d, settings.wfh_check))  # the 10:30 switch only matters when the phone is home
                candidates.extend(t for t in edges if t > now)
    future = [c for c in candidates if c is not None and c > now]
    return Decision(decision.mode, decision.reason, decision.source, decision.expires_at, min(future) if future else None, decision.details)


def override_expiry(until: str, now: datetime, settings: ModeSettings, day: date | None = None) -> datetime | None:
    """When a manual override ends: four hours, the end of today, the end of a chosen date, or never."""
    tz = settings.tz()
    local = now.astimezone(tz)
    if until == "4h":
        return plus(now, timedelta(hours=settings.override_hours))
    if until == "end_of_day":
        return settings.at(local.date() + timedelta(days=1), "00:00")
    if until == "date":
        if day is None:
            raise ValueError("a date is needed")
        end = settings.at(day + timedelta(days=1), "00:00")
        if end <= now:
            raise ValueError("that date has already passed")
        return end
    if until == "until_cleared":
        return None
    raise ValueError(f"unknown expiry {until!r}")
