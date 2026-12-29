"""Finance, cards, and recurring charge routes, all derived from the Firefly cache."""

from __future__ import annotations

import re
from datetime import date
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, ValidationError

from ..auth import require_read, require_write
from ..config_loader import PaycheckConfig
from ..deps import get_state
from ..services.cash import card_ids, is_card_purchase, resolve_cash_accounts
from ..services.finance import firefly_links, recent_transactions
from ..services.paycheck import build_paycheck
from ..state import AppState
from ..util import money, money_str, shown_years, today_local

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
            cards = card_ids(data.get("accounts") or [], state.config.finance)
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


@router.get("/finance/paycheck")
async def finance_paycheck(state: AppState = Depends(get_state)) -> dict[str, Any]:
    """The budget per paycheck: this cycle, the check, every plan line with its spend, and where the rest goes."""

    def build() -> dict[str, Any]:
        data = state.firefly_data() or {}
        cards = card_ids(data.get("accounts") or [], state.config.finance)
        plan = state.paycheck_plan()
        out = build_paycheck(plan, state.config.finance, data, today_local(), cards, state.pot_moves())
        out["plan"] = plan.model_dump(mode="json")
        out["saved"] = state.paycheck_plan_saved()
        return out

    return state.derived_envelope("finance", build)


@router.get("/finance/year")
async def finance_year(year: int | None = None, state: AppState = Depends(get_state)) -> dict[str, Any]:
    """The year so far: take-home landed, what was kept and where, where the rest went, and the plan carried to
    December 31. `year` may be last year during the first two weeks of January."""
    years = shown_years(today_local())
    if year is not None and year not in years:
        raise HTTPException(400, f"year must be one of {', '.join(str(y) for y in years)}")
    return state.derived_envelope("finance", lambda: state.finance_year(year or years[0]))


@router.put("/finance/paycheck", dependencies=[Depends(require_write)])
async def finance_save_paycheck(body: dict[str, Any], state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Save the plan edited on the page (cadence, anchor pay date, lines, savings and quarterly transfers).
    It is validated like the config block and kept in the dashboard's database over the yaml defaults."""
    try:
        plan = PaycheckConfig.model_validate(body)
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(x) for x in first["loc"]) or "plan"
        raise HTTPException(400, f"{where}: {first['msg']}") from exc
    if len(plan.lines) > 60 or len(plan.savings) > 12 or len(plan.quarterly) > 12:
        raise HTTPException(400, "that is more lines than the card can show; keep it under 60")
    for line in plan.lines:
        if not line.name.strip() or len(line.name) > 60:
            raise HTTPException(400, "every line needs a name (up to 60 characters)")
    for t in [*plan.savings, *plan.quarterly]:
        if not t.name.strip() or len(t.name) > 60:
            raise HTTPException(400, "every transfer needs a name (up to 60 characters)")
    state.save_paycheck_plan(plan)
    return {"ok": True, "plan": plan.model_dump(mode="json"), "saved": True}


