"""Documents and renewals: the passport, the license, the lease, the insurance, the card's annual fee, each with the
day it comes due and how often it comes back.

Rows live in SQLite (`renewals`). `config/dashboard.yaml` seeds them once per key (a row Anthony deleted stays
deleted); after that the card is where they are kept. "Renewed" rolls a repeating one forward by its months (as many
times as it takes to land in the future) and finishes a one-off. A seeded date can be marked unsure: the card says so
and the attention strip stays quiet about it until the real date is set.
"""

from __future__ import annotations

import json
from calendar import monthrange
from datetime import date
from typing import Any

from ..db import Database
from ..util import iso, utcnow

MAX_NAME = 80
MAX_NOTE = 300
SOON_DAYS = 60
URGENT_DAYS = 30
CONFIG_KEYS = "renewals_config_keys"


def add_months(day: date, months: int) -> date:
    """The same day of the month `months` later, clamped to the month's last day (Jan 31 plus a month is Feb 28)."""
    index = day.year * 12 + day.month - 1 + months
    year, month = divmod(index, 12)
    return date(year, month + 1, min(day.day, monthrange(year, month + 1)[1]))


def clean(fields: dict[str, Any]) -> dict[str, Any]:
    """Only the fields given, checked and in the form they are stored. Raises ValueError with words for the form."""
    out: dict[str, Any] = {}
    if "name" in fields:
        name = " ".join(str(fields["name"] or "").split())
        if not name:
            raise ValueError("name is required")
        if len(name) > MAX_NAME:
            raise ValueError(f"name must be {MAX_NAME} characters or fewer")
        out["name"] = name
    if "due" in fields:
        try:
            due = date.fromisoformat(str(fields["due"] or "")[:10])
        except ValueError as exc:
            raise ValueError("due must be a date, YYYY-MM-DD") from exc
        if not 1900 <= due.year <= 2200:  # a typo such as 0027, and "Renewed" has to be able to add decades
            raise ValueError("due must be a year between 1900 and 2200")
        out["due"] = due.isoformat()
    if "every_months" in fields:
        try:
            every = int(fields["every_months"] or 0)
        except (TypeError, ValueError) as exc:
            raise ValueError("every_months must be a whole number") from exc
        if not 0 <= every <= 240:
            raise ValueError("every_months must be between 0 (once) and 240")
        out["every_months"] = every
    if "note" in fields:
        note = str(fields["note"] or "").strip()
        if len(note) > MAX_NOTE:
            raise ValueError(f"note must be {MAX_NOTE} characters or fewer")
        out["note"] = note
    if "url" in fields:
        url = str(fields["url"] or "").strip()
        if url and not url.startswith(("http://", "https://")):
            raise ValueError("url must start with http:// or https://")
        out["url"] = url[:500]
    if "unsure" in fields:
        out["unsure"] = 1 if fields["unsure"] else 0
    return out


def status_of(days_until: int, done: bool) -> str:
    if done:
        return "done"
    if days_until < 0:
        return "overdue"
    if days_until <= URGENT_DAYS:
        return "urgent"
    if days_until <= SOON_DAYS:
        return "soon"
    return "ok"


