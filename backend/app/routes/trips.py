"""Places visited: the pins on the dashboard globe. Reading needs any session; changes need the full session."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from ..auth import require_read, require_write
from ..deps import get_state
from ..state import AppState
from ..util import iso, utcnow

router = APIRouter(prefix="/api/trips", tags=["trips"], dependencies=[Depends(require_read)])


class VisitBody(BaseModel):
    place: str | None = None
    region: str | None = None
    country: str | None = None
    country_code: str | None = None
    lat: float | None = None
    lon: float | None = None
    started: str | None = None
    ended: str | None = None
    companions: str | None = None
    notes: str | None = None


def envelope(data: dict[str, Any]) -> dict[str, Any]:
    return {"module": "trips", "status": "ok", "configured": True, "fetched_at": iso(utcnow()), "stale": False, "error": None, "data": data, "setup_hint": None}


@router.get("")
async def list_visits(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return envelope(state.trips.summary())


@router.get("/places")
async def search_places(q: str = Query("", max_length=80), state: AppState = Depends(get_state)) -> dict[str, Any]:
    """City lookup for the add form: `?q=barc` gives Barcelona with its coordinates and country."""
    return {"places": await state.trips.search_places(q)}


@router.post("", dependencies=[Depends(require_write)])
async def add_visit(body: VisitBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        visit = state.trips.add(body.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "visit": visit}


@router.patch("/{visit_id}", dependencies=[Depends(require_write)])
async def update_visit(visit_id: int, body: VisitBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        visit = state.trips.update(visit_id, body.model_dump())
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such visit") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "visit": visit}


@router.delete("/{visit_id}", dependencies=[Depends(require_write)])
async def delete_visit(visit_id: int, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        state.trips.delete(visit_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such visit") from exc
    return {"ok": True}