@router.delete("/finance/paycheck", dependencies=[Depends(require_write)])
async def finance_reset_paycheck(state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Forget the saved plan; the card goes back to the config defaults."""
    state.reset_paycheck_plan()
    return {"ok": True, "plan": state.config.paycheck.model_dump(mode="json"), "saved": False}


class PotMoveBody(BaseModel):
    name: str
    month: str  # YYYY-MM
    moved: bool
    amount: Decimal | None = Field(default=None, ge=0, le=Decimal("1000000"))  # what went in; the line's monthly amount when omitted


@router.post("/finance/paycheck/pot", dependencies=[Depends(require_write)])
async def finance_pot_move(body: PotMoveBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Record what went into a set-aside's pot for a month (or take it back out). The amount is Anthony's, the line's
    monthly amount when he gives none; it is stored as given, so a later edit to the line does not rewrite history."""
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", body.month):
        raise HTTPException(400, "month must be YYYY-MM")
    line = next((x for x in state.paycheck_plan().lines if x.name == body.name and x.group == "sinking"), None)
    if line is None:
        raise HTTPException(404, "no set-aside line with that name")
    amount = body.amount if body.amount is not None else line.monthly
    moves = state.set_pot_move(body.name, body.month, money_str(amount) if body.moved else None)
    return {"ok": True, "name": body.name, "month": body.month, "moved": body.moved, "months": moves.get(body.name, {})}


@router.get("/finance/goals")
async def finance_goals(state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Savings goals (Firefly piggy banks): target, saved, what went in this month; plus the accounts a new one can use."""

    def build() -> dict[str, Any]:
        goals = state.goals()
        return {
            "goals": goals,
            "total_saved": money_str(sum((money(g["saved"]) for g in goals), Decimal("0"))),
            "accounts": state.goal_accounts(),
        }

    return state.derived_envelope("finance", build)


class GoalBody(BaseModel):
    name: str
    target: str
    account_id: str
    target_date: str | None = None
    notes: str = ""


@router.post("/finance/goals", dependencies=[Depends(require_write)])
async def finance_add_goal(body: GoalBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Create a savings goal: a piggy bank in Firefly on the chosen account (kept locally in mock mode)."""
    name = body.name.strip()
    if not name or len(name) > 80:
        raise HTTPException(400, "give the goal a name (up to 80 characters)")
    try:
        target = money(body.target)
    except Exception as exc:
        raise HTTPException(400, "the target must be an amount") from exc
    if target <= 0 or target > Decimal("10000000"):
        raise HTTPException(400, "the target must be more than zero")
    if body.target_date:
        try:
            date.fromisoformat(body.target_date)
        except ValueError as exc:
            raise HTTPException(400, "the target date must be YYYY-MM-DD") from exc
    try:
        goal = await state.add_goal(name, money_str(target), body.account_id, body.target_date or None, body.notes.strip()[:500])
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(502, f"Firefly refused the goal: {exc.__class__.__name__}") from exc
    return {"ok": True, "goal": goal}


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


@router.get("/finance/subscriptions")
async def finance_subscriptions(state: AppState = Depends(get_state)) -> dict[str, Any]:
    """The subscription audit: yearly cost, price creep and the keep or cancel decision for each recurring charge."""
    return state.derived_envelope("subscriptions", state.subscriptions)


class DecisionBody(BaseModel):
    key: str
    decision: str | None = None  # keep, cancel, or None to clear
    by: str | None = None
    note: str | None = None


@router.post("/finance/subscriptions/decide", dependencies=[Depends(require_write)])
async def finance_subscriptions_decide(body: DecisionBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    if not body.key or len(body.key) > 120:
        raise HTTPException(status_code=400, detail="key is required")
    try:
        decisions = state.set_subscription_decision(body.key, body.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "decision": decisions.get(body.key)}


@router.get("/finance/restock")
async def finance_restock(state: AppState = Depends(get_state)) -> dict[str, Any]:
    """What runs out and when: purchases that come around on a rhythm, with the next due date for each."""
    return state.derived_envelope("restock", state.restock)


class BoughtBody(BaseModel):
    key: str
    bought: bool = True


@router.post("/finance/restock/bought", dependencies=[Depends(require_write)])
async def finance_restock_bought(body: BoughtBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    """Tick a thing as bought today; it counts as a purchase until Firefly shows the real one. bought=false takes it back."""
    if not body.key or len(body.key) > 120:
        raise HTTPException(status_code=400, detail="key is required")
    return {"ok": True, "bought": state.set_restock_bought(body.key, body.bought)}


@router.post("/finance/restock/ignore", dependencies=[Depends(require_write)])
async def finance_restock_ignore(body: IgnoreBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    if not body.key or len(body.key) > 120:
        raise HTTPException(status_code=400, detail="key is required")
    return {"ok": True, "ignored": sorted(state.set_restock_ignored(body.key, body.ignore))}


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
