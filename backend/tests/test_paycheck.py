"""The paycheck plan: cycle math swept across a calendar, per-check amounts, line matching, the check itself,
and the honesty rules (spend outside the plan is reported, unknown is null)."""

from datetime import date, timedelta
from decimal import Decimal

from app.config_loader import FinanceConfig, PaycheckConfig, PlanLine, PlanTransfer
from app.services.paycheck import build_paycheck, cycle_bounds, per_check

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


def test_per_check_amounts():
    assert per_check(Decimal("4000"), 26) == Decimal("1846.15")
    assert per_check(Decimal("250"), 24) == Decimal("125.00")
    assert per_check(Decimal("100"), 12) == Decimal("100.00")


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
    assert out["cycle"] == {"start": "2027-01-15", "end": "2027-01-28", "days_left": 8, "days": 14}
    assert out["check"] == {"landed": True, "amount": "4040.00", "date": "2027-01-15", "expected": False}
    by = {line["name"]: line for line in out["lines"]}
    assert by["Rent"]["status"] == "paid" and by["Rent"]["spent"] == "2000.00" and by["Rent"]["per_check"] == "1846.15"
    assert by["Groceries"]["spent"] == "60.00" and by["Groceries"]["left"] == "55.38" and by["Groceries"]["status"] == "ok"
    warm = build_paycheck(
        CFG, FIN, {"accounts": ACCOUNTS, "transactions": [*rows, tx(10, "withdrawal", "40.00", "2027-01-21", "3", "9", "WEGMANS", "Groceries")]}, today, CARDS
    )
    assert {row["name"]: row["status"] for row in warm["lines"]}["Groceries"] == "warn"  # 100 of 115.38
    assert by["Dining"]["spent"] == "25.00" and by["Dining"]["pct"] == 18 and by["Dining"]["status"] == "ok"
    assert by["Buffer"]["spent"] == "0.00" and by["Buffer"]["pct"] == 0
    assert by["Trips"]["spent"] == "500.00" and by["Trips"]["status"] == "over"
    t = out["totals"]
    assert t["planned"] == "2469.22" and t["spent"] == "2585.00" and t["unplanned"] == "33.00" and t["unplanned_count"] == 1
    assert t["to_savings"] == "1570.78"  # the check minus the plan, before anything was spent
    assert out["savings"][0]["per_check"] == "385.38" and out["savings"][1] == {"name": "Brokerage", "per_check": "1185.40", "note": "", "rest": True}
    assert out["quarterly"]["total"] == "6875.00" and out["quarterly"]["quarter_ends"] == "2027-03-31"
    assert out["words"].startswith("Check landed 2027-01-15.") and "$33.00 spent outside the plan" in out["words"]


def test_no_check_yet_uses_the_last_one_as_the_expectation_and_nothing_as_unknown():
    today = date(2027, 2, 2)  # cycle Jan 29 to Feb 11
    rows = [tx(1, "deposit", "4040.00", "2027-01-15", "Palantir", "1", "PALANTIR PAYROLL", "Salary")]
    out = build_paycheck(CFG, FIN, {"accounts": ACCOUNTS, "transactions": rows}, today, CARDS)
    assert out["check"] == {"landed": False, "amount": "4040.00", "date": "2027-01-15", "expected": True}
    assert out["totals"]["to_savings"] == "1570.78"
    assert out["words"].startswith("Check not in yet, last one was $4,040.00.")
    none = build_paycheck(CFG, FIN, {"accounts": ACCOUNTS, "transactions": []}, today, CARDS)
    assert none["check"]["amount"] is None and none["totals"]["to_savings"] is None
    assert none["savings"][1]["per_check"] == "0.00" and "rest" not in none["savings"][1]
    # a deposit into a card with a payroll word is not a paycheck: only checking counts
    wrong = build_paycheck(CFG, FIN, {"accounts": ACCOUNTS, "transactions": [tx(2, "deposit", "9.00", "2027-02-01", "x", "3", "PAYROLL REFUND")]}, today, CARDS)
    assert wrong["check"]["landed"] is False


def test_empty_plan_is_not_configured():
    out = build_paycheck(PaycheckConfig(), FIN, {"accounts": ACCOUNTS, "transactions": []}, date(2027, 1, 1), CARDS)
    assert out["configured"] is False and out["lines"] == [] and out["totals"]["planned"] == "0.00"
