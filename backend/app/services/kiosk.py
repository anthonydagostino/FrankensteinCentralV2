"""The monitor on this machine: asking for it to go dark or wake up."""

from __future__ import annotations

from pathlib import Path

from ..settings import Settings
from ..util import iso, utcnow

SCREEN_FILE = "kiosk-screen"


def set_screen(settings: Settings, state: str) -> None:
    """Write "off" or "on" where deploy/kiosk's path unit is watching; the container cannot reach the display itself."""
    path = Path(settings.data_dir) / SCREEN_FILE
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(f"{state} {iso(utcnow())}\n", encoding="utf-8")
    tmp.replace(path)
