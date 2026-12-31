"""deploy/music/setup.sh: sends the sound to the monitor, asks for the key once and never shows it, and ends with a running player."""

from __future__ import annotations

import io
import os
import subprocess
import tarfile
from pathlib import Path

import pytest

from app.settings import ROOT

CARDS = """Card #45
\tName: alsa_card.pci-0000_00_1f.3
\tProfiles:
\t\toff: Off (sinks: 0, sources: 0, priority: 0, available: yes)
\t\toutput:analog-stereo: Analog Stereo Output (sinks: 1, sources: 0, priority: 6500, available: no)
\t\toutput:hdmi-stereo: Digital Stereo (HDMI) Output (sinks: 1, sources: 0, priority: 5900, available: no)
\t\toutput:hdmi-stereo-extra1: Digital Stereo (HDMI 2) Output (sinks: 1, sources: 0, priority: 5700, available: yes)
"""
PLAYER = """#!/usr/bin/env bash
[ "$1" = --version ] && echo "soloist 2.0.0.5 build 1" && exit 0
read -r key; [ -n "$key" ] || exit 1
mkdir -p "$HOME/.local/share/soloist/credentials"; printf %s "$key" > "$HOME/.local/share/soloist/credentials/api_key"
"""

# runs the mounted player itself, the way the container would
DOCKER = """echo "docker $*" >> {log}
[ "$1" = info ] && exit {docker}
[ "$1" = run ] || exit 0
while [ "$1" != frankenstein-music ]; do case "$1" in type=bind,src=*,dst=/player,readonly) p="${{1#type=bind,src=}}"; p="${{p%%,*}}" ;; esac; shift; done
shift; exec "$p/soloist" "$@"
"""


@pytest.fixture
def run(tmp_path: Path):
    home, tools = tmp_path / "home", tmp_path / "bin"
    home.mkdir()
    tools.mkdir()
    archive = tmp_path / "soloist.tar.gz"
    with tarfile.open(archive, "w:gz") as tar:
        entry = tarfile.TarInfo("soloist_release/soloist")
        entry.size = len(PLAYER)
        tar.addfile(entry, io.BytesIO(PLAYER.encode()))
    log = tmp_path / "log"

    def go(
        *args: str, key: str = "", groups: str = "me audio", sinks: str = "alsa_output.pci.hdmi-stereo-extra1", active: int = 0, curl: str = "", docker: int = 0
    ):
        log.write_text("")
        fakes = {
            "id": f'case "$1" in -u) echo 1000 ;; -un) echo me ;; -nG) echo "{groups}" ;; esac',
            "sudo": f'echo "sudo $*" >> {log}',
            "dpkg": "true",
            "sleep": "true",
            "journalctl": "true",
            "pactl": f'case "$*" in "list cards") cat <<X\n{CARDS}X\n;; "list short sinks") printf "1\\t%s\\tPipeWire\\n" {sinks} ;; *) echo "pactl $*" >> {log} ;; esac',
            "systemctl": f'echo "systemctl $*" >> {log}; [ "$2" != is-active ] || exit {active}',
            "paplay": f'echo "paplay $1" >> {log}',
            "docker": DOCKER.format(log=log, docker=docker),
            "curl": curl or f'while [ $# -gt 0 ]; do [ "$1" = -o ] && cp {archive} "$2"; shift; done',
        }
        for tool, body in fakes.items():
            (tools / tool).write_text(f"#!/usr/bin/env bash\n{body}\n")
            (tools / tool).chmod(0o755)
        env = {**os.environ, "HOME": str(home), "PATH": f"{tools}:{os.environ['PATH']}", "TRIES": "1"}
        script = str(ROOT / "deploy" / "music" / "setup.sh")
        done = subprocess.run([script, *args], check=False, env=env, input=key, capture_output=True, text=True, timeout=30)  # noqa: S603
        return done, home, log.read_text()

    return go


def test_picks_the_monitor_keeps_the_key_quiet_and_starts(run):
    done, home, log = run(key="SECRETSOLOISTKEY\n")
    assert done.returncode == 0, done.stderr
    assert "pactl set-card-profile alsa_card.pci-0000_00_1f.3 output:hdmi-stereo-extra1" in log
    assert "pactl set-default-sink alsa_output.pci.hdmi-stereo-extra1" in log
    assert "SECRETSOLOISTKEY" not in done.stdout + done.stderr + log
    unit = (home / ".config/systemd/user/frankenstein-music.service").read_text()
    assert "paplay --device=alsa_output.pci.hdmi-stereo-extra1" in log and "docker build -q -t frankenstein-music" in log
    assert '--device-name "OptiPlex"' in unit and "SECRETSOLOISTKEY" not in unit
    done, _, log = run()  # again: no key asked for, nothing downloaded over a player that did not change
    assert done.returncode == 0 and "Key:" not in done.stdout + done.stderr and "up to date" in done.stdout


def test_says_what_to_do_when_it_cannot_go_on(run):
    done, _, log = run(groups="me")
    assert done.returncode == 0 and "Restart it, then run this again" in done.stdout and "sudo usermod -aG audio me" in log
    done, _, _ = run(sinks="alsa_output.usb.analog-stereo")
    assert done.returncode == 1 and "alsa_output.usb.analog-stereo" in done.stderr
    done, _, log = run("analog", key="k\n", sinks="alsa_output.usb.analog-stereo")
    assert done.returncode == 0 and "set-card-profile" not in log
    done, _, log = run(docker=1)
    assert done.returncode == 1 and "usermod -aG docker me" in done.stderr and "sudo" not in log
    done, _, _ = run(active=3)
    assert done.returncode == 1 and "stopped right away" in done.stderr


def test_a_failed_download_keeps_the_old_player(run):
    assert run(key="k\n")[0].returncode == 0
    done, home, _ = run(curl="exit 22")
    assert done.returncode == 1 and "The old one stays" in done.stderr
    assert (home / ".local/share/frankenstein-music/soloist").read_text() == PLAYER
