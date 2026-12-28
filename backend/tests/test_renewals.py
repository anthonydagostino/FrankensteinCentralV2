"""Documents and renewals: the seed, the dates, Renewed rolling forward, the routes and the chips."""

from __future__ import annotations

from datetime import date

import pytest

from app.config_loader import RenewalConfig
from app.db import Database
from app.services.attention import build_attention
from app.services.renewals import Renewals, add_months, chips, due_words
from app.util import utcnow

from .conftest import api_client

TODAY = date(2026, 12, 28)


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    return api_client(tmp_path_factory, load=(), login=True)


def test_add_months_clamps_to_the_end_of_the_month():
    assert add_months(date(2027, 1, 31), 1) == date(2027, 2, 28)
    assert add_months(date(2028, 1, 31), 1) == date(2028, 2, 29)
    assert add_months(date(2026, 12, 28), 12) == date(2027, 12, 28)
    assert add_months(date(2026, 11, 30), 3) == date(2027, 2, 28)


def test_seed_once_and_the_statuses(tmp_path):
    db = Database(tmp_path / "r.db")
    r = Renewals(db)
    seeds = [
        RenewalConfig(key="passport", name="Passport", due=date(2031, 6, 1), every_months=120, unsure=True),
        RenewalConfig(key="lease", name="Lease ends", due=date(2027, 1, 20), every_months=12, note="Give notice"),
        RenewalConfig(key="fee", name="Card fee", due=date(2027, 2, 14), every_months=12),
        RenewalConfig(key="old", name="Old thing", due=date(2026, 12, 20), every_months=0),
    ]
    assert r.seed_config(seeds) == 4
    assert r.seed_config(seeds) == 0
    lease = next(i for i in r.all(TODAY) if i["key"] == "lease")
    r.delete(lease["id"])
    assert r.seed_config(seeds) == 0, "a deleted seed stays deleted"
    by_key = {i["key"]: i for i in r.all(TODAY)}
    assert by_key["passport"]["status"] == "ok" and by_key["passport"]["unsure"]
    assert by_key["fee"]["status"] == "soon" and by_key["fee"]["days_until"] == 48
    assert by_key["old"]["status"] == "overdue" and by_key["old"]["days_until"] == -8
    assert [i["key"] for i in r.all(TODAY)] == ["old", "fee", "passport"], "soonest first"
    s = r.summary(TODAY)
    assert s["counts"] == {"overdue": 1, "urgent": 0, "soon": 1, "unsure": 1}


def test_untouched_seeds_follow_the_config_and_edited_ones_keep_their_values(tmp_path):
    db = Database(tmp_path / "r.db")
    r = Renewals(db)
    first = [
        RenewalConfig(key="passport", name="Passport", due=date(2031, 6, 1), every_months=120, unsure=True),
        RenewalConfig(key="lease", name="Lease ends", due=date(2027, 8, 31), every_months=12),
        RenewalConfig(key="fee", name="Card fee", due=date(2027, 2, 1), every_months=12),
    ]
    r.seed_config(first)
    by_key = {i["key"]: i for i in r.all(TODAY)}
    r.update(by_key["lease"]["id"], {"due": "2027-10-15"}, today=TODAY)  # Anthony set the real date
    r.renew(by_key["fee"]["id"], TODAY)  # and renewed the fee early
    second = [
        RenewalConfig(key="passport", name="Passport", due=date(2031, 6, 1), every_months=120, note="Inside the cover"),  # now a real default
        RenewalConfig(key="lease", name="Lease ends", due=date(2027, 7, 1), every_months=12),
        RenewalConfig(key="fee", name="Card fee", due=date(2027, 2, 1), every_months=12),
    ]
    assert r.seed_config(second) == 0, "nothing new is added"
    by_key = {i["key"]: i for i in r.all(TODAY)}
    assert not by_key["passport"]["unsure"] and by_key["passport"]["note"] == "Inside the cover", "the untouched row followed the config"
    assert by_key["lease"]["due"] == "2027-10-15", "the edited row kept Anthony's date"
    assert by_key["fee"]["due"] == "2028-02-01", "the renewed row kept its roll"


