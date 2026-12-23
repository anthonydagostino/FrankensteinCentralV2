"""Discover 5% calendar: quarter math, the activation window, category matching, and what the strip and brief say."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.config_loader import CashbackConfig
from app.services.attention import build_attention
from app.services.brief import build_brief
from app.services.cashback import activation_window, build, category_of, needs_activation, next_quarter_key, quarter_bounds, quarter_key

from .test_brief import cache_with, find, weather

NY = ZoneInfo("America/New_York")
ACCOUNTS = [
    {"id": "1", "name": "Chase Checking", "type": "asset"},
    {"id": "5", "name": "Discover It", "type": "asset"},
    {"id": "4", "name": "Amex Gold", "type": "asset"},
]


def tx(day: str, amount: str, src: str, description: str, category: str | None = None) -> dict:
    return {
        "type": "withdrawal",
        "date": f"{day}T12:00:00-05:00",
        "amount": amount,
        "source_id": src,
        "destination_id": "900",
        "description": description,
        "category": category,
    }


def test_quarters_and_activation_windows_across_a_year():
    for day in (date(2026, 1, 1) + timedelta(days=i) for i in range(365)):
        key = quarter_key(day)
        start, end = quarter_bounds(key)
        assert start <= day <= end and start.day == 1 and (end + timedelta(days=1)).day == 1
        opens, deadline = activation_window(key)
        assert opens == (start - timedelta(days=1)).replace(day=1) and deadline == date(end.year, end.month, 14)
    assert quarter_bounds("2026Q4") == (date(2026, 10, 1), date(2026, 12, 31))
    assert next_quarter_key("2026Q4") == "2027Q1" and next_quarter_key("2026Q2") == "2026Q3"
    assert activation_window("2027Q1") == (date(2026, 12, 1), date(2027, 3, 14))


def test_purchases_match_by_firefly_category_first_then_by_merchant_text():
    cats = ["Grocery stores", "Restaurants", "Utilities"]
    assert category_of(tx("2026-12-20", "50", "5", "WEGMANS OCEAN NJ"), cats) == "Grocery stores"
    assert category_of(tx("2026-12-20", "50", "5", "SOME PLACE", "Dining"), cats) == "Restaurants"
    assert category_of(tx("2026-12-20", "50", "5", "JCP&L ELECTRIC"), cats) == "Utilities"
    assert category_of(tx("2026-12-20", "50", "5", "TARGET 00021", "Shopping"), cats) is None


def test_the_quarter_view_counts_the_card_against_the_cap_and_the_rest_as_missed():
    today = date(2026, 12, 22)
    transactions = [
        tx("2026-12-10", "40.00", "5", "SURF TACO", "Dining"),  # on Discover, in category
        tx("2026-12-11", "900.00", "5", "TICKETMASTER"),  # on Discover, in category
        tx("2026-12-12", "210.00", "4", "BUBBAKOO'S BURRITOS", "Dining"),  # on the Gold: missed
        tx("2026-12-13", "180.00", "1", "JCP&L ELECTRIC", "Utilities"),  # from checking: missed
        tx("2026-12-14", "99.00", "5", "TARGET 00021", "Shopping"),  # not a category this quarter
        tx("2026-09-30", "500.00", "5", "SURF TACO", "Dining"),  # last quarter
        {"type": "transfer", "date": "2026-12-15", "amount": "300", "source_id": "1", "destination_id": "5", "description": "DISCOVER E-PAYMENT"},
    ]
    data = build(CashbackConfig(), ACCOUNTS, transactions, today, {"2026Q4": "2026-09-02T00:00:00Z"})
    assert data["configured"] and data["card"] == {"id": "5", "name": "Discover It"}
    q = data["quarter"]
    assert q["label"] == "Q4 2026" and [c["name"] for c in q["categories"]] == ["Entertainment", "Restaurants", "Utilities"]
    assert q["spent"] == "940.00" and q["cap_left"] == "560.00" and q["cashback"] == "47.00"
    assert q["elsewhere"] == "390.00" and q["elsewhere_missed"] == "15.60"  # 4 points more than the 1% base, inside the cap left
    assert q["activation"] == {
        "opens": "2026-09-01",
        "deadline": "2026-12-14",
        "open": False,
        "days_to_deadline": -8,
        "activated": True,
        "activated_at": "2026-09-02T00:00:00Z",
    }
    nxt = data["next"]
    assert nxt["label"] == "Q1 2027" and nxt["activation"]["open"] and not nxt["activation"]["activated"] and nxt["activation"]["days_to_deadline"] == 82
    assert needs_activation(data)["key"] == "2027Q1"
    # once activated nothing is pending; past the cap the 5% stops counting
    done = build(CashbackConfig(), ACCOUNTS, [*transactions, tx("2026-12-16", "1000", "5", "AMC THEATRES")], today, {"2026Q4": "x", "2027Q1": "y"})
    assert needs_activation(done) is None and done["quarter"]["cashback"] == "75.00" and done["quarter"]["cap_left"] == "0.00"
    # an unknown quarter is said to be unknown, and the calendar can be extended from config
    far = build(CashbackConfig(), ACCOUNTS, [], date(2031, 5, 1), {})
    assert far["quarter"]["known"] is False and needs_activation(far) is None
    extended = build(CashbackConfig(calendar={"2031q2": ["Amazon"]}), ACCOUNTS, [], date(2031, 5, 1), {})
    assert extended["quarter"]["known"] and extended["quarter"]["tip"] == "Use Discover for Amazon"
    # no Discover account in Firefly
    assert build(CashbackConfig(), ACCOUNTS[:1], [], today, {})["configured"] is False


def test_the_strip_and_the_brief_ask_for_activation_then_say_which_card_to_use():
    now = datetime(2026, 12, 22, 8, 0, tzinfo=NY)
    data = build(CashbackConfig(), ACCOUNTS, [tx("2026-12-12", "210.00", "4", "BUBBAKOO'S BURRITOS", "Dining")], now.date(), {})
    chip = next(i for i in build_attention(cache_with(), None, None, now.astimezone(UTC), cashback=data) if i["source"] == "cashback")
    assert chip["title"] == "Activate Discover 5% for Q1 2027" and chip["severity"] == "info" and "last day 2027-03-14" in chip["detail"]
    assert chip["dismissable"]
    # inside two weeks of the deadline it is a warning
    march = datetime(2027, 3, 5, 8, 0, tzinfo=NY)
    late = build(CashbackConfig(), ACCOUNTS, [], march.date(), {})
    chip = next(i for i in build_attention(cache_with(), None, None, march.astimezone(UTC), cashback=late) if i["source"] == "cashback")
    assert chip["severity"] == "warning" and chip["title"] == "Activate Discover 5% for Q1 2027"

    cache = cache_with(weather=weather())
    act = find(build_brief(cache, None, None, [], now.astimezone(UTC), "NYC", cashback=data), "cashback")
    assert act["kind"] == "action" and act["title"] == "Activate Discover 5% for Q1 2027"
    assert act["detail"] == "Grocery stores, home improvement stores and department stores; takes a minute at discover.com, by Mar 14."
    # activated: a note, because dining went on the Gold this quarter
    activated = build(
        CashbackConfig(), ACCOUNTS, [tx("2026-12-12", "210.00", "4", "BUBBAKOO'S BURRITOS", "Dining")], now.date(), {"2026Q4": "x", "2027Q1": "y"}
    )
    note = find(build_brief(cache, None, None, [], now.astimezone(UTC), "NYC", cashback=activated), "cashback")
    assert note["kind"] == "note" and note["title"] == "Use Discover for entertainment, restaurants and utilities"
    assert note["detail"] == "$0 of $1,500 at 5% so far this quarter. $210 in those categories went on other cards."
    # nothing elsewhere and past the first week: silence
    quiet = build(CashbackConfig(), ACCOUNTS, [], now.date(), {"2026Q4": "x", "2027Q1": "y"})
    assert find(build_brief(cache, None, None, [], now.astimezone(UTC), "NYC", cashback=quiet), "cashback") is None
    # the first week of a quarter says it regardless
    oct2 = datetime(2026, 10, 2, 8, 0, tzinfo=NY)
    fresh = build(CashbackConfig(), ACCOUNTS, [], oct2.date(), {"2026Q4": "x"})
    assert find(build_brief(cache, None, None, [], oct2.astimezone(UTC), "NYC", cashback=fresh), "cashback")["kind"] == "note"


def test_the_route_and_the_activate_button(client):
    client.post("/api/auth/login", json={"password": "x"})
    body = client.get("/api/cashback").json()
    assert body["module"] == "cashback" and body["status"] == "ok" and body["data"]["configured"]
    assert body["data"]["card"]["name"] == "Discover It"
    pending = body["data"]["next"] if body["data"]["next"]["activation"]["open"] else body["data"]["quarter"]
    key = pending["key"]
    r = client.post("/api/cashback/activate", json={"quarter": key})
    assert r.status_code == 200 and key in r.json()["activated"]
    after = client.get("/api/cashback").json()["data"]
    assert next(q for q in (after["quarter"], after["next"]) if q["key"] == key)["activation"]["activated"] is True
    assert client.post("/api/cashback/activate", json={"quarter": "nope"}).status_code == 400
    r = client.post("/api/cashback/activate", json={"quarter": key, "activated": False})
    assert key not in r.json()["activated"]
