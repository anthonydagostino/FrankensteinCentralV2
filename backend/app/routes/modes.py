"""Life Modes: the current mode, the manual override and the settings."""

from __future__ import annotations

import datetime as dt
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ValidationError

from ..auth import require_read, require_write
from ..deps import get_state
from ..services.modes.engine import MODES, Mode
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
