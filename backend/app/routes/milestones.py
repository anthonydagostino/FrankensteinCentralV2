"""Milestones: round numbers crossed and coming, and the streaks. Reading needs any session; "seen" the full one."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ..auth import require_read, require_write
from ..cache import make_envelope
from ..deps import get_state
from ..state import AppState
from ..util import iso, utcnow

router = APIRouter(prefix="/api/milestones", tags=["milestones"], dependencies=[Depends(require_read)])


class SeenBody(BaseModel):
    id: str = Field(min_length=1, max_length=80)


@router.get("")
async def list_milestones(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return make_envelope("milestones", state.milestones(), fetched_at=iso(utcnow()))


@router.post("/seen", dependencies=[Depends(require_write)])
async def seen(body: SeenBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    """The celebration has been seen: the milestone stays listed, without the glow."""
    state.mark_milestone_seen(body.id)
    return {"ok": True}
