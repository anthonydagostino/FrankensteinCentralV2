"""What the browser downloads: compression, cache headers, and the compact benefits view."""

from __future__ import annotations

import json
import re

import pytest
from fastapi import FastAPI, Response
from fastapi.testclient import TestClient

from app.main import SecurityHeaders, mount_static
from app.settings import ROOT, get_settings

from .conftest import api_client

GZIP = {"Accept-Encoding": "gzip"}


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    return api_client(tmp_path_factory, load=("firefly",), login=True)


def test_api_responses_are_compressed_and_still_private(client):
    r = client.get("/api/benefits", headers=GZIP)
    assert r.headers["content-encoding"] == "gzip" and r.headers["cache-control"] == "no-store"
    assert r.json()["data"]["cards"]
    assert "content-encoding" not in client.get("/api/benefits", headers={"Accept-Encoding": "identity"}).headers


def test_security_headers_are_on_every_response_and_keep_a_route_cache_header(client):
    for path in ("/api/benefits", "/api/no-such-route"):
        h = client.get(path).headers
        assert (h["x-content-type-options"], h["x-frame-options"], h["referrer-policy"]) == ("nosniff", "DENY", "same-origin")
        assert h["cache-control"] == "no-store"
    site = FastAPI()
    site.add_middleware(SecurityHeaders)
    site.get("/api/poster")(lambda: Response(headers={"Cache-Control": "private, max-age=60"}))
    site.get("/page")(lambda: Response("page"))
    c = TestClient(site)
    assert c.get("/api/poster").headers["cache-control"] == "private, max-age=60"
    page = c.get("/page").headers
    assert page["x-frame-options"] == "DENY" and "cache-control" not in page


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
    (tmp_path / "add.html").write_text("phone")
    monkeypatch.setattr("app.main.get_settings", lambda: get_settings().model_copy(update={"static_dir": tmp_path}))
    site = FastAPI()
    mount_static(site)
    c = TestClient(site)
    assert c.get("/assets/app-abc.js").headers["cache-control"] == "public, max-age=31536000, immutable"
    assert c.get("/globe/earth.webp").headers["cache-control"] == "public, max-age=604800"
    assert c.get("/").headers["cache-control"] == "no-cache"
    assert c.get("/add").text == "phone" and c.get("/add").headers["cache-control"] == "no-cache"
    missing = c.get("/assets/old-build.js")
    assert missing.status_code == 404 and "cache-control" not in missing.headers


def test_home_screen_files_exist_and_open_the_saved_page():
    site = ROOT / "frontend"
    manifest = json.loads((site / "public" / "manifest.json").read_text())
    assert manifest["display"] == "standalone"
    assert "start_url" not in manifest  # an icon opens the page it was saved from
    html = (site / "index.html").read_text()
    linked = re.findall(r'<link rel="(?:icon|apple-touch-icon|manifest)"[^>]*href="/([^"]+)"', html)
    assert len(linked) == 3
    for name in [*linked, *(icon["src"].lstrip("/") for icon in manifest["icons"])]:
        assert (site / "public" / name).is_file(), name
