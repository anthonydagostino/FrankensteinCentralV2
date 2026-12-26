"""The paycheck plan: cycle math swept across a calendar, per-check amounts, line matching, the check itself,
and the honesty rules (spend outside the plan is reported, unknown is null)."""

from datetime import date, timedelta
from decimal import Decimal

from app.config_loader import FinanceConfig, PaycheckConfig, PlanLine, PlanTransfer
from app.services.paycheck import build_paycheck, cycle_bounds, is_extra_check, per_check

ANCHOR = date(2027, 1, 15)
CFG = PaycheckConfig(
    every="biweekly",
    anchor=ANCHOR,
    match="(?i)payroll",
    lines=[
        PlanLine(name="Rent", group="fixed", monthly=Decimal("4000"), match="(?i)rent|hous"),
        PlanLine(name="Groceries", group="envelope", monthly=Decimal("250"), match="(?i)grocer"),
        PlanLine(name="Dining", group="envelope", monthly=Decimal("300"), match="(?i)dining"),
        PlanLine(name="Buffer", group="envelope", monthly=Decimal("200"), match=""),
        PlanLine(name="Trips", group="sinking", monthly=Decimal("600"), match="(?i)travel"),
    ],
    savings=[PlanTransfer(name="HYSA", amount=Decimal("835")), PlanTransfer(name="Brokerage", amount=Decimal("0"))],
    quarterly=[PlanTransfer(name="Roth", amount=Decimal("1875")), PlanTransfer(name="Brokerage", amount=Decimal("5000"))],
)
FIN = FinanceConfig(checking_match="(?i)santander")
ACCOUNTS = [
    {"id": "1", "name": "Santander", "type": "asset", "role": "defaultAsset", "balance": "87.05", "active": True},
    {"id": "3", "name": "Platinum Card", "type": "asset", "role": "ccAsset", "balance": "-3500.00", "active": True},
]
CARDS = {"3"}


def tx(jid: int, kind: str, amount: str, day: str, src: str, dst: str, desc: str, cat: str | None = None) -> dict:
    return {
        "journal_id": jid,
        "group_id": str(jid),
        "type": kind,
        "amount": amount,
        "date": f"{day}T12:00:00-05:00",
        "source_id": src,
        "destination_id": dst,
        "description": desc,
        "category_name": cat,
    }


def test_biweekly_cycles_hold_every_day_of_the_year_and_line_up_with_the_anchor():
    day = date(2026, 1, 1)
    while day <= date(2027, 12, 31):
        start, end = cycle_bounds(CFG, day)
        assert start <= day <= end
        assert (end - start).days == 13
        assert (start - ANCHOR).days % 14 == 0
        day += timedelta(days=1)


def test_other_cadences():
    weekly = PaycheckConfig(every="weekly", anchor=date(2027, 1, 8))  # a Friday
    s, e = cycle_bounds(weekly, date(2027, 3, 3))
    assert (s, e) == (date(2027, 2, 26), date(2027, 3, 4))
    semi = PaycheckConfig(every="semimonthly")
    assert cycle_bounds(semi, date(2027, 2, 3)) == (date(2027, 2, 1), date(2027, 2, 14))
    assert cycle_bounds(semi, date(2027, 2, 20)) == (date(2027, 2, 15), date(2027, 2, 28))
    monthly = PaycheckConfig(every="monthly", anchor=date(2027, 1, 31))
    assert cycle_bounds(monthly, date(2027, 2, 10)) == (date(2027, 1, 31), date(2027, 2, 27))  # pay day clamps to Feb 28
    assert cycle_bounds(monthly, date(2027, 2, 28)) == (date(2027, 2, 28), date(2027, 3, 30))
    assert cycle_bounds(PaycheckConfig(every="biweekly"), date(2027, 5, 5))[0] == date(2027, 5, 5)  # no anchor: today starts a cycle


def test_per_check_amounts_are_a_months_share_over_the_regular_checks():
    assert per_check(Decimal("4000"), 2) == Decimal("2000.00")  # two biweekly checks cover the rent in full
    assert per_check(Decimal("4000"), 4) == Decimal("1000.00")  # weekly
    assert per_check(Decimal("333.33"), 2) == Decimal("166.67")
    assert per_check(Decimal("100"), 1) == Decimal("100.00")


