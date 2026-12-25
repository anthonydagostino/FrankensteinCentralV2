"""Savings goals: Firefly piggy banks with what went in this month, and adding one from the page."""

from __future__ import annotations

from datetime import date

from app.integrations.firefly import normalize_piggy_banks

from .conftest import api_client

MONTH = date(2026, 12, 1)


def bank61(id_: str, name: str, target: str, current: str, order: int = 0, active: bool = True) -> dict:
    return {
        "type": "piggy_banks",
        "id": id_,
        "attributes": {
            "name": name,
            "account_id": 2,
            "account_name": "Marcus Savings",
            "target_amount": target,
            "current_amount": current,
            "order": order,
            "active": active,
        },
    }


def event(amount: str, day: str) -> dict:
    return {"type": "piggy_bank_events", "id": "1", "attributes": {"created_at": f"{day}T09:00:00-05:00", "amount": amount}}


def test_piggy_banks_become_goals_with_this_month():
    raw = [
        bank61("1", "Travel fund", "3000.00", "1800.00", 2),
        bank61("2", "Emergency fund", "6000.00", "4200.00", 1),
        bank61("3", "Old", "1.00", "1.00", 0, active=False),
    ]
    events = {"1": [event("600.00", "2026-12-16"), event("600.00", "2026-11-16")], "2": [event("720.00", "2026-12-02"), event("-20.00", "2026-12-05")]}
    goals = normalize_piggy_banks(raw, events, MONTH)
    assert [g["name"] for g in goals] == ["Emergency fund", "Travel fund"]  # order wins, inactive dropped
    travel = goals[1]
    assert travel["saved"] == "1800.00" and travel["left"] == "1200.00" and travel["pct"] == 60.0 and travel["this_month"] == "600.00"
    assert goals[0]["this_month"] == "700.00" and goals[0]["account_id"] == "2" and goals[0]["account_name"] == "Marcus Savings"


def test_piggy_banks_account_list_shape_and_no_target():
    raw = [
        {
            "type": "piggy_banks",
            "id": "9",
            "attributes": {
                "name": "House",
                "target_amount": None,
                "accounts": [{"id": "2", "name": "Marcus Savings", "current_amount": "100.00"}, {"id": "1", "name": "Checking", "current_amount": "50.00"}],
            },
        }
    ]
    (g,) = normalize_piggy_banks(raw, {}, MONTH)
    assert g["saved"] == "150.00" and g["target"] == "0.00" and g["pct"] is None and g["left"] == "0.00" and g["account_name"] == "Marcus Savings"
    # a saved amount past the target never shows a negative left
    (g2,) = normalize_piggy_banks([bank61("1", "Done", "100.00", "140.00")], {}, MONTH)
    assert g2["left"] == "0.00" and g2["pct"] == 140.0


def test_goals_route_and_adding_one(tmp_path_factory):
    client = api_client(tmp_path_factory, load=("firefly",), login=True)
    data = client.get("/api/finance/goals").json()["data"]
    assert [g["name"] for g in data["goals"]] == ["Emergency fund", "Travel fund", "Learning fund"]
    assert data["total_saved"] == "6960.00"
    names = [a["name"] for a in data["accounts"]]
    assert names[0] == "Ally Savings" and "Chase Checking" in names and not any("Amex" in n for n in names)
    # validation: name, amount, account
    assert client.post("/api/finance/goals", json={"name": " ", "target": "100", "account_id": "2"}).status_code == 400
    assert client.post("/api/finance/goals", json={"name": "Bike", "target": "abc", "account_id": "2"}).status_code == 400
    assert client.post("/api/finance/goals", json={"name": "Bike", "target": "0", "account_id": "2"}).status_code == 400
    assert client.post("/api/finance/goals", json={"name": "Bike", "target": "900", "account_id": "3"}).status_code == 400  # a card
    assert client.post("/api/finance/goals", json={"name": "Bike", "target": "900", "account_id": "2", "target_date": "soon"}).status_code == 400
    added = client.post("/api/finance/goals", json={"name": "Bike", "target": "900", "account_id": "2", "target_date": "2027-05-01"}).json()
    assert added["ok"] and added["goal"]["target"] == "900.00" and added["goal"]["account_name"] == "Ally Savings"
    data = client.get("/api/finance/goals").json()["data"]
    assert data["goals"][-1]["name"] == "Bike" and data["goals"][-1]["saved"] == "0.00" and data["total_saved"] == "6960.00"
