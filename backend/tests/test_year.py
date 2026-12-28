"""The year card: a planned year swept day by day, the counts against the month's plan, the two sides of the savings
account, the edges of the year, and the rule that unknown is null and never zero."""

from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.config_loader import FinanceConfig, PaycheckConfig, PlanLine, PlanTransfer
from app.integrations.firefly import window_start
from app.services.paycheck import build_paycheck, month_bounds, pay_dates
from app.services.year import build_year
from app.util import money, shown_years

from .conftest import api_client

FIN = FinanceConfig(checking_match="(?i)santander", savings_match="(?i)marcus")
CARDS = {"3"}
CFG = PaycheckConfig(
    every="biweekly",
    anchor=date(2027, 1, 15),
    check=Decimal("4000"),
    match="(?i)payroll",
    lines=[
        PlanLine(name="Rent", group="fixed", monthly=Decimal("3000"), match="(?i)rent"),
        PlanLine(name="Groceries", group="envelope", monthly=Decimal("500"), match="(?i)grocer"),
        PlanLine(name="Trips", group="sinking", monthly=Decimal("300"), match="(?i)travel"),
        PlanLine(name="Gifts", group="sinking", monthly=Decimal("50"), match="(?i)gift"),
    ],
    savings=[PlanTransfer(name="HYSA (Marcus)", amount=Decimal("800")), PlanTransfer(name="Brokerage", amount=Decimal("0"), account="Fidelity")],
    quarterly=[PlanTransfer(name="Roth", amount=Decimal("1800")), PlanTransfer(name="Brokerage", amount=Decimal("2000"))],
    quarterly_match="(?i)quarterly award",
)


def accounts(checking="5000.00", marcus="10000.00", fidelity="2000.00", owed="-400.00"):
    return [
        {"id": "1", "name": "Santander", "type": "asset", "role": "defaultAsset", "balance": checking},
        {"id": "2", "name": "Marcus Savings", "type": "asset", "role": "savingAsset", "balance": marcus},
        {"id": "3", "name": "Platinum Card", "type": "asset", "role": "ccAsset", "balance": owed},
        {"id": "4", "name": "Fidelity Brokerage", "type": "asset", "role": "sharedAsset", "balance": fidelity},
    ]


_ids = iter(range(1, 10**6))


def tx(kind, amount, day, src, dst, desc, cat="", dest_name=""):
    return {
        "journal_id": next(_ids),
        "type": kind,
        "amount": str(amount),
        "date": str(day),
        "source_id": src,
        "destination_id": dst,
        "destination_name": dest_name,
        "description": desc,
        "category_name": cat,
    }


pay = lambda day, amount="4000": tx("deposit", amount, day, "9", "1", "PALANTIR PAYROLL")  # noqa: E731
move = lambda day, amount, to="2": tx("transfer", amount, day, "1", to, "Transfer")  # noqa: E731


def snap(day, total):
    return [{"date": day, "account_id": "1", "type": "asset", "balance": total, "include": 1}]


def year(today, rows=(), cfg=CFG, moves=None, snaps=(), which=None, accts=None):
    return build_year(today, cfg, FIN, {"accounts": accts or accounts(), "transactions": list(rows)}, list(snaps), CARDS, moves or {}, which)


def by_name(out):
    return {p["name"]: p for p in out["places"]}


def planned_year():
    """2027 exactly as planned: every check on its day, every bill and envelope spent, every pot and transfer made on the last day."""
    rows, moves = [pay(d) for d in pay_dates(CFG, date(2027, 1, 1), date(2027, 12, 31))], {"Trips": {}, "Gifts": {}}
    rows += [tx("deposit", "3800", d, "9", "1", "PALANTIR QUARTERLY AWARD PAYROLL") for d in ("2027-04-15", "2027-07-15", "2027-10-15")]
    for m in range(1, 13):
        start, end = month_bounds(date(2027, m, 1))
        n = len(pay_dates(CFG, start, end))
        rows += [tx("withdrawal", "3000", start, "1", "50", "RENT"), tx("withdrawal", "500", start, "3", "51", "WEGMANS", "Groceries")]
        rows += [move(end, 800 + 350), move(end, 4000 * n - 3000 - 500 - 350 - 800, "4")]
        moves["Trips"][f"2027-{m:02d}"], moves["Gifts"][f"2027-{m:02d}"] = "300.00", "50.00"
    rows += [move(d, 2000, "4") for d in ("2027-04-15", "2027-07-15", "2027-10-15")]
    return rows, moves


