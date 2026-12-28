"""Benefits routes: engine output, the discovery list, overrides, and manual usage."""

from __future__ import annotations

import logging
from decimal import InvalidOperation
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from ..auth import require_read, require_write
from ..deps import get_state
from ..integrations.firefly import add_tags_to_group
from ..services.benefits.classify import suggest_pattern
from ..services.benefits.periods import cap_for, key_start, period_for
from ..state import AppState
from ..util import iso, money, today_local, utcnow

log = logging.getLogger("frankenstein.routes.benefits")
router = APIRouter(prefix="/api/benefits", tags=["benefits"], dependencies=[Depends(require_read)])

# 2026, 2026-M10, 2026-Q4, 2026-H2 (annual keys are the bare year)
PERIOD_KEY = r"^\d{4}(-(M(0[1-9]|1[0-2])|Q[1-4]|H[12]))?$"


@router.get("")
async def benefits(year: int | None = Query(None, ge=2020, le=2100), compact: bool = False, state: AppState = Depends(get_state)) -> dict[str, Any]:
    return state.derived_envelope("benefits", lambda: state.benefits_public(year, compact))


@router.get("/unclassified")
async def unclassified(days: int = Query(120, ge=1, le=400), state: AppState = Depends(get_state)) -> dict[str, Any]:
    def build() -> dict[str, Any]:
        result = state.benefits()
        rows = state.engine.unclassified(result, today_local(), days) if result else []
        for r in rows:
            r["suggested_pattern"] = suggest_pattern(r["description"])
        overrides = [dict(o) for o in state.db.fetchall("SELECT * FROM benefit_overrides ORDER BY created_at DESC")]
        return {"items": rows, "overrides": overrides, "benefits": [{"id": b.id, "name": b.name, "card": b.card} for b in state.engine.benefits]}

    return state.derived_envelope("benefits", build)


class OverrideBody(BaseModel):
    journal_id: int
    classification: Literal["statement_credit", "merchant_refund", "payment", "ignore", "purchase", "credit_clawback"]
    benefit_id: str | None = None
    period_key: str | None = Field(None, pattern=PERIOD_KEY)
    note: str | None = Field(None, max_length=500)


@router.post("/overrides", dependencies=[Depends(require_write)])
async def save_override(body: OverrideBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    if body.classification in ("statement_credit", "purchase", "credit_clawback") and not body.benefit_id:
        raise HTTPException(status_code=400, detail="benefit_id is required for this classification")
    if body.benefit_id and body.benefit_id not in {b.id for b in state.engine.benefits}:
        raise HTTPException(status_code=400, detail="Unknown benefit id")
    state.db.execute(
        "INSERT INTO benefit_overrides(firefly_journal_id, classification, benefit_id, period_key, note, created_at) VALUES(?,?,?,?,?,?) "
        "ON CONFLICT(firefly_journal_id) DO UPDATE SET classification=excluded.classification, benefit_id=excluded.benefit_id, period_key=excluded.period_key, note=excluded.note, created_at=excluded.created_at",
        (body.journal_id, body.classification, body.benefit_id, body.period_key, body.note, iso(utcnow())),
    )
    state.invalidate_benefits()
    row = state.db.fetchone("SELECT * FROM benefit_overrides WHERE firefly_journal_id = ?", (body.journal_id,))
    await _maybe_writeback(state, body)
    return {"ok": True, "override": dict(row) if row else None}


@router.delete("/overrides/{override_id}", dependencies=[Depends(require_write)])
async def delete_override(override_id: int, state: AppState = Depends(get_state)) -> dict[str, Any]:
    state.db.execute("DELETE FROM benefit_overrides WHERE id = ?", (override_id,))
    state.invalidate_benefits()
    return {"ok": True}


class ManualBody(BaseModel):
    benefit_id: str
    period_key: str = Field(pattern=PERIOD_KEY)
    amount: str | None = None  # None or "" means "used, full cap"
    used: bool = True
    note: str | None = Field(None, max_length=500)


@router.post("/manual", dependencies=[Depends(require_write)])
async def manual_usage(body: ManualBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    benefit = next((b for b in state.engine.benefits if b.id == body.benefit_id), None)
    if benefit is None:
        raise HTTPException(status_code=400, detail="Unknown benefit id")
    if not body.used:
        state.db.execute("DELETE FROM benefit_manual_usage WHERE benefit_id = ? AND period_key = ?", (body.benefit_id, body.period_key))
        state.invalidate_benefits()
        return {"ok": True, "removed": True}
    if benefit.period == "multi_year":
        raise HTTPException(status_code=400, detail="This benefit is tracked by its credit, not by period")
    period = period_for(benefit.period, key_start(body.period_key))
    if period.key != body.period_key:  # a key of another kind would be stored and never counted
        raise HTTPException(status_code=400, detail=f"{body.period_key} is not one of this benefit's periods (they look like {period.key})")
    if body.amount in (None, ""):
        amount = cap_for(benefit, period)
    else:
        try:
            amount = money(body.amount)
        except InvalidOperation as exc:
            raise HTTPException(status_code=400, detail="amount must be a number") from exc
        if amount < 0:
            raise HTTPException(status_code=400, detail="amount must be positive")
    state.db.execute(
        "INSERT INTO benefit_manual_usage(benefit_id, period_key, amount, note, created_at) VALUES(?,?,?,?,?) "
        "ON CONFLICT(benefit_id, period_key) DO UPDATE SET amount=excluded.amount, note=excluded.note, created_at=excluded.created_at",
        (body.benefit_id, body.period_key, f"{amount:.2f}", body.note, iso(utcnow())),
    )
    state.invalidate_benefits()
    return {"ok": True, "amount": f"{amount:.2f}"}


async def _maybe_writeback(state: AppState, body: OverrideBody) -> None:
    if not state.settings.firefly_writeback_tags or body.classification != "statement_credit":
        return
    integration = state.integrations.get("firefly")
    if integration is None or integration.is_mocked() or not integration.is_configured():
        return
    data = state.firefly_data() or {}
    row = next((t for t in data.get("transactions") or [] if int(t.get("journal_id") or 0) == body.journal_id), None)
    if not row:
        return
    tags = ["amex-credit", f"benefit:{body.benefit_id}" + (f":{body.period_key}" if body.period_key else "")]
    try:
        await add_tags_to_group(state.settings, row["group_id"], body.journal_id, tags)
    except Exception as exc:
        log.warning("tag write back failed: %s", exc.__class__.__name__)
