"""The cash position: cards paid from checking, savings untouched unless a purchase is marked, refunds net out of spend."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

import pytest

from app.config_loader import DashboardConfig, FinanceConfig, get_dashboard_config
from app.services.cards import card_metrics
from app.services.cash import card_ids, is_card_refund, marks_view, position, resolve_cash_accounts
from app.services.finance import build_summary, daily_spend, group_accounts, is_card_payment, spend_between, top_categories

from .conftest import api_client

TODAY = date(2026, 12, 20)


def acct(id_: str, name: str, balance: str, role: str = "defaultAsset", type_: str = "asset") -> dict:
    return {"id": id_, "name": name, "type": type_, "role": role, "balance": balance, "balance_date": TODAY.isoformat(), "include_net_worth": True}


ACCOUNTS = [
    acct("1", "Santander Checking", "4000.00"),
    acct("2", "Marcus Savings", "18000.00", "savingAsset"),
    acct("3", "Amex Gold", "-2100.00", "ccAsset"),
    acct("4", "Amex Platinum", "-2400.00", "ccAsset"),
    acct("5", "Discover it", "-500.00", "ccAsset"),
    acct("6", "Fidelity", "9000.00", "defaultAsset"),  # a second checking-role account: the regex must win over the role
]


def tx(journal: int, type_: str, amount: str, day: str, src: str, dst: str, desc: str = "x", category: str = "") -> dict:
    return {
        "journal_id": journal,
        "group_id": str(journal),
        "type": type_,
        "date": day,
        "amount": amount,
        "description": desc,
        "source_id": src,
        "source_name": src,
        "destination_id": dst,
        "destination_name": dst,
        "category_name": category,
        "tags": [],
    }


CFG = FinanceConfig(checking_match="(?i)santander", savings_match="(?i)marcus")


def test_accounts_resolve_by_regex_then_by_role():
    checking, savings = resolve_cash_accounts(CFG, ACCOUNTS)
    assert checking["name"] == "Santander Checking" and savings["name"] == "Marcus Savings"
    # no patterns: the first checking-role and the first savings-role account
    checking, savings = resolve_cash_accounts(FinanceConfig(), ACCOUNTS)
    assert checking["id"] == "1" and savings["id"] == "2"
    # a pattern that matches nothing falls back to the role instead of failing
    checking, savings = resolve_cash_accounts(FinanceConfig(checking_match="(?i)nope", savings_match="(?i)also nope"), ACCOUNTS)
    assert checking["id"] == "1" and savings["id"] == "2"
    # a card never counts as checking even when the regex is loose
    checking, _ = resolve_cash_accounts(FinanceConfig(checking_match="(?i)amex|santander"), ACCOUNTS)
    assert checking["id"] == "1"


def test_cards_come_off_checking_and_may_push_it_negative():
    pos = position(CFG, ACCOUNTS, [], {}, TODAY)
    assert pos["cards_owed"] == "5000.00"
    assert pos["checking"]["balance"] == "4000.00"
    assert pos["checking_after_cards"] == "-1000.00"  # the next paycheck covers it; savings is not touched
    # checking is emptied into the cards, never below zero; the rest stays on the cards
    assert pos["checking_left"] == "0.00" and pos["cards_after_checking"] == "1000.00"
    assert pos["savings_after"] == "18000.00" and pos["from_savings"] == "0.00"
    assert [c["owed"] for c in pos["cards"]] == ["2100.00", "2400.00", "500.00"]
    assert pos["words"] == "Santander Checking goes to $0.00 against the cards; $1,000.00 stays on the cards until the next paycheck, savings stays put."


def test_paying_a_card_never_changes_what_is_left():
    """Checking is not bank fed: the payment shows up on the card alone, and has to come off checking as well."""
    paid = [{**a, "balance": "-1700.00"} if a["id"] == "3" else a for a in ACCOUNTS]  # $400 of the $2,100 paid
    row = tx(20, "deposit", "400.00", "2026-12-28", "99", "3", "ONLINE PAYMENT - THANK YOU")
    pos = position(CFG, paid, [row], {}, TODAY)
    assert pos["checking_after_cards"] == "-1000.00" and pos["payments_due"] == "400.00"
    assert pos["payments"] == [{"journal_id": 20, "date": "2026-12-28", "amount": "400.00", "card": "Amex Gold"}]
    # once the rule books it as a transfer, both balances have moved and there is nothing left to take off
    moved = [{**a, "balance": "3600.00"} if a["id"] == "1" else a for a in paid]
    pos = position(CFG, moved, [{**row, "type": "transfer", "source_id": "1"}], {}, TODAY)
    assert pos["checking_after_cards"] == "-1000.00" and pos["payments"] == []
    # the same when checking has its own withdrawal for it, but one withdrawal covers one payment
    out = tx(21, "withdrawal", "400.00", "2026-12-26", "1", "Amex", "AMEX EPAYMENT")
    assert position(CFG, moved, [out, row], {}, TODAY)["checking_after_cards"] == "-1000.00"
    assert position(CFG, moved, [out, row, {**row, "journal_id": 22}], {}, TODAY)["payments_due"] == "400.00"
    # or when checking was reconciled to the bank after it
    fixed = tx(23, "reconciliation", "400.00", "2026-12-29", "1", "98", "Reconciliation")
    assert position(CFG, moved, [row, fixed], {}, TODAY)["checking_after_cards"] == "-1000.00"
    # a refund is not a payment: it does leave more; and payments from before the cutoff were settled by hand
    assert position(CFG, paid, [{**row, "description": "AMAZON REFUND"}], {}, TODAY)["checking_after_cards"] == "-600.00"
    assert position(CFG, paid, [{**row, "date": "2026-12-12"}], {}, TODAY)["payments"] == []


def test_a_marked_purchase_moves_from_checking_to_savings_until_the_transfer_lands():
    rows = [
        tx(10, "withdrawal", "1500.00", "2026-12-10", "4", "Apple", "APPLE STORE"),
        tx(11, "withdrawal", "40.00", "2026-12-12", "3", "Grubhub", "GRUBHUB"),
    ]
    marks = {10: {"journal_id": 10, "account_id": "2"}}
    pos = position(CFG, ACCOUNTS, rows, marks, TODAY)
    assert pos["from_savings"] == "1500.00"
    assert pos["cards_on_checking"] == "3500.00"
    assert pos["checking_after_cards"] == "500.00"
    assert pos["savings_after"] == "16500.00"
    assert pos["open_marks"] == 1 and pos["marks"][0]["settled"] is False and pos["marks"][0]["account"] == "Amex Platinum"
    # the money actually moves out of Marcus: the mark settles and stops counting
    rows.append(tx(12, "transfer", "1500.00", "2026-12-15", "2", "1", "Marcus to Santander"))
    pos = position(CFG, ACCOUNTS, rows, marks, TODAY)
    assert pos["marks"][0]["settled"] is True and pos["marks"][0]["settled_on"] == "2026-12-15"
    assert pos["from_savings"] == "0.00" and pos["checking_after_cards"] == "-1000.00"
    # a transfer dated before the purchase never settles it, and one transfer settles one mark
    early = [tx(10, "withdrawal", "1500.00", "2026-12-10", "4", "Apple"), tx(9, "transfer", "1500.00", "2026-12-01", "2", "1")]
    assert marks_view(marks, early, ACCOUNTS[1], {a["id"]: a for a in ACCOUNTS})[0]["settled"] is False
    twice = {10: {"account_id": "2"}, 13: {"account_id": "2"}}
    both = [
        tx(10, "withdrawal", "100.00", "2026-12-10", "4", "A"),
        tx(13, "withdrawal", "100.00", "2026-12-11", "4", "B"),
        tx(14, "transfer", "100.00", "2026-12-12", "2", "1"),
    ]
    view = marks_view(twice, both, ACCOUNTS[1], {a["id"]: a for a in ACCOUNTS})
    assert [m["settled"] for m in view] == [True, False]


def test_marks_never_exceed_what_the_cards_owe_and_survive_leaving_the_window():
    rows = [tx(10, "withdrawal", "9000.00", "2026-12-10", "4", "Apple")]
    pos = position(CFG, ACCOUNTS, rows, {10: {"account_id": "2"}}, TODAY)
    assert pos["from_savings"] == "5000.00" and pos["cards_on_checking"] == "0.00"
    gone = position(CFG, ACCOUNTS, [], {77: {"journal_id": 77, "account_id": "2", "description": "OLD TV", "amount": "800.00", "date": "2026-01-02"}}, TODAY)
    assert gone["marks"] == [
        {"journal_id": 77, "known": False, "description": "OLD TV", "amount": "800.00", "date": "2026-01-02", "account": None, "settled": None}
    ]
    assert gone["from_savings"] == "0.00"


def test_without_a_savings_account_the_position_still_reads():
    pos = position(CFG, [ACCOUNTS[0], ACCOUNTS[2]], [], {}, TODAY)
    assert pos["savings"] is None and pos["savings_after"] is None and pos["checking_after_cards"] == "1900.00"
    none = position(CFG, [ACCOUNTS[2]], [], {}, TODAY)
    assert none["checking"] is None and none["checking_after_cards"] is None and "checking_match" in none["words"]


def test_refunds_and_credits_net_out_of_spend_but_paychecks_and_payments_do_not():
    cards = {"3", "4", "5"}
    rows = [
        tx(1, "withdrawal", "10.00", "2026-12-05", "3", "Grubhub", "GRUBHUB", "Dining"),
        tx(2, "deposit", "10.00", "2026-12-07", "Grubhub", "3", "GRUBHUB REFUND", "Dining"),
        tx(3, "withdrawal", "50.00", "2026-12-08", "4", "Wegmans", "WEGMANS", "Groceries"),
        tx(4, "deposit", "15.99", "2026-12-09", "American Express", "4", "DIGITAL ENT CREDIT", "Statement credit"),
        tx(5, "deposit", "3000.00", "2026-12-10", "Employer", "1", "PAYROLL"),  # into checking: income, not negative spend
        tx(6, "transfer", "500.00", "2026-12-11", "1", "3", "AMEX PAYMENT"),  # a card payment: never spend
        # the same payment the way an unfed checking account makes it arrive: a deposit onto the card from a revenue
        # account; it is a payment, not a refund, so it must not subtract from spending either
        tx(7, "deposit", "1000.00", "2026-12-12", "Payment", "3", "MOBILE PAYMENT - THANK YOU"),
        tx(8, "deposit", "116.81", "2026-12-13", "Payment", "5", "INTERNET PAYMENT - THANK YOU"),
        tx(9, "deposit", "200.00", "2026-12-14", "Payment", "4", "AUTOPAY PAYMENT"),
    ]
    assert spend_between(rows, date(2026, 12, 1), TODAY, cards) == Decimal("34.01")
    assert [is_card_payment(r, cards) for r in rows] == [False, False, False, False, False, False, True, True, True]
    assert not is_card_refund(rows[6], cards) and is_card_refund(rows[1], cards)
    assert spend_between(rows, date(2026, 12, 1), TODAY) == Decimal("60.00")  # without card ids nothing is netted (old behavior)
    days = {d["date"]: d["amount"] for d in daily_spend(rows, TODAY, cards=cards)}
    assert days["2026-12-05"] == "10.00" and days["2026-12-07"] == "-10.00" and days["2026-12-10"] == "0.00"
    cats = top_categories({}, rows, date(2026, 12, 1), TODAY, cards=cards)
    assert [(c["name"], c["amount"]) for c in cats] == [("Groceries", "50.00")]  # Dining went to zero and dropped out
    # Firefly's own insight is corrected the same way
    cats = top_categories(
        {"categories": [{"name": "Dining", "amount": "10.00"}, {"name": "Groceries", "amount": "50.00"}]}, rows, date(2026, 12, 1), TODAY, cards=cards
    )
    assert [(c["name"], c["amount"]) for c in cats] == [("Groceries", "50.00")]


def test_bank_fed_cards_held_as_plain_assets_still_count():
    """SimpleFIN imports cards as defaultAsset accounts: the name, or a balance below zero, makes them cards. The
    checking account can be overdrawn without becoming one, and a stale duplicate with a credit owes nothing."""
    accounts = [
        acct("1", "Santander", "-100.00"),
        acct("2", "Marcus", "5000.00", "savingAsset"),
        acct("3", "Platinum Card (1111)", "-1000.00"),
        acct("4", "American Express Gold Card (2222)", "50.00"),
        acct("5", "American Express Gold Card (3333)", "-400.00"),
        acct("6", "Discover (4444)", "-60.00"),
        acct("7", "Owner (4444)", "-200.00"),
        acct("8", "Chase Checking", "1300.00"),
        acct("9", "Cash wallet", "0.00"),
    ]
    assert card_ids(accounts, CFG) == {"3", "4", "5", "6", "7"}
    pos = position(CFG, accounts, [], {}, TODAY)
    assert pos["checking"]["name"] == "Santander" and pos["savings"]["name"] == "Marcus"
    assert pos["cards_owed"] == "1660.00" and pos["checking_after_cards"] == "-1760.00"
    assert [c["owed"] for c in pos["cards"] if c["name"].startswith("American Express Gold Card (2222)")] == ["0.00"]
    groups = group_accounts(accounts, {}, card_ids(accounts, CFG))
    assert [a["name"] for a in groups["assets"]] == ["Santander", "Marcus", "Chase Checking", "Cash wallet"]
    assert len(groups["credit_cards"]) == 5
    # without a config only Firefly's own marking counts
    assert card_ids(accounts) == set()


def test_card_spend_this_month_is_net_of_what_came_back():
    from app.config_loader import CardConfig

    card = CardConfig(id="gold", label="Amex Gold", firefly_account_match="(?i)gold", annual_fee=325)
    rows = [
        tx(1, "withdrawal", "18.20", "2026-12-05", "3", "Grubhub", "GRUBHUB"),
        tx(2, "deposit", "18.20", "2026-12-07", "Grubhub", "3", "GRUBHUB REFUND"),
        tx(3, "withdrawal", "6.45", "2026-12-08", "3", "Starbucks", "STARBUCKS"),
    ]
    m = card_metrics(card, {"id": "3", "name": "Amex Gold", "type": "asset", "role": "ccAsset", "pinned": False}, ACCOUNTS, rows, [], None, TODAY, {})
    assert m["spend_month"] == "6.45" and m["spend_30d"] == "6.45" and m["back_month"] == "18.20"
    assert m["balance"] == "2100.00"  # Firefly's balance already nets the refund; the dashboard shows it as is


def test_summary_carries_the_cash_block():
    cfg = DashboardConfig(**{**get_dashboard_config().model_dump(), "finance": CFG.model_dump()})
    data = {"accounts": ACCOUNTS, "transactions": [tx(10, "withdrawal", "300.00", "2026-12-10", "4", "Apple")], "summary": {}}
    summary = build_summary(data, cfg, "", TODAY, datetime(2026, 12, 20, 9, 0), {10: {"account_id": "2"}})
    assert summary["cash"]["checking_after_cards"] == "-700.00" and summary["cash"]["savings_after"] == "17700.00"
    assert summary["net_worth"] == "26000.00"  # the cards count in full against net worth whatever account pays them


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    return api_client(tmp_path_factory, load=("firefly",), login=True)


def test_paid_from_and_recurrences_routes(client):
    # the mock has Chase Checking (defaultAsset) and Ally Savings (savingAsset): the role fallback finds them
    summary = client.get("/api/finance/summary").json()["data"]
    cash = summary["cash"]
    assert cash["checking"]["name"] == "Chase Checking" and cash["savings"]["name"] == "Ally Savings"
    assert Decimal(cash["cards_owed"]) > 0 and cash["marks"] == []
    rows = client.get("/api/finance/transactions?limit=50&cards_only=true").json()["data"]["transactions"]
    assert rows and all(r["type"] == "withdrawal" for r in rows) and all(r["paid_from"] is None for r in rows)
    pick = rows[0]
    # only the savings account is accepted as a source
    assert client.post("/api/finance/paid-from", json={"journal_id": pick["journal_id"], "account_id": "1"}).status_code == 400
    assert client.post("/api/finance/paid-from", json={"journal_id": pick["journal_id"], "account_id": cash["savings"]["id"]}).json()["ok"]
    cash2 = client.get("/api/finance/summary").json()["data"]["cash"]
    assert cash2["open_marks"] == 1 and cash2["marks"][0]["journal_id"] == pick["journal_id"] and cash2["from_savings"] == pick["amount"]
    assert Decimal(cash2["checking_after_cards"]) == Decimal(cash["checking_after_cards"]) + Decimal(pick["amount"])
    marked = client.get(f"/api/finance/transactions?limit=50&q={pick['description'][:6]}").json()["data"]["transactions"]
    assert any(r["journal_id"] == pick["journal_id"] and r["paid_from"]["account"] == "Ally Savings" for r in marked)
    # a deposit cannot be marked; clearing works
    deposit = next(r for r in client.get("/api/finance/transactions?limit=100").json()["data"]["transactions"] if r["type"] == "deposit")
    assert client.post("/api/finance/paid-from", json={"journal_id": deposit["journal_id"], "account_id": cash["savings"]["id"]}).status_code == 400
    assert client.post("/api/finance/paid-from", json={"journal_id": pick["journal_id"], "account_id": None}).json()["ok"]
    assert client.get("/api/finance/summary").json()["data"]["cash"]["marks"] == []

    recs = client.get("/api/finance/recurrences").json()["data"]["recurrences"]
    assert [r["title"] for r in recs] == ["DoD paycheck", "Fidelity investment", "Marcus savings"] and all(r["active"] for r in recs)
    assert client.post("/api/finance/recurrences/1", json={"active": False}).json() == {"ok": True, "id": "1", "active": False}
    recs = client.get("/api/finance/recurrences").json()["data"]["recurrences"]
    assert [(r["title"], r["active"]) for r in recs][-1] == ("DoD paycheck", False)  # switched off rows sort last
    assert client.post("/api/finance/recurrences/99", json={"active": False}).status_code == 404
    assert client.post("/api/finance/recurrences/abc", json={"active": False}).status_code == 400
    assert client.post("/api/finance/recurrences/1", json={"active": True}).json()["active"] is True