def test_a_year_that_goes_to_plan_projects_the_same_december_31_every_single_day():
    rows, moves = planned_year()
    day = date(2027, 1, 1)
    seen = 0
    while day.year == 2027:
        landed = [r for r in rows if r["date"] <= day.isoformat()]
        ticked = {k: {m: a for m, a in v.items() if month_bounds(date.fromisoformat(m + "-01"))[1] <= day} for k, v in moves.items()}
        # checking follows the rows, so the net worth projection is swept as well: money kept only moves between accounts
        cash = sum((money(r["amount"]) for r in landed if r["type"] == "deposit"), Decimal(0)) - sum(
            (money(r["amount"]) for r in landed if r["type"] == "withdrawal"), Decimal(0)
        )
        out = year(day, landed, moves=ticked, accts=accounts(checking=str(cash), marcus="0", fidelity="0", owed="0"))
        assert out["earned"]["projected"] == "115400.00", day  # 26 checks at 4,000 and 3 lumps at 3,800
        # 104,000 minus 42,000 of rent and groceries, plus the 2,000 of each lump that goes to the brokerage
        assert out["kept"]["projected"] == "68000.00", day
        assert out["net_worth"]["projected"] == "73400.00", day
        months = out["months"]
        assert [m["earned"] is not None for m in months] == [i < day.month for i in range(12)]
        assert [m["earned_projected"] is not None for m in months] == [i + 1 >= day.month for i in range(12)]
        ahead = [money(m["earned_projected"]) for m in months[day.month - 1 :]]
        assert ahead == sorted(ahead) and money(months[day.month - 1]["earned"]) == money(out["earned"]["total"])
        assert months[-1]["kept_projected"] == out["kept"]["projected"]
        day += timedelta(days=1)
        seen += 1
    assert seen == 365
    end = year(date(2027, 12, 31), rows, moves=moves)
    assert end["earned"]["total"] == "115400.00" and end["earned"]["lumps"] == 3 and end["earned"]["checks"] == 26
    assert end["kept"]["total"] == "68000.00" and end["kept"]["pct"] == 59
    places = by_name(end)
    assert places["HYSA (Marcus)"]["total"] == "9600.00" and places["Trips"]["total"] == "3600.00" and places["Gifts"]["total"] == "600.00"
    assert places["Brokerage"]["total"] == "54200.00" and all(p["months_moved"] == 12 for p in end["places"])
    assert end["first_pay"] == "2027-01-15"


def test_where_it_went_agrees_with_the_twelve_monthly_cards():
    rows = [
        tx("withdrawal", "3000", "2027-02-01", "1", "50", "RENT"),
        tx("withdrawal", "120.55", "2027-02-04", "3", "51", "WEGMANS", "Groceries"),
        tx("deposit", "20.55", "2027-02-09", "51", "3", "WEGMANS REFUND", "Groceries"),
        tx("withdrawal", "700", "2027-03-02", "3", "52", "AIRBNB", "Travel"),
        tx("withdrawal", "90", "2027-01-05", "3", "52", "JETBLUE", "Travel"),  # before the pots started: no pot paid for it
        tx("withdrawal", "33", "2027-04-07", "3", "53", "MYSTERY"),
        tx("transfer", "900", "2027-04-20", "1", "3", "AMEX PAYMENT"),
        pay("2027-02-12"),
    ]
    out = year(date(2027, 12, 31), rows)
    data = {"accounts": accounts(), "transactions": rows}
    monthly = [build_paycheck(CFG, FIN, data, month_bounds(date(2027, m, 1))[1], CARDS) for m in range(1, 13)]
    where = out["where"]
    assert money(where["unmatched"]["amount"]) == sum(money(x["totals"]["unplanned"]) for x in monthly) == Decimal("123.00")
    assert where["unmatched_count"] == sum(x["totals"]["unplanned_count"] for x in monthly) == 2
    assert money(where["spend"]["amount"]) == sum(money(x["totals"]["spent"]) for x in monthly) == Decimal("100.00")
    assert where["bills"] == {"amount": "3000.00", "pct": 75} and where["from_pots"] == "700.00"
    assert where["savings"]["amount"] == "0.00" and where["set_aside"]["amount"] == "0.00"


