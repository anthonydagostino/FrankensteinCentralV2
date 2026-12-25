"""deploy/home-assistant/camera.sh: picks the right webcam, remembers it, and only succeeds on a real picture."""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest

from app.settings import ROOT

LOGI = "usb-046d_HD_Pro_Webcam_C920_1234-video-index0"
OTHER = "usb-Generic_Cam_99-video-index0"


@pytest.fixture
def run(tmp_path: Path):
    here, devices, tools = tmp_path / "ha", tmp_path / "by-id", tmp_path / "bin"
    for d in (here, devices, tools):
        d.mkdir()
    shutil.copy(ROOT / "deploy" / "home-assistant" / "camera.sh", here)

    def go(names: list[str], *args: str, picture: str = r"\xff\xd8\xff") -> tuple[subprocess.CompletedProcess[str], Path]:
        for name in names:
            (devices / name).touch()
        fakes = {"docker": 'echo "docker $*"', "curl": f'while [ $# -gt 0 ]; do [ "$1" = -o ] && printf \'{picture}\' > "$2"; shift; done'}
        for tool, body in fakes.items():
            (tools / tool).write_text(f"#!/usr/bin/env bash\n{body}\n")
            (tools / tool).chmod(0o755)
        env = {**os.environ, "PATH": f"{tools}:{os.environ['PATH']}", "WEBCAM_DIR": str(devices), "TRIES": "1"}
        done = subprocess.run([str(here / "camera.sh"), *args], check=False, env=env, capture_output=True, text=True, timeout=30)  # noqa: S603
        return done, here / ".env"

    return go


def test_finds_the_logitech_and_keeps_other_settings(run):
    done, env = run([OTHER, LOGI, LOGI.replace("index0", "index1")])
    assert done.returncode == 0, done.stderr
    env.write_text("KEEP=1\n" + env.read_text())
    done, env = run([])
    lines = env.read_text().splitlines()
    assert lines[0] == "KEEP=1" and lines[1].endswith(LOGI) and lines[2:] == ["COMPOSE_PROFILES=camera"]
    assert "rtsp://127.0.0.1:8554/room?video=h264" in done.stdout


def test_asks_when_it_cannot_tell_and_takes_a_name(run):
    second = LOGI.replace("C920", "C270")
    done, env = run([LOGI, second])
    assert done.returncode == 1 and "C270" in done.stderr and not env.exists()
    done, env = run([], "c270")
    assert done.returncode == 0 and second in env.read_text()


def test_fails_without_a_webcam_or_a_picture(run):
    done, env = run([])
    assert done.returncode == 1 and "No USB webcam" in done.stderr and not env.exists()
    done, _ = run([OTHER], picture="nope")
    assert done.returncode == 1 and "no picture" in done.stderr
