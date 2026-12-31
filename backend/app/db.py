"""Tiny SQLite layer. One connection, one lock, plain SQL."""

from __future__ import annotations

import contextlib
import json
import sqlite3
import threading
from collections.abc import Iterable
from pathlib import Path
from typing import Any

SCHEMA = """
CREATE TABLE IF NOT EXISTS cache (
  key TEXT PRIMARY KEY,
  payload TEXT,
  fetched_at TEXT,
  status TEXT,
  error TEXT
);
CREATE TABLE IF NOT EXISTS benefit_overrides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  firefly_journal_id INTEGER UNIQUE NOT NULL,
  classification TEXT NOT NULL,
  benefit_id TEXT,
  period_key TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS benefit_manual_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  benefit_id TEXT NOT NULL,
  period_key TEXT NOT NULL,
  amount TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(benefit_id, period_key)
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS spend_sources (
  journal_id INTEGER PRIMARY KEY,
  account_id TEXT NOT NULL,
  description TEXT,
  amount TEXT,
  date TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS balance_snapshots (
  date TEXT NOT NULL,
  account_id TEXT NOT NULL,
  name TEXT,
  type TEXT,
  balance TEXT NOT NULL,
  include INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (date, account_id)
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'todo',
  due_date TEXT,
  due_time TEXT,
  category TEXT,
  repeat TEXT,
  repeat_day INTEGER,
  next_id INTEGER,
  created_at TEXT NOT NULL,
  done_at TEXT,
  client_id TEXT
);
CREATE TABLE IF NOT EXISTS bucket_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  done_at TEXT,
  created_at TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS renewals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT,
  name TEXT NOT NULL,
  due TEXT NOT NULL,
  every_months INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  unsure INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0,
  renewed_at TEXT,
  created_at TEXT NOT NULL,
  edited INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  place TEXT NOT NULL,
  region TEXT,
  country TEXT NOT NULL,
  country_code TEXT,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  started TEXT,
  ended TEXT,
  companions TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS salary_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  starts TEXT NOT NULL,
  base TEXT NOT NULL DEFAULT '0',
  bonus TEXT NOT NULL DEFAULT '0',
  equity TEXT NOT NULL DEFAULT '0',
  stipend TEXT NOT NULL DEFAULT '0',
  age INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS planned_trips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  place TEXT NOT NULL,
  region TEXT,
  country TEXT,
  country_code TEXT,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  starts TEXT NOT NULL,
  ends TEXT NOT NULL,
  kind TEXT NOT NULL,
  depart TEXT NOT NULL DEFAULT '',
  back TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trip_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id INTEGER NOT NULL,
  item TEXT NOT NULL,
  packed INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS mode_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mode TEXT NOT NULL,
  reason TEXT NOT NULL,
  source TEXT NOT NULL,
  started_at TEXT NOT NULL,
  expires_at TEXT,
  trigger TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS xp_log (
  key TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  kind TEXT NOT NULL,
  stat TEXT NOT NULL,
  day TEXT NOT NULL,
  xp INTEGER NOT NULL,
  label TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS health_days (
  day TEXT PRIMARY KEY,
  sleep_min INTEGER,
  sleep_score INTEGER,
  readiness INTEGER,
  steps INTEGER
);
CREATE TABLE IF NOT EXISTS week_decisions (
  week TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  target TEXT,
  text TEXT NOT NULL DEFAULT '',
  kept INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS music_alarms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL,
  link TEXT NOT NULL,
  at TEXT NOT NULL,
  days TEXT NOT NULL,
  volume INTEGER NOT NULL,
  speaker TEXT,
  minutes INTEGER,
  shuffle INTEGER NOT NULL,
  fade INTEGER NOT NULL,
  enabled INTEGER NOT NULL,
  last_day TEXT,
  last_at TEXT,
  last_result TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS oaths (
  year INTEGER NOT NULL,
  kind TEXT NOT NULL,
  size TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (year, kind)
);
CREATE TABLE IF NOT EXISTS letters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  kind TEXT NOT NULL,
  target TEXT NOT NULL,
  written_day TEXT NOT NULL,
  then_json TEXT NOT NULL,
  opened_day TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS location_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  zone TEXT NOT NULL,
  event TEXT NOT NULL,
  at TEXT NOT NULL,
  received_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS energy_readings (
  day TEXT NOT NULL,
  entity TEXT NOT NULL,
  first REAL NOT NULL,
  latest REAL NOT NULL,
  PRIMARY KEY (day, entity)
);
CREATE TABLE IF NOT EXISTS city_blocks (
  key TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  how TEXT NOT NULL DEFAULT 'walk'
);
"""


