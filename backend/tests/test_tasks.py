"""The task board: due dates in New York, ordering, reminders in the strip and the brief, the routes, and who may do what."""

from __future__ import annotations

import os
from datetime import date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.db import Database
from app.main import app
from app.services.brief import brief_as_text
from app.services.tasks import DEMO, Tasks, due_facts, next_due, reminder
from app.util import local_tz, utcnow

from .conftest import api_client, live_settings


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    return api_client(tmp_path_factory, load=())


@pytest.fixture
def board(tmp_path):
    return Tasks(Database(tmp_path / "t.db"), live_settings()())


def at(*parts: int) -> datetime:
    return datetime(*parts, tzinfo=local_tz())


def day(offset: int) -> str:
    return (utcnow().astimezone(local_tz()).date() + timedelta(days=offset)).isoformat()


@pytest.mark.parametrize(
    ("due", "time", "state", "label"),
    [
        (None, None, "none", None),
        ("2026-12-23", None, "overdue", "2 days overdue"),
        ("2026-12-24", None, "overdue", "1 day overdue"),
        ("2026-12-25", None, "today", "Due today"),
        ("2026-12-25", "17:30", "today", "Due today, 5:30 PM"),
        ("2026-12-25", "09:00", "overdue", "Overdue since 9 AM"),
        ("2026-12-26", "09:00", "soon", "Due tomorrow, 9 AM"),
        ("2026-12-28", None, "later", "Due Monday"),
        ("2027-01-01", None, "later", "Due Jan 1, 2027"),
    ],
)
def test_due_words(due, time, state, label):
    # 11 PM in New York is already the next day in UTC: the New York day is the one that counts
    now = at(2026, 12, 25, 11, 0) if time != "17:30" else at(2026, 12, 25, 17, 29)
    facts = due_facts(due, time, now)
    assert (facts["due_state"], facts["due_label"]) == (state, label)
    assert due_facts("2026-12-25", None, at(2026, 12, 25, 23, 30))["due_state"] == "today"


def test_starts_empty_orders_by_due_and_remembers_when_done(board):
    assert board.summary()["tasks"] == []
    someday = board.add({"title": "  Someday  ", "due_time": "09:00"})
    assert someday["title"] == "Someday" and someday["due_time"] is None and someday["priority"] == "medium"
    late = board.add({"title": "Late", "due_date": day(-1)})
    board.add({"title": "Tomorrow, low", "due_date": day(1), "priority": "low"})
    board.add({"title": "Tomorrow, high", "due_date": day(1), "priority": "high"})
    assert [t["title"] for t in board.open()] == ["Late", "Tomorrow, high", "Tomorrow, low", "Someday"]
    done = board.update(late["id"], {"status": "done"})
    assert done["done_at"] and done["due_state"] == "none"  # finished is never late
    assert board.update(late["id"], {"title": "Late one"})["done_at"] == done["done_at"]
    summary = board.summary()
    assert summary["open"] == 3 and summary["overdue"] == 0 and summary["tasks"][-1]["title"] == "Late one"
    assert board.update(late["id"], {"status": "todo"})["done_at"] is None
    assert board.summary()["overdue"] == 1


def test_clearing_the_date_clears_the_time(board):
    task = board.add({"title": "Call", "due_date": day(2), "due_time": "09:30"})
    assert board.update(task["id"], {"notes": "bring the form"})["due_time"] == "09:30"
    cleared = board.update(task["id"], {"due_date": None})
    assert cleared["due_date"] is None and cleared["due_time"] is None and cleared["notes"] == "bring the form"


def test_demo_tasks_only_in_mock_mode_and_only_once(tmp_path):
    db = Database(tmp_path / "t.db")
    tasks = Tasks(db, live_settings()(mock_mode=True))
    assert len(tasks.summary()["tasks"]) == len(DEMO)
    tasks.delete(tasks.open()[0]["id"])
    assert len(Tasks(db, live_settings()(mock_mode=True)).summary()["tasks"]) == len(DEMO) - 1


