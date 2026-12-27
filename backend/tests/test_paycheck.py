"""The month's plan: pay dates swept across a calendar, the lines month to date, the checks and what each is for,
and the honesty rules (spend outside the plan is reported, unknown is null, a projection says it is one)."""

from datetime import date, timedelta
from decimal import Decimal

from app.config_loader import FinanceConfig, PaycheckConfig, PlanLine, PlanTransfer
from app.services.paycheck import build_paycheck, month_bounds, pay_dates
from app.util import money

FIRST = date(2027, 1, 15)
CFG = PaycheckConfig(
    every="biweekly",
    anchor=FIRST,
    match="(?i)payroll",
    lines=[
        PlanLine(name="Rent", group="fixed", monthly=Decimal("4000"), match="(?i)rent|hous"),
        PlanLine(name="Groceries", group="envelope", monthly=Decimal("250"), match="(?i)grocer"),
        PlanLine(name="Dining", group="envelope", monthly=Decimal("300"), match="(?i)dining"),
        PlanLine(name="Haircuts", group="envelope", monthly=Decimal("50"), match="(?i)barber"),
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


def pay(jid: int, day: str, amount: str = "4040.00") -> dict:
    return tx(jid, "deposit", amount, day, "Palantir", "1", "PALANTIR PAYROLL", "Salary")


def test_pay_dates_follow_the_cadence_from_the_first_pay_date_and_never_come_before_it():
    # biweekly from Jan 15 2027: Jan 15, 29; Feb 12, 26; Mar 12, 26; ... two months of the year have three
    assert pay_dates(CFG, *month_bounds(date(2026, 12, 20))) == []  # before the first pay date: nothing
    assert pay_dates(CFG, *month_bounds(date(2027, 1, 3))) == [date(2027, 1, 15), date(2027, 1, 29)]
    assert pay_dates(CFG, *month_bounds(date(2027, 2, 3))) == [date(2027, 2, 12), date(2027, 2, 26)]
    assert pay_dates(CFG, *month_bounds(date(2027, 7, 1))) == [date(2027, 7, 2), date(2027, 7, 16), date(2027, 7, 30)]  # a three-check month
    assert pay_dates(CFG, *month_bounds(date(2027, 4, 1))) == [date(2027, 4, 9), date(2027, 4, 23)]
    months = [len(pay_dates(CFG, *month_bounds(date(2027, m, 1)))) for m in range(1, 13)]
    assert sum(months) == 26 and months.count(3) == 2  # Jan 15 plus 25 fortnights lands on Dec 31: 26 checks, two three-check months
    day = date(2027, 1, 1)
    while day <= date(2028, 12, 31):  # every pay date is 14 days from the first, and each month's list is in order
        ds = pay_dates(CFG, *month_bounds(day))
        assert ds == sorted(ds) and all((d - FIRST).days % 14 == 0 and d >= FIRST for d in ds)
        day = (day + timedelta(days=32)).replace(day=1)


def test_other_cadences_and_no_first_pay_date():
    weekly = PaycheckConfig(every="weekly", anchor=date(2027, 1, 8))
    assert pay_dates(weekly, *month_bounds(date(2027, 1, 1))) == [date(2027, 1, 8), date(2027, 1, 15), date(2027, 1, 22), date(2027, 1, 29)]
    semi = PaycheckConfig(every="semimonthly", anchor=date(2027, 1, 15))
    assert pay_dates(semi, *month_bounds(date(2027, 1, 1))) == [date(2027, 1, 15)]  # the 1st is before the first pay date
    assert pay_dates(semi, *month_bounds(date(2027, 2, 1))) == [date(2027, 2, 1), date(2027, 2, 15)]
    monthly = PaycheckConfig(every="monthly", anchor=date(2027, 1, 31))
    assert pay_dates(monthly, *month_bounds(date(2027, 2, 1))) == [date(2027, 2, 28)]  # clamps to the month's end
    assert pay_dates(PaycheckConfig(every="biweekly"), *month_bounds(date(2027, 5, 5))) == []  # no first pay date: nothing expected
    assert month_bounds(date(2028, 2, 10)) == (date(2028, 2, 1), date(2028, 2, 29))


def test_lines_are_judged_month_to_date_and_the_rest_is_reported():
    today = date(2027, 2, 20)  # February: checks expected Feb 12 and 26, one landed
    rows = [
        pay(1, "2027-01-29"),
        pay(2, "2027-02-12"),
        tx(3, "withdrawal", "4000.00", "2027-02-01", "1", "9", "RENT FEB", "Housing"),
        tx(4, "withdrawal", "50.00", "2027-02-03", "3", "9", "BARBER", None),  # the whole month's haircut money on the 3rd is fine
        tx(5, "withdrawal", "160.00", "2027-02-05", "3", "9", "TRADER JOES", "Groceries"),
        tx(6, "withdrawal", "60.00", "2027-02-17", "3", "9", "WEGMANS", "Groceries"),
        tx(7, "withdrawal", "40.00", "2027-02-18", "3", "9", "CHILI'S", "Dining"),
        tx(8, "deposit", "15.00", "2027-02-19", "9", "3", "CHILI'S REFUND", "Dining"),
        tx(9, "withdrawal", "700.00", "2027-02-19", "3", "9", "UNITED AIRLINES", "Travel"),
        tx(10, "withdrawal", "33.00", "2027-02-20", "3", "9", "PRIMARK", None),  # matches no line
        tx(11, "transfer", "835.00", "2027-02-20", "1", "2", "TO MARCUS"),  # never spend
        tx(12, "withdrawal", "99.00", "2027-03-01", "3", "9", "MARCH DINING", "Dining"),  # next month
    ]
    moves = {"Trips": {"2027-01": "600.00", "2027-02": "600.00"}}
    out = build_paycheck(CFG, FIN, {"accounts": ACCOUNTS, "transactions": rows}, today, CARDS, moves)
    assert out["month"] == {"start": "2027-02-01", "end": "2027-02-28", "days_left": 8, "name": "February", "key": "2027-02"}
    by = {line["name"]: line for line in out["lines"]}
    assert by["Rent"]["status"] == "paid" and by["Rent"]["spent"] == "4000.00" and "per_check" not in by["Rent"]
    assert by["Haircuts"]["spent"] == "50.00" and by["Haircuts"]["left"] == "0.00" and by["Haircuts"]["status"] == "warn"  # all of it, not over
    assert by["Groceries"]["spent"] == "220.00" and by["Groceries"]["pct"] == 88 and by["Groceries"]["status"] == "warn"
    assert by["Dining"]["spent"] == "25.00" and by["Dining"]["pct"] == 8 and by["Dining"]["status"] == "ok"
    # the trips pot: January and February marked as moved ($600 each), the booking drew $700 (charges count since the first pay date)
    assert (
        by["Trips"]["since"] == "2027-01-15"
        and by["Trips"]["funded"] == "1200.00"
        and by["Trips"]["months_moved"] == 2
        and by["Trips"]["moved_this_month"] is True
    )
    assert by["Trips"]["drawn"] == "700.00" and by["Trips"]["balance"] == "500.00" and by["Trips"]["status"] == "ok" and by["Trips"]["spent"] == "700.00"
    t = out["totals"]
    # spend money is the envelopes only; the set-aside contribution leaves the month like a bill does
    assert t["bills"] == "4000.00" and t["set_aside"] == "600.00" and t["set_aside_moved"] == "600.00" and t["planned"] == "800.00"
    assert t["spent"] == "295.00" and t["left"] == "505.00"
    assert t["unplanned"] == "33.00" and t["unplanned_count"] == 1
    # one of two checks in: income is what landed, the projection assumes the second at the last amount, and says so
    c = out["checks"]
    assert c["expected"] == 2 and c["landed"] == 1 and c["income"] == "4040.00" and c["projected_income"] == "8080.00" and c["before_start"] is False
    assert c["next_pay"] == "2027-02-26"
    assert c["rows"] == [
        {
            "n": 1,
            "expected": "2027-02-12",
            "landed": True,
            "date": "2027-02-12",
            "amount": "4040.00",
            "assumed": False,
            "job": "rent and the bills",
            "job_amount": "4000.00",
        },
        {
            "n": 2,
            "expected": "2027-02-26",
            "landed": False,
            "date": None,
            "amount": "4040.00",
            "assumed": True,
            "job": "pay the cards, then savings",
            "job_amount": None,
        },
    ]
    assert t["to_savings"] == "2680.00" and t["projected"] is True  # 8080 - 4000 - 800 - 600
    assert out["savings"] == [{"name": "HYSA", "amount": "835.00", "note": ""}, {"name": "Brokerage", "amount": "1845.00", "note": "", "rest": True}]
    assert out["quarterly"]["total"] == "6875.00" and out["quarterly"]["quarter_ends"] == "2027-03-31"
    assert (
        out["words"]
        == "1 of 2 checks in for February. $505.00 of the spend money left, 8 days left in the month, $2,680.00 to savings once the checks are in. $33.00 spent outside the plan."
    )


def test_all_checks_in_and_a_three_check_month():
    today = date(2027, 1, 30)  # January 2027: Jan 15 and 29 expected (the first pay date is the 15th)
    rows = [pay(1, "2027-01-15"), pay(2, "2027-01-29", "4100.00")]
    out = build_paycheck(CFG, FIN, {"accounts": ACCOUNTS, "transactions": rows}, today, CARDS)
    c = out["checks"]
    assert c["expected"] == 2 and c["landed"] == 2 and c["income"] == "8140.00" and c["projected_income"] == "8140.00"
    assert out["totals"]["to_savings"] == "2740.00" and out["totals"]["projected"] is False
    assert out["words"].startswith("All 2 checks in for January.")
    # a month with three pay dates lists the third as whole to savings
    cfg = PaycheckConfig(**{**CFG.model_dump(), "anchor": date(2027, 1, 1)})
    out = build_paycheck(cfg, FIN, {"accounts": ACCOUNTS, "transactions": [pay(1, "2027-01-01")]}, date(2027, 1, 2), CARDS)
    assert [r["job"] for r in out["checks"]["rows"]] == ["rent and the bills", "pay the cards, then savings", "whole to savings"]
    assert out["checks"]["projected_income"] == "12120.00"


def test_before_the_first_pay_date_nothing_is_expected_and_nothing_is_assumed():
    today = date(2026, 12, 28)  # between jobs: no checks until Jan 15
    rows = [tx(1, "withdrawal", "60.00", "2026-12-27", "3", "9", "TRADER JOES", "Groceries")]
    out = build_paycheck(CFG, FIN, {"accounts": ACCOUNTS, "transactions": rows}, today, CARDS)
    c = out["checks"]
    assert c == {
        "rows": [],
        "expected": 0,
        "landed": 0,
        "income": "0.00",
        "projected_income": "0.00",
        "first_pay": "2027-01-15",
        "before_start": True,
        "next_pay": "2027-01-15",
    }
    assert out["totals"]["to_savings"] == "-5400.00" and out["totals"]["projected"] is False  # the month costs that much with no income: true, and said
    assert out["lines"][1]["spent"] == "60.00"  # spending is still tracked
    assert out["words"].startswith("No paychecks until 2027-01-15. $740.00 of the spend money left")
    # a check expected but never seen before: nothing to assume, so the projection is unknown rather than invented
    jan = build_paycheck(CFG, FIN, {"accounts": ACCOUNTS, "transactions": []}, date(2027, 1, 20), CARDS)
    assert jan["checks"]["projected_income"] is None and jan["totals"]["to_savings"] is None
    assert jan["checks"]["rows"][0] == {
        "n": 1,
        "expected": "2027-01-15",
        "landed": False,
        "date": None,
        "amount": None,
        "assumed": False,
        "job": "rent and the bills",
        "job_amount": "4000.00",
    }
    assert jan["savings"][1]["rest"] is True and "no_checks" not in jan["savings"][1]  # unknown until the first check lands
    # a deposit into a card with a payroll word is not a paycheck: only checking counts
    wrong = build_paycheck(
        CFG, FIN, {"accounts": ACCOUNTS, "transactions": [tx(2, "deposit", "9.00", "2027-01-16", "x", "3", "PAYROLL REFUND")]}, date(2027, 1, 20), CARDS
    )
    assert wrong["checks"]["landed"] == 0


def test_a_set_aside_is_a_pot_of_the_months_marked_moved_that_a_booking_draws_from():
    cfg = PaycheckConfig(
        every="biweekly",
        anchor=FIRST,
        lines=[
            PlanLine(name="Trips", group="sinking", monthly=Decimal("600"), match="(?i)travel|airbnb"),
            PlanLine(name="Gifts", group="sinking", monthly=Decimal("160"), match="(?i)gift", since=date(2026, 10, 1), opening=Decimal("300")),
        ],
    )
    rows = [
        tx(1, "withdrawal", "2000.00", "2027-04-02", "3", "9", "AIRBNB", "Travel"),
        tx(2, "withdrawal", "250.00", "2027-06-10", "3", "9", "UNITED AIRLINES", "Travel"),
        tx(3, "withdrawal", "900.00", "2027-07-03", "3", "9", "GIFT SHOP", "Gifts"),
    ]
    # Anthony moved the trips money five months out of seven (skipped March and July), the gifts money every month so far
    moves = {
        "Trips": dict.fromkeys(("2027-01", "2027-02", "2027-04", "2027-05", "2027-06"), "600.00"),
        "Gifts": dict.fromkeys(("2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06", "2027-07"), "160.00"),
    }
    out = build_paycheck(cfg, FIN, {"accounts": ACCOUNTS, "transactions": rows}, date(2027, 7, 10), CARDS, moves)
    trips, gifts = out["lines"]
    # trips: 5 x 600 = 3000 in, 2250 out, 750 in the pot, July not moved yet
    assert (trips["funded"], trips["months_moved"], trips["drawn"], trips["balance"], trips["status"], trips["moved_this_month"]) == (
        "3000.00",
        5,
        "2250.00",
        "750.00",
        "ok",
        False,
    )
    # the pot says what it paid for, newest first, and which months went in
    assert trips["paid"] == [
        {"date": "2027-06-10", "description": "UNITED AIRLINES", "amount": "250.00"},
        {"date": "2027-04-02", "description": "AIRBNB", "amount": "2000.00"},
    ]
    assert trips["moves"][:2] == [{"month": "2027-06", "amount": "600.00"}, {"month": "2027-05", "amount": "600.00"}] and len(trips["moves"]) == 5
    # gifts: 300 opening + 10 x 160 = 1900 in, 900 out this month, 1000 left
    assert (gifts["funded"], gifts["drawn"], gifts["balance"], gifts["spent"], gifts["status"], gifts["moved_this_month"]) == (
        "1900.00",
        "900.00",
        "1000.00",
        "900.00",
        "ok",
        True,
    )
    assert out["totals"]["set_aside"] == "760.00" and out["totals"]["set_aside_moved"] == "160.00"
    # nothing marked: nothing in the pot, however many months have passed; the booking takes it negative and it says so
    bare = build_paycheck(cfg, FIN, {"accounts": ACCOUNTS, "transactions": rows}, date(2027, 7, 10), CARDS, {})
    assert bare["lines"][0]["funded"] == "0.00" and bare["lines"][0]["balance"] == "-2250.00" and bare["lines"][0]["status"] == "short"
    assert bare["lines"][1]["funded"] == "300.00"  # the opening amount still counts
    # the amount recorded at the time stands even if the line changes later
    later = PaycheckConfig(**{**cfg.model_dump(), "lines": [{**cfg.lines[0].model_dump(), "monthly": Decimal("900")}, cfg.lines[1].model_dump()]})
    again = build_paycheck(later, FIN, {"accounts": ACCOUNTS, "transactions": rows}, date(2027, 7, 10), CARDS, moves)
    assert again["lines"][0]["funded"] == "3000.00" and again["totals"]["set_aside"] == "1060.00"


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
    assert data["saved"] is True and data["every"] == "semimonthly"
    assert [line["monthly"] for line in data["lines"]] == ["4100.00", "240.00"]
    assert data["plan"]["lines"][1] == {"name": "Fun", "group": "envelope", "monthly": "240", "match": "", "note": "", "since": None, "opening": "0"}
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


def test_marking_a_months_contribution_as_moved_fills_the_pot(client):
    data = client.get("/api/finance/paycheck").json()["data"]
    month = data["month"]["key"]
    trips = next(line for line in data["lines"] if line["name"] == "Trips")
    assert trips["moved_this_month"] is False
    opening = money(trips["funded"])
    monthly = money(trips["monthly"])
    r = client.post("/api/finance/paycheck/pot", json={"name": "Trips", "month": month, "moved": True})
    assert r.status_code == 200 and r.json()["months"] == {month: f"{monthly:.2f}"}  # no amount given: the line's monthly amount
    # an amount of his own replaces it, and the row says what went in
    r = client.post("/api/finance/paycheck/pot", json={"name": "Trips", "month": month, "moved": True, "amount": "250"})
    assert r.status_code == 200 and r.json()["months"] == {month: "250.00"}
    row = next(line for line in client.get("/api/finance/paycheck").json()["data"]["lines"] if line["name"] == "Trips")
    assert row["moved_this_month"] is True and row["moved_amount"] == "250.00" and money(row["funded"]) == opening + Decimal("250")
    assert client.post("/api/finance/paycheck/pot", json={"name": "Trips", "month": month, "moved": True, "amount": "-5"}).status_code == 422
    r = client.post("/api/finance/paycheck/pot", json={"name": "Trips", "month": month, "moved": True})
    assert r.json()["months"] == {month: f"{monthly:.2f}"}
    trips = next(line for line in client.get("/api/finance/paycheck").json()["data"]["lines"] if line["name"] == "Trips")
    assert trips["moved_this_month"] is True and money(trips["funded"]) == opening + monthly
    # an earlier month can be marked too, and unmarking takes it back out
    amt = f"{monthly:.2f}"
    assert client.post("/api/finance/paycheck/pot", json={"name": "Trips", "month": "2026-11", "moved": True}).json()["months"] == {month: amt, "2026-11": amt}
    assert client.post("/api/finance/paycheck/pot", json={"name": "Trips", "month": month, "moved": False}).json()["months"] == {"2026-11": amt}
    assert client.post("/api/finance/paycheck/pot", json={"name": "Trips", "month": "2026-13", "moved": True}).status_code == 400
    assert client.post("/api/finance/paycheck/pot", json={"name": "Rent", "month": month, "moved": True}).status_code == 404  # a bill is not a pot
    assert client.post("/api/finance/paycheck/pot", json={"name": "Nope", "month": month, "moved": True}).status_code == 404


def test_a_check_not_landed_counts_at_the_expected_take_home_and_the_last_transfer_is_the_target():
    cfg = PaycheckConfig(
        every="biweekly",
        anchor=FIRST,
        check=Decimal("4390"),
        lines=[
            PlanLine(name="Rent", group="fixed", monthly=Decimal("4000"), match="(?i)rent"),
            PlanLine(name="Food", group="envelope", monthly=Decimal("500"), match="(?i)food"),
        ],
        savings=[PlanTransfer(name="Marcus", amount=Decimal("835")), PlanTransfer(name="Brokerage", amount=Decimal("0"))],
    )
    # February 2027: checks on the 12th and 26th; none landed yet on the 5th, and the last check ever seen was a smaller one
    rows = [tx(1, "deposit", "2190.00", "2026-12-18", "9", "1", "OLD JOB PAYROLL", "")]
    out = build_paycheck(cfg, FIN, {"accounts": ACCOUNTS, "transactions": rows}, date(2027, 2, 5), CARDS)
    assert out["checks"]["income"] == "0.00" and out["checks"]["projected_income"] == "8780.00"
    assert [r["amount"] for r in out["checks"]["rows"]] == ["4390.00", "4390.00"] and all(r["assumed"] for r in out["checks"]["rows"])
    # 8780 - 4000 - 500 = 4280 to savings; Marcus takes 835; brokerage is the number the plan leaves
    assert out["totals"]["to_savings"] == "4280.00" and out["totals"]["projected"] is True
    assert out["savings"][-1] == {"name": "Brokerage", "amount": "3445.00", "note": "", "rest": True}
    # a real check replaces the expectation for that slot only
    rows.append(tx(2, "deposit", "4512.00", "2027-02-12", "9", "1", "PALANTIR PAYROLL", ""))
    out = build_paycheck(cfg, FIN, {"accounts": ACCOUNTS, "transactions": rows}, date(2027, 2, 15), CARDS)
    assert out["checks"]["income"] == "4512.00" and out["checks"]["projected_income"] == "8902.00"
    # with no expected amount set, the last check seen stands in, as before
    bare = PaycheckConfig(**{**cfg.model_dump(), "check": None})
    out = build_paycheck(bare, FIN, {"accounts": ACCOUNTS, "transactions": rows[:1]}, date(2027, 2, 5), CARDS)
    assert out["checks"]["projected_income"] == "4380.00"
    # the brokerage budget is the plan's number, not the month's luck: a smaller real check changes "Checks in" and
    # "to savings", not the budget
    small = [rows[0], tx(3, "deposit", "2190.00", "2027-02-12", "9", "1", "PALANTIR PAYROLL", "")]
    out = build_paycheck(cfg, FIN, {"accounts": ACCOUNTS, "transactions": small}, date(2027, 2, 15), CARDS)
    assert out["totals"]["to_savings"] == "2080.00" and out["savings"][-1]["amount"] == "3445.00"
    # before the first pay date: the checks that came still count (the old job's), and with none at all there is no number
    early = PaycheckConfig(**{**cfg.model_dump(), "anchor": date(2027, 3, 12)})
    out = build_paycheck(early, FIN, {"accounts": ACCOUNTS, "transactions": rows}, date(2027, 2, 15), CARDS)
    assert out["checks"]["expected"] == 0 and out["checks"]["landed"] == 1 and out["savings"][-1]["amount"] == "-945.00"
    out = build_paycheck(early, FIN, {"accounts": ACCOUNTS, "transactions": []}, date(2027, 2, 15), CARDS)
    assert out["savings"][-1] == {"name": "Brokerage", "amount": "0.00", "note": "", "rest": True, "no_checks": True}
    # a plan that does not add up goes negative rather than hiding
    short = PaycheckConfig(**{**cfg.model_dump(), "check": Decimal("2000")})
    out = build_paycheck(short, FIN, {"accounts": ACCOUNTS, "transactions": rows[:1]}, date(2027, 2, 5), CARDS)
    assert out["totals"]["to_savings"] == "-500.00" and out["savings"][-1]["amount"] == "-1335.00"
