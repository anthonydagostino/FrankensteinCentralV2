"""The connect, callback, status and disconnect endpoints of an OAuth integration, the same for every service."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse

from ..auth import require_read, require_write
from ..deps import get_state
from ..integrations.base import TokenRejected, describe_error
from ..integrations.oauth import OAuthIntegration
from ..state import AppState


def oauth_router(name: str, label: str) -> APIRouter:
    """A router under /api/{name} with the sign-in endpoints. The caller adds the data routes."""
    router = APIRouter(prefix=f"/api/{name}", tags=[name])
    env = name.upper()

    def integration_of(state: AppState) -> OAuthIntegration:
        integration = state.integrations.get(name)
        if not isinstance(integration, OAuthIntegration):
            raise HTTPException(status_code=404, detail=f"{label} is not registered")
        return integration

    def redirect_uri(request: Request, state: AppState) -> str:
        """{NAME}_REDIRECT_URI when set, else this dashboard's own callback as the browser reached it."""
        override: str = getattr(state.settings, f"{name}_redirect_uri").strip()
        if override:
            return override
        proto = request.headers.get("x-forwarded-proto") or request.url.scheme
        host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
        return f"{proto}://{host}/api/{name}/callback"

    @router.get("/auth/status", dependencies=[Depends(require_read)])
    async def auth_status(request: Request, state: AppState = Depends(get_state)) -> dict[str, Any]:
        integration = integration_of(state)
        return {**integration.auth.status(), "mocked": integration.is_mocked(), "redirect_uri": redirect_uri(request, state)}

    @router.get("/auth/start", dependencies=[Depends(require_write)])
    async def auth_start(request: Request, state: AppState = Depends(get_state)) -> RedirectResponse:
        """Send the browser to the consent page. A full session is required: the kiosk cannot start this."""
        integration = integration_of(state)
        if not integration.auth.configured():
            raise HTTPException(status_code=400, detail=f"Set {env}_CLIENT_ID and {env}_CLIENT_SECRET first")
        return RedirectResponse(integration.auth.begin(redirect_uri(request, state)), status_code=303)

    @router.get("/callback")
    async def auth_callback(request: Request, state: AppState = Depends(get_state)) -> RedirectResponse:
        """The service sends the browser back here. The pending state must match; the kiosk cookie is not enough but
        no cookie is needed either, since the state proves this dashboard started the sign-in minutes ago."""
        integration = integration_of(state)
        params = request.query_params
        if params.get("error"):
            return RedirectResponse(f"/settings?{name}=denied", status_code=303)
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
            raise HTTPException(status_code=502, detail=describe_error(exc, label)) from exc
        state.cache.configure(name, integration.interval_seconds, True, integration.setup_hint(), source="live")
        state.scheduler.trigger(name)
        return RedirectResponse(f"/settings?{name}=connected", status_code=303)

    @router.post("/auth/disconnect", dependencies=[Depends(require_write)])
    async def auth_disconnect(state: AppState = Depends(get_state)) -> dict[str, Any]:
        integration = integration_of(state)
        integration.auth.clear()
        state.cache.set_disabled(name, integration.setup_hint())
        return {"ok": True}

    return router