def test_reminder_words(board):
    assert reminder(board.open()) is None
    board.add({"title": "Next week", "due_date": day(6)})
    assert reminder(board.open()) is None
    board.add({"title": "Pay rent", "due_date": day(0)})
    assert reminder(board.open())["title"] == "Due today: Pay rent"
    board.add({"title": "Renew passport", "due_date": day(-2)})
    both = reminder(board.open())
    assert both["title"] == "Tasks: 1 overdue, 1 due today" and both["detail"] == "Renew passport, Pay rent"


def test_strip_brief_and_push_remind_and_got_it_lasts_until_the_list_changes(client):
    state = app.state.fc
    for t in state.tasks.summary()["tasks"]:
        state.tasks.delete(t["id"])
    chips = lambda: [i for i in state.attention() if i["source"] == "tasks"]  # noqa: E731
    assert chips() == []
    first = state.tasks.add({"title": "Pay rent", "due_date": day(-1)})
    state.tasks.add({"title": "Buy a card", "due_date": day(1)})
    (chip,) = chips()
    assert chip["title"] == "Overdue: Pay rent" and chip["link"] == "/tasks" and chip["severity"] == "warning"
    brief = state.brief()
    assert [a["title"] for a in brief["actions"] if a["key"] == "tasks"] == ["Overdue: Pay rent"]
    assert "Overdue: Pay rent" in brief_as_text(brief) and "Due tomorrow: Buy a card" in brief_as_text(brief)
    state.dismiss_attention(chip["id"])
    assert chips() == []
    state.tasks.add({"title": "Call the bank", "due_date": day(-1)})
    (again,) = chips()
    assert again["title"] == "Tasks: 2 overdue"
    # the quietest notification level still lets a due task through
    state.modes.set_override("SICK", "end_of_day")
    assert len(chips()) == 1
    state.modes.clear_override()
    state.tasks.update(first["id"], {"status": "done"})
    assert chips()[0]["title"] == "Overdue: Call the bank"


def test_routes_and_validation(client):
    assert client.get("/api/tasks").status_code == 401
    client.post("/api/auth/login", json={"password": "x"})
    body = client.get("/api/tasks").json()
    assert body["module"] == "tasks" and body["status"] == "ok" and body["data"]["today"] == day(0)
    r = client.post("/api/tasks", json={"title": "New", "priority": "high", "status": "doing", "due_date": day(3), "due_time": "08:15"})
    assert r.status_code == 200
    task = r.json()["task"]
    assert task["status"] == "doing" and task["days_until"] == 3 and task["due_time"] == "08:15"
    for bad in (
        {},
        {"title": " "},
        {"title": "x" * 121},
        {"title": "x", "priority": "huge"},
        {"title": "x", "due_date": "friday"},
        {"title": "x", "due_time": "5ish"},
        {"title": "x", "category": "misc"},
        {"title": "x", "repeat": "hourly"},
    ):
        assert client.post("/api/tasks", json=bad).status_code == 400, bad
    assert client.patch(f"/api/tasks/{task['id']}", json={"status": "lost"}).status_code == 400
    assert client.patch(f"/api/tasks/{task['id']}", json={"due_date": None}).json()["task"]["due_date"] is None
    assert client.patch("/api/tasks/9999", json={"status": "done"}).status_code == 404
    assert client.delete(f"/api/tasks/{task['id']}").json() == {"ok": True}
    assert client.delete(f"/api/tasks/{task['id']}").status_code == 404


def test_kiosk_may_move_but_not_edit(client):
    task = app.state.fc.tasks.add({"title": "Kiosk"})
    kiosk = TestClient(app)
    kiosk.get("/kiosk?token=" + os.environ["KIOSK_TOKEN"], follow_redirects=False)
    assert kiosk.get("/api/tasks").status_code == 200
    assert kiosk.patch(f"/api/tasks/{task['id']}", json={"status": "done"}).status_code == 200
    assert kiosk.patch(f"/api/tasks/{task['id']}", json={"status": "todo", "title": "Changed"}).status_code == 403
    assert kiosk.post("/api/tasks", json={"title": "No"}).status_code == 403
    assert kiosk.delete(f"/api/tasks/{task['id']}").status_code == 403


