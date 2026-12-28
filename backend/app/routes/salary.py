"""Salary progression: reading needs any session; adding, editing and deleting need the full one."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..auth import require_read, require_write
from ..cache import make_envelope
from ..deps import get_state
from ..state import AppState
from ..util import iso, utcnow

router = APIRouter(prefix="/api/salary", tags=["salary"], dependencies=[Depends(require_read)])


class EntryBody(BaseModel):
    starts: str | None = None
    base: str | None = None
    bonus: str | None = None
    equity: str | None = None
    stipend: str | None = None
    age: int | None = None
    note: str | None = None


def envelope(data: dict[str, Any]) -> dict[str, Any]:
    return make_envelope("salary", data, fetched_at=iso(utcnow()))


@router.get("")
async def read(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return envelope(state.salary.summary())


@router.post("", dependencies=[Depends(require_write)])
async def add(body: EntryBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        entry = state.salary.add(body.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "entry": entry}


@router.patch("/{entry_id}", dependencies=[Depends(require_write)])
async def update(entry_id: int, body: EntryBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        entry = state.salary.update(entry_id, body.model_dump(exclude_unset=True))
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such entry") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "entry": entry}


@router.delete("/{entry_id}", dependencies=[Depends(require_write)])
async def delete(entry_id: int, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        state.salary.delete(entry_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such entry") from exc
    return {"ok": True}
