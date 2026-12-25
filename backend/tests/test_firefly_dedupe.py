"""The repeat finder behind scripts/firefly-dedupe.py: exact copies go, everything else stays."""

import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("firefly_dedupe", Path(__file__).resolve().parents[2] / "scripts" / "firefly-dedupe.py")
assert spec and spec.loader
dedupe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(dedupe)


def row(tid: int, date: str, amount: str, description: str, ref: str = "", source: int = 3, dest: int = 9, splits: int = 1) -> dict:
    split = {
        "source_id": source,
        "destination_id": dest,
        "date": f"{date}T00:00:00-05:00",
        "amount": amount,
        "description": description,
        "type": "withdrawal",
        "internal_reference": ref,
    }
    return {"id": str(tid), "attributes": {"transactions": [dict(split) for _ in range(splits)]}}


def test_same_bank_id_is_a_repeat_and_same_price_is_not():
    rows = [
        row(10, "2026-11-20", "61.09", "Chili's", ref="TRN-a"),
        row(14, "2026-11-20", "61.09", "Chili's", ref="TRN-a"),  # the same bank transaction imported again
        row(21, "2026-11-20", "61.09", "Chili's", ref="TRN-a"),
        row(11, "2026-11-20", "61.09", "Chili's", ref="TRN-a", source=4),  # the other account's copy is its own group
        row(30, "2026-06-06", "3.00", "AplPay NYCT PAYGO", ref="TRN-b"),
        row(31, "2026-06-06", "3.00", "AplPay NYCT PAYGO", ref="TRN-c"),  # a second ride that day: two ids, both stay
        row(15, "2026-11-20", "61.09", "Chili's", ref="TRN-a", splits=2),  # a split transaction is never a repeat
    ]
    groups = dedupe.repeats(rows)
    assert len(groups) == 1
    keep, gone = groups[0]
    assert keep["id"] == "10" and [r["id"] for r in gone] == ["14", "21"]


def test_rows_without_a_bank_id_only_match_when_loose():
    rows = [
        row(40, "2026-11-20", "61.09", "Chili's"),
        row(41, "2026-11-20", "61.09", "chili's "),  # case and spacing do not make it a different purchase
        row(42, "2026-11-21", "61.09", "Chili's"),  # the next day: a real second visit
        row(43, "2026-11-20", "61.10", "Chili's"),  # a different amount
        row(44, "2026-11-20", "61.09", "Chili's", ref="TRN-a"),  # a row with an id never joins a loose group
    ]
    assert dedupe.repeats(rows) == []
    groups = dedupe.repeats(rows, loose=True)
    assert len(groups) == 1
    keep, gone = groups[0]
    assert keep["id"] == "40" and [r["id"] for r in gone] == ["41"]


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