class Database:
    def __init__(self, path: Path | str):
        self.path = Path(path)
        if str(self.path) != ":memory:":
            self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            with contextlib.suppress(sqlite3.DatabaseError):
                self._conn.execute("PRAGMA journal_mode=WAL")
                # WAL keeps NORMAL crash safe (a power loss can lose the last commits, never corrupt), and it drops
                # the per-statement fsync that otherwise runs on the event loop for every cache write
                self._conn.execute("PRAGMA synchronous=NORMAL")
            self._conn.executescript(SCHEMA)
            self._conn.commit()
            self._migrate()

    def _migrate(self) -> None:
        cols = {r["name"] for r in self._conn.execute("PRAGMA table_info(cache)").fetchall()}
        if "source" not in cols:
            self._conn.execute("ALTER TABLE cache ADD COLUMN source TEXT")
        if "client_id" not in {r["name"] for r in self._conn.execute("PRAGMA table_info(tasks)").fetchall()}:
            self._conn.execute("ALTER TABLE tasks ADD COLUMN client_id TEXT")
        if "edited" not in {r["name"] for r in self._conn.execute("PRAGMA table_info(renewals)").fetchall()}:
            self._conn.execute("ALTER TABLE renewals ADD COLUMN edited INTEGER NOT NULL DEFAULT 0")
        self._conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS tasks_client_id ON tasks(client_id)")
        self._conn.commit()

    # ---- generic helpers
    def execute(self, sql: str, params: Iterable[Any] = ()) -> sqlite3.Cursor:
        with self._lock:
            cur = self._conn.execute(sql, tuple(params))
            self._conn.commit()
            return cur

    def executemany(self, sql: str, rows: Iterable[Iterable[Any]]) -> None:
        """Run one statement for many parameter rows in a single transaction."""
        with self._lock:
            self._conn.executemany(sql, [tuple(r) for r in rows])
            self._conn.commit()

    def fetchall(self, sql: str, params: Iterable[Any] = ()) -> list[sqlite3.Row]:
        with self._lock:
            return self._conn.execute(sql, tuple(params)).fetchall()

    def fetchone(self, sql: str, params: Iterable[Any] = ()) -> sqlite3.Row | None:
        with self._lock:
            row: sqlite3.Row | None = self._conn.execute(sql, tuple(params)).fetchone()
            return row

    # ---- settings
    def get_setting(self, key: str, default: str | None = None) -> str | None:
        """One value from the settings table, or `default`."""
        row = self.fetchone("SELECT value FROM settings WHERE key = ?", (key,))
        return row["value"] if row else default

    def get_json[T](self, key: str, kind: type[T]) -> T | None:
        """A setting stored as JSON, or None when it is missing, malformed, or not a `kind`."""
        try:
            value = json.loads(self.get_setting(key) or "null")
        except ValueError:
            return None
        return value if isinstance(value, kind) else None

    def set_setting(self, key: str, value: str) -> None:
        """Upsert one settings row."""
        self.execute(
            "INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, value),
        )

    def all_settings(self) -> dict[str, str]:
        """Every settings row as a dict."""
        return {r["key"]: r["value"] for r in self.fetchall("SELECT key, value FROM settings")}

    def close(self) -> None:
        with self._lock:
            self._conn.close()