def test_one_transfer_to_the_savings_account_covers_the_pots_inside_it_and_is_counted_once():
    rows = [pay("2027-01-15"), pay("2027-02-12"), move("2027-01-30", 1150), move("2027-02-27", 800)]
    moves = {"Trips": {"2027-01": "300.00", "2026-12": "999.00", "2027-09": "999.00"}, "Gifts": {"2027-01": "50.00"}}
    out = year(date(2027, 3, 10), rows, moves=moves)
    places = by_name(out)
    assert out["kept"]["total"] == "1950.00" and out["kept"]["pct"] == 24
    assert places["HYSA (Marcus)"]["total"] == "1600.00" and places["Trips"]["total"] == "300.00"  # last year and next autumn do not count
    assert sum(money(p["total"]) for p in out["places"]) == Decimal("1950.00")
    assert places["Trips"]["dots"] == ["moved", "skipped", "open", *["ahead"] * 9]
    assert (places["Trips"]["months_moved"], places["Trips"]["months_skipped"]) == (1, 1)
    assert [m["kept"] for m in out["months"][:3]] == ["1150.00", "1950.00", "1950.00"] and out["pots_unbacked"] == "0.00"
    # pots marked for more than the account ever received: the card says by how much
    short = year(date(2027, 3, 10), [move("2027-01-30", 100)], moves=moves)
    assert short["kept"]["total"] == "350.00" and short["pots_unbacked"] == "250.00"
    assert by_name(short)["HYSA (Marcus)"]["total"] == "0.00"


def test_an_account_not_named_reads_not_tracked_and_never_zero():
    cfg = CFG.model_copy(update={"savings": [CFG.savings[0], PlanTransfer(name="Brokerage", amount=Decimal("0"))]})
    rows = [pay("2027-02-12"), move("2027-02-20", 500, "4")]
    out = year(date(2027, 3, 1), rows, cfg)
    row = by_name(out)["Brokerage"]
    assert row["tracked"] is False and row["total"] is None and row["projected"] is None and row["months_moved"] is None and row["dots"] == []
    assert out["kept"]["not_tracked"] == ["Brokerage"] and out["kept"]["total"] == "0.00"
    # a name Firefly does not know tracks payees of that name only; a feed that could not pair the move books a withdrawal
    cfg = CFG.model_copy(update={"savings": [CFG.savings[0], PlanTransfer(name="Brokerage", amount=Decimal("0"), account="Schwab")]})
    rows = [pay("2027-02-12"), tx("withdrawal", "500", "2027-02-20", "1", "77", "ACH", dest_name="Charles Schwab")]
    out = year(date(2027, 3, 1), rows, cfg)
    assert by_name(out)["Brokerage"]["total"] == "500.00" and out["where"]["unmatched_count"] == 0  # kept, so not spending
    # two lines on one account: the second cannot be told apart
    cfg = CFG.model_copy(update={"savings": [CFG.savings[0], PlanTransfer(name="Emergency", amount=Decimal("1"), account="Marcus Savings")]})
    assert by_name(year(date(2027, 3, 1), [], cfg))["Emergency"]["reason"] == "shares its account with the line above"


def test_checks_early_late_missing_and_the_old_job():
    old = tx("deposit", "2200", "2027-01-04", "9", "1", "OLD JOB PAYROLL")
    out = year(date(2027, 1, 14), [old, pay("2027-01-14")])  # a day early: still the check of the 15th
    assert out["earned"]["total"] == "6200.00" and out["earned"]["checks_ahead"] == 25
    assert year(date(2027, 1, 18), [old])["earned"]["checks_ahead"] == 26  # late, still expected
    assert year(date(2027, 1, 22), [old])["earned"]["checks_ahead"] == 25  # never came: let go, not counted forever
    # a bigger real check does not change the ones still to come
    assert year(date(2027, 1, 20), [pay("2027-01-15", "4500")])["earned"]["projected"] == "115900.00"