@pytest.mark.parametrize(
    ("due", "repeat", "day_of_month", "today", "expected"),
    [
        ("2027-01-04", "weekly", 4, "2027-01-04", "2027-01-11"),
        ("2027-01-04", "weekly", 4, "2027-01-02", "2027-01-11"),  # finished early
        ("2027-01-04", "weekly", 4, "2027-01-20", "2027-01-25"),  # finished weeks late: never comes back late
        ("2027-01-31", "monthly", 31, "2027-01-31", "2027-02-28"),
        ("2027-02-28", "monthly", 31, "2027-02-28", "2027-03-31"),  # the 31st is not lost to February
        ("2026-12-15", "monthly", 15, "2026-12-15", "2027-01-15"),
        ("2028-02-29", "yearly", 29, "2028-02-29", "2029-02-28"),
    ],
)
def test_next_due(due, repeat, day_of_month, today, expected):
    assert next_due(date.fromisoformat(due), repeat, day_of_month, date.fromisoformat(today)).isoformat() == expected


def test_finishing_a_repeating_task_brings_the_next_and_reopening_takes_it_back(board):
    rent = board.add({"title": "Clean the filter", "due_date": day(0), "due_time": "09:00", "repeat": "weekly", "category": "home", "priority": "high"})
    board.update(rent["id"], {"status": "done"})
    (nxt,) = board.open()
    assert (nxt["title"], nxt["due_date"], nxt["due_time"], nxt["repeat"], nxt["category"], nxt["priority"]) == (
        "Clean the filter",
        day(7),
        "09:00",
        "weekly",
        "home",
        "high",
    )
    board.update(rent["id"], {"status": "done"})  # finishing twice does not add another
    assert len(board.open()) == 1
    board.update(rent["id"], {"status": "todo"})
    assert [(t["id"], t["repeat"]) for t in board.open()] == [(rent["id"], "weekly")]
    # once the next one is under way it stays, and only one of the two goes on repeating
    board.update(rent["id"], {"status": "done"})
    board.update(board.open()[0]["id"], {"status": "doing"})
    board.update(rent["id"], {"status": "todo"})
    assert sorted(str(t["repeat"]) for t in board.open()) == ["None", "weekly"]


def test_a_repeat_needs_a_date(board):
    assert board.add({"title": "Someday", "repeat": "weekly"})["repeat"] is None
    task = board.add({"title": "Rent", "repeat": "monthly", "due_date": day(1)})
    assert board.update(task["id"], {"due_date": None})["repeat"] is None


def test_the_phone_may_send_the_same_task_twice(client):
    body = {"title": "From the phone", "client_id": "a1b2"}
    first = client.post("/api/tasks", json=body).json()["task"]
    again = client.post("/api/tasks", json=body).json()["task"]
    other = client.post("/api/tasks", json={**body, "client_id": "c3d4"}).json()["task"]
    assert again["id"] == first["id"] != other["id"]
    assert client.post("/api/tasks", json={"title": "x", "client_id": "a" * 65}).status_code == 422
    for task in (first, other):
        client.delete(f"/api/tasks/{task['id']}")


def test_finishing_a_repeating_task_twice_brings_one_next(board):
    task = board.add({"title": "Rent", "due_date": day(0), "repeat": "monthly"})
    board.update(task["id"], {"status": "done"})
    board.update(task["id"], {"status": "done"})
    assert len(board.open()) == 1


def test_an_older_database_gains_the_phone_column_and_keeps_its_tasks(tmp_path):
    db = Database(tmp_path / "old.db")
    Tasks(db, live_settings()()).add({"title": "Kept"})
    db.execute("DROP INDEX tasks_client_id")
    db.execute("ALTER TABLE tasks DROP COLUMN client_id")
    db.close()
    board = Tasks(Database(tmp_path / "old.db"), live_settings()())
    assert [t["title"] for t in board.open()] == ["Kept"]
    assert board.add({"title": "New"}, "a1")["id"] == board.add({"title": "New"}, "a1")["id"]


def test_renewing_needs_a_session_and_gives_a_fresh_cookie(client):
    assert "fc_session" in client.post("/api/auth/renew").cookies
    assert TestClient(app).post("/api/auth/renew").status_code == 401
    kiosk = TestClient(app)
    kiosk.get("/kiosk?token=" + os.environ["KIOSK_TOKEN"], follow_redirects=False)
    assert kiosk.post("/api/auth/renew").status_code == 403
