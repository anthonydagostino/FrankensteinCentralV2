"""Every time, zone, tag, holiday and expiry the mode engine uses, stored as one JSON blob in the settings table."""

from __future__ import annotations

import json
import re
from datetime import date, datetime, time
from typing import Annotated, Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, Field, ValidationInfo, field_validator

SETTINGS_KEY = "modes_settings"
CLOCK_RE = re.compile(r"^([01]?\d|2[0-3]):([0-5]\d)$")


def clock(value: str) -> str:
    if not CLOCK_RE.match(value):
        raise ValueError(f"{value!r} must look like 07:00")
    return value


class Zones(BaseModel):
    """The zone names the phone may send. Names only: the dashboard never sees or stores an address or coordinates."""

    home: str = "home"
    office: str = "office"
    weekend: str = "union"

    @field_validator("home", "office", "weekend")
    @classmethod
    def _name(cls, value: str) -> str:
        """As the phone's events are compared: "Home" saved here must match the "home" that arrives."""
        name = value.strip().lower()
        if not name:
            raise ValueError("a zone needs a name")
        return name


class Tags(BaseModel):
    """Calendar tags, matched in the title or the description, ignoring case."""

    worktrip: str = "#worktrip"
    vacation: str = "#vacation"
    away: str = "#away"
    office: str = "#office"
    wfh: str = "#wfh"


class ModeSettings(BaseModel):
    timezone: str = "America/New_York"
    travel_timezone: str | None = None
    work_start_date: date = date(2027, 1, 26)
    holidays: list[date] = []
    workdays: list[Annotated[int, Field(ge=0, le=6)]] = [0, 1, 2, 3, 4]
    office_start: str = "07:00"
    office_end: str = "18:00"
    wfh_check: str = "10:30"
    leave_office_until: str = "20:00"
    weekend_from_weekday: Annotated[int, Field(ge=0, le=6)] = 4
    weekend_from: str = "15:00"
    weekend_until_weekday: Annotated[int, Field(ge=0, le=6)] = 0
    weekend_until: str = "06:00"
    location_expiry_hours: Annotated[int, Field(ge=1, le=72)] = 18
    location_min_gap_minutes: Annotated[int, Field(ge=0, le=120)] = 5
    override_hours: Annotated[int, Field(ge=1, le=48)] = 4
    location_retention_days: Annotated[int, Field(ge=1, le=365)] = 30
    zones: Zones = Zones()
    tags: Tags = Tags()

    @field_validator("office_start", "office_end", "wfh_check", "leave_office_until", "weekend_from", "weekend_until")
    @classmethod
    def _clock(cls, value: str) -> str:
        return clock(value)

    @field_validator("timezone", "travel_timezone")
    @classmethod
    def _zone(cls, value: str | None, info: ValidationInfo) -> str | None:
        if value is None or value == "":
            if info.field_name == "timezone":  # stored as null it would fail the next load and take every setting with it
                raise ValueError("the home time zone cannot be empty")
            return None
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError(f"unknown time zone {value!r}") from exc
        return value

    def tz(self) -> ZoneInfo:
        """The zone the rules run in: the travel zone while one is set, else the home zone."""
        return ZoneInfo(self.travel_timezone or self.timezone)

    def at(self, day: date, hhmm: str) -> datetime:
        """An aware local datetime on `day` at a clock setting."""
        h, m = (int(p) for p in hhmm.split(":"))
        return datetime.combine(day, time(h, m), tzinfo=self.tz())

    def is_workday(self, day: date) -> bool:
        return day >= self.work_start_date and day.weekday() in self.workdays and day not in self.holidays

    def payload(self) -> dict[str, Any]:
        return self.model_dump(mode="json")


def load_mode_settings(raw: str | None) -> ModeSettings:
    """Stored JSON merged over the defaults; anything unreadable falls back to the defaults."""
    if not raw:
        return ModeSettings()
    try:
        return ModeSettings.model_validate(json.loads(raw))
    except Exception:
        return ModeSettings()
