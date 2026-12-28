"""Liveness, public config, integration status, and UI settings routes."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from ..auth import require_read, require_write
from ..deps import get_state
from ..state import AppState
from ..util import iso, utcnow
from ..version import VERSION

router = APIRouter(prefix="/api", tags=["core"])


@router.get("/health")
async def health(request: Request) -> dict[str, Any]:
    state: AppState | None = getattr(request.app.state, "fc", None)
    return {"status": "ok", "version": VERSION, "time": iso(utcnow()), "modules": len(state.cache.modules()) if state else 0}


@router.get("/config/public", dependencies=[Depends(require_read)])
async def public_config(state: AppState = Depends(get_state)) -> dict[str, Any]:
    return state.public_config()


class ScreenBody(BaseModel):
    state: Literal["off", "on"]


SCREEN_FILE = "kiosk-screen"


@router.post("/kiosk/screen", dependencies=[Depends(require_read)])
async def kiosk_screen(body: ScreenBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    """The monitor's moon button. The browser cannot touch the display, so the request is written to
    data/kiosk-screen; on the box, deploy/kiosk's path unit watches that file and runs the DPMS command.
    Read access is enough: the kiosk session is read-only and this only darkens or wakes the monitor."""
    path = Path(state.settings.data_dir) / SCREEN_FILE
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(f"{body.state} {iso(utcnow())}\n", encoding="utf-8")
    tmp.replace(path)
    return {"ok": True, "state": body.state}


@router.get("/status", dependencies=[Depends(require_read)])
async def status(state: AppState = Depends(get_state)) -> dict[str, Any]:
    rows: list[dict[str, Any]] = []
    for row in state.cache.all_status():
        integration = state.integrations.get(row["module"])
        rows.append({**row, "mocked": integration.is_mocked() if integration else None, "setup_hint": integration.setup_hint() if integration else []})
    return {"integrations": rows, "mock_mode": state.settings.mock_mode}


ALLOWED_KEYS = {"privacy_blur", "weather_location", "kiosk_privacy_blur", "backdrop"}


def shown_settings(state: AppState) -> dict[str, str]:
    """The rows this route may set, and only those: the settings table also holds OAuth tokens and other server side state."""
    return {k: v for k, v in state.db.all_settings().items() if k in ALLOWED_KEYS or k.startswith("card_account:")}


@router.get("/settings", dependencies=[Depends(require_read)])
async def get_settings_view(state: AppState = Depends(get_state)) -> dict[str, Any]:
    accounts = (state.firefly_data() or {}).get("accounts") or []
    return {
        "values": shown_settings(state),
        "card_accounts": state.card_accounts(),
        "accounts": [{"id": a["id"], "name": a["name"], "type": a["type"], "role": a.get("role")} for a in accounts],
        "catalog_last_verified": state.catalog.last_verified.isoformat(),
    }


class SettingsBody(BaseModel):
    values: dict[str, str | None]


@router.post("/settings", dependencies=[Depends(require_write)])
async def set_settings(body: SettingsBody, state: AppState = Depends(get_state)) -> dict[str, Any]:
    for key, value in body.values.items():
        ok = key in ALLOWED_KEYS or key.startswith("card_account:")
        if not ok:
            continue
        if key.startswith("card_account:") and key.split(":", 1)[1] not in {c.id for c in state.config.cards}:
            continue
        if value is None or value == "":
            state.db.execute("DELETE FROM settings WHERE key = ?", (key,))
        else:
            state.db.set_setting(key, str(value))
    state.invalidate_benefits()
    return {"ok": True, "values": shown_settings(state)}
