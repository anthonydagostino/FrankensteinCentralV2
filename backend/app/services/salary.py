"""Salary progression: every raise and offer as a row, what it adds up to, and how it compares with the one before.

Rows live in SQLite (salary_entries). Each is a start month with base pay, a one-time bonus, equity for the year,
and a stipend, all yearly dollars; total is their sum. SEED is offered once per start date (remembered in the
settings table), so an entry Anthony edited or deleted stays that way. Mock mode gets round demo numbers instead.
"""

from __future__ import annotations

import json
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Any

from ..db import Database
from ..settings import Settings
from ..util import iso, today_local, utcnow

MONEY = ("base", "bonus", "equity", "stipend")
COLUMNS = ("starts", *MONEY, "age", "note")
SEEDED_KEY = "salary_seeded_keys"
MAX_NOTE = 200

# yearly dollars; the stipend is the housing stipend on top of the current base
SEED: list[dict[str, Any]] = [
    {"starts": "2024-07-01", "base": "76380", "age": 22},
    {"starts": "2025-01-01", "base": "77680", "age": 23},
    {"starts": "2025-03-01", "base": "84018", "age": 23},
    {"starts": "2026-01-01", "base": "84863", "age": 24},
    {"starts": "2026-02-01", "base": "90939", "age": 24},
    {
        "starts": "2027-01-01",
        "base": "175000",
        "bonus": "10000",
        "equity": "70000",
        "stipend": "18000",
        "age": 25,
        "note": "New role: base, sign-on bonus, RSUs, housing stipend",
    },
]
# 2.20.0 seeded the stipend on the wrong row and the new role a month late; rows still exactly like that are corrected once
OLD_SEED_FIX = "salary_seed_fix_2027"
DEMO: list[dict[str, Any]] = [
    {"starts": "2024-07-01", "base": "70000", "age": 22},
    {"starts": "2025-07-01", "base": "80000", "age": 23},
    {"starts": "2026-02-01", "base": "90000", "stipend": "12000", "age": 24, "note": "Housing stipend on top"},
    {"starts": "2027-02-01", "base": "150000", "bonus": "10000", "equity": "50000", "age": 25, "note": "New role"},
]


def _money(value: Any, name: str) -> str:
    if value is None or value == "":
        return "0"
    try:
        amount = Decimal(str(value).replace(",", "").replace("$", "").strip())
    except InvalidOperation as exc:
        raise ValueError(f"{name} must be a number") from exc
    if not amount.is_finite():
        raise ValueError(f"{name} must be a number")
    if amount < 0 or amount > Decimal("100000000"):
        raise ValueError(f"{name} must be between 0 and 100,000,000")
    return str(amount.quantize(Decimal("1")))


def clean_entry(body: dict[str, Any]) -> dict[str, Any]:
    raw = str(body.get("starts") or "").strip()
    if len(raw) == 7:  # a month picker gives YYYY-MM
        raw += "-01"
    try:
        starts = date.fromisoformat(raw)
    except ValueError as exc:
        raise ValueError("starts must be a date (YYYY-MM-DD)") from exc
    out: dict[str, Any] = {"starts": starts.isoformat()}
    for name in MONEY:
        out[name] = _money(body.get(name), name)
    if all(out[name] == "0" for name in MONEY):
        raise ValueError("at least one amount is needed")
    age = body.get("age")
    if age in (None, ""):
        out["age"] = None
    else:
        try:
            out["age"] = int(age)
        except (TypeError, ValueError) as exc:
            raise ValueError("age must be a whole number") from exc
        if not 0 <= out["age"] <= 120:
            raise ValueError("age must be between 0 and 120")
    note = " ".join(str(body.get("note") or "").split())
    if len(note) > MAX_NOTE:
        raise ValueError(f"note must be {MAX_NOTE} characters or fewer")
    out["note"] = note
    return out


def total(entry: dict[str, Any]) -> Decimal:
    return sum((Decimal(entry[name]) for name in MONEY), Decimal(0))


def pct_change(new: Decimal, old: Decimal) -> float | None:
    if old <= 0:
        return None
    return round(float((new - old) / old * 100), 1)


