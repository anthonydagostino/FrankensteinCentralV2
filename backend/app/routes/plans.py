"""Planned trips: dates, place, packing list and the forecast there. Reading needs any session; changes need the full one."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..auth import require_read, require_write
from ..cache import make_envelope
from ..deps import get_state
from ..state import AppState
from ..util import iso, utcnow

router = APIRouter(prefix="/api/plans", tags=["plans"], dependencies=[Depends(require_read)])


class TripBody(BaseModel):
    name: str | None = None
    place: str | None = None
    region: str | None = None
    country: str | None = None
    country_code: str | None = None
    lat: float | None = None
    lon: float | None = None
    starts: str | None = None
    ends: str | None = None
    kind: str | None = None
    depart: str | None = None
    back: str | None = None
    notes: str | None = None


class ItemBody(BaseModel):
    item: str


class PackedBody(BaseModel):
    packed: bool


def envelope(data: dict[str, Any]) -> dict[str, Any]:
    return make_envelope("plans", data, fetched_at=iso(utcnow()))


@router.get("")
async def list_plans(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return envelope(await state.plans.view())


@router.post("", dependencies=[Depends(require_write)])
async def add_plan(body: TripBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        trip = state.plans.add(body.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    state.modes.evaluate("plan")
    return {"ok": True, "trip": trip}


@router.patch("/{trip_id}", dependencies=[Depends(require_write)])
async def update_plan(trip_id: int, body: TripBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        trip = state.plans.update(trip_id, body.model_dump(exclude_unset=True))
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such trip") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    state.modes.evaluate("plan")
    return {"ok": True, "trip": trip}


@router.delete("/{trip_id}", dependencies=[Depends(require_write)])
async def delete_plan(trip_id: int, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        state.plans.delete(trip_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such trip") from exc
    state.modes.evaluate("plan")
    return {"ok": True}


@router.post("/{trip_id}/items", dependencies=[Depends(require_write)])
async def add_item(trip_id: int, body: ItemBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        item = state.plans.add_item(trip_id, body.item)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such trip") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "item": item}


@router.patch("/items/{item_id}", dependencies=[Depends(require_write)])
async def set_item(item_id: int, body: PackedBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        item = state.plans.set_item(item_id, body.packed)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such item") from exc
    return {"ok": True, "item": item}


@router.delete("/items/{item_id}", dependencies=[Depends(require_write)])
async def delete_item(item_id: int, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        state.plans.delete_item(item_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such item") from exc
    return {"ok": True}
