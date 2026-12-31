"""Music at set times: the schedule, the player, and play now. `preview=1` drives the sample player."""

from __future__ import annotations

from collections.abc import Awaitable
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..auth import require_read, require_write
from ..cache import make_envelope
from ..deps import get_state
from ..integrations.base import describe_error
from ..integrations.home_assistant import HomeAssistantIntegration
from ..services.music import HA_ERRORS, NoSpeaker
from ..state import AppState
from ..util import iso, utcnow
from .smarthome import get_integration

router = APIRouter(prefix="/api/music", tags=["music"], dependencies=[Depends(require_read)])


class AlarmBody(BaseModel):
    label: str
    link: str
    at: str
    days: list[int]
    volume: int
    speaker: str | None = None
    minutes: int | None = None
    shuffle: bool = True
    fade: bool = False
    enabled: bool = True


class PressBody(BaseModel):
    action: str
    value: float | str | None = None
    preview: bool = False


async def answered[T](work: Awaitable[T]) -> T:
    try:
        return await work
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="That one is gone") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except NoSpeaker as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except HA_ERRORS as exc:
        raise HTTPException(status_code=502, detail=describe_error(exc, "Home Assistant")) from exc


@router.get("")
async def read(preview: bool = False, state: AppState = Depends(get_state), ha: HomeAssistantIntegration = Depends(get_integration)) -> dict[str, Any]:
    if preview or ha.is_mocked():
        return make_envelope("music", state.music.view(ha.sample.view()["player"]), fetched_at=iso(utcnow()))
    return state.derived_envelope("music", lambda: state.music.view((state.cache.data("smarthome") or {}).get("player")), source="smarthome")


@router.get("/playlists", dependencies=[Depends(require_write)])
async def playlists(preview: bool = False, state: AppState = Depends(get_state), ha: HomeAssistantIntegration = Depends(get_integration)) -> dict[str, Any]:
    return make_envelope("music-playlists", await answered(state.music.playlists(preview or ha.is_mocked())), fetched_at=iso(utcnow()))


@router.post("/control", dependencies=[Depends(require_write)])
async def control(body: PressBody, state: AppState = Depends(get_state), ha: HomeAssistantIntegration = Depends(get_integration)) -> dict[str, Any]:
    await answered(state.music.press(body.action, body.value, body.preview or ha.is_mocked()))
    state.scheduler.trigger("smarthome")
    return {"ok": True}


@router.post("/alarms", dependencies=[Depends(require_write)])
async def add(body: AlarmBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    await answered(_save(state, body, None))
    return {"ok": True}


@router.put("/alarms/{ident}", dependencies=[Depends(require_write)])
async def change(ident: int, body: AlarmBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    await answered(_save(state, body, ident))
    return {"ok": True}


async def _save(state: AppState, body: AlarmBody, ident: int | None) -> None:
    state.music.save(body.model_dump(), ident)


@router.delete("/alarms/{ident}", dependencies=[Depends(require_write)])
async def remove(ident: int, state: AppState = Depends(get_state)) -> dict[str, Any]:
    async def work() -> None:
        state.music.delete(ident)

    await answered(work())
    return {"ok": True}


@router.post("/alarms/{ident}/play", dependencies=[Depends(require_write)])
async def play(
    ident: int, preview: bool = False, state: AppState = Depends(get_state), ha: HomeAssistantIntegration = Depends(get_integration)
) -> dict[str, Any]:
    await answered(state.music.start(ident, preview or ha.is_mocked()))
    state.scheduler.trigger("smarthome")
    return {"ok": True}