class Renewals:
    def __init__(self, db: Database) -> None:
        self.db = db

    def seed_config(self, entries: list[Any]) -> int:
        """Insert each config entry the first time its key is seen; never twice, never after a delete."""
        done = set(self.db.get_json(CONFIG_KEYS, list) or [])
        added = 0
        for e in entries:
            if e.key in done:
                continue
            self.add({"name": e.name, "due": e.due.isoformat(), "every_months": e.every_months, "note": e.note, "url": e.url, "unsure": e.unsure}, key=e.key)
            done.add(e.key)
            added += 1
        self.db.set_setting(CONFIG_KEYS, json.dumps(sorted(done)))
        return added

    # ---- rows
    def _row(self, r: Any, today: date) -> dict[str, Any]:
        due = date.fromisoformat(r["due"])
        days = (due - today).days
        done = bool(r["done"])
        return {
            "id": int(r["id"]),
            "key": r["key"],
            "name": r["name"],
            "due": r["due"],
            "every_months": int(r["every_months"]),
            "note": r["note"],
            "url": r["url"] or None,
            "unsure": bool(r["unsure"]),
            "done": done,
            "renewed_at": r["renewed_at"],
            "days_until": days,
            "status": status_of(days, done),
        }

    def get(self, item_id: int, today: date | None = None) -> dict[str, Any]:
        row = self.db.fetchone("SELECT * FROM renewals WHERE id = ?", (item_id,))
        if row is None:
            raise KeyError(item_id)
        return self._row(row, today or date.today())

    def all(self, today: date) -> list[dict[str, Any]]:
        rows = [self._row(r, today) for r in self.db.fetchall("SELECT * FROM renewals")]
        rows.sort(key=lambda r: (r["done"], r["due"], r["id"]))
        return rows

    def summary(self, today: date) -> dict[str, Any]:
        items = self.all(today)
        live = [i for i in items if not i["done"]]
        return {
            "items": items,
            "counts": {
                "overdue": sum(1 for i in live if i["status"] == "overdue"),
                "urgent": sum(1 for i in live if i["status"] == "urgent"),
                "soon": sum(1 for i in live if i["status"] == "soon"),
                "unsure": sum(1 for i in live if i["unsure"]),
            },
            "today": today.isoformat(),
        }

    def add(self, body: dict[str, Any], key: str | None = None, today: date | None = None) -> dict[str, Any]:
        fields = clean(
            {
                "name": body.get("name"),
                "due": body.get("due"),
                "every_months": body.get("every_months", 0),
                "note": body.get("note", ""),
                "url": body.get("url", ""),
                "unsure": body.get("unsure", False),
            }
        )
        cur = self.db.execute(
            "INSERT INTO renewals(key, name, due, every_months, note, url, unsure, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
            (key, fields["name"], fields["due"], fields["every_months"], fields["note"], fields["url"], fields["unsure"], iso(utcnow())),
        )
        return self.get(int(cur.lastrowid or 0), today)

    def update(self, item_id: int, body: dict[str, Any], today: date | None = None) -> dict[str, Any]:
        self.get(item_id)
        fields = clean({k: v for k, v in body.items() if v is not None})
        if "due" in fields and "unsure" not in fields:
            fields["unsure"] = 0  # a date set by hand is the real one
        if fields:
            sets = ", ".join(f"{k} = ?" for k in fields)
            self.db.execute(f"UPDATE renewals SET {sets} WHERE id = ?", (*fields.values(), item_id))  # noqa: S608 - column names come from clean()
        return self.get(item_id, today)

    def delete(self, item_id: int) -> None:
        self.get(item_id)
        self.db.execute("DELETE FROM renewals WHERE id = ?", (item_id,))

    def renew(self, item_id: int, today: date) -> dict[str, Any]:
        """Renewed: a repeating one rolls forward a period (and as many more as it takes to land in the future, when it was
        left for years); a one-off is finished."""
        item = self.get(item_id, today)
        if item["every_months"] > 0:
            # always counted from the stored day, so the 31st stays the 31st past a short month
            first, periods = date.fromisoformat(item["due"]), 1
            while (due := add_months(first, periods * item["every_months"])) <= today:
                periods += 1
            self.db.execute("UPDATE renewals SET due = ?, renewed_at = ? WHERE id = ?", (due.isoformat(), iso(utcnow()), item_id))
        else:
            self.db.execute("UPDATE renewals SET done = 1, renewed_at = ? WHERE id = ?", (iso(utcnow()), item_id))
        return self.get(item_id, today)

    def reopen(self, item_id: int, today: date) -> dict[str, Any]:
        """Take a one-off's done back."""
        self.get(item_id, today)
        self.db.execute("UPDATE renewals SET done = 0, renewed_at = NULL WHERE id = ?", (item_id,))
        return self.get(item_id, today)


def due_words(item: dict[str, Any]) -> str:
    """ "in 12 days, Jan 9", "today", "3 days ago"."""
    d = int(item["days_until"])
    when = date.fromisoformat(item["due"]).strftime("%b %-d")
    if d == 0:
        return "today"
    if d < 0:
        return f"{-d} day{'s' if d != -1 else ''} ago, {when}"
    return f"in {d} day{'s' if d != 1 else ''}, {when}"


def chips(summary: dict[str, Any] | None) -> list[dict[str, Any]]:
    """What the attention strip should say: overdue and within 30 days are warnings, within 60 days a note. A date
    marked unsure says nothing. At most three, soonest first. `occasion` is the due day and how pressing it is, so a
    "got it" to the note at 60 days does not hide the warning at 30, nor this year's the next."""
    out: list[dict[str, Any]] = []
    for item in (summary or {}).get("items") or []:
        late = -int(item["days_until"])
        if item["done"] or item["unsure"] or item["status"] == "ok":
            continue
        when = date.fromisoformat(item["due"]).strftime("%b %-d")
        if item["status"] == "overdue":
            out.append(
                {
                    "severity": "warning",
                    "title": f"{item['name']} was due {when}",
                    "detail": f"{late} day{'s' if late != 1 else ''} ago. Renew it, then press Renewed on the card.",
                    "days": item["days_until"],
                    "occasion": f"{item['due']}:{item['status']}",
                }
            )
        else:
            out.append(
                {
                    "severity": "warning" if item["status"] == "urgent" else "info",
                    "title": f"{item['name']}: renew by {when}",
                    "detail": f"{due_words(item).split(',')[0]}." + (f" {item['note']}" if item["note"] else ""),
                    "days": item["days_until"],
                    "occasion": f"{item['due']}:{item['status']}",
                }
            )
    out.sort(key=lambda c: c["days"])
    return out[:3]
