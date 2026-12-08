"""The daily brief and the subway board."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query

from ..auth import require_read, require_write
from ..deps import get_state
from ..integrations.mta import find_stations
from ..state import AppState

router = APIRouter(prefix="/api", tags=["brief"], dependencies=[Depends(require_read)])


@router.get("/brief")
async def brief(location: str | None = None, state: AppState = Depends(get_state)) -> dict[str, Any]:
    data = state.brief(location)
    data["push"] = state.brief_push_status()
    return {"module": "brief", "status": "ok", "configured": True, "fetched_at": data["generated_at"], "stale": False, "error": None, "data": data}


@router.post("/brief/send", dependencies=[Depends(require_write)])
async def send_brief(state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Push the brief to the phone now (the same message the morning schedule sends)."""
    if not state.brief_push_configured():
        return {"ok": False, "error": "Set NTFY_TOPIC (and NTFY_URL for your own server) in .env to push the brief"}
    record = await state.send_brief(reason="manual")
    return {"ok": bool(record.get("ok")), "error": record.get("error"), "record": record}


@router.get("/subway")
async def subway(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return state.cache.envelope("subway")


@router.get("/subway/stations")
async def subway_stations(q: str = Query("", max_length=60)) -> dict[str, Any]:
    """Look up GTFS stop ids by station name, for MTA_STOPS."""
    return {"stations": find_stations(q)}
