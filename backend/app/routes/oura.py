"""Oura: the data envelope plus the OAuth2 connect, callback, status and disconnect endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse

from ..auth import kiosk_token_valid, require_read, require_write
from ..deps import get_state
from ..integrations.base import TokenRejected, describe_error
from ..integrations.oura import OuraIntegration
from ..services.body import health_signals, training_verdict
from ..state import AppState

router = APIRouter(prefix="/api/oura", tags=["oura"])


def _integration(state: AppState) -> OuraIntegration:
    integration = state.integrations.get("oura")
    if not isinstance(integration, OuraIntegration):
        raise HTTPException(status_code=404, detail="Oura is not registered")
    return integration


def redirect_uri(request: Request, state: AppState) -> str:
    """OURA_REDIRECT_URI when set, else this dashboard's own /api/oura/callback as the browser reached it."""
    override = state.settings.oura_redirect_uri.strip()
    if override:
        return override
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{proto}://{host}/api/oura/callback"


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
    from ..auth import auth_mode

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


@router.get("/auth/status", dependencies=[Depends(require_read)])
async def auth_status(request: Request, state: AppState = Depends(get_state)) -> dict[str, Any]:
    integration = _integration(state)
    return {**integration.auth.status(), "mocked": integration.is_mocked(), "redirect_uri": redirect_uri(request, state)}


@router.get("/auth/start", dependencies=[Depends(require_write)])
async def auth_start(request: Request, state: AppState = Depends(get_state)) -> RedirectResponse:
    """Send the browser to Oura's consent page. A full session is required: the kiosk cannot start this."""
    integration = _integration(state)
    if not (state.settings.oura_client_id and state.settings.oura_client_secret):
        raise HTTPException(status_code=400, detail="Set OURA_CLIENT_ID and OURA_CLIENT_SECRET first")
    return RedirectResponse(integration.auth.begin(redirect_uri(request, state)), status_code=303)


@router.get("/callback")
async def auth_callback(request: Request, state: AppState = Depends(get_state)) -> RedirectResponse:
    """Oura sends the browser back here. The pending state must match; the kiosk cookie is not enough but no
    cookie is needed either, since the state proves this dashboard started the sign-in minutes ago."""
    integration = _integration(state)
    params = request.query_params
    if params.get("error"):
        return RedirectResponse("/settings?oura=denied", status_code=303)
    code, oauth_state = params.get("code"), params.get("state")
    if not code or not oauth_state:
        raise HTTPException(status_code=400, detail="Missing code or state")
    try:
        await integration.auth.exchange(code, oauth_state)
    except PermissionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except TokenRejected as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=describe_error(exc, "Oura")) from exc
    state.cache.configure("oura", integration.interval_seconds, True, integration.setup_hint(), source="live")
    state.scheduler.trigger("oura")
    return RedirectResponse("/settings?oura=connected", status_code=303)


@router.post("/auth/disconnect", dependencies=[Depends(require_write)])
async def auth_disconnect(state: AppState = Depends(get_state)) -> dict[str, Any]:
    integration = _integration(state)
    integration.auth.clear()
    state.cache.set_disabled("oura", integration.setup_hint())
    return {"ok": True}
