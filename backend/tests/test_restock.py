"""The restock predictor: things bought on a rhythm, when each is due, the tick, and the chip."""

from __future__ import annotations

from datetime import date, timedelta

from app.main import app
from app.services.attention import build_attention
from app.services.restock import chip_words, detect, due_items, interval_words
from app.util import utcnow

_jid = [1]


def tx(d: date, amount: str, desc: str, cat: str = "Supplements", kind: str = "withdrawal") -> dict:
    _jid[0] += 1
    return {
        "journal_id": _jid[0],
        "group_id": str(_jid[0]),
        "type": kind,
        "date": d.isoformat(),
        "amount": amount,
        "description": desc,
        "source_id": "1",
        "source_name": "Gold",
        "destination_id": "9",
        "destination_name": desc.split(maxsplit=1)[0].title(),
        "category_name": cat,
    }


def every(desc: str, start: date, gaps: list[int], amount: str = "60.00", cat: str = "Supplements") -> list[dict]:
    out = [tx(start, amount, desc, cat)]
    d = start
    for g in gaps:
        d += timedelta(days=g)
        out.append(tx(d, amount, desc, cat))
    return out


TODAY = date(2026, 12, 28)


def test_a_steady_rhythm_is_found_and_dated():
    rows = every("GNC #4471 OCEAN NJ", date(2026, 6, 1), [40, 44, 38, 41, 42])  # last Dec 23, about every 6 weeks
    out = detect(rows, TODAY, labels={"gnc": "Creatine and protein"})
    assert out["totals"] == {"count": 1, "due_count": 0, "overdue_count": 0, "ignored_count": 0}
    item = out["items"][0]
    assert item["name"] == "Creatine and protein" and item["interval_days"] == 41 and item["interval_words"] == "about every 6 weeks"
    assert item["occurrences"] == 6 and item["steady"] is True and item["last_bought"] == "2026-12-23" and item["ticked"] is False
    assert item["next_due"] == "2027-02-02" and item["days_until"] == 36 and item["status"] == "ok"
    assert item["amount"] == "60.00" and item["amount_avg"] == "60.00" and item["category"] == "Supplements" and item["merchant"] == "Gnc"


def test_due_statuses_and_the_faded_cluster():
    base = date(2026, 12, 28)
    # due in 5 days: last bought 25 days ago on a 30 day rhythm
    due = every("HARRYS.COM", base - timedelta(days=25 + 90), [30, 30, 30])
    # overdue by 10 days
    late = every("CVS/PHARMACY #2287", base - timedelta(days=31 + 63), [21, 21, 21])
    # stopped: last bought 200 days ago on a 30 day rhythm; nothing to predict
    gone = every("OLD HABIT STORE", base - timedelta(days=200 + 90), [30, 30, 30])
    out = detect(due + late + gone, TODAY)
    by = {i["key"]: i for i in out["items"]}
    assert by["HARRYS"]["status"] == "due" and by["HARRYS"]["days_until"] == 5
    assert by["CVS PHARMACY"]["status"] == "overdue" and by["CVS PHARMACY"]["days_until"] == -10
    assert "OLD HABIT STORE" not in by
    assert out["items"][0]["key"] == "CVS PHARMACY"  # the most overdue first


def test_what_is_not_a_restock():
    uneven = every("RANDOM SHOP", date(2026, 3, 1), [5, 90, 12, 60])  # no rhythm
    two = every("TWICE ONLY", date(2026, 10, 1), [30])
    weekly = every("CORNER STORE", date(2026, 10, 1), [7, 7, 7, 7, 7])  # under min_days
    sub = every("NETFLIX.COM", date(2026, 8, 1), [30, 30, 30], cat="Subscriptions")  # excluded by category
    dining = every("CHIPOTLE 2210", date(2026, 8, 1), [30, 30, 30], cat="Dining")
    claimed = every("SPOTIFY USA", date(2026, 8, 1), [30, 30, 30], cat="Music")
    deposits = [tx(date(2026, 9, 1) + timedelta(days=30 * i), "60.00", "REFUND SHOP", kind="deposit") for i in range(4)]
    out = detect(uneven + two + weekly + sub + dining + claimed + deposits, TODAY, subscriptions={"SPOTIFY"})
    assert out["items"] == []


def test_the_tick_counts_as_a_purchase_until_firefly_shows_it_and_ignore_hides():
    rows = every("GNC #4471", date(2026, 8, 1), [40, 40])  # last Oct 20, due Nov 29, overdue today
    plain = detect(rows, TODAY)["items"][0]
    assert plain["status"] == "overdue" and plain["ticked"] is False
    ticked = detect(rows, TODAY, bought={"GNC": "2026-12-20"})["items"][0]
    assert ticked["ticked"] is True and ticked["last_bought"] == "2026-12-20" and ticked["next_due"] == "2027-01-29" and ticked["status"] == "ok"
    # a tick older than the newest real purchase is ignored
    stale = detect(rows, TODAY, bought={"GNC": "2026-09-15"})["items"][0]
    assert stale["ticked"] is False and stale["last_bought"] == "2026-10-20"
    out = detect(rows, TODAY, ignored={"GNC"})
    assert out["items"][0]["ignored"] is True and out["totals"] == {"count": 0, "due_count": 0, "overdue_count": 0, "ignored_count": 1}
    assert due_items(out) == [] and due_items(detect(rows, TODAY, bought={"GNC": "2026-12-20"})) == []


