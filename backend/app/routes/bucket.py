"""The bucket list. Reading and checking off work from the kiosk too (a read-only session); adding, renaming and
deleting need the full session."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from ..auth import has_session, require_read, require_write
from ..deps import get_state
from ..state import AppState
from ..util import iso, utcnow

router = APIRouter(prefix="/api/bucket", tags=["bucket"], dependencies=[Depends(require_read)])


def envelope(data: dict[str, Any]) -> dict[str, Any]:
    return {
        "module": "bucket",
        "status": "ok",
        "configured": True,
        "fetched_at": iso(utcnow()),
        "stale": False,
        "error": None,
        "data": data,
        "setup_hint": None,
    }


class AddBody(BaseModel):
    title: str


class PatchBody(BaseModel):
    done: bool | None = None
    title: str | None = None


@router.get("")
async def list_items(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return envelope(state.bucket.summary())


@router.post("", dependencies=[Depends(require_write)])
async def add_item(body: AddBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        item = state.bucket.add(body.title)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "item": item}


@router.patch("/{item_id}")
async def patch_item(item_id: int, body: PatchBody, request: Request, state: AppState = Depends(get_state)) -> dict[str, Any]:
    if body.title is not None and not has_session(request):
        raise HTTPException(status_code=403, detail="Kiosk sessions can check items off but not rename them")
    try:
        item = state.bucket.get(item_id)
        if body.done is not None:
            item = state.bucket.set_done(item_id, body.done)
        if body.title is not None:
            item = state.bucket.rename(item_id, body.title)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such item") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "item": item}


@router.delete("/{item_id}", dependencies=[Depends(require_write)])
async def delete_item(item_id: int, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        state.bucket.delete(item_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such item") from exc
    return {"ok": True}
