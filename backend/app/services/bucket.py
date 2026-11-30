"""The bucket list: things Anthony wants to do, checked off from the dashboard or the monitor.

Rows live in SQLite (bucket_items). Titles in SEED are offered once each: a title the database has never been
given is inserted and remembered in the settings table, so a new seed entry lands on the next start while a
seeded item Anthony deleted stays deleted.
"""

from __future__ import annotations

import json
from typing import Any

from ..db import Database
from ..util import iso, utcnow

MAX_TITLE = 120

SEED = [
    "Snowboard",
    "Survive Palantir for all of 2027",
    "Make a new friend",
    "Minimum two trips with Ayla",
    "Trip with my friend(s)",
    "Move into my NYC apartment",
    "Have New Year's Eve plans (2026 into 2027)",
    "Group costume with friends for Halloween",
    "Watch the Knicks at a bar",
    "Go to a Broadway show with Ayla",
    "Go to a Yankees game",
    "Go to Bryant Park",
    "Little Italy's San Gennaro feast in September",
    "Cellos pizza: the vodka pizza",
    "Lori Jayne for steak and frites",
    "Empanada Mama",
    "Los Tacos No. 1 for tacos",
    "Bark Barbecue",
    "NYC Japan Village",
]

SEEDED_KEY = "bucket_seeded"


def _row(r: Any) -> dict[str, Any]:
    return {
        "id": int(r["id"]),
        "title": r["title"],
        "done": bool(r["done"]),
        "done_at": r["done_at"],
        "created_at": r["created_at"],
        "position": int(r["position"]),
    }


def clean_title(title: str) -> str:
    text = " ".join(title.split())
    if not text:
        raise ValueError("title is required")
    if len(text) > MAX_TITLE:
        raise ValueError(f"title must be {MAX_TITLE} characters or fewer")
    return text


class BucketList:
    def __init__(self, db: Database) -> None:
        self.db = db
        self.seed_if_empty()

    def seed_if_empty(self) -> None:
        """Insert every SEED title this database has not been offered yet, and remember that it was."""
        try:
            offered = set(json.loads(self.db.get_setting(SEEDED_KEY) or "[]"))
        except ValueError:
            offered = set()
        fresh = [t for t in SEED if t not in offered]
        if not fresh:
            return
        row = self.db.fetchone("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM bucket_items")
        start = int(row["p"]) if row else 0
        now = iso(utcnow())
        self.db.executemany(
            "INSERT INTO bucket_items(title, done, created_at, position) VALUES(?, 0, ?, ?)", [(t, now, start + i) for i, t in enumerate(fresh)]
        )
        self.db.set_setting(SEEDED_KEY, json.dumps(sorted(offered | set(SEED))))

    def items(self) -> list[dict[str, Any]]:
        """Open items first in list order, then done items with the most recently finished first."""
        rows = self.db.fetchall("SELECT * FROM bucket_items ORDER BY done ASC, CASE WHEN done THEN done_at END DESC, position ASC, id ASC")
        return [_row(r) for r in rows]

    def summary(self) -> dict[str, Any]:
        items = self.items()
        return {"items": items, "total": len(items), "done": sum(1 for i in items if i["done"])}

    def add(self, title: str) -> dict[str, Any]:
        text = clean_title(title)
        row = self.db.fetchone("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM bucket_items")
        position = int(row["p"]) if row else 0
        cur = self.db.execute("INSERT INTO bucket_items(title, done, created_at, position) VALUES(?, 0, ?, ?)", (text, iso(utcnow()), position))
        return self.get(int(cur.lastrowid or 0))

    def get(self, item_id: int) -> dict[str, Any]:
        row = self.db.fetchone("SELECT * FROM bucket_items WHERE id = ?", (item_id,))
        if row is None:
            raise KeyError(item_id)
        return _row(row)

    def set_done(self, item_id: int, done: bool) -> dict[str, Any]:
        self.get(item_id)
        self.db.execute("UPDATE bucket_items SET done = ?, done_at = ? WHERE id = ?", (1 if done else 0, iso(utcnow()) if done else None, item_id))
        return self.get(item_id)

    def rename(self, item_id: int, title: str) -> dict[str, Any]:
        self.get(item_id)
        self.db.execute("UPDATE bucket_items SET title = ? WHERE id = ?", (clean_title(title), item_id))
        return self.get(item_id)

    def delete(self, item_id: int) -> None:
        self.get(item_id)
        self.db.execute("DELETE FROM bucket_items WHERE id = ?", (item_id,))
