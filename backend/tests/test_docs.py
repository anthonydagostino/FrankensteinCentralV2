"""The map in README.md and docs/HOW_IT_WORKS.md: every box and link in it still leads somewhere."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
BLOB = "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/"
PAGES = ("README.md", "docs/HOW_IT_WORKS.md")


def anchors(page: Path) -> set[str]:
    """The ids GitHub gives a page's headings."""
    headings = re.findall(r"^#+ (.+)$", page.read_text(encoding="utf-8"), flags=re.M)
    return {re.sub(r"[^\w\- ]", "", h.lower()).strip().replace(" ", "-") for h in headings}


@pytest.mark.parametrize("name", PAGES)
def test_every_link_into_the_repository_resolves(name: str) -> None:
    page = ROOT / name
    text = page.read_text(encoding="utf-8")
    targets = [(ROOT, t) for t in re.findall(re.escape(BLOB) + r'([^"\s)]+)', text)]
    targets += [(page.parent, t) for t in re.findall(r"\]\((?!https?:)([^)\s]+)\)", text)]
    assert targets
    broken = []
    for base, target in targets:
        path, _, anchor = target.partition("#")
        file = (base / path) if path else page
        if not file.exists() or (anchor and anchor not in anchors(file)):
            broken.append(target)
    assert not broken


def test_every_source_is_on_the_map() -> None:
    text = (ROOT / "docs/HOW_IT_WORKS.md").read_text(encoding="utf-8")
    folder = ROOT / "backend/app/integrations"
    sources = [
        p.name
        for p in folder.glob("*.py")
        if re.search(r"^class \w+\((Base|OAuth)Integration\)", p.read_text(encoding="utf-8"), flags=re.M) and p.name != "oauth.py"
    ]
    assert len(sources) == 12
    assert [s for s in sources if f"integrations/{s}" not in text] == []
