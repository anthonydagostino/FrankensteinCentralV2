"""Salary progression: the rows, the totals, the change between them, and the routes."""

from __future__ import annotations

from datetime import date

import pytest
from fastapi.testclient import TestClient

from app import auth as authlib
from app.db import Database
from app.main import app, build_state
from app.services.salary import SEED, Salary, clean_entry
from app.settings import get_settings
from app.state import AppState


@pytest.fixture(scope="module")
def state(tmp_path_factory: pytest.TempPathFactory) -> AppState:
    return build_state(get_settings(), db_path=str(tmp_path_factory.mktemp("db") / "salary.db"))


@pytest.fixture
def client(state: AppState) -> TestClient:
    app.state.fc = state
    authlib._attempts.clear()
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"password": "x"}).status_code == 200
    return c


def test_entries_are_cleaned_and_added_up():
    e = clean_entry({"starts": "2027-02", "base": "$175,000", "bonus": "10000", "equity": "70,000", "age": "25", "note": "  new   role "})
    assert e == {"starts": "2027-02-01", "base": "175000", "bonus": "10000", "equity": "70000", "stipend": "0", "age": 25, "note": "new role"}
    for bad in (
        {"starts": "soon", "base": "1"},
        {"starts": "2027-02-01"},
        {"starts": "2027-02-01", "base": "-5"},
        {"starts": "2027-02-01", "base": "1", "age": 300},
    ):
        with pytest.raises(ValueError):
            clean_entry(bad)


def test_the_seed_lands_once_and_the_summary_says_current_next_and_the_change(tmp_path):
    db = Database(str(tmp_path / "s.db"))
    settings = get_settings().model_copy(update={"mock_mode": False})
    salary = Salary(db, settings)
    assert [e["starts"] for e in salary.all()] == [row["starts"] for row in SEED]
    s = salary.summary(date(2026, 12, 23))
    assert s["current"]["starts"] == "2026-02-01" and s["current"]["total"] == "90939"
    # the new role: base, sign-on, RSUs and the housing stipend
    assert s["next"]["starts"] == "2027-01-01" and s["next"]["total"] == "273000" and s["next"]["change_pct"] == 200.2
    assert s["entries"][0]["change"] is None and s["entries"][1]["change"] == "1300" and s["entries"][1]["change_pct"] == 1.7
    assert s["since_first"] == {"from": "2024-07-01", "change_pct": 19.1, "years": 1.6}
    # a delete sticks across restarts, and a new seed row would still be offered
    salary.delete(s["entries"][0]["id"])
    assert len(Salary(db, settings).all()) == len(SEED) - 1
    # after the next role starts, it is the current one and nothing is next
    later = Salary(db, settings).summary(date(2027, 3, 1))
    assert later["current"]["starts"] == "2027-01-01" and later["next"] is None


def test_rows_seeded_by_2_20_0_are_corrected_once_unless_edited(tmp_path):
    import json

    from app.services.salary import OLD_SEED_FIX, SEEDED_KEY

    settings = get_settings().model_copy(update={"mock_mode": False})
    # a box database as 2.20.0 left it
    db = Database(str(tmp_path / "old.db"))
    old_rows = [
        {"starts": "2026-02-01", "base": "90939", "stipend": "18000", "age": 24, "note": "Housing stipend on top"},
        {"starts": "2027-02-01", "base": "175000", "bonus": "10000", "equity": "70000", "age": 25, "note": "New role"},
    ]
    db.set_setting(SEEDED_KEY, json.dumps([]))
    stub = Salary.__new__(Salary)
    stub.db = db
    for row in old_rows:
        stub.add(row)
    db.set_setting(SEEDED_KEY, json.dumps(["2024-07-01", "2025-01-01", "2025-03-01", "2026-01-01", "2026-02-01", "2027-02-01"]))
    rows = Salary(db, settings).all()
    assert [(r["starts"], r["stipend"]) for r in rows] == [("2026-02-01", "0"), ("2027-01-01", "18000")]
    assert db.get_setting(OLD_SEED_FIX) == "1"
    # no duplicate of the new role on the next start, and the fix never runs twice
    assert len(Salary(db, settings).all()) == 2
    # a row Anthony already changed is left alone
    db2 = Database(str(tmp_path / "edited.db"))
    stub.db = db2
    stub.add({**old_rows[0], "base": "95000"})
    stub.add(old_rows[1])
    db2.set_setting(SEEDED_KEY, json.dumps(["2024-07-01", "2025-01-01", "2025-03-01", "2026-01-01", "2026-02-01", "2027-02-01"]))
    assert [(r["starts"], r["base"], r["stipend"]) for r in Salary(db2, settings).all()] == [("2026-02-01", "95000", "18000"), ("2027-02-01", "175000", "0")]


def test_routes_add_edit_and_delete(client: TestClient, state: AppState):
    body = client.get("/api/salary").json()
    assert body["module"] == "salary" and body["status"] == "ok" and body["data"]["current"]["total"]
    r = client.post("/api/salary", json={"starts": "2028-02-01", "base": "200000", "equity": "80000", "age": 26})
    assert r.status_code == 200
    entry = r.json()["entry"]
    assert client.patch(f"/api/salary/{entry['id']}", json={"bonus": "5000", "note": "Refresh grant"}).json()["entry"]["bonus"] == "5000"
    data = client.get("/api/salary").json()["data"]
    last = data["entries"][-1]
    assert last["id"] == entry["id"] and last["total"] == "285000" and last["note"] == "Refresh grant"
    assert client.post("/api/salary", json={"starts": "2028-02-01"}).status_code == 400
    assert client.patch("/api/salary/999999", json={"base": "1"}).status_code == 404
    assert client.delete(f"/api/salary/{entry['id']}").status_code == 200
    assert client.delete(f"/api/salary/{entry['id']}").status_code == 404
    kiosk = TestClient(app)
    assert kiosk.post("/api/salary", json={"starts": "2028-02-01", "base": "1"}).status_code in (401, 403)
