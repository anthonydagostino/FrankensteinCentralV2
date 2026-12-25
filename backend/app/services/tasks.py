"""The task board: things Anthony has to do, how much they matter and when they are due.

Rows live in SQLite (`tasks`). A due date is a day in New York, with an optional time on that day, so "due Friday"
never moves with the time zone. How late a task is gets worked out here, on every read, and the board, the attention
strip, the brief and the morning push all use the same words.

Finishing a repeating task puts the next one on the board. The finished row remembers it (`next_id`), so reopening after
a wrong tap takes the next one away again instead of leaving two.
"""

from __future__ import annotations

from calendar import monthrange
from datetime import date, datetime, time, timedelta
from typing import Any

from ..db import Database
from ..settings import Settings
from ..util import iso, local_tz, utcnow

STATUSES = ("todo", "doing", "done")
PRIORITIES = ("high", "medium", "low")
CATEGORIES = ("home", "errands", "money", "health", "work", "people")
REPEATS = ("weekly", "monthly", "yearly")
MAX_TITLE = 120
MAX_NOTES = 1000
KEEP_DONE = 50  # finished tasks the board shows, newest first; older ones stay in the database
SEEDED_KEY = "tasks_demo_seeded"

# title, notes, priority, status, days from today it is due (None: no date), time, category, repeat
DEMO: tuple[tuple[str, str, str, str, int | None, str | None, str | None, str | None], ...] = (
    ("Renew the car registration", "The form is online, it takes ten minutes.", "high", "todo", -2, None, "errands", "yearly"),
    ("Send the signed lease back", "", "high", "doing", 0, "17:00", "home", None),
    ("Book the dentist", "Ask for a morning slot.", "medium", "todo", 1, None, "health", None),
    ("Return the running shoes", "The label is in the box.", "medium", "todo", 5, None, "errands", None),
    ("Back up the old laptop", "", "low", "doing", None, None, "home", None),
    ("Sort the photos from the trip", "", "low", "todo", None, None, None, None),
    ("Pay the parking ticket", "", "medium", "done", -1, None, "money", None),
)


def clean_fields(fields: dict[str, Any]) -> dict[str, Any]:
    """Only the fields given, checked and in the form they are stored. Raises ValueError with words for the form."""
    out: dict[str, Any] = {}
    if "title" in fields:
        title = " ".join(str(fields["title"] or "").split())
        if not title:
            raise ValueError("title is required")
        if len(title) > MAX_TITLE:
            raise ValueError(f"title must be {MAX_TITLE} characters or fewer")
        out["title"] = title
    if "notes" in fields:
        notes = str(fields["notes"] or "").strip()
        if len(notes) > MAX_NOTES:
            raise ValueError(f"notes must be {MAX_NOTES} characters or fewer")
        out["notes"] = notes
    required: tuple[tuple[str, tuple[str, ...]], ...] = (("priority", PRIORITIES), ("status", STATUSES))
    for name, allowed in required:
        if name in fields:
            if fields[name] not in allowed:
                raise ValueError(f"{name} must be one of: {', '.join(allowed)}")
            out[name] = fields[name]
    optional: tuple[tuple[str, tuple[str, ...]], ...] = (("category", CATEGORIES), ("repeat", REPEATS))
    for name, allowed in optional:
        if name in fields:
            value = fields[name] or None
            if value is not None and value not in allowed:
                raise ValueError(f"{name} must be one of: {', '.join(allowed)}")
            out[name] = value
    if "due_date" in fields:
        raw = fields["due_date"] or None
        try:
            out["due_date"] = None if raw is None else date.fromisoformat(str(raw)).isoformat()
        except ValueError as exc:
            raise ValueError("due date must look like 2026-12-31") from exc
    if "due_time" in fields:
        raw = fields["due_time"] or None
        try:
            out["due_time"] = None if raw is None else time.fromisoformat(str(raw)).strftime("%H:%M")
        except ValueError as exc:
            raise ValueError("due time must look like 17:00") from exc
    return out


def next_due(due: date, repeat: str, day: int, today: date) -> date:
    """The first repeat after both the due date and today, so a task finished weeks late does not come back late.
    `day` is the day of the month first asked for: the 31st is the 28th in February and the 31st again in March."""
    nxt = due
    while nxt <= max(due, today):
        if repeat == "weekly":
            nxt += timedelta(days=7)
        else:
            months = nxt.year * 12 + nxt.month - 1 + (12 if repeat == "yearly" else 1)
            year, month = divmod(months, 12)
            nxt = date(year, month + 1, min(day, monthrange(year, month + 1)[1]))
    return nxt