def test_words():
    assert interval_words(9) == "every 9 days"
    assert interval_words(21) == "about every 3 weeks"
    assert interval_words(41) == "about every 6 weeks"
    assert interval_words(58) == "about every 2 months"
    assert interval_words(100) == "about every 3 months"
    item = {"name": "Creatine and protein", "next_due": "2027-01-09", "days_until": 5, "status": "due", "interval_words": "about every 6 weeks"}
    assert chip_words(item) == ("Running low: Creatine and protein", "Due about Jan 9 (in 5 days), about every 6 weeks. Tick it on the card when bought.")
    late = {**item, "next_due": "2026-12-22", "days_until": -6, "status": "overdue"}
    assert chip_words(late) == ("Out of Creatine and protein?", "Was due Dec 22, 6 days ago, about every 6 weeks. Tick it on the card when bought.")


def test_route_tick_and_ignore_and_the_chip(client, monkeypatch):
    client.post("/api/auth/login", json={"password": "x"})
    body = client.get("/api/finance/restock").json()
    assert body["module"] == "restock" and body["status"] == "ok"
    items = body["data"]["items"]
    gnc = next(i for i in items if "GNC" in i["key"])
    assert gnc["name"] == "Creatine and protein" and gnc["occurrences"] >= 5 and gnc["steady"] is True
    assert client.post("/api/finance/restock/bought", json={"key": gnc["key"], "bought": True}).status_code == 200
    after = next(i for i in client.get("/api/finance/restock").json()["data"]["items"] if i["key"] == gnc["key"])
    assert after["ticked"] is True and after["last_bought"] == body["data"]["today"]
    client.post("/api/finance/restock/bought", json={"key": gnc["key"], "bought": False})
    again = next(i for i in client.get("/api/finance/restock").json()["data"]["items"] if i["key"] == gnc["key"])
    assert again["ticked"] is False and again["last_bought"] == gnc["last_bought"]
    assert client.post("/api/finance/restock/ignore", json={"key": gnc["key"], "ignore": True}).json()["ignored"] == [gnc["key"]]
    assert next(i for i in client.get("/api/finance/restock").json()["data"]["items"] if i["key"] == gnc["key"])["ignored"] is True
    client.post("/api/finance/restock/ignore", json={"key": gnc["key"], "ignore": False})
    assert client.post("/api/finance/restock/bought", json={"key": "", "bought": True}).status_code == 400
    # the chip: a due item from the view lands in the strip with the tick's instructions
    monkeypatch.setattr("app.services.attention.MAX_ITEMS", 100)
    state = app.state.fc
    fake = {
        "items": [
            {
                "key": "GNC",
                "name": "Creatine and protein",
                "next_due": "2027-01-09",
                "days_until": 5,
                "status": "due",
                "interval_words": "about every 6 weeks",
                "ignored": False,
                "ticked": False,
            }
        ]
    }
    chips = build_attention(state.cache, None, None, utcnow(), None, None, None, None, None, None, fake)
    chip = next(c for c in chips if c["source"] == "restock")
    assert (
        chip["title"] == "Running low: Creatine and protein" and chip["link"] == "/money" and chip["icon"] == "shopping-basket" and chip["severity"] == "info"
    )


def test_the_exclusions_match_words_not_pieces_of_them():
    """Vegas is not gas, Trenton is not rent: only the word itself leaves a merchant out."""
    kept = every("LAS VEGAS VITAMINS", date(2026, 9, 1), [35, 35, 35], cat="Supplements") + every(
        "TRENTON PHARMACY", date(2026, 9, 1), [35, 35, 35], cat="Health"
    )
    left_out = every("PSEG GAS", date(2026, 9, 1), [30, 30, 30], cat="Bills") + every("APARTMENT RENT", date(2026, 9, 1), [30, 30, 30], cat="Home")
    assert {i["name"] for i in detect(kept + left_out, TODAY)["items"]} == {"LAS VEGAS VITAMINS", "TRENTON PHARMACY"}


def test_a_broken_pattern_in_the_config_does_not_take_the_card_down():
    rows = every("GNC #4471", date(2026, 9, 1), [40, 40])
    assert detect(rows, TODAY, labels={"gnc(": "x"}, exclude_match="(oops")["items"][0]["name"] == "GNC #4471"


def test_a_tick_covers_one_round():
    rows = every("GNC #4471", date(2026, 5, 1), [40, 40])  # last Jul 20; ticked in November and never seen in Firefly
    item = detect(rows, TODAY, bought={"GNC": "2026-11-20"})["items"][0]
    assert item["next_due"] == "2026-12-30" and item["status"] == "due"
    assert item["ticked"] is False, "due again: the card offers the tick again"
    assert len(due_items({"items": [item]})) == 1


def test_got_it_to_one_round_does_not_hide_the_next(client):
    state = app.state.fc
    base = {"key": "GNC", "name": "Creatine", "days_until": 5, "status": "due", "interval_words": "about monthly", "ignored": False, "ticked": False}

    def chip(due: str) -> str:
        out = build_attention(state.cache, None, None, utcnow(), restock={"items": [{**base, "next_due": due}]})
        return next(c["id"] for c in out if c["source"] == "restock")

    assert chip("2027-01-09") == chip("2027-01-09") != chip("2027-02-09")
