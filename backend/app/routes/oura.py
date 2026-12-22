"""Oura: the data envelope and the verdict for other apps; the sign-in endpoints come from oauth_router."""

from __future__ import annotations

from typing import Any

from fastapi import Depends, HTTPException, Request

from ..auth import auth_mode, kiosk_token_valid, require_read
from ..deps import get_state
from ..services.body import health_signals, training_verdict
from ..state import AppState
from .oauth import oauth_router

router = oauth_router("oura", "Oura")


def with_readings(state: AppState, env: dict[str, Any]) -> dict[str, Any]:
    """The cached Oura payload plus the two readings computed on it: today's lift verdict and the health signals."""
    data = env.get("data")
    if isinstance(data, dict):
        env["data"] = {**data, "verdict": training_verdict(data, state.cache.data("lockin")), "health": health_signals(data)}
    return env


@router.get("", dependencies=[Depends(require_read)])
async def oura(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return with_readings(state, state.cache.envelope("oura"))


@router.get("/verdict")
async def verdict(request: Request, state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Today's lift verdict for other apps on the LAN (Lock-In). A dashboard cookie works, and so does the kiosk
    token as a bearer header, so a server with no browser can ask: Authorization: Bearer <KIOSK_TOKEN>."""
    header = request.headers.get("authorization") or ""
    token_ok = header.lower().startswith("bearer ") and kiosk_token_valid(header[7:].strip())
    if auth_mode(request) is None and not token_ok:
        raise HTTPException(status_code=401, detail="Not authenticated")
    data = state.cache.data("oura")
    return {
        "ok": True,
        "fetched_at": state.cache.envelope("oura").get("fetched_at"),
        "verdict": training_verdict(data, state.cache.data("lockin")),
        "health": health_signals(data),
    }