def test_unknown_is_null():
    bare = CFG.model_copy(update={"check": None})
    out = year(date(2027, 1, 10), cfg=bare)
    assert out["earned"]["projected"] is None and out["kept"]["projected"] is None and out["net_worth"]["projected"] is None
    out = year(date(2027, 3, 10), [pay("2027-02-12")], CFG.model_copy(update={"anchor": None}))
    assert out["earned"]["total"] == "4000.00" and out["earned"]["projected"] is None and out["first_pay"] is None
    no_pattern = year(date(2027, 5, 10), cfg=CFG.model_copy(update={"quarterly_match": ""}))
    assert no_pattern["earned"]["lumps_tracked"] is False and no_pattern["earned"]["lumps_ahead"] == 2  # April's is past and cannot be seen


def test_net_worth_change_is_from_the_first_snapshot_of_the_year():
    out = year(date(2027, 6, 1), snaps=[*snap("2026-12-31", "1"), *snap("2027-01-01", "15000"), *snap("2027-06-01", "9")])
    assert out["net_worth"]["change"] == "1600.00" and out["net_worth"]["from_start"] is True  # 16,600 today, live
    out = year(date(2027, 6, 1), snaps=snap("2027-03-03", "20000"))
    assert out["net_worth"]["change"] == "-3400.00" and out["net_worth"]["since"] == "2027-03-03" and out["net_worth"]["from_start"] is False
    assert year(date(2027, 6, 1), snaps=snap("2027-06-01", "5"))["net_worth"]["change"] is None  # the first reading is today's
    assert year(date(2027, 6, 1))["net_worth"]["change"] is None


def test_january_first_and_the_year_that_just_ended():
    rows = [tx("deposit", "2200", "2026-12-18", "9", "1", "OLD JOB PAYROLL"), move("2026-12-20", 300)]
    snaps = [*snap("2026-11-20", "14000"), *snap("2026-12-31", "15000"), *snap("2027-01-01", "16600")]
    out = year(date(2027, 1, 1), rows, snaps=snaps)
    assert out["just_started"] is True and out["years"] == [2027, 2026]
    assert out["earned"]["total"] == "0.00" and out["kept"]["total"] == "0.00" and out["kept"]["pct"] is None and out["net_worth"]["change"] == "0.00"
    assert out["earned"]["projected"] == "115400.00"
    past = year(date(2027, 1, 9), rows, snaps=snaps, which=2026)
    assert past["closed"] is True and past["as_of"] == "2026-12-31" and past["just_started"] is False and past["first_pay"] is None
    assert past["earned"]["total"] == "2200.00" and past["kept"]["total"] == "300.00" and past["earned"]["projected"] is None
    assert past["net_worth"]["change"] == "1000.00" and past["net_worth"]["since"] == "2026-11-20" and past["net_worth"]["projected"] is None
    assert by_name(past)["Trips"]["months_skipped"] == 0 and "ahead" not in by_name(past)["Trips"]["dots"]  # no plan yet: nothing was skipped
    assert year(date(2027, 1, 15))["years"] == [2027]


def test_the_last_year_stays_in_the_transaction_window_for_two_weeks():
    assert shown_years(date(2027, 1, 14)) == [2027, 2026] and shown_years(date(2027, 1, 15)) == [2027] == shown_years(date(2027, 2, 3))
    assert window_start(date(2027, 1, 14)) == date(2025, 11, 2) and window_start(date(2027, 1, 15)) == date(2026, 11, 2)


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    return api_client(tmp_path_factory, load=("firefly",), login=True)


def test_route_envelope_plan_edits_and_years(client):
    env = client.get("/api/finance/year").json()
    assert env["status"] == "ok" and env["error"] is None and set(env) >= {"module", "configured", "fetched_at", "stale", "data"}
    data = env["data"]
    assert len(data["months"]) == 12 and by_name(data)["Brokerage"]["tracked"] is False and by_name(data)["HYSA (Marcus)"]["tracked"] is True
    assert client.get("/api/finance/year?year=2019").status_code == 400
    # naming an account on the plan shows at once, not at the next Firefly refresh
    plan = client.get("/api/finance/paycheck").json()["data"]["plan"]
    plan["savings"][-1]["account"] = "Fidelity"
    assert client.put("/api/finance/paycheck", json=plan).status_code == 200
    assert by_name(client.get("/api/finance/year").json()["data"])["Brokerage"]["tracked"] is True
    client.delete("/api/finance/paycheck")
