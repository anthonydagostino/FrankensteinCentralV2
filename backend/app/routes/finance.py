"""Finance, cards, and recurring charge routes, all derived from the Firefly cache."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from ..auth import require_read, require_write
from ..deps import get_state
from ..services.cash import is_card_purchase, resolve_cash_accounts
from ..services.finance import card_account_ids, firefly_links, recent_transactions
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
async def finance_transactions(
    limit: int = Query(15, ge=1, le=100), q: str = Query("", max_length=80), cards_only: bool = False, state: AppState = Depends(get_state)
) -> dict[str, Any]:
    """The newest transactions; `q` narrows them to descriptions containing the text, `cards_only` to card purchases.
    Each row says which account it is marked as paid from (`paid_from`), when it is."""

    def build() -> dict[str, Any]:
        data = state.firefly_data() or {}
        rows = data.get("transactions") or []
        needle = q.strip().lower()
        if needle:
            rows = [t for t in rows if needle in (t.get("description") or "").lower()]
        if cards_only:
            cards = card_account_ids(data.get("accounts") or [])
            rows = [t for t in rows if is_card_purchase(t, cards)]
        marks = state.spend_sources()
        names = {a["id"]: a["name"] for a in data.get("accounts") or []}
        out = recent_transactions(rows, firefly_links(state.settings.firefly_vanity_url), limit)
        for r in out:
            mark = marks.get(int(r["journal_id"]))
            r["paid_from"] = {"account_id": mark["account_id"], "account": names.get(mark["account_id"], mark["account_id"])} if mark else None
        return {"transactions": out, "query": q, "cards_only": cards_only}

    return state.derived_envelope("finance", build)


class PaidFromBody(BaseModel):
    journal_id: int
    account_id: str | None = None  # the savings account id, or null to clear the mark


@router.post("/finance/paid-from", dependencies=[Depends(require_write)])
async def finance_paid_from(body: PaidFromBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Mark a purchase as paid from savings (or clear it). Only the savings account the cash position knows is accepted."""
    if body.account_id is not None:
        data = state.firefly_data() or {}
        _, savings = resolve_cash_accounts(state.config.finance, data.get("accounts") or [])
        if savings is None or body.account_id != savings["id"]:
            raise HTTPException(400, "account_id must be the savings account")
    try:
        mark = state.set_spend_source(body.journal_id, body.account_id)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return {"ok": True, "mark": mark}


@router.get("/finance/recurrences")
async def finance_recurrences(state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Firefly's own recurring transactions (paychecks, transfers it creates on a schedule), with their active switch."""
    return state.derived_envelope("finance", lambda: {"recurrences": state.recurrences()})


class RecurrenceBody(BaseModel):
    active: bool


@router.post("/finance/recurrences/{recurrence_id}", dependencies=[Depends(require_write)])
async def finance_recurrence_active(recurrence_id: str, body: RecurrenceBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Switch one of Firefly's recurring transactions on or off. Off means Firefly stops creating it; rows it already
    created stay in the ledger and are deleted in Firefly if they should not have happened."""
    if not recurrence_id.isdigit():
        raise HTTPException(400, "recurrence id must be a number")
    if not any(r["id"] == recurrence_id for r in state.recurrences()):
        raise HTTPException(404, "no such recurring transaction")
    try:
        await state.set_recurrence_active(recurrence_id, body.active)
    except Exception as exc:
        raise HTTPException(502, f"Firefly refused the change: {exc.__class__.__name__}") from exc
    return {"ok": True, "id": recurrence_id, "active": body.active}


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
