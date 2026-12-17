"""Withings: the data envelope plus the OAuth2 connect, callback, status and disconnect endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse

from ..auth import require_read, require_write
from ..deps import get_state
from ..integrations.base import TokenRejected, describe_error
from ..integrations.withings import WithingsIntegration
from ..services.scale import scale_insights
from ..state import AppState
from ..util import today_local

router = APIRouter(prefix="/api/withings", tags=["withings"])


def _integration(state: AppState) -> WithingsIntegration:
    integration = state.integrations.get("withings")
    if not isinstance(integration, WithingsIntegration):
        raise HTTPException(status_code=404, detail="Withings is not registered")
    return integration


def redirect_uri(request: Request, state: AppState) -> str:
    """WITHINGS_REDIRECT_URI when set, else this dashboard's own /api/withings/callback as the browser reached it."""
    override = state.settings.withings_redirect_uri.strip()
    if override:
        return override
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{proto}://{host}/api/withings/callback"


def with_insights(state: AppState, env: dict[str, Any]) -> dict[str, Any]:
    """The cached scale payload plus the readings computed on it: pace against the Lock-In plan, the projection,
    what moved (fat or lean), consistency and the signals."""
    data = env.get("data")
    if isinstance(data, dict):
        env["data"] = {**data, "insights": scale_insights(data, state.cache.data("lockin"), state.fitness_settings(), today_local())}
    return env


@router.get("", dependencies=[Depends(require_read)])
async def withings(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return with_insights(state, state.cache.envelope("withings"))


@router.get("/auth/status", dependencies=[Depends(require_read)])
async def auth_status(request: Request, state: AppState = Depends(get_state)) -> dict[str, Any]:
    integration = _integration(state)
    return {**integration.auth.status(), "mocked": integration.is_mocked(), "redirect_uri": redirect_uri(request, state)}


@router.get("/auth/start", dependencies=[Depends(require_write)])
async def auth_start(request: Request, state: AppState = Depends(get_state)) -> RedirectResponse:
    """Send the browser to Withings' consent page. A full session is required: the kiosk cannot start this."""
    integration = _integration(state)
    if not (state.settings.withings_client_id and state.settings.withings_client_secret):
        raise HTTPException(status_code=400, detail="Set WITHINGS_CLIENT_ID and WITHINGS_CLIENT_SECRET first")
    return RedirectResponse(integration.auth.begin(redirect_uri(request, state)), status_code=303)


@router.get("/callback")
async def auth_callback(request: Request, state: AppState = Depends(get_state)) -> RedirectResponse:
    """Withings sends the browser back here. The pending state must match; no cookie is needed, since the state
    proves this dashboard started the sign-in minutes ago."""
    integration = _integration(state)
    params = request.query_params
    if params.get("error"):
        return RedirectResponse("/settings?withings=denied", status_code=303)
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
        raise HTTPException(status_code=502, detail=describe_error(exc, "Withings")) from exc
    state.cache.configure("withings", integration.interval_seconds, True, integration.setup_hint(), source="live")
    state.scheduler.trigger("withings")
    return RedirectResponse("/settings?withings=connected", status_code=303)


@router.post("/auth/disconnect", dependencies=[Depends(require_write)])
async def auth_disconnect(state: AppState = Depends(get_state)) -> dict[str, Any]:
    integration = _integration(state)
    integration.auth.clear()
    state.cache.set_disabled("withings", integration.setup_hint())
    return {"ok": True}
