#!/usr/bin/env python3
"""Render a pull request's diff as one before/after image: removed lines in red on the left, added lines in green
on the right, one block per file. For PRs that change no screen; UI PRs get real screenshots instead.

    scripts/pr-image.py origin/main..HEAD out.png --title "PR 61: ..." --subtitle "2.3.1 to 2.3.2"
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

INK = (21, 22, 26)
TXT = (232, 234, 237)
MUTED = (157, 161, 168)
RED = (244, 63, 94)
GREEN = (52, 211, 153)
PANEL = (30, 31, 36)
FONT_DIRS = [Path("/usr/share/fonts/opentype/inter"), Path("/usr/share/fonts/truetype/dejavu")]
MAX_LINES = 60  # per file and side; longer hunks are cut with a note
WRAP = 96


def font(size: int, mono: bool = False, bold: bool = False) -> ImageFont.FreeTypeFont:
    names = ["DejaVuSansMono-Bold.ttf" if bold else "DejaVuSansMono.ttf"] if mono else (["Inter-SemiBold.otf", "DejaVuSans-Bold.ttf"] if bold else ["Inter-Regular.otf", "DejaVuSans.ttf"])
    for d in FONT_DIRS:
        for n in names:
            if (d / n).exists():
                return ImageFont.truetype(str(d / n), size)
    return ImageFont.load_default()


def files_of(diff: str) -> list[tuple[str, list[str], list[str]]]:
    """(path, removed lines, added lines) per file, in diff order. Context lines are kept only as separators."""
    out: list[tuple[str, list[str], list[str]]] = []
    path = ""
    removed: list[str] = []
    added: list[str] = []
    header = True  # up to a file's first hunk; after it a line starting with "---" is a removed "--", not a header
    for line in diff.splitlines():
        if line.startswith("diff --git"):
            if path:
                out.append((path, removed, added))
            path = line.split(" b/", 1)[1] if " b/" in line else line
            removed, added, header = [], [], True
        elif line.startswith("@@"):
            header = False
            if removed and removed[-1] != "":
                removed.append("")
            if added and added[-1] != "":
                added.append("")
        elif header:
            continue
        elif line.startswith("-"):
            removed.append(line[1:])
        elif line.startswith("+"):
            added.append(line[1:])
    if path:
        out.append((path, removed, added))
    return out


def wrap(lines: list[str]) -> list[str]:
    out: list[str] = []
    for ln in lines:
        ln = ln.replace("\t", "    ")
        while len(ln) > WRAP:
            out.append(ln[:WRAP])
            ln = "  " + ln[WRAP:]
        out.append(ln)
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("range")
    ap.add_argument("out")
    ap.add_argument("--title", default="")
    ap.add_argument("--subtitle", default="")
    a = ap.parse_args()
    diff = subprocess.run(["git", "diff", a.range, "--", ".", ":(exclude)frontend/package-lock.json", ":(exclude)backend/uv.lock"], capture_output=True, text=True, check=True).stdout
    files = files_of(diff)
    if not files:
        print("empty diff", file=sys.stderr)
        return 1
    mono = font(17, mono=True)
    lh = 24
    col_w = 1000
    gutter = 40
    width = gutter * 3 + col_w * 2
    # measure
    blocks: list[tuple[str, list[str], list[str], int]] = []
    for path, rem, add in files:
        rem, add = wrap(rem), wrap(add)
        cut = max(len(rem), len(add)) > MAX_LINES
        rem, add = rem[:MAX_LINES], add[:MAX_LINES]
        rows = max(len(rem), len(add), 1) + (1 if cut else 0)
        blocks.append((path, rem, add, rows))
    height = 200 + sum(70 + b[3] * lh + 30 for b in blocks) + 40
    img = Image.new("RGB", (width, height), INK)
    d = ImageDraw.Draw(img)
    d.text((gutter, 40), a.title or f"Changes in {a.range}", fill=TXT, font=font(40, bold=True))
    if a.subtitle:
        d.text((gutter, 96), a.subtitle, fill=MUTED, font=font(22))
    for x, color, label in ((gutter, RED, "Before: lines the PR removed or replaced"), (gutter * 2 + col_w, GREEN, "After: lines the PR added")):
        d.rectangle((x, 140, x + 24, 164), fill=tuple(int(c * 0.35 + i * 0.65) for c, i in zip(color, PANEL)), outline=color, width=3)
        d.text((x + 36, 152), label, fill=TXT, font=font(21, bold=True), anchor="lm")
    y = 200
    for path, rem, add, rows in blocks:
        d.text((gutter, y + 10), path, fill=TXT, font=font(22, bold=True))
        y += 56
        for x, lines, color in ((gutter, rem, RED), (gutter * 2 + col_w, add, GREEN)):
            fill = tuple(int(c * 0.18 + i * 0.82) for c, i in zip(color, PANEL))
            d.rectangle((x, y, x + col_w, y + rows * lh + 12), fill=fill, outline=color, width=2)
            for i, ln in enumerate(lines):
                d.text((x + 14, y + 8 + i * lh), ln, fill=TXT if ln.strip() else MUTED, font=mono)
            if not lines:
                d.text((x + 14, y + 8), "(nothing)", fill=MUTED, font=mono)
            if rows > max(len(rem), len(add)):
                d.text((x + 14, y + 8 + (rows - 1) * lh), f"... cut at {MAX_LINES} lines; the full diff is on the PR", fill=MUTED, font=mono)
        y += rows * lh + 12 + 44
    img.save(a.out, optimize=True)
    print(a.out, img.size)
    return 0


if __name__ == "__main__":
    sys.exit(main())
