"""Finance, cards, and recurring charge routes, all derived from the Firefly cache."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from ..auth import require_read, require_write
from ..deps import get_state
from ..services.finance import firefly_links, recent_transactions
from ..state import AppState

router = APIRouter(prefix="/api", tags=["finance"], dependencies=[Depends(require_read)])


@router.get("/finance/summary")
async def finance_summary(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return state.derived_envelope("finance", state.finance_summary)


@router.get("/finance/networth")
async def finance_networth(days: int = Query(90, ge=14, le=366), state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Net worth per day: today's balances walked back through the transactions, plus the daily snapshots the box keeps."""
    return state.derived_envelope("networth", lambda: state.net_worth_history(days))


@router.get("/cashback")
async def cashback(state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Discover 5% calendar: this quarter's categories and cap progress, the next quarter, and activation state."""
    return state.derived_envelope("cashback", state.cashback)


class ActivateBody(BaseModel):
    quarter: str
    activated: bool = True


@router.post("/cashback/activate", dependencies=[Depends(require_write)])
async def cashback_activate(body: ActivateBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Record that the quarter's categories were activated at Discover (or undo it)."""
    try:
        activated = state.set_cashback_activated(body.quarter, body.activated)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return {"ok": True, "activated": activated}


@router.get("/finance/transactions")
async def finance_transactions(limit: int = Query(15, ge=1, le=100), state: AppState = Depends(get_state)) -> dict[str, Any]:
    def build() -> dict[str, Any]:
        data = state.firefly_data() or {}
        return {"transactions": recent_transactions(data.get("transactions") or [], firefly_links(state.settings.firefly_vanity_url), limit)}

    return state.derived_envelope("finance", build)


@router.get("/finance/recurring")
async def finance_recurring(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return state.derived_envelope("recurring", state.recurring)


class IgnoreBody(BaseModel):
    key: str
    ignore: bool = True


@router.post("/finance/recurring/ignore", dependencies=[Depends(require_write)])
async def finance_recurring_ignore(body: IgnoreBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    if not body.key or len(body.key) > 120:
        raise HTTPException(status_code=400, detail="key is required")
    keys = state.set_recurring_ignored(body.key, body.ignore)
    return {"ok": True, "ignored": sorted(keys)}


@router.post("/finance/sync", dependencies=[Depends(require_write)])
async def finance_sync(state: AppState = Depends(get_state)) -> dict[str, Any]:
    s = state.settings
    if not (s.firefly_importer_url and s.firefly_importer_secret):
        raise HTTPException(status_code=400, detail="Set FIREFLY_IMPORTER_URL and FIREFLY_IMPORTER_SECRET to enable Sync now")
    integration = state.integrations.get("firefly")
    if integration is not None and integration.is_mocked():
        state.scheduler.trigger("firefly")
        return {"ok": True, "mocked": True}
    record = await state.run_sync(reason="manual")
    if record["error"]:
        raise HTTPException(status_code=502, detail=f"Importer unreachable: {record['error']}")
    return {"ok": record["ok"], "importer_status": record["status_code"], "mode": record["mode"], "refresh_in_seconds": 90}


@router.get("/finance/sync")
async def finance_sync_status(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return state.sync_status()


@router.get("/finance/interest")
async def finance_interest_status(state: AppState = Depends(get_state)) -> dict[str, Any]:
    """The last monthly interest attempt: month, APY and where it came from, amount, and whether it posted."""
    return state.interest_status()


@router.get("/cards")
async def cards(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return state.derived_envelope("cards", state.cards)