def test_the_third_check_in_a_month_is_extra():
    # anchor 2027-01-15 biweekly: pay dates Jan 1, 15, 29; Feb 12, 26; Mar 12, 26; Apr 9, 23; ... Jul 2, 16, 30
    assert is_extra_check(CFG, date(2027, 1, 1)) is False
    assert is_extra_check(CFG, date(2027, 1, 15)) is False
    assert is_extra_check(CFG, date(2027, 1, 29)) is True
    assert is_extra_check(CFG, date(2027, 2, 26)) is False
    assert is_extra_check(CFG, date(2027, 7, 30)) is True
    year = [d for d in (ANCHOR + timedelta(days=14 * k) for k in range(-1, 25)) if d.year == 2027]
    assert len(year) == 26 and sum(is_extra_check(CFG, d) for d in year) == 2
    weekly = PaycheckConfig(every="weekly", anchor=date(2027, 1, 1))
    assert [is_extra_check(weekly, date(2027, 1, 1) + timedelta(days=7 * k)) for k in range(5)] == [False, False, False, False, True]
    assert is_extra_check(PaycheckConfig(every="semimonthly"), date(2027, 1, 15)) is False


def test_lines_absorb_their_rows_and_the_rest_is_reported():
    today = date(2027, 1, 20)  # cycle Jan 15 to Jan 28
    rows = [
        tx(1, "deposit", "4040.00", "2027-01-15", "Palantir", "1", "PALANTIR PAYROLL", "Salary"),
        tx(2, "withdrawal", "2000.00", "2027-01-16", "1", "9", "RENT JAN", "Housing"),
        tx(3, "withdrawal", "60.00", "2027-01-17", "3", "9", "TRADER JOES", "Groceries"),
        tx(4, "withdrawal", "40.00", "2027-01-18", "3", "9", "CHILI'S", "Dining"),
        tx(5, "deposit", "15.00", "2027-01-19", "9", "3", "CHILI'S REFUND", "Dining"),  # a refund comes back to its line
        tx(6, "withdrawal", "500.00", "2027-01-19", "3", "9", "UNITED AIRLINES", "Travel"),
        tx(7, "withdrawal", "33.00", "2027-01-20", "3", "9", "PRIMARK", None),  # matches no line
        tx(8, "transfer", "835.00", "2027-01-20", "1", "2", "TO MARCUS"),  # a transfer is never spend
        tx(9, "withdrawal", "99.00", "2027-01-30", "3", "9", "DINING NEXT CYCLE", "Dining"),  # outside the cycle
    ]
    out = build_paycheck(CFG, FIN, {"accounts": ACCOUNTS, "transactions": rows}, today, CARDS)
    assert out["cycle"] == {"start": "2027-01-15", "end": "2027-01-28", "days_left": 8, "days": 14, "extra": False}
    assert out["check"] == {"landed": True, "amount": "4040.00", "date": "2027-01-15", "expected": False}
    by = {line["name"]: line for line in out["lines"]}
    # a bill: half the month's rent from this check, and it posted (the whole month's rent, which is fine)
    assert by["Rent"]["status"] == "paid" and by["Rent"]["spent"] == "2000.00" and by["Rent"]["per_check"] == "2000.00"
    assert (
        by["Groceries"]["per_check"] == "125.00"
        and by["Groceries"]["spent"] == "60.00"
        and by["Groceries"]["left"] == "65.00"
        and by["Groceries"]["status"] == "ok"
    )
    warm = build_paycheck(
        CFG, FIN, {"accounts": ACCOUNTS, "transactions": [*rows, tx(10, "withdrawal", "50.00", "2027-01-21", "3", "9", "WEGMANS", "Groceries")]}, today, CARDS
    )
    assert {row["name"]: row["status"] for row in warm["lines"]}["Groceries"] == "warn"  # 110 of 125
    assert by["Dining"]["spent"] == "25.00" and by["Dining"]["pct"] == 17 and by["Dining"]["status"] == "ok"
    assert by["Buffer"]["spent"] == "0.00" and by["Buffer"]["pct"] == 0
    assert by["Trips"]["spent"] == "500.00" and by["Trips"]["status"] == "over"
    t = out["totals"]
    # bills are set aside, not spent down: the spend totals are the envelopes and the set-asides only
    assert t["bills"] == "2000.00" and t["planned"] == "675.00" and t["spent"] == "585.00" and t["left"] == "90.00"
    assert t["unplanned"] == "33.00" and t["unplanned_count"] == 1
    assert t["to_savings"] == "1365.00"  # the check minus the bills and the spend money
    assert out["savings"][0]["per_check"] == "417.50" and out["savings"][1] == {"name": "Brokerage", "per_check": "947.50", "note": "", "rest": True}
    assert out["quarterly"]["total"] == "6875.00" and out["quarterly"]["quarter_ends"] == "2027-03-31"
    assert out["words"].startswith("Check landed 2027-01-15. $90.00 of the spend money left") and "$33.00 spent outside the plan" in out["words"]


