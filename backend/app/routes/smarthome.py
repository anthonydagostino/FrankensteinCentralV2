"""The Smart home page: devices from Home Assistant, the presses that drive them, and the camera picture.

`preview=1` answers from the sample apartment whatever is configured, so the page can be tried before the move."""

from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import aclosing
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel

from ..auth import require_read, require_write
from ..cache import make_envelope
from ..deps import get_state
from ..integrations.base import FIXTURES, TokenRejected, describe_error
from ..integrations.home_assistant import HomeAssistantIntegration
from ..services.live_video import webcam
from ..services.smarthome import setup_view
from ..state import AppState
from ..util import iso, utcnow

router = APIRouter(prefix="/api/smart-home", tags=["smart home"], dependencies=[Depends(require_read)])


def get_integration(state: AppState = Depends(get_state)) -> HomeAssistantIntegration:
    integration = state.integrations["smarthome"]
    assert isinstance(integration, HomeAssistantIntegration)  # noqa: S101 - narrows the type; build_state registers it
    return integration


@router.get("")
async def read(preview: bool = False, state: AppState = Depends(get_state), ha: HomeAssistantIntegration = Depends(get_integration)) -> dict[str, Any]:
    if preview or ha.is_mocked():
        return make_envelope("smarthome", ha.sample.view(), fetched_at=iso(utcnow()))
    return state.cache.envelope("smarthome")


@router.get("/energy")
async def energy(state: AppState = Depends(get_state)) -> dict[str, Any]:
    """What the apartment draws now, what it used today, and what is on while nobody is home."""
    return state.derived_envelope("energy", state.energy, source="smarthome")


@router.get("/setup")
async def setup(state: AppState = Depends(get_state), ha: HomeAssistantIntegration = Depends(get_integration)) -> dict[str, Any]:
    data = setup_view(ha.home, state.cache.data("smarthome"), ha.is_configured(), ha.is_mocked())
    return make_envelope("smarthome-setup", data, fetched_at=iso(utcnow()))


class ControlBody(BaseModel):
    entity_id: str = ""
    action: str
    value: float | str | None = None
    preview: bool = False


@router.post("/control", dependencies=[Depends(require_write)])
async def control(body: ControlBody, state: AppState = Depends(get_state), ha: HomeAssistantIntegration = Depends(get_integration)) -> dict[str, Any]:
    sample = body.preview or ha.is_mocked()
    home = ha.sample.view() if sample else state.cache.data("smarthome")
    if not home:
        raise HTTPException(status_code=409, detail="Home Assistant is not connected")
    try:
        await ha.control(home, body.entity_id, body.action, body.value, sample)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except (httpx.HTTPError, ConnectionError, TokenRejected) as exc:
        raise HTTPException(status_code=502, detail=describe_error(exc, "Home Assistant")) from exc
    if not sample:
        state.scheduler.trigger("smarthome")
    return {"ok": True}


@router.get("/camera/{entity_id}", dependencies=[Depends(require_write)])
async def camera(
    entity_id: str, preview: bool = False, state: AppState = Depends(get_state), ha: HomeAssistantIntegration = Depends(get_integration)
) -> Response:
    """One frame. Needs the full session: the always-on kiosk never shows the inside of the apartment."""
    sample = preview or ha.is_mocked()
    home = ha.sample.view() if sample else state.cache.data("smarthome") or {}
    if entity_id not in {c["id"] for c in home.get("cameras") or []}:
        raise HTTPException(status_code=404, detail="No such camera")
    if sample:
        return Response(content=(FIXTURES / "smarthome" / "room.svg").read_bytes(), media_type="image/svg+xml")
    try:
        content, kind = await ha.picture(entity_id)
    except (httpx.HTTPError, ConnectionError, TokenRejected) as exc:
        raise HTTPException(status_code=502, detail=describe_error(exc, "Home Assistant")) from exc
    return Response(content=content, media_type=kind)


@router.get("/camera/{entity_id}/live", dependencies=[Depends(require_write)])
async def live(entity_id: str, state: AppState = Depends(get_state)) -> StreamingResponse:
    """The webcam's video, for as long as the page reads it. Other cameras answer 404 and the page asks for single frames."""
    home = state.cache.data("smarthome") or {}
    if not any(c["id"] == entity_id and c.get("live") for c in home.get("cameras") or []):
        raise HTTPException(status_code=404, detail="No live video for this camera")
    frames = webcam(state.settings.camera_socket)
    try:
        first = await anext(frames)
    except (httpx.HTTPError, ConnectionError, StopAsyncIteration) as exc:
        raise HTTPException(status_code=502, detail="The webcam gave no picture") from exc

    async def body() -> AsyncGenerator[bytes]:
        async with aclosing(frames):
            yield first
            async for frame in frames:
                yield frame

    return StreamingResponse(body(), media_type="application/octet-stream")
