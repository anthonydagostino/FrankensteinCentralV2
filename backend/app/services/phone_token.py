"""A token the phone sends instead of a session: made once, shown once, and only its hash kept in the settings table."""

from __future__ import annotations

import hashlib
import hmac
import json
import secrets
from datetime import datetime
from typing import Any

from ..db import Database
from ..util import iso


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class PhoneToken:
    def __init__(self, db: Database, key: str) -> None:
        self.db = db
        self.key = key

    def record(self) -> dict[str, Any] | None:
        data = self.db.get_json(self.key, dict)
        return data if data and data.get("hash") else None

    def create(self, now: datetime) -> str:
        """Make or rotate it. The old one stops working."""
        token = secrets.token_urlsafe(32)
        self.db.set_setting(self.key, json.dumps({"hash": _digest(token), "since": iso(now)}))
        return token

    def revoke(self) -> None:
        self.db.set_setting(self.key, "")

    def valid(self, token: str | None) -> bool:
        rec = self.record()
        return bool(rec and token) and hmac.compare_digest(_digest(token or ""), str((rec or {})["hash"]))