def clock_words(hhmm: str) -> str:
    t = time.fromisoformat(hhmm)
    return t.strftime("%-I:%M %p") if t.minute else t.strftime("%-I %p")


def due_facts(due_date: str | None, due_time: str | None, now: datetime) -> dict[str, Any]:
    """How a due date reads right now: a state for the color, the words, and the days until it (negative when late)."""
    if not due_date:
        return {"due_state": "none", "due_label": None, "days_until": None}
    local = now.astimezone(local_tz())
    day = date.fromisoformat(due_date)
    days = (day - local.date()).days
    at = f", {clock_words(due_time)}" if due_time else ""
    if days < 0:
        state, label = "overdue", f"{-days} day{'' if days == -1 else 's'} overdue"
    elif days == 0 and due_time and local.time() >= time.fromisoformat(due_time):
        state, label = "overdue", f"Overdue since {clock_words(due_time)}"
    elif days == 0:
        state, label = "today", f"Due today{at}"
    elif days == 1:
        state, label = "soon", f"Due tomorrow{at}"
    elif days < 7:
        state, label = "later", f"Due {day.strftime('%A')}{at}"
    else:
        state, label = "later", f"Due {day.strftime('%b')} {day.day}{f', {day.year}' if day.year != local.year else ''}{at}"
    return {"due_state": state, "due_label": label, "days_until": days}


def open_order(task: dict[str, Any]) -> tuple[Any, ...]:
    """Soonest due first, no date last, and the priority decides a tie."""
    return (task["due_date"] or "9999", task["due_time"] or "99", PRIORITIES.index(task["priority"]), task["id"])


