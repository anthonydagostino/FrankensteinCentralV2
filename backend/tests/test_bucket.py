"""The bucket list: seeding, ordering, the routes, and who may do what."""

from __future__ import annotations

import os

import pytest
from fastapi.testclient import TestClient

from app import auth as authlib
from app.db import Database
from app.main import app, build_state
from app.services.bucket import SEED, BucketList
from app.settings import get_settings


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    state = build_state(get_settings(), db_path=str(tmp_path_factory.mktemp("db") / "bucket.db"))
    app.state.fc = state
    authlib._attempts.clear()  # other modules' logins count against the 5 per minute limiter
    # no lifespan: nothing is fetched, the bucket list needs only the database
    yield TestClient(app)


def test_seeds_once_and_orders_open_before_done(tmp_path):
    db = Database(tmp_path / "b.db")
    bucket = BucketList(db)
    titles = [i["title"] for i in bucket.items()]
    assert titles == SEED
    BucketList(db)  # a second instance does not seed again
    assert len(bucket.items()) == len(SEED)
    first = bucket.items()[0]
    bucket.set_done(first["id"], True)
    items = bucket.items()
    assert items[-1]["id"] == first["id"] and items[-1]["done"] and items[-1]["done_at"]
    assert [i["title"] for i in items[:-1]] == SEED[1:]
    bucket.set_done(first["id"], False)
    assert bucket.items()[0]["id"] == first["id"] and bucket.items()[0]["done_at"] is None


def test_seed_offers_new_titles_once_and_respects_deletions(tmp_path):
    db = Database(tmp_path / "b.db")
    bucket = BucketList(db)
    # a seeded item that was deleted stays deleted on the next start
    bucket.delete(bucket.items()[-1]["id"])
    BucketList(db)
    assert len(bucket.items()) == len(SEED) - 1
    # a title added to the seed later lands once, after the existing rows
    import app.services.bucket as mod

    mod.SEED.append("Late addition")
    try:
        BucketList(db)
        BucketList(db)
        rows = bucket.items()
        late = next(r for r in rows if r["title"] == "Late addition")
        assert late["position"] == max(r["position"] for r in rows if r["id"] != late["id"]) + 1
        assert sum(1 for r in rows if r["title"] == "Late addition") == 1
    finally:
        mod.SEED.pop()


def test_add_rename_delete_and_validation(tmp_path):
    bucket = BucketList(Database(tmp_path / "b.db"))
    added = bucket.add("  Katz's   Deli ")
    assert added["title"] == "Katz's Deli" and added["position"] == len(SEED)
    assert bucket.rename(added["id"], "Katz's Delicatessen")["title"] == "Katz's Delicatessen"
    bucket.delete(added["id"])
    assert all(i["id"] != added["id"] for i in bucket.items())
    for bad in ("", "   ", "x" * 121):
        try:
            bucket.add(bad)
        except ValueError:
            pass
        else:
            raise AssertionError(bad)
    try:
        bucket.get(999_999)
    except KeyError:
        pass
    else:
        raise AssertionError("missing item should raise")


def test_routes_full_session(client):
    client.post("/api/auth/login", json={"password": "x"})
    body = client.get("/api/bucket").json()
    for key in ("module", "status", "configured", "fetched_at", "stale", "error", "data"):
        assert key in body
    assert body["data"]["total"] >= len(SEED) and body["data"]["done"] >= 0
    r = client.post("/api/bucket", json={"title": "Go to Katz's Deli"})
    assert r.status_code == 200
    item = r.json()["item"]
    assert client.patch(f"/api/bucket/{item['id']}", json={"done": True}).json()["item"]["done"] is True
    assert client.patch(f"/api/bucket/{item['id']}", json={"title": "Katz's with Ayla"}).json()["item"]["title"] == "Katz's with Ayla"
    assert client.post("/api/bucket", json={"title": ""}).status_code == 400
    assert client.patch("/api/bucket/999999", json={"done": True}).status_code == 404
    assert client.delete(f"/api/bucket/{item['id']}").status_code == 200
    assert client.delete(f"/api/bucket/{item['id']}").status_code == 404


def test_kiosk_can_check_off_but_not_edit(client):
    kiosk = TestClient(app)
    kiosk.get("/kiosk?token=" + os.environ["KIOSK_TOKEN"], follow_redirects=False)
    items = kiosk.get("/api/bucket").json()["data"]["items"]
    target = next(i for i in items if not i["done"])
    assert kiosk.patch(f"/api/bucket/{target['id']}", json={"done": True}).status_code == 200
    assert kiosk.patch(f"/api/bucket/{target['id']}", json={"done": False}).status_code == 200
    assert kiosk.patch(f"/api/bucket/{target['id']}", json={"title": "renamed"}).status_code == 403
    assert kiosk.post("/api/bucket", json={"title": "new"}).status_code == 403
    assert kiosk.delete(f"/api/bucket/{target['id']}").status_code == 403
    assert TestClient(app).get("/api/bucket").status_code == 401
