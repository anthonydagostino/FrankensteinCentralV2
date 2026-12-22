"""Life Modes: the current mode, the manual override and the settings."""

from __future__ import annotations

import datetime as dt
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, ValidationError

from ..auth import require_read, require_write
from ..deps import get_state
from ..services.modes.engine import MODES, CalendarMode, Event, LocationEvent, Mode, Override, override_expiry
from ..services.modes.reactions import DEFAULTS, KNOWN_TILES, validate_table
from ..services.modes.settings import ModeSettings
from ..state import AppState
from ..util import iso, utcnow

router = APIRouter(prefix="/api/mode", tags=["mode"])


def envelope(state: AppState) -> dict[str, Any]:
    data = state.modes.status()
    return {"module": "mode", "status": "ok", "configured": True, "fetched_at": iso(utcnow()), "stale": False, "error": None, "data": data}


class OverrideBody(BaseModel):
    mode: Mode
    until: str | None = None  # 4h | end_of_day | date | until_cleared
    date: dt.date | None = None  # for until=date


@router.get("", dependencies=[Depends(require_read)])
async def current(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return envelope(state)


@router.post("/override", dependencies=[Depends(require_write)])
async def set_override(body: OverrideBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    if body.mode not in MODES:
        raise HTTPException(status_code=400, detail="Unknown mode")
    until = body.until or ("end_of_day" if body.mode == "SICK" else "4h")
    try:
        state.modes.set_override(body.mode, until, body.date)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return envelope(state)


@router.delete("/override", dependencies=[Depends(require_write)])
async def clear_override(state: AppState = Depends(get_state)) -> dict[str, Any]:
    state.modes.clear_override()
    return envelope(state)


@router.post("/location-token", dependencies=[Depends(require_write)])
async def create_location_token(state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Make or rotate the token the phone sends. The token is in this response only; the server keeps its hash."""
    token, since = state.modes.create_location_token()
    return {"token": token, "since": iso(since), "path": "/api/location"}


@router.delete("/location-token", dependencies=[Depends(require_write)])
async def revoke_location_token(state: AppState = Depends(get_state)) -> dict[str, Any]:
    state.modes.revoke_location_token()
    return envelope(state)


@router.get("/settings", dependencies=[Depends(require_read)])
async def get_settings(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return state.modes.settings().payload()


@router.put("/settings", dependencies=[Depends(require_write)])
async def put_settings(body: dict[str, Any], state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        settings = ModeSettings.model_validate({**state.modes.settings().model_dump(mode="json"), **body})
    except ValidationError as exc:
        raise HTTPException(status_code=400, detail=exc.errors()[0].get("msg", "invalid settings")) from exc
    state.modes.save_settings(settings)
    return settings.payload()


@router.get("/reactions", dependencies=[Depends(require_read)])
async def get_reactions(state: AppState = Depends(get_state)) -> dict[str, Any]:
    """The whole table, the defaults beside it, and the tiles that exist, so an editor can show what is possible."""
    table = state.modes.reactions()
    return {
        "modes": {m: r.model_dump() for m, r in table.items()},
        "defaults": {m: r.model_dump() for m, r in DEFAULTS.items()},
        "known_tiles": list(KNOWN_TILES),
        "current": state.modes.reaction(),
    }


@router.put("/reactions", dependencies=[Depends(require_write)])
async def put_reactions(body: dict[str, Any], state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Merge one or more mode rows over the stored table. Unknown modes or fields are a 400."""
    try:
        table = validate_table(body)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    state.modes.save_reactions(table)
    return await get_reactions(state)


@router.get("/history", dependencies=[Depends(require_read)])
async def history(days: int = Query(30, ge=1, le=365), state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Every mode change in the window, newest first. A row is written only when the mode changes."""
    return {"days": days, "items": state.modes.history(days)}


class SimOverride(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Mode
    until: str = "until_cleared"  # 4h | end_of_day | date | until_cleared
    date: dt.date | None = None
    set_at: dt.datetime | None = None


class SimCalendar(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Mode
    title: str = ""
    start: dt.datetime
    end: dt.datetime
    all_day: bool = False


class SimLocation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    zone: str
    event: Event
    at: dt.datetime


class SimulateBody(BaseModel):
    """Leave a field out to use what the server has right now; send it to replace that input for this run only."""

    model_config = ConfigDict(extra="forbid")
    at: dt.datetime | None = None
    override: SimOverride | None = None
    no_override: bool = False  # true: run as if nothing were set by hand, even if something is
    calendar: list[SimCalendar] | None = None
    calendar_stale: bool | None = None
    locations: list[SimLocation] | None = None


def _aware(value: dt.datetime | None, what: str) -> dt.datetime | None:
    if value is not None and value.tzinfo is None:
        raise HTTPException(status_code=400, detail=f"{what} needs a timezone offset")
    return value


@router.post("/simulate", dependencies=[Depends(require_read)])
async def simulate(body: SimulateBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    """What the engine would decide at a time with these inputs. Nothing is saved and no history row is written."""
    at = _aware(body.at, "at")
    now = (at or utcnow()).astimezone(dt.UTC)
    settings = state.modes.settings()
    override: Override | Literal[False] | None = False
    if body.no_override:
        override = None
    elif body.override is not None:
        set_at = _aware(body.override.set_at, "override.set_at") or now
        try:
            expires = override_expiry(body.override.until, set_at, settings, body.override.date)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        override = Override(body.override.mode, set_at, expires, body.override.until)
    calendar = None
    if body.calendar is not None:
        calendar = tuple(
            CalendarMode(c.mode, c.title, _aware(c.start, "calendar.start") or now, _aware(c.end, "calendar.end") or now, c.all_day) for c in body.calendar
        )
    locations = None
    if body.locations is not None:
        zones = set(settings.zones.model_dump().values())
        for e in body.locations:
            if e.zone not in zones:
                raise HTTPException(status_code=400, detail=f"unknown zone {e.zone!r}: one of {', '.join(sorted(zones))}")
        locations = tuple(LocationEvent(e.zone, e.event, _aware(e.at, "locations.at") or now) for e in body.locations)
    return state.modes.simulate(at=now, override=override, calendar=calendar, calendar_stale=body.calendar_stale, locations=locations)
