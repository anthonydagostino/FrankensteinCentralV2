"""Envelope routes for the simple modules: weather, calendar, plex, vault, containers, lockin, transit, probes, attention."""

from __future__ import annotations

from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel

from ..auth import require_read, require_write
from ..cache import make_envelope
from ..deps import get_state
from ..integrations.base import make_client
from ..integrations.docker_proxy import restart_container
from ..state import AppState

router = APIRouter(prefix="/api", tags=["modules"], dependencies=[Depends(require_read)])

# path -> module, for the views that are the cached envelope and nothing more
CACHED = {"/plex": "plex", "/vault": "vault", "/containers": "docker", "/transit": "transit", "/subway": "subway", "/probes": "probes"}


def _serve_cached(path: str, module: str) -> None:
    @router.get(path, name=module)
    async def read(state: AppState = Depends(get_state)) -> dict[str, Any]:
        return state.cache.envelope(module)


for _path, _module in CACHED.items():
    _serve_cached(_path, _module)


@router.get("/weather")
async def weather(location: str | None = None, state: AppState = Depends(get_state)) -> dict[str, Any]:
    env = state.cache.envelope("weather")
    data = env.get("data") or {}
    locs = data.get("locations") or {}
    chosen = location or state.db.get_setting("weather_location") or data.get("default")
    picked = locs.get(chosen) if chosen else None
    if picked is None and locs:
        picked = locs.get(data.get("default")) or next(iter(locs.values()))
    env["data"] = {**(picked or {}), "available": list(locs.keys()), "units": data.get("units")} if picked else None
    return env


@router.get("/calendar")
async def calendar(days: int = Query(7, ge=1, le=31), state: AppState = Depends(get_state)) -> dict[str, Any]:
    env = state.cache.envelope("calendar")
    data = env.get("data")
    if data:
        env["data"] = {**data, "days": (data.get("days") or [])[:days]}
    return env


@router.get("/plex/image")
async def plex_image(path: str, w: int = Query(300, ge=16, le=2000), h: int = Query(450, ge=16, le=2000), state: AppState = Depends(get_state)) -> Response:
    if not path.startswith("/library/") or ".." in path:
        raise HTTPException(status_code=400, detail="path must start with /library/")
    integration = state.integrations.get("plex")
    base = integration.base_url() if integration else None
    if integration is None or integration.is_mocked() or not integration.is_configured() or not base:
        svg = _placeholder_svg(path, w, h)
        return Response(content=svg, media_type="image/svg+xml", headers={"Cache-Control": "public, max-age=86400"})
    url = f"{base}/photo/:/transcode"
    params: dict[str, str | int] = {"width": w, "height": h, "minSize": 1, "upscale": 1, "url": path}
    try:
        async with make_client(headers=integration.headers()) as client:
            resp = await client.get(url, params=params)
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="Plex image unavailable") from exc
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail="Plex image unavailable")
    return Response(content=resp.content, media_type=resp.headers.get("content-type", "image/jpeg"), headers={"Cache-Control": "public, max-age=86400"})


def _placeholder_svg(path: str, w: int, h: int) -> str:
    """Deterministic gradient poster for mock mode, so the layout looks right without a Plex server."""
    seed = sum(ord(c) for c in path)
    hue = seed % 360
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">'
        f'<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl({hue},45%,28%)"/><stop offset="1" stop-color="hsl({(hue + 50) % 360},40%,12%)"/></linearGradient></defs>'
        f'<rect width="{w}" height="{h}" fill="url(#g)"/>'
        f'<circle cx="{w * 0.5}" cy="{h * 0.42}" r="{min(w, h) * 0.16}" fill="rgba(255,255,255,0.12)"/>'
        f"</svg>"
    )


@router.post("/containers/{cid}/restart", dependencies=[Depends(require_write)])
async def restart(cid: str, state: AppState = Depends(get_state)) -> dict[str, Any]:
    if not state.settings.docker_allow_restart:
        raise HTTPException(status_code=403, detail="Container restarts are disabled (DOCKER_ALLOW_RESTART=false)")
    if not cid.isalnum() or len(cid) > 64:
        raise HTTPException(status_code=400, detail="Invalid container id")
    integration = state.integrations.get("docker")
    if integration is not None and integration.is_mocked():
        return {"ok": True, "mocked": True}
    try:
        status = await restart_container(state.settings, cid)
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"The docker socket proxy did not answer ({exc.__class__.__name__})") from exc
    if status >= 400:
        raise HTTPException(status_code=502, detail=f"Docker returned HTTP {status}. Check POST=1 and ALLOW_RESTARTS=1 on the socket proxy.")
    state.scheduler.trigger("docker")
    return {"ok": True}


@router.get("/lockin")
async def lockin(state: AppState = Depends(get_state)) -> dict[str, Any]:
    env = state.cache.envelope("lockin")
    if isinstance(env.get("data"), dict):
        env["data"] = {k: v for k, v in env["data"].items() if not k.startswith("_")}  # the raw export stays server side
    return env


@router.get("/attention")
async def attention(location: str | None = None, state: AppState = Depends(get_state)) -> dict[str, Any]:
    return make_envelope("attention", state.attention_view(location))


class DismissBody(BaseModel):
    id: str
    location: str | None = None


@router.post("/attention/dismiss", dependencies=[Depends(require_write)])
async def attention_dismiss(body: DismissBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    """ "Got it": hide one chip until it says something new. A critical item (something broken) stays."""
    try:
        state.dismiss_attention(body.id, body.location)
    except KeyError:
        raise HTTPException(404, "that item is not on the strip") from None
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from None
    return {"ok": True, "dismissed": state.attention_view(body.location)["dismissed"]}


@router.post("/attention/restore", dependencies=[Depends(require_write)])
async def attention_restore(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return {"ok": True, "restored": state.restore_attention(), "dismissed": 0}
