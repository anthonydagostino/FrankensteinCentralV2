"""The dashboard's version, from the VERSION file at the repository root (copied to /app/VERSION in the image).

One number for the whole product: the sidebar shows it, /api/health and the public config report it, and every
merged change bumps it (minor for a feature, patch for a fix), so what is running on the box is never a guess.
"""

from __future__ import annotations

from pathlib import Path

FALLBACK = "0.0.0"


def read_version() -> str:
    for candidate in (Path(__file__).resolve().parents[2] / "VERSION", Path("/app/VERSION")):
        try:
            text = candidate.read_text().strip()
        except OSError:
            continue
        if text:
            return text
    return FALLBACK


VERSION = read_version()
