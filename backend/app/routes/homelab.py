"""The hardware map: config/homelab.yaml as drawn on the Systems page. Static, so the kiosk can read it too."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from ..auth import require_read
from ..cache import make_envelope
from ..config_loader import get_homelab_config
from ..util import iso, utcnow

router = APIRouter(prefix="/api/homelab", tags=["homelab"], dependencies=[Depends(require_read)])


@router.get("")
async def read() -> dict[str, Any]:
    cfg = get_homelab_config()
    data = cfg.model_dump(by_alias=True)
    data["edit"] = "config/homelab.yaml"
    return make_envelope("homelab", data, fetched_at=iso(utcnow()))
