"""Login, logout, and session introspection."""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from .. import auth as authlib
from ..deps import get_state
from ..state import AppState

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginBody(BaseModel):
    password: str


@router.post("/login")
async def login(body: LoginBody, request: Request, response: Response, state: AppState = Depends(get_state)) -> dict[str, Any]:
    ip = request.client.host if request.client else "unknown"
    authlib.check_rate_limit(ip)
    if not await asyncio.to_thread(authlib.verify_password, body.password, state.settings):
        raise HTTPException(status_code=401, detail="Wrong password")
    authlib.set_session_cookie(request, response, state.settings)
    return {"ok": True, "mode": "session"}


@router.post("/renew", dependencies=[Depends(authlib.require_write)])
async def renew(request: Request, response: Response, state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Start the session's days again. The phone app asks once a day, so it signs in once rather than every month."""
    authlib.set_session_cookie(request, response, state.settings)
    return {"ok": True}


@router.post("/logout")
async def logout(response: Response) -> dict[str, Any]:
    authlib.clear_cookies(response)
    return {"ok": True}


@router.get("/me")
async def me(request: Request) -> dict[str, Any]:
    mode = authlib.auth_mode(request)
    # password_configured is not secret and lets the login page warn when no hash is set yet
    return {"authenticated": mode is not None, "mode": mode, "read_only": mode == "kiosk", "password_configured": authlib.password_configured()}
