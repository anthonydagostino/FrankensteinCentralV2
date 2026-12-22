"""What the browser downloads: compression, cache headers, and the compact benefits view."""

from __future__ import annotations

import asyncio

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.main import app, build_state, mount_static
from app.settings import get_settings

GZIP = {"Accept-Encoding": "gzip"}


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    state = build_state(get_settings(), db_path=str(tmp_path_factory.mktemp("db") / "test.db"))
    app.state.fc = state
    asyncio.run(state.scheduler.refresh_once(state.integrations["firefly"]))
    c = TestClient(app)
    c.post("/api/auth/login", json={"password": "anything"})
    return c


def test_api_responses_are_compressed_and_still_private(client):
    r = client.get("/api/benefits", headers=GZIP)
    assert r.headers["content-encoding"] == "gzip" and r.headers["cache-control"] == "no-store"
    assert r.json()["data"]["cards"]
    assert "content-encoding" not in client.get("/api/benefits", headers={"Accept-Encoding": "identity"}).headers


def test_the_chat_stream_is_never_compressed(client):
    r = client.post("/api/llm/chat", json={"messages": [{"role": "user", "content": "hello " * 400}]}, headers=GZIP)
    assert r.status_code == 200 and "content-encoding" not in r.headers


def test_compact_benefits_only_drop_history_and_evidence(client):
    full = client.get("/api/benefits").json()["data"]
    compact = client.get("/api/benefits?compact=1").json()["data"]
    for card in full["cards"]:
        for b in card["benefits"]:
            del b["history"], b["evidence"]
    assert compact == full
    again = client.get("/api/benefits").json()["data"]["cards"][0]["benefits"][0]
    assert "history" in again and "evidence" in again  # the remembered result was not changed


def test_static_files_are_cached_but_missing_ones_are_not(tmp_path, monkeypatch):
    for name in ("assets", "globe"):
        (tmp_path / name).mkdir()
    (tmp_path / "assets" / "app-abc.js").write_text("x")
    (tmp_path / "globe" / "earth.webp").write_text("x")
    (tmp_path / "index.html").write_text("<html></html>")
    monkeypatch.setattr("app.main.get_settings", lambda: get_settings().model_copy(update={"static_dir": tmp_path}))
    site = FastAPI()
    mount_static(site)
    c = TestClient(site)
    assert c.get("/assets/app-abc.js").headers["cache-control"] == "public, max-age=31536000, immutable"
    assert c.get("/globe/earth.webp").headers["cache-control"] == "public, max-age=604800"
    assert c.get("/").headers["cache-control"] == "no-cache"
    missing = c.get("/assets/old-build.js")
    assert missing.status_code == 404 and "cache-control" not in missing.headers
