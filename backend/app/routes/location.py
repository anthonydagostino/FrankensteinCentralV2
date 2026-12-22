"""The phone's location events: zone names and arrive or leave, behind a token of their own (no session needed)."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict

from ..deps import get_state
from ..state import AppState

router = APIRouter(prefix="/api/location", tags=["location"])


class LocationBody(BaseModel):
    """Only a zone name and an event. extra="forbid" rejects coordinates or anything else the phone might add."""

    model_config = ConfigDict(extra="forbid")

    zone: str
    event: Literal["arrive", "leave"]
    at: datetime | None = None
    token: str | None = None


@router.post("")
async def record(body: LocationBody, authorization: str | None = Header(default=None), state: AppState = Depends(get_state)) -> dict[str, Any]:
    token = body.token
    if not token and authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    if not state.modes.location_token_valid(token):
        raise HTTPException(status_code=401, detail="Location token missing, revoked or wrong")
    if body.at is not None and body.at.tzinfo is None:
        raise HTTPException(status_code=400, detail="at must carry a timezone")
    try:
        result = state.modes.record_location(body.zone, body.event, body.at)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return result
