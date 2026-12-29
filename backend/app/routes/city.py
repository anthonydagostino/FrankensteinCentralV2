"""The city map: what is lit, the street map itself, lighting a block by hand, and the phone's positions.

Where someone has walked is theirs alone, so everything here needs the full session; a kiosk session sees none of it.
The phone has no session, it sends the tracker token.
"""

from __future__ import annotations

import base64
import binascii
import json
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from ..auth import require_write
from ..cache import make_envelope
from ..deps import get_state
from ..state import AppState
from ..util import iso, utcnow

router = APIRouter(prefix="/api/city", tags=["city"])
MAX_BODY = 2_000_000  # a day of positions in one Overland batch is well under this


class BlockBody(BaseModel):
    block: int
    lit: bool


async def envelope(state: AppState) -> dict[str, Any]:
    return make_envelope("city", await run_in_threadpool(state.city.summary), fetched_at=iso(utcnow()))


def packed(body: bytes) -> Response:
    headers = {"Content-Encoding": "gzip", "Cache-Control": "private, max-age=31536000, immutable"}
    return Response(body, media_type="application/json", headers=headers)


@router.get("", dependencies=[Depends(require_write)])
async def read(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return await envelope(state)


@router.get("/map", dependencies=[Depends(require_write)])
async def street_map(state: AppState = Depends(get_state)) -> Response:
    """The streets, as built. The page asks with the map's version in the URL, so the browser can keep it."""
    return packed((await run_in_threadpool(state.city.map)).packed)


@router.get("/places", dependencies=[Depends(require_write)])
async def places(state: AppState = Depends(get_state)) -> Response:
    """The restaurants, shops and sights to draw on it."""
    return packed((await run_in_threadpool(state.city.map)).places)


@router.post("/block", dependencies=[Depends(require_write)])
async def set_block(body: BlockBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    try:
        await run_in_threadpool(state.city.set_lit, body.block, body.lit)
    except ValueError as exc:
        raise HTTPException(404, str(exc)) from exc
    return await envelope(state)


@router.post("/token", dependencies=[Depends(require_write)])
async def create_token(state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Make or rotate the tracker's token. It is in this response only; the server keeps its hash."""
    return {"token": state.city.token.create(utcnow()), "path": "/api/city/track"}


@router.delete("/token", dependencies=[Depends(require_write)])
async def revoke_token(state: AppState = Depends(get_state)) -> dict[str, Any]:
    state.city.token.revoke()
    return {"ok": True}


def sent_token(authorization: str | None) -> str | None:
    """Overland sends the token as Bearer; OwnTracks sends it as the password of a user name."""
    kind, _, value = (authorization or "").partition(" ")
    if kind.lower() == "bearer":
        return value.strip()
    if kind.lower() == "basic":
        try:
            return base64.b64decode(value, validate=True).decode().partition(":")[2]
        except (binascii.Error, UnicodeDecodeError):
            return None
    return None


@router.post("/track")
async def track(request: Request, authorization: str | None = Header(default=None), state: AppState = Depends(get_state)) -> Any:
    """Positions from the phone. They are matched to blocks and dropped; nothing here is stored or logged but the blocks."""
    if not state.city.token.valid(sent_token(authorization)):
        raise HTTPException(status_code=401, detail="Tracker token missing, revoked or wrong")
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > MAX_BODY:
            raise HTTPException(status_code=413, detail="Too much at once")
    try:
        body = json.loads(raw) if raw.strip() else None  # OwnTracks posts an empty body when a friend is deleted
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Not JSON") from exc
    await run_in_threadpool(state.city.track, body)
    # OwnTracks wants a list back (of messages for it, none here); Overland deletes its batch when it reads this result
    return {"result": "ok"} if isinstance(body, dict) and "locations" in body else []