class Salary:
    def __init__(self, db: Database, settings: Settings) -> None:
        self.db = db
        if not settings.mock_mode:
            self.fix_old_seed()
        self.seed_once(DEMO if settings.mock_mode else SEED)

    def fix_old_seed(self) -> None:
        """Move the stipend from the Feb 2026 row to the new role and start that role in Jan 2027, once, and only while
        both rows still read exactly as 2.20.0 seeded them; a row Anthony already edited is left alone."""
        if self.db.get_setting(OLD_SEED_FIX):
            return
        done = set(self.db.get_json(SEEDED_KEY, list) or [])
        if "2027-02-01" in done:
            done.add("2027-01-01")  # the corrected row replaces the old one; never offer it a second time
            self.db.set_setting(SEEDED_KEY, json.dumps(sorted(done)))
            old = self.db.fetchone("SELECT id FROM salary_entries WHERE starts = '2026-02-01' AND base = '90939' AND stipend = '18000'")
            new = self.db.fetchone("SELECT id FROM salary_entries WHERE starts = '2027-02-01' AND base = '175000' AND stipend = '0'")
            if old is not None and new is not None:
                self.db.execute("UPDATE salary_entries SET stipend = '0', note = '' WHERE id = ?", (old["id"],))
                self.db.execute("UPDATE salary_entries SET stipend = '18000', starts = '2027-01-01', note = ? WHERE id = ?", (SEED[-1]["note"], new["id"]))
        self.db.set_setting(OLD_SEED_FIX, "1")

    def seed_once(self, rows: list[dict[str, Any]]) -> None:
        """Insert each seed row the first time its start date is seen; never again, even after a delete."""
        done = set(self.db.get_json(SEEDED_KEY, list) or [])
        for row in rows:
            if row["starts"] in done:
                continue
            self.add(row)
            done.add(row["starts"])
        self.db.set_setting(SEEDED_KEY, json.dumps(sorted(done)))

    def all(self) -> list[dict[str, Any]]:
        rows = self.db.fetchall("SELECT * FROM salary_entries ORDER BY starts, id")
        return [dict(r) for r in rows]

    def get(self, entry_id: int) -> dict[str, Any]:
        row = self.db.fetchone("SELECT * FROM salary_entries WHERE id = ?", (entry_id,))
        if row is None:
            raise KeyError(entry_id)
        return dict(row)

    def add(self, body: dict[str, Any]) -> dict[str, Any]:
        e = clean_entry(body)
        names, marks = ", ".join(COLUMNS), ", ".join("?" * len(COLUMNS))
        cur = self.db.execute(f"INSERT INTO salary_entries ({names}, created_at) VALUES ({marks}, ?)", (*(e[c] for c in COLUMNS), iso(utcnow())))  # noqa: S608 - our own names
        return self.get(int(cur.lastrowid or 0))

    def update(self, entry_id: int, body: dict[str, Any]) -> dict[str, Any]:
        """Change the fields given; None empties one (an age or a note can be taken out again)."""
        current = self.get(entry_id)
        e = clean_entry({**current, **body})
        assignments = ", ".join(f"{c} = ?" for c in COLUMNS)
        self.db.execute(f"UPDATE salary_entries SET {assignments} WHERE id = ?", (*(e[c] for c in COLUMNS), entry_id))  # noqa: S608 - our own names
        return self.get(entry_id)

    def delete(self, entry_id: int) -> None:
        self.get(entry_id)
        self.db.execute("DELETE FROM salary_entries WHERE id = ?", (entry_id,))

    def summary(self, today: date | None = None) -> dict[str, Any]:
        """Every entry with its total and the change from the one before, plus the current one and the next."""
        today = today or today_local()
        entries: list[dict[str, Any]] = []
        prev: Decimal | None = None
        for row in self.all():
            t = total(row)
            entries.append(
                {**row, "total": str(t), "change": str(t - prev) if prev is not None else None, "change_pct": pct_change(t, prev) if prev is not None else None}
            )
            prev = t
        current = next((e for e in reversed(entries) if e["starts"] <= today.isoformat()), None)
        upcoming = next((e for e in entries if e["starts"] > today.isoformat()), None)
        first = entries[0] if entries else None
        since_first = None
        if first and current and current is not first:
            years = max((date.fromisoformat(current["starts"]) - date.fromisoformat(first["starts"])).days / 365.25, 0.1)
            since_first = {"from": first["starts"], "change_pct": pct_change(Decimal(current["total"]), Decimal(first["total"])), "years": round(years, 1)}
        return {"entries": entries, "current": current, "next": upcoming, "since_first": since_first}
