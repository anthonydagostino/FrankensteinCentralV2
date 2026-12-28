"""Milestones: round numbers, the week's crossings, the lifting counts and streaks, the pot streaks, the route."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.services.milestones import build, crossed_rounds, lifting_milestones, net_worth_milestones, next_round, pot_streaks, short_money

from .conftest import api_client

TODAY = date(2026, 12, 28)


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    return api_client(tmp_path_factory, load=("lockin", "firefly"), login=True)


def series(start: str, days: int, step: str) -> dict:
    first = date.fromisoformat(start)
    return {"series": [{"date": (first + timedelta(days=i)).isoformat(), "net_worth": str(Decimal("40000") + Decimal(step) * i)} for i in range(days)]}


def test_round_numbers():
    assert next_round(Decimal("42000")) == 45000
    assert next_round(Decimal("45000")) == 50000
    assert next_round(Decimal("123456")) == 130000
    assert next_round(Decimal("-3000")) == 0
    assert crossed_rounds(Decimal("44000"), Decimal("51000")) == [45000, 50000]
    assert crossed_rounds(Decimal("51000"), Decimal("44000")) == []
    assert short_money(Decimal("50000")) == "$50k" and short_money(Decimal("1250000")) == "$1.2M" and short_money(Decimal("2500")) == "$2.5k"


def test_net_worth_crossed_this_week_and_the_next_with_a_date():
    # 90 days from 40,000 rising 100 a day: 48,900 today, 45,000 crossed on day 50
    history = series((TODAY - timedelta(days=89)).isoformat(), 90, "100")
    reached, nxt = net_worth_milestones(history, TODAY)
    assert reached == []  # crossed 45k five weeks ago, not this week
    assert (
        nxt[0]["title"] == "$50k net worth" and nxt[0]["detail"] == "$1,100 to go, about 11 days at the last 90 days' pace." and nxt[0]["date"] == "2027-01-08"
    )
    # the same with a jump this week over 50k
    history["series"][-3]["net_worth"] = "50100"
    history["series"][-2]["net_worth"] = "50200"
    history["series"][-1]["net_worth"] = "50300"
    reached, nxt = net_worth_milestones(history, TODAY)
    assert [r["title"] for r in reached] == ["Net worth passed $50k"] and reached[0]["date"] == (TODAY - timedelta(days=2)).isoformat()
    assert nxt[0]["title"] == "$60k net worth"
    # falling: no date
    history = series((TODAY - timedelta(days=89)).isoformat(), 90, "-50")
    _, nxt = net_worth_milestones(history, TODAY)
    assert "no date yet" in nxt[0]["detail"] and nxt[0]["date"] is None
    assert net_worth_milestones(None, TODAY) == ([], [])


def lockin(days: list[str]) -> dict:
    return {"_export": {"sessions": [{"id": str(i), "date": d, "completedAt": f"{d}T18:00:00Z"} for i, d in enumerate(days)], "sets": []}}


def test_lifting_counts_and_week_streak():
    # four a week (Mon to Thu) for 11 weeks ending the week before, then Mon and Tue of this week: 46 lifts, 11-week streak
    today = date(2026, 12, 30)  # a Wednesday
    monday = today - timedelta(days=today.weekday())
    days = []
    for w in range(11, 0, -1):
        start = monday - timedelta(days=7 * w)
        days += [(start + timedelta(days=i)).isoformat() for i in range(4)]
    this_week = [monday.isoformat(), (monday + timedelta(days=1)).isoformat()]
    reached, nxt, streaks = lifting_milestones(lockin(days + this_week), today)
    assert reached == [] and nxt[0]["title"] == "Session 50" and nxt[0]["to_go"] == 4
    assert streaks[0]["title"] == "11 weeks in a row at 4+ lifts" and streaks[0]["detail"] == "2 this week so far."
    # one more full week before, and the 50th session lands on Tuesday
    extra = [(monday - timedelta(days=7 * 12) + timedelta(days=i)).isoformat() for i in range(4)]
    reached, nxt, streaks = lifting_milestones(lockin(extra + days + this_week), today)
    assert [r["title"] for r in reached] == ["Session 50 done"] and reached[0]["date"] == (monday + timedelta(days=1)).isoformat()
    assert nxt[0]["title"] == "Session 100" and streaks[0]["title"] == "12 weeks in a row at 4+ lifts"
    # a week with three lifts breaks the streak
    broken = [d for d in days if d != days[-1]]  # last week has three
    _, _, streaks = lifting_milestones(lockin(broken + this_week), today)
    assert streaks == []
    assert lifting_milestones(None, today) == ([], [], [])


def test_pot_streaks_count_back_from_this_month():
    moves = {
        "Trips": {"2026-12": "300.00", "2026-11": "300.00", "2026-10": "300.00"},
        "Gifts": {"2026-11": "50.00", "2026-10": "50.00", "2026-09": "50.00", "2026-08": "50.00"},
        "Dental": {"2026-12": "200.00"},
        "Skipped": {"2026-12": "0.00", "2026-11": "25.00"},
    }
    out = pot_streaks(moves, TODAY)
    assert [(i["title"], i["detail"]) for i in out] == [
        ("Gifts: 4 months in a row", "Put in every month; this month still to go."),
        ("Trips: 3 months in a row", "Put in every month, this month included."),
    ]


def test_build_marks_new_until_seen_and_the_route(client):
    history = series((TODAY - timedelta(days=89)).isoformat(), 90, "100")
    history["series"][-1]["net_worth"] = "50300"
    out = build(TODAY, history, None, {}, {})
    assert out["reached"][0]["new"] and out["new_count"] == 1
    out = build(TODAY, history, None, {}, {"nw:50000": "2026-12-28"})
    assert not out["reached"][0]["new"] and out["new_count"] == 0
    env = client.get("/api/milestones").json()
    assert env["module"] == "milestones" and env["status"] == "ok"
    data = env["data"]
    assert {i["kind"] for i in data["next"]} == {"net_worth", "lifting"}
    assert data["streaks"] and data["streaks"][0]["kind"] == "lifting"
    assert client.post("/api/milestones/seen", json={"id": "nw:50000"}).json()["ok"]
    assert client.app.state.fc.milestones_seen() == {"nw:50000": client.app.state.fc.milestones_seen()["nw:50000"]}


def test_a_crossing_this_week_is_dated_this_week():
    history = series((TODAY - timedelta(days=89)).isoformat(), 90, "0")
    for p in history["series"]:
        p["net_worth"] = "48000"
    history["series"][3]["net_worth"] = "50500"  # over it once, months ago
    history["series"][-2]["net_worth"] = history["series"][-1]["net_worth"] = "50100"
    reached, _ = net_worth_milestones(history, TODAY)
    assert [r["date"] for r in reached] == [(TODAY - timedelta(days=1)).isoformat()]


def test_a_crawling_a_flat_and_an_almost_there_net_worth():
    start = (TODAY - timedelta(days=89)).isoformat()
    crawl = series(start, 90, "0")
    crawl["series"][-1]["net_worth"] = "40000.01"  # a cent in 90 days: the date would be past the calendar's end
    _, nxt = net_worth_milestones(crawl, TODAY)
    assert "more than ten years away" in nxt[0]["detail"] and nxt[0]["date"] is None
    _, nxt = net_worth_milestones(series(start, 90, "0"), TODAY)
    assert "did not change" in nxt[0]["detail"]
    almost = series(start, 90, "0")
    almost["series"][-1]["net_worth"] = "44999.70"
    _, nxt = net_worth_milestones(almost, TODAY)
    assert nxt[0]["detail"].startswith("$1 to go"), "never $0 to go"
    assert short_money(Decimal("-5000")) == "-$5k"


def test_one_more_lift():
    days = [(TODAY - timedelta(days=30 + i)).isoformat() for i in range(9)]
    assert lifting_milestones(lockin(days), TODAY)[1][0]["detail"].startswith("1 more lift.")
