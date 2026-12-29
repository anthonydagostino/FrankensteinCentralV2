"""The subscription audit: price creep from the history, decisions, the chips and the routes."""

from __future__ import annotations

from datetime import date

import pytest

from app.services.attention import build_attention
from app.services.recurring import detect
from app.services.subscriptions import audit, chips, clean_decision
from app.util import utcnow

from .conftest import api_client
from .test_recurring import monthly

TODAY = date(2026, 10, 20)


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    return api_client(tmp_path_factory, load=("firefly",), login=True)


def test_price_history_and_creep():
    rows = monthly("NETFLIX.COM", "15.49", 10, amounts=["13.99"] * 3 + ["15.49"] * 5 + ["17.99"] * 2) + monthly("SPOTIFY USA", "11.99", 10)
    recurring = detect(rows, TODAY)
    netflix = next(i for i in recurring["items"] if i["key"].startswith("NETFLIX"))
    assert [h["amount"] for h in netflix["price_history"]] == ["13.99", "15.49", "17.99"]
    assert netflix["price_history"][-1]["date"] == "2026-09-03" and netflix["total_paid"] == "155.40"
    out = audit(recurring, {}, TODAY)
    n = next(i for i in out["items"] if i["key"].startswith("NETFLIX"))
    assert n["first_amount"] == "13.99" and n["creep_year"] == "48.00" and n["creep_since"] == "2026-09-03"
    s = next(i for i in out["items"] if i["key"].startswith("SPOTIFY"))
    assert s["creep_year"] == "0.00" and s["creep_since"] is None and s["decision"] is None
    assert out["totals"]["creep_total"] == "48.00" and out["totals"]["creep_count"] == 1 and out["totals"]["undecided"] == 2
    assert out["items"][0]["key"].startswith("NETFLIX"), "the dearest first"


def test_bills_are_left_out():
    from app.config_loader import SubscriptionsConfig
    from app.util import compile_pattern

    rows = (
        monthly("NETFLIX.COM", "17.99", 10)
        + monthly("RENT PAYMENT", "1850.00", 10)
        + monthly("VERIZON WIRELESS", "85.00", 10)
        + monthly("JCP&L ELECTRIC", "90.00", 10, amounts=["60.00", "70.00", "95.00", "120.00", "130.00", "110.00", "80.00", "65.00", "90.00", "100.00"])
    )
    out = audit(detect(rows, TODAY), {}, TODAY, compile_pattern(SubscriptionsConfig().exclude_match))
    assert [i["name"] for i in out["items"]] == ["NETFLIX.COM"], "the rent and the phone by name, the electric by its swing"
    assert len(audit(detect(rows, TODAY), {}, TODAY)["items"]) >= 3, "without the pattern only the varying one is left out"


def test_decisions_sort_and_count():
    rows = monthly("NETFLIX.COM", "17.99", 10) + monthly("SPOTIFY USA", "11.99", 10)
    recurring = detect(rows, TODAY)
    decisions = {
        next(i["key"] for i in recurring["items"] if i["key"].startswith("NETFLIX")): {"decision": "keep"},
        "SPOTIFY": {"decision": "cancel", "by": "2026-10-25"},
    }
    out = audit(recurring, decisions, TODAY)
    assert [i["decision"] for i in out["items"]] == ["cancel", "keep"], "a kept one sinks below the undecided and the cancels"
    spotify = out["items"][0]
    assert spotify["days_to"] == 5 and not spotify["charged_after"]
    assert out["totals"] == {**out["totals"], "keep": 1, "cancel": 1, "cancel_saves": "143.88", "undecided": 0}
    # a charge after the cancel day
    out = audit(recurring, {"SPOTIFY": {"decision": "cancel", "by": "2026-05-01"}}, TODAY)
    assert next(i for i in out["items"] if i["key"] == "SPOTIFY")["charged_after"]


def test_chips_and_clean():
    data = {
        "items": [
            {
                "name": "Spotify",
                "decision": "cancel",
                "by": "2026-10-25",
                "days_to": 5,
                "charged_after": False,
                "annual_cost": "143.88",
                "last_seen": "2026-10-09",
                "next_expected": "2026-11-09",
            },
            {
                "name": "Netflix",
                "decision": "cancel",
                "by": "2026-05-01",
                "days_to": -172,
                "charged_after": True,
                "annual_cost": "215.88",
                "last_seen": "2026-10-03",
                "next_expected": "2026-11-03",
            },
            {
                "name": "Gym",
                "decision": "cancel",
                "by": "2026-12-01",
                "days_to": 42,
                "charged_after": False,
                "annual_cost": "600.00",
                "last_seen": "2026-10-01",
                "next_expected": "2026-11-01",
            },
            {
                "name": "iCloud",
                "decision": "keep",
                "by": None,
                "days_to": None,
                "charged_after": False,
                "annual_cost": "35.88",
                "last_seen": "2026-10-01",
                "next_expected": "2026-11-01",
            },
        ]
    }
    out = chips(data)
    assert [c["title"] for c in out] == ["Netflix charged after its cancel day", "Cancel Spotify by Oct 25"]
    assert out[1]["detail"] == "In 5 days, $143 a year. Next charge expected Nov 9."
    assert chips(None) == []
    assert clean_decision({"decision": "keep", "note": " keep it "}) == {"decision": "keep", "note": "keep it"}
    assert clean_decision({"decision": "cancel", "by": "2026-10-25T00:00:00"}) == {"decision": "cancel", "by": "2026-10-25"}
    assert clean_decision({"decision": None}) is None and clean_decision({"decision": "undecided"}) is None
    with pytest.raises(ValueError):
        clean_decision({"decision": "maybe"})
    with pytest.raises(ValueError):
        clean_decision({"decision": "cancel", "by": "soon"})


def test_routes_and_the_attention_chip(client):
    env = client.get("/api/finance/subscriptions").json()
    assert env["module"] == "subscriptions" and env["status"] == "ok"
    items = env["data"]["items"]
    netflix = next(i for i in items if "NETFLIX" in i["key"])
    assert netflix["creep_year"] == "30.00" and netflix["decision"] is None
    r = client.post(
        "/api/finance/subscriptions/decide", json={"key": netflix["key"], "decision": "cancel", "by": "2027-01-15", "note": "After the last season"}
    )
    assert r.status_code == 200 and r.json()["decision"]["by"] == "2027-01-15"
    after = next(i for i in client.get("/api/finance/subscriptions").json()["data"]["items"] if i["key"] == netflix["key"])
    assert after["decision"] == "cancel" and after["note"] == "After the last season" and after["days_to"] is not None
    assert client.post("/api/finance/subscriptions/decide", json={"key": netflix["key"], "decision": "maybe"}).status_code == 400
    assert client.post("/api/finance/subscriptions/decide", json={"key": netflix["key"], "decision": None}).json()["decision"] is None
    state = client.app.state.fc
    fake = {
        "items": [
            {
                "name": "Spotify",
                "decision": "cancel",
                "by": "2026-10-25",
                "days_to": 2,
                "charged_after": False,
                "annual_cost": "143.88",
                "last_seen": "2026-10-09",
                "next_expected": "2026-11-09",
            }
        ]
    }
    out = build_attention(state.cache, None, None, utcnow(), None, None, None, None, None, None, None, None, fake)
    chip = next(c for c in out if c["source"] == "subscriptions")
    assert chip["title"] == "Cancel Spotify by Oct 25" and chip["icon"] == "scissors" and chip["link"] == "/money" and chip["severity"] == "warning"