def test_renewed_rolls_forward_and_finishes_a_one_off(tmp_path):
    r = Renewals(Database(tmp_path / "r.db"))
    fee = r.add({"name": "Card fee", "due": "2025-02-14", "every_months": 12}, today=TODAY)
    assert fee["status"] == "overdue"
    fee = r.renew(fee["id"], TODAY)
    assert fee["due"] == "2027-02-14" and fee["status"] == "soon" and fee["renewed_at"], "as many periods as it takes to land in the future"
    once = r.add({"name": "Send the form", "due": "2027-01-05", "every_months": 0}, today=TODAY)
    once = r.renew(once["id"], TODAY)
    assert once["done"] and once["status"] == "done"
    assert r.all(TODAY)[-1]["id"] == once["id"], "done sinks to the bottom"
    once = r.reopen(once["id"], TODAY)
    assert not once["done"] and once["status"] == "urgent"
    # a date set by hand is the real one
    unsure = r.add({"name": "Passport", "due": "2031-06-01", "every_months": 120, "unsure": True}, today=TODAY)
    unsure = r.update(unsure["id"], {"due": "2031-08-09"}, today=TODAY)
    assert not unsure["unsure"] and unsure["due"] == "2031-08-09"
    with pytest.raises(ValueError):
        r.add({"name": "", "due": "2027-01-01"})
    with pytest.raises(ValueError):
        r.add({"name": "x", "due": "soon"})
    with pytest.raises(ValueError):
        r.update(fee["id"], {"url": "ftp://x"})
    with pytest.raises(KeyError):
        r.renew(999, TODAY)


def test_words_and_chips():
    item = {"name": "Lease ends", "due": "2027-01-09", "days_until": 12, "status": "urgent", "done": False, "unsure": False, "note": "Give notice."}
    assert due_words(item) == "in 12 days, Jan 9"
    assert due_words({**item, "days_until": 0}) == "today"
    assert due_words({**item, "days_until": -3, "due": "2026-12-25"}) == "3 days ago, Dec 25"
    summary = {
        "items": [
            item,
            {**item, "name": "Passport", "unsure": True},
            {**item, "name": "Card fee", "status": "soon", "days_until": 48, "due": "2027-02-14", "note": ""},
            {**item, "name": "Old thing", "status": "overdue", "days_until": -8, "due": "2026-12-20"},
            {**item, "name": "Far", "status": "ok", "days_until": 300},
            {**item, "name": "Done", "status": "done", "done": True},
        ]
    }
    out = chips(summary)
    assert [c["title"] for c in out] == ["Old thing was due Dec 20", "Lease ends: renew by Jan 9", "Card fee: renew by Feb 14"]
    assert [c["severity"] for c in out] == ["warning", "warning", "info"]
    assert out[1]["detail"] == "in 12 days. Give notice."
    assert chips(None) == []


def test_routes_and_the_attention_chip(client):
    r = client.post("/api/renewals", json={"name": "Lease ends", "due": "2027-01-15", "every_months": 12, "note": "Give notice"})
    assert r.status_code == 200 and r.json()["item"]["name"] == "Lease ends"
    item_id = r.json()["item"]["id"]
    env = client.get("/api/renewals").json()
    assert env["module"] == "renewals" and env["status"] == "ok"
    assert any(i["id"] == item_id for i in env["data"]["items"])
    assert client.patch(f"/api/renewals/{item_id}", json={"note": "Give notice by mail"}).json()["item"]["note"] == "Give notice by mail"
    assert client.post(f"/api/renewals/{item_id}/renew").json()["item"]["due"] == "2028-01-15", "renewed early still moves a year on"
    assert client.post("/api/renewals", json={"name": "", "due": "2027-01-15"}).status_code == 400
    assert client.delete(f"/api/renewals/{item_id}").json()["ok"]
    assert client.delete(f"/api/renewals/{item_id}").status_code == 404
    state = client.app.state.fc
    fake = {"items": [{"name": "Lease ends", "due": "2027-01-09", "days_until": 12, "status": "urgent", "done": False, "unsure": False, "note": ""}]}
    out = build_attention(state.cache, None, None, utcnow(), None, None, None, None, None, None, None, fake)
    chip = next(c for c in out if c["source"] == "renewals")
    assert chip["title"] == "Lease ends: renew by Jan 9" and chip["severity"] == "warning" and chip["icon"] == "calendar-clock" and chip["link"] == "/life"
