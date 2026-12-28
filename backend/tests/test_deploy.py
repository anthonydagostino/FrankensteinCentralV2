# ruff: noqa: S603, S607 (the commands are this repository's own scripts and git)
"""The scripts that run on the box, with docker, curl and the X tools replaced by stand-ins."""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
DEPLOY = ROOT / "deploy/autodeploy/frankenstein-deploy"
SESSION = ROOT / "deploy/kiosk/frankenstein-kiosk-session"
GIT_ENV = {f"GIT_{who}_{what}": "t@example.com" for who in ("AUTHOR", "COMMITTER") for what in ("NAME", "EMAIL")}

pytestmark = pytest.mark.skipif(not (shutil.which("git") and shutil.which("flock")), reason="needs git and flock")


def tool(folder: Path, name: str, body: str) -> None:
    folder.mkdir(exist_ok=True)
    path = folder / name
    path.write_text(f"#!/bin/sh\n{body}\n")
    path.chmod(0o755)


class Box:
    """A bare origin, somebody's clone that merges to main, and the checkout on the box."""

    def __init__(self, tmp: Path) -> None:
        self.origin, self.dev, self.box, self.live, self.builds = (tmp / n for n in ("o.git", "dev", "box", "live", "builds"))
        self.env = {**os.environ, **GIT_ENV, "GIT_CONFIG_GLOBAL": os.devnull, "PATH": f"{tmp / 'bin'}:{os.environ['PATH']}"}
        self.git(tmp, "init", "-q", "--bare", "-b", "main", str(self.origin))
        self.git(tmp, "init", "-q", "-b", "main", str(self.dev))
        self.git(self.dev, "remote", "add", "origin", str(self.origin))
        self.merge("1.0.0", "one")
        self.git(tmp, "clone", "-q", str(self.origin), str(self.box))
        self.live.write_text("1.0.0")
        self.builds.write_text("")
        tool(tmp / "bin", "curl", f"""printf '{{"version": "%s"}}' "$(cat {self.live})" """)
        # a build that works leaves the checkout's version live; BUILD=fail is one that does not
        tool(
            tmp / "bin",
            "docker",
            f"""[ "$1" = compose ] || exit 0
echo build >> {self.builds}
[ "$BUILD" = fail ] && exit 1
cat {self.box}/VERSION > {self.live}""",
        )
        tool(tmp / "bin", "sleep", "exit 0")

    def git(self, cwd: Path, *args: str) -> None:
        subprocess.run(["git", *args], cwd=cwd, env=self.env, check=True, capture_output=True)

    def merge(self, version: str, code: str) -> None:
        (self.dev / "VERSION").write_text(f"{version}\n")
        (self.dev / "code").write_text(code)
        self.git(self.dev, "add", "-A")
        self.git(self.dev, "commit", "-qm", code)
        self.git(self.dev, "push", "-q", "origin", "main")

    def deploy(self, *flags: str, build: str = "ok") -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["bash", str(DEPLOY), *flags, str(self.box)], env={**self.env, "BUILD": build}, capture_output=True, text=True, timeout=60, check=False
        )

    def built(self) -> int:
        return len(self.builds.read_text().split())


@pytest.fixture
def box(tmp_path: Path) -> Box:
    return Box(tmp_path)


def test_nothing_new_is_not_built(box: Box) -> None:
    assert box.deploy("--if-moved").returncode == 0 and box.deploy().returncode == 0
    assert box.built() == 0


def test_a_merge_is_built_with_or_without_a_new_version(box: Box) -> None:
    box.merge("1.0.1", "two")
    assert box.deploy("--if-moved").returncode == 0 and box.built() == 1 and box.live.read_text().strip() == "1.0.1"
    box.merge("1.0.1", "three")  # forgot the bump
    assert box.deploy("--if-moved").returncode == 0 and box.built() == 2
    assert box.deploy().returncode == 0 and box.deploy("--if-moved").returncode == 0 and box.built() == 2


@pytest.mark.parametrize("version", ["1.0.1", "1.0.0"])
def test_a_failed_build_waits_for_the_morning_run(box: Box, version: str) -> None:
    box.merge(version, "two")
    assert box.deploy("--if-moved", build="fail").returncode != 0
    assert box.deploy("--if-moved").returncode == 0 and box.built() == 1
    assert box.deploy().returncode == 0 and box.built() == 2


def test_a_local_edit_is_said_once_a_day_and_kept(box: Box) -> None:
    box.merge("1.0.1", "two")
    (box.box / "code").write_text("mine")
    quiet = box.deploy("--if-moved")
    assert quiet.returncode == 0 and quiet.stdout + quiet.stderr == ""
    loud = box.deploy()
    assert loud.returncode == 1 and "cannot move" in loud.stderr
    assert box.built() == 0 and (box.box / "code").read_text() == "mine"


@pytest.mark.parametrize(
    ("now", "sleep", "wake", "dark"),
    [
        ("23:05", "23:30", "07:00", False),
        ("23:30", "23:30", "07:00", True),
        ("00:00", "23:30", "07:00", True),
        ("07:10", "23:00", "07:30", True),
        ("07:30", "23:00", "07:30", False),
        ("08:09", "23:00", "07:30", False),
        ("01:00", "00:30", "06:00", True),
        ("00:10", "00:30", "06:00", False),
        ("23:59", "", "07:00", False),
    ],
)
def test_the_monitor_goes_dark_only_inside_the_night(tmp_path: Path, now: str, sleep: str, wake: str, dark: bool) -> None:
    mark = tmp_path / "dark"
    tool(tmp_path / "bin", "date", f"echo {now}")
    for name in ("xset", "xrandr", "sleep"):
        tool(tmp_path / "bin", name, "exit 0")
    tool(tmp_path / "bin", "screen", f"touch {mark}")
    script = SESSION.read_text().replace("__BROWSER__", "true").replace("/usr/local/bin/frankenstein-kiosk-screen", str(tmp_path / "bin/screen"))
    env = {**os.environ, "PATH": f"{tmp_path / 'bin'}:{os.environ['PATH']}", "KIOSK_SLEEP": sleep, "KIOSK_WAKE": wake, "KIOSK_TZ": "UTC", "KIOSK_URL": "x"}
    # captured output closes only when the part left in the background is done too
    done = subprocess.run(["sh", "-c", script], env=env, capture_output=True, text=True, timeout=30, check=True)
    assert done.stderr == "" and mark.exists() is dark


def test_the_picture_of_a_diff_keeps_lines_that_look_like_headers() -> None:
    pytest.importorskip("PIL")
    import runpy

    files_of = runpy.run_path(str(ROOT / "scripts/pr-image.py"))["files_of"]
    diff = "diff --git a/x.sql b/x.sql\nindex 1..2 100644\n--- a/x.sql\n+++ b/x.sql\n@@ -1 +1 @@\n--- old note\n+++ counter\n"
    assert files_of(diff) == [("x.sql", ["-- old note"], ["++ counter"])]