def test_an_extra_check_skips_the_bills_and_set_asides_and_goes_to_savings():
    today = date(2027, 2, 2)  # cycle Jan 29 to Feb 11: the third check of January
    rows = [
        tx(1, "deposit", "4040.00", "2027-01-29", "Palantir", "1", "PALANTIR PAYROLL", "Salary"),
        tx(2, "withdrawal", "30.00", "2027-02-01", "3", "9", "TRADER JOES", "Groceries"),
    ]
    out = build_paycheck(CFG, FIN, {"accounts": ACCOUNTS, "transactions": rows}, today, CARDS)
    assert out["cycle"]["extra"] is True
    by = {line["name"]: line for line in out["lines"]}
    assert by["Rent"] | {"note": ""} == by["Rent"] and by["Rent"]["per_check"] == "0.00" and by["Rent"]["status"] == "skipped"
    assert by["Trips"]["per_check"] == "0.00" and by["Trips"]["pct"] is None
    assert by["Groceries"]["per_check"] == "125.00" and by["Groceries"]["spent"] == "30.00"  # 14 days of living still happen
    t = out["totals"]
    assert t["bills"] == "0.00" and t["planned"] == "375.00" and t["to_savings"] == "3665.00"
    assert out["savings"][0]["per_check"] == "0.00" and out["savings"][1]["per_check"] == "3665.00"
    assert out["words"].startswith("Extra check landed 2027-01-29, bills and set-asides skip it.")


def test_no_check_yet_uses_the_last_one_as_the_expectation_and_nothing_as_unknown():
    today = date(2027, 2, 15)  # cycle Feb 12 to Feb 25, a regular check
    rows = [tx(1, "deposit", "4040.00", "2027-01-29", "Palantir", "1", "PALANTIR PAYROLL", "Salary")]
    out = build_paycheck(CFG, FIN, {"accounts": ACCOUNTS, "transactions": rows}, today, CARDS)
    assert out["check"] == {"landed": False, "amount": "4040.00", "date": "2027-01-29", "expected": True}
    assert out["totals"]["to_savings"] == "1365.00"
    assert out["words"].startswith("Check not in yet, last one was $4,040.00.")
    none = build_paycheck(CFG, FIN, {"accounts": ACCOUNTS, "transactions": []}, today, CARDS)
    assert none["check"]["amount"] is None and none["totals"]["to_savings"] is None
    assert none["savings"][1]["per_check"] == "0.00" and "rest" not in none["savings"][1]
    # a deposit into a card with a payroll word is not a paycheck: only checking counts
    wrong = build_paycheck(CFG, FIN, {"accounts": ACCOUNTS, "transactions": [tx(2, "deposit", "9.00", "2027-02-14", "x", "3", "PAYROLL REFUND")]}, today, CARDS)
    assert wrong["check"]["landed"] is False


def test_empty_plan_is_not_configured():
    out = build_paycheck(PaycheckConfig(), FIN, {"accounts": ACCOUNTS, "transactions": []}, date(2027, 1, 1), CARDS)
    assert out["configured"] is False and out["lines"] == [] and out["totals"]["planned"] == "0.00"


# ---- the routes: the plan saved from the page overlays the config
import pytest  # noqa: E402

from tests.conftest import api_client  # noqa: E402


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    return api_client(tmp_path_factory, load=("firefly",), login=True)


def test_plan_round_trips_through_the_page(client):
    env = client.get("/api/finance/paycheck").json()
    assert env["status"] == "ok" and env["data"]["saved"] is False
    plan = env["data"]["plan"]
    assert plan["every"] == "biweekly" and any(line["name"] == "Rent" for line in plan["lines"])
    plan["every"] = "semimonthly"
    plan["lines"] = [{"name": "Rent", "group": "fixed", "monthly": "4100", "match": "(?i)rent", "note": ""}, {"name": "Fun", "monthly": "240"}]
    r = client.put("/api/finance/paycheck", json=plan)
    assert r.status_code == 200 and r.json()["saved"] is True
    data = client.get("/api/finance/paycheck").json()["data"]
    assert data["saved"] is True and data["every"] == "semimonthly" and data["checks_per_year"] == 24
    assert data["checks_per_month"] == 2 and [line["per_check"] for line in data["lines"]] == ["2050.00", "120.00"]
    assert data["plan"]["lines"][1] == {"name": "Fun", "group": "envelope", "monthly": "240", "match": "", "note": ""}
    # bad plans are refused with the field named, and the saved one stays
    assert client.put("/api/finance/paycheck", json={**plan, "every": "yearly"}).status_code == 400
    r = client.put("/api/finance/paycheck", json={**plan, "lines": [{"name": "x", "monthly": "-5"}]})
    assert r.status_code == 400 and "lines.0.monthly" in r.json()["detail"]
    assert client.put("/api/finance/paycheck", json={**plan, "lines": [{"name": "  ", "monthly": "5"}]}).status_code == 400
    assert client.get("/api/finance/paycheck").json()["data"]["every"] == "semimonthly"
    # reset goes back to the config
    assert client.delete("/api/finance/paycheck").json()["saved"] is False
    data = client.get("/api/finance/paycheck").json()["data"]
    assert data["saved"] is False and data["every"] == "biweekly"
