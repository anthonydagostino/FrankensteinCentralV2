"""The hardware map: the shipped file validates, bad files say why, and the route serves it."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import auth as authlib
from app.config_loader import ConfigError, load_homelab_config
from app.main import app, build_state
from app.settings import get_settings

ROOT = Path(__file__).resolve().parents[2]


def test_the_shipped_map_validates_and_every_link_lands_on_a_node():
    cfg = load_homelab_config(ROOT / "config" / "homelab.yaml")
    ids = {n.id for n in cfg.nodes}
    assert {"optiplex", "switch", "patch", "tower", "mon-kiosk"} <= ids
    assert all(link.from_ in ids and link.to in ids for link in cfg.links)
    # the box drives the kiosk monitor and the tower drives the other three
    assert sum(1 for link in cfg.links if link.kind == "display" and link.from_ == "optiplex") == 1
    assert sum(1 for link in cfg.links if link.kind == "display" and link.from_ == "tower") == 3
    # nothing secret rides along
    text = (ROOT / "config" / "homelab.yaml").read_text().lower()
    assert "password" not in text and "token=" not in text


def test_bad_maps_are_refused_with_a_reason(tmp_path):
    bad = tmp_path / "homelab.yaml"
    bad.write_text("nodes:\n  - {id: a, kind: pc, name: A, pos: [0, 0]}\nlinks:\n  - {from: a, to: nowhere}\n")
    with pytest.raises(ConfigError, match="unknown node nowhere"):
        load_homelab_config(bad)
    bad.write_text("nodes:\n  - {id: a, kind: pc, name: A, pos: [40, 0]}\n")
    with pytest.raises(ConfigError, match="within 14 columns"):
        load_homelab_config(bad)
    bad.write_text("nodes:\n  - {id: a, kind: toaster, name: A, pos: [0, 0]}\n")
    with pytest.raises(ConfigError):
        load_homelab_config(bad)
    assert load_homelab_config(tmp_path / "missing.yaml").nodes == []


def test_the_route_serves_the_map_to_the_kiosk_too(tmp_path):
    app.state.fc = build_state(get_settings(), db_path=str(tmp_path / "h.db"))
    authlib._attempts.clear()
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"password": "x"}).status_code == 200
    body = c.get("/api/homelab").json()
    assert body["module"] == "homelab" and body["status"] == "ok"
    assert body["data"]["edit"] == "config/homelab.yaml"
    assert any(n["id"] == "optiplex" and n["ip"] == "192.168.1.185" for n in body["data"]["nodes"])
    assert all("from" in link for link in body["data"]["links"])


def test_plugs_schedules_and_photo_hotspots_are_checked(tmp_path):
    cfg = load_homelab_config(ROOT / "config" / "homelab.yaml")
    switch = next(n for n in cfg.nodes if n.id == "switch")
    assert [p.port for p in switch.plugs] == [str(i) for i in range(1, 9)] and all(p.to == "patch" for p in switch.plugs)
    kiosk = next(n for n in cfg.nodes if n.id == "mon-kiosk")
    assert (kiosk.sleep, kiosk.wake) == ("23:00", "07:00")
    assert [p.src for p in cfg.photos] == ["/homelab/rack.jpg", "/homelab/desk.jpg", "/homelab/corner.jpg", "/homelab/close.jpg"]
    for photo in cfg.photos:
        assert (ROOT / "frontend" / "public" / photo.src.lstrip("/")).exists(), photo.src
        assert {s.node for s in photo.hotspots} <= {n.id for n in cfg.nodes}
    assert next(n for n in cfg.nodes if n.id == "gamecube").kind == "console"
    bad = tmp_path / "homelab.yaml"
    bad.write_text("nodes:\n  - {id: a, kind: switch, name: A, pos: [0, 0], plugs: [{port: '1', to: nowhere}]}\n")
    with pytest.raises(ConfigError, match="unknown node nowhere"):
        load_homelab_config(bad)
    bad.write_text("nodes:\n  - {id: a, kind: monitor, name: A, pos: [0, 0], sleep: '23:00'}\n")
    with pytest.raises(ConfigError, match="sleep and wake go together"):
        load_homelab_config(bad)
    bad.write_text("nodes:\n  - {id: a, kind: monitor, name: A, pos: [0, 0], sleep: '25:00', wake: '07:00'}\n")
    with pytest.raises(ConfigError):
        load_homelab_config(bad)
    bad.write_text(
        "nodes:\n  - {id: a, kind: pc, name: A, pos: [0, 0]}\nphotos:\n  - {src: /x.jpg, title: X, hotspots: [{node: a, box: [0.9, 0.9, 0.5, 0.1]}]}\n"
    )
    with pytest.raises(ConfigError, match="inside the photo"):
        load_homelab_config(bad)
