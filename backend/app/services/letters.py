"""Letters to a later self. The text of a sealed letter never leaves the server, not even to say how long it is."""

from __future__ import annotations

import json
from datetime import date
from typing import Any

from ..db import Database
from ..util import iso, utcnow

MAX_TEXT = 5000
MAX_LETTERS = 200
FAR_YEARS = 50
KINDS = ("date", "level", "form")


class Letters:
    def __init__(self, db: Database) -> None:
        self.db = db

    @staticmethod
    def _ready(row: dict[str, Any], today: date, level: int, form: int) -> bool:
        target = row["target"]
        if row["kind"] == "date":
            return bool(today.isoformat() >= target)
        return (level if row["kind"] == "level" else form) >= int(target)

    def _rows(self) -> list[dict[str, Any]]:
        return [dict(r) for r in self.db.fetchall("SELECT * FROM letters ORDER BY id DESC")]

    def all(self, today: date, level: int, form: int) -> list[dict[str, Any]]:
        out = []
        for r in self._rows():
            opened = r["opened_day"] is not None
            state = "open" if opened else "ready" if self._ready(r, today, level, form) else "sealed"
            out.append(
                {
                    "id": r["id"],
                    "kind": r["kind"],
                    "target": r["target"],
                    "written": r["written_day"],
                    "state": state,
                    "opened": r["opened_day"],
                    "text": r["text"] if opened else None,
                    "then": json.loads(r["then_json"]) if opened else None,
                }
            )
        return out

    def write(self, text: str, kind: str, target: str, today: date, level: int, form: int, top: tuple[int, int], then: dict[str, Any]) -> None:
        """Seal a letter. `top` is the last level and the last form there are; `then` is who wrote it, for the day it opens."""
        text = text.strip()
        if not text:
            raise ValueError("write something first")
        if len(text) > MAX_TEXT:
            raise ValueError(f"keep it under {MAX_TEXT:,} characters")
        if kind not in KINDS:
            raise ValueError("no such kind of seal")
        if kind == "date":
            try:
                day = date.fromisoformat(target)
            except ValueError:
                raise ValueError("pick a date") from None
            if day <= today or day.year > today.year + FAR_YEARS:
                raise ValueError(f"pick a day after today, within {FAR_YEARS} years")
            target = day.isoformat()
        else:
            now, last = (level, top[0]) if kind == "level" else (form, top[1])
            if not target.isascii() or not target.isdigit() or not now < int(target) <= last:
                raise ValueError(f"pick a {kind} from {now + 1} to {last}")
            target = str(int(target))
        if len(self._rows()) >= MAX_LETTERS:
            raise ValueError("the box is full")
        self.db.execute(
            "INSERT INTO letters(text, kind, target, written_day, then_json, created_at) VALUES(?,?,?,?,?,?)",
            (text, kind, target, today.isoformat(), json.dumps(then), iso(utcnow())),
        )

    def open(self, ident: int, today: date, level: int, form: int) -> None:
        row = next((r for r in self._rows() if r["id"] == ident), None)
        if row is None:
            raise KeyError(ident)
        if row["opened_day"] is not None:
            return
        if not self._ready(row, today, level, form):
            raise ValueError("it is still sealed")
        self.db.execute("UPDATE letters SET opened_day = ? WHERE id = ?", (today.isoformat(), ident))

    def burn(self, ident: int) -> None:
        if all(r["id"] != ident for r in self._rows()):
            raise KeyError(ident)
        self.db.execute("DELETE FROM letters WHERE id = ?", (ident,))
