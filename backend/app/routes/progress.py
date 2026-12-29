"""The character sheet and the Sunday reset. The kiosk may read both; deciding needs the full session."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..auth import require_read, require_write
from ..cache import make_envelope
from ..deps import get_state
from ..state import AppState
from ..util import iso, utcnow

router = APIRouter(prefix="/api", tags=["progress"], dependencies=[Depends(require_read)])


class DecisionBody(BaseModel):
    kind: str
    target: str | None = None
    text: str | None = None


class WearBody(BaseModel):
    slot: str
    item: str | None = None


class OathBody(BaseModel):
    year: int
    kind: str
    size: str | None = None


class LetterBody(BaseModel):
    text: str
    kind: str
    target: str


class AnswerBody(BaseModel):
    kept: bool


@router.get("/character")
async def character(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return make_envelope("character", state.progress.character(), fetched_at=iso(utcnow()))


@router.put("/character/gear", dependencies=[Depends(require_write)])
async def wear(body: WearBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        state.progress.wear(body.slot, body.item)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True}


@router.put("/character/oath", dependencies=[Depends(require_write)])
async def swear(body: OathBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        state.progress.swear(body.year, body.kind, body.size)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True}


# Letters are private, so even reading them needs the full session.
@router.get("/character/letters", dependencies=[Depends(require_write)])
async def letters(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return make_envelope("letters", state.progress.letters(), fetched_at=iso(utcnow()))


@router.post("/character/letters", dependencies=[Depends(require_write)])
async def write_letter(body: LetterBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        state.progress.write_letter(body.text, body.kind, body.target)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True}


@router.post("/character/letters/{ident}/open", dependencies=[Depends(require_write)])
async def open_letter(ident: int, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        state.progress.open_letter(ident)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such letter") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True}


@router.delete("/character/letters/{ident}", dependencies=[Depends(require_write)])
async def burn_letter(ident: int, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        state.progress.letter_box.burn(ident)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No such letter") from exc
    return {"ok": True}


@router.get("/weekly")
async def week(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return make_envelope("weekly", state.progress.week(), fetched_at=iso(utcnow()))


@router.put("/weekly/{week}/decision", dependencies=[Depends(require_write)])
async def decide(week: str, body: DecisionBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        state.progress.decide(week, body.kind, body.target, body.text)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True}


@router.delete("/weekly/{week}/decision", dependencies=[Depends(require_write)])
async def undecide(week: str, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        state.progress.undecide(week)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True}


@router.post("/weekly/{week}/answer", dependencies=[Depends(require_write)])
async def answer(week: str, body: AnswerBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        state.progress.answer(week, body.kept)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="No decision that week") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True}
