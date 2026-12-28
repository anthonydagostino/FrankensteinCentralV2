"""Documents and renewals. Reading needs any session; adding, changing, deleting and Renewed need the full one."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..auth import require_read, require_write
from ..cache import make_envelope
from ..deps import get_state
from ..state import AppState
from ..util import iso, today_local, utcnow

router = APIRouter(prefix="/api/renewals", tags=["renewals"], dependencies=[Depends(require_read)])


class RenewalBody(BaseModel):
    name: str | None = None
    due: str | None = None
    every_months: int | None = None
    note: str | None = None
    url: str | None = None
    unsure: bool | None = None


def envelope(data: dict[str, Any]) -> dict[str, Any]:
    return make_envelope("renewals", data, fetched_at=iso(utcnow()))


@router.get("")
async def list_renewals(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return envelope(state.renewals.summary(today_local()))


@router.post("", dependencies=[Depends(require_write)])
async def add_renewal(body: RenewalBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        item = state.renewals.add(body.model_dump(), today=today_local())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "item": item}


@router.patch("/{item_id}", dependencies=[Depends(require_write)])
async def update_renewal(item_id: int, body: RenewalBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        item = state.renewals.update(item_id, body.model_dump(), today=today_local())
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such renewal") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "item": item}


@router.delete("/{item_id}", dependencies=[Depends(require_write)])
async def delete_renewal(item_id: int, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        state.renewals.delete(item_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such renewal") from exc
    return {"ok": True}


@router.post("/{item_id}/renew", dependencies=[Depends(require_write)])
async def renew(item_id: int, state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Renewed: a repeating one rolls forward by its months; a one-off is finished."""
    try:
        item = state.renewals.renew(item_id, today_local())
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such renewal") from exc
    return {"ok": True, "item": item}


@router.post("/{item_id}/reopen", dependencies=[Depends(require_write)])
async def reopen(item_id: int, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        item = state.renewals.reopen(item_id, today_local())
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such renewal") from exc
    return {"ok": True, "item": item}
