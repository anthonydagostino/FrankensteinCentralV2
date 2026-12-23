"""Net worth over time: balances walked back through the transactions, with stored snapshots winning."""

from __future__ import annotations

from datetime import date

from app.services.networth import balances_by_day, history

TODAY = date(2026, 12, 22)


def acct(id_: str, balance: str, type_: str = "asset", include: bool = True) -> dict:
    return {"id": id_, "name": f"acct {id_}", "type": type_, "balance": balance, "include_net_worth": include}


def tx(day: int, amount: str, src: str | None, dst: str | None) -> dict:
    return {"date": (TODAY.replace(day=day)).isoformat(), "amount": amount, "source_id": src, "destination_id": dst}


def test_balances_walk_back_from_today_through_each_days_movements():
    accounts = [acct("1", "1000.00"), acct("3", "-200.00")]
    transactions = [
        tx(22, "100.00", "1", "900"),  # today: paid 100 from checking
        tx(20, "500.00", "300", "1"),  # the 20th: payroll in
        tx(21, "50.00", "3", "901"),  # the 21st: a card purchase
    ]
    by = balances_by_day(accounts, transactions, TODAY.replace(day=18), TODAY)
    assert by["1"][TODAY] == 1000 and by["1"][TODAY.replace(day=21)] == 1100 and by["1"][TODAY.replace(day=19)] == 600
    assert by["3"][TODAY] == -200 and by["3"][TODAY.replace(day=20)] == -150


def test_history_sums_owned_minus_owed_and_a_stored_snapshot_wins():
    accounts = [acct("1", "1000.00"), acct("3", "-200.00"), acct("6", "-5000.00", "liabilities"), acct("9", "77.00", include=False)]
    transactions = [tx(22, "100.00", "1", "900")]
    h = history(accounts, transactions, [], TODAY, days=5)
    assert [p["date"] for p in h["series"]] == ["2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22"]
    assert h["series"][-1] == {"date": "2026-12-22", "net_worth": "-4200.00", "assets": "1000.00", "liabilities": "5200.00"}
    assert h["series"][0]["net_worth"] == "-4100.00"  # before the 100 left checking
    assert h["change_7d"] is None and h["change_30d"] is None and h["change_mtd"] == "-100.00" and h["snapshot_days"] == 0
    # a snapshot from the 20th says checking held 2000 that evening (a deposit Firefly has since lost): it wins
    snaps = [{"date": "2026-12-20", "account_id": "1", "type": "asset", "balance": "2000.00", "include": 1}]
    with_snap = history(accounts, transactions, snaps, TODAY, days=5)
    assert with_snap["series"][2]["net_worth"] == "-3200.00" and with_snap["series"][3]["net_worth"] == "-4100.00"
    assert with_snap["snapshot_days"] == 1


def test_the_route_serves_a_series_and_a_refresh_records_todays_balances(client):
    client.post("/api/auth/login", json={"password": "x"})
    body = client.get("/api/finance/networth?days=30").json()
    assert body["module"] == "networth" and body["status"] == "ok"
    data = body["data"]
    assert data["days"] == 30 and len(data["series"]) == 30 and data["series"][-1]["net_worth"] == "5375.03"
    assert data["change_7d"] is not None
    # every Firefly refresh writes today's balances once (replacing the day's earlier row), and the view sees them
    state = client.app.state.fc
    state.record_balances()
    state.record_balances()
    rows = state.db.fetchall("SELECT account_id, balance FROM balance_snapshots WHERE date = ?", (data["series"][-1]["date"],))
    assert len(rows) == 6 and {r["account_id"] for r in rows} == {"1", "2", "3", "4", "5", "6"}
    assert client.get("/api/finance/networth?days=30").json()["data"]["snapshot_days"] == 1
