"""The repeat finder behind scripts/firefly-dedupe.py: exact copies go, everything else stays."""

import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("firefly_dedupe", Path(__file__).resolve().parents[2] / "scripts" / "firefly-dedupe.py")
assert spec and spec.loader
dedupe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(dedupe)


def row(tid: int, date: str, amount: str, description: str, source: int = 3, dest: int = 9, splits: int = 1) -> dict:
    split = {"source_id": source, "destination_id": dest, "date": f"{date}T00:00:00-05:00", "amount": amount, "description": description, "type": "withdrawal"}
    return {"id": str(tid), "attributes": {"transactions": [dict(split) for _ in range(splits)]}}


def test_exact_copies_go_and_the_oldest_stays():
    rows = [
        row(10, "2026-11-20", "61.09", "Chili's"),
        row(14, "2026-11-20", "61.09", "chili's "),  # case and spacing do not make it a different purchase
        row(21, "2026-11-20", "61.09", "Chili's"),
        row(11, "2026-11-20", "61.09", "Chili's", source=4),  # another account's copy is its own repeat group
        row(12, "2026-11-21", "61.09", "Chili's"),  # the next day: a real second visit
        row(13, "2026-11-20", "61.10", "Chili's"),  # a different amount
        row(15, "2026-11-20", "61.09", "Chili's", splits=2),  # a split transaction is never a repeat
    ]
    groups = dedupe.repeats(rows)
    assert len(groups) == 1
    keep, gone = groups[0]
    assert keep["id"] == "10" and [r["id"] for r in gone] == ["14", "21"]


def test_env_file_parsing(tmp_path: Path):
    p = tmp_path / ".env"
    p.write_text('FIREFLY_URL=http://box:8093   # browser url\nFIREFLY_TOKEN="abc"\n# comment\nEMPTY=\n')
    assert dedupe.read_env(p) == {"FIREFLY_URL": "http://box:8093", "FIREFLY_TOKEN": "abc", "EMPTY": ""}
    assert dedupe.read_env(tmp_path / "missing") == {}


def test_dry_run_without_credentials_says_so(monkeypatch, capsys):
    monkeypatch.delenv("FIREFLY_URL", raising=False)
    monkeypatch.delenv("FIREFLY_TOKEN", raising=False)
    monkeypatch.setattr(dedupe, "read_env", lambda _p: {})
    assert dedupe.main([]) == 2
    assert "FIREFLY_TOKEN" in capsys.readouterr().err
