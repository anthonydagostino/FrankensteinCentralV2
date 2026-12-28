"""The map in README.md and docs/HOW_IT_WORKS.md: every box and link in it still leads somewhere."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from app.settings import Settings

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
    assert len(sources) == 13
    assert [s for s in sources if f"integrations/{s}" not in text] == []


def test_every_setting_is_in_the_example_and_the_readme() -> None:
    example = (ROOT / ".env.example").read_text(encoding="utf-8")
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    names = [n.upper() for n in Settings.model_fields]
    folders = {"CONFIG_DIR", "DATA_DIR", "STATIC_DIR"}  # only for running outside the container; the README has them
    assert [n for n in names if n not in folders and not re.search(rf"^{n}=", example, flags=re.M)] == []
    assert [n for n in names if f"`{n}`" not in readme] == []


def test_no_comment_follows_an_empty_value_in_the_example() -> None:
    # Docker Compose reads KEY=   # note as the value "# note": a kiosk token everybody can read
    assert re.findall(r"^[A-Z_]+=[ \t]+#.*$", (ROOT / ".env.example").read_text(encoding="utf-8"), flags=re.M) == []


def test_what_git_ignores_as_secret_stays_out_of_the_image() -> None:
    ignored = (ROOT / ".dockerignore").read_text(encoding="utf-8").splitlines()
    assert {".env", "config/*.json", "data/"} <= set(ignored)
