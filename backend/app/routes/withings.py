"""Withings: the data envelope; the sign-in endpoints come from oauth_router."""

from __future__ import annotations

from typing import Any

from fastapi import Depends

from ..auth import require_read
from ..deps import get_state
from ..services.scale import scale_insights
from ..state import AppState
from ..util import today_local
from .oauth import oauth_router

router = oauth_router("withings", "Withings")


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