def reminder(tasks: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The one thing the attention strip and the brief say about tasks that are late or due today, or None."""
    late = [t for t in tasks if t["due_state"] == "overdue"]
    today = [t for t in tasks if t["due_state"] == "today"]
    if not late and not today:
        return None
    both = late + today
    if len(both) == 1:
        title = f"{'Overdue' if late else 'Due today'}: {both[0]['title']}"
        detail = both[0]["due_label"] if late or both[0]["due_time"] else None
    else:
        counts = [f"{len(late)} overdue"] if late else []
        counts += [f"{len(today)} due today"] if today else []
        title = "Tasks: " + ", ".join(counts)
        detail = ", ".join(t["title"] for t in both[:3]) + (f" and {len(both) - 3} more" if len(both) > 3 else "")
    return {"title": title, "detail": detail, "ids": [t["id"] for t in both]}


class Tasks:
    def __init__(self, db: Database, settings: Settings) -> None:
        self.db = db
        if settings.mock_mode:
            self.seed_demo()

    def seed_demo(self) -> None:
        """In mock mode, offer the demo tasks once, dated around today. A real board starts empty."""
        if self.db.get_setting(SEEDED_KEY):
            return
        today = utcnow().astimezone(local_tz()).date()
        for title, notes, priority, status, days, at, category, repeat in DEMO:
            due = None if days is None else (today + timedelta(days=days)).isoformat()
            fields = {"title": title, "notes": notes, "priority": priority, "status": status, "due_date": due, "due_time": at}
            self.add({**fields, "category": category, "repeat": repeat})
        self.db.set_setting(SEEDED_KEY, "1")

    def _view(self, row: Any, now: datetime) -> dict[str, Any]:
        task = {k: row[k] for k in ("id", "title", "notes", "priority", "status", "due_date", "due_time", "category", "repeat", "created_at", "done_at")}
        if task["status"] == "done":  # a finished task is never late
            return {**task, "due_state": "none", "due_label": None, "days_until": None}
        return {**task, **due_facts(task["due_date"], task["due_time"], now)}

    def open(self, now: datetime | None = None) -> list[dict[str, Any]]:
        now = now or utcnow()
        rows = self.db.fetchall("SELECT * FROM tasks WHERE status != 'done'")
        return sorted((self._view(r, now) for r in rows), key=open_order)

    def summary(self, now: datetime | None = None) -> dict[str, Any]:
        """Open tasks soonest first, then the finished ones, newest first."""
        now = now or utcnow()
        todo = self.open(now)
        done = self.db.fetchall("SELECT * FROM tasks WHERE status = 'done' ORDER BY done_at DESC, id DESC LIMIT ?", (KEEP_DONE,))
        return {
            "tasks": todo + [self._view(r, now) for r in done],
            "open": len(todo),
            "overdue": sum(1 for t in todo if t["due_state"] == "overdue"),
            "due_today": sum(1 for t in todo if t["due_state"] == "today"),
            "today": now.astimezone(local_tz()).date().isoformat(),
        }

    def get(self, task_id: int) -> dict[str, Any]:
        row = self.db.fetchone("SELECT * FROM tasks WHERE id = ?", (task_id,))
        if row is None:
            raise KeyError(task_id)
        return self._view(row, utcnow())

    def add(self, fields: dict[str, Any], client_id: str | None = None) -> dict[str, Any]:
        """`title` is the only field needed. `client_id` is the phone app's own name for a task: when an answer was lost
        on the way back the phone sends it again, and gets the task it already made instead of a second one."""
        if client_id:
            row = self.db.fetchone("SELECT id FROM tasks WHERE client_id = ?", (client_id,))
            if row is not None:
                return self.get(int(row["id"]))
        new = clean_fields({"title": None, "notes": "", "priority": "medium", "status": "todo", **fields})
        return self.get(self._insert(new, client_id=client_id))

    def _insert(self, fields: dict[str, Any], repeat_day: int | None = None, client_id: str | None = None) -> int:
        new = self._settle({"due_date": None, "due_time": None, "category": None, "repeat": None, **fields})
        now = iso(utcnow())
        cur = self.db.execute(
            "INSERT INTO tasks(title, notes, priority, status, due_date, due_time, category, repeat, repeat_day, created_at, done_at, client_id)"
            " VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                *(new[k] for k in ("title", "notes", "priority", "status", "due_date", "due_time", "category", "repeat")),
                repeat_day or self._day(new),
                now,
                now if new["status"] == "done" else None,
                client_id,
            ),
        )
        return int(cur.lastrowid or 0)

    @staticmethod
    def _settle(task: dict[str, Any]) -> dict[str, Any]:
        """A time and a repeat both need a day to hang on."""
        return task if task["due_date"] else {**task, "due_time": None, "repeat": None}

    @staticmethod
    def _day(task: dict[str, Any]) -> int | None:
        return date.fromisoformat(task["due_date"]).day if task["due_date"] else None

    def update(self, task_id: int, fields: dict[str, Any]) -> dict[str, Any]:
        """Change only the fields given; `due_date: None` takes the date (with its time and repeat) off."""
        row = self.db.fetchone("SELECT * FROM tasks WHERE id = ?", (task_id,))
        if row is None:
            raise KeyError(task_id)
        old = dict(row)
        new = self._settle({**old, **clean_fields(fields)})
        if new["due_date"] != old["due_date"]:
            new["repeat_day"] = self._day(new)
        if new["status"] == "done" and old["status"] != "done":
            new["done_at"] = iso(utcnow())
            if new["repeat"]:
                today = utcnow().astimezone(local_tz()).date()
                due = next_due(date.fromisoformat(new["due_date"]), new["repeat"], new["repeat_day"], today)
                new["next_id"] = self._insert({**new, "status": "todo", "due_date": due.isoformat()}, new["repeat_day"])
        elif new["status"] != "done":
            new["done_at"] = None
            if old["next_id"]:  # reopened: this one is the live one again, unless the next is already under way
                self.db.execute("DELETE FROM tasks WHERE id = ? AND status = 'todo'", (old["next_id"],))
                if self.db.fetchone("SELECT 1 FROM tasks WHERE id = ?", (old["next_id"],)):
                    new["repeat"] = None
                new["next_id"] = None
        self.db.execute(
            "UPDATE tasks SET title = ?, notes = ?, priority = ?, status = ?, due_date = ?, due_time = ?,"
            " category = ?, repeat = ?, repeat_day = ?, next_id = ?, done_at = ? WHERE id = ?",
            (
                *(new[k] for k in ("title", "notes", "priority", "status", "due_date", "due_time", "category", "repeat")),
                *(new[k] for k in ("repeat_day", "next_id", "done_at")),
                task_id,
            ),
        )
        return self.get(task_id)

    def delete(self, task_id: int) -> None:
        self.get(task_id)
        self.db.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
