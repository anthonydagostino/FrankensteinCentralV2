"""The repeat finder behind scripts/firefly-dedupe.py: exact copies go, everything else stays."""

import importlib.util
import urllib.error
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


def test_a_shared_account_reference_is_not_a_repeat():
    # an importer that keeps the bank ACCOUNT's id in internal_reference: every row there carries it
    rows = [row(1, "2026-11-01", "5.00", "Cafe", ref="ACC"), row(2, "2026-11-09", "6.25", "Cafe", ref="ACC"), row(3, "2026-11-20", "5.00", "Cafe", ref="ACC")]
    assert dedupe.repeats(rows) == []
    for i, r in enumerate(rows):
        r["attributes"]["transactions"][0].update(external_id=f"T{i}", date="2026-11-01T00:00:00-05:00", amount="5.00")
    assert dedupe.repeats(rows) == []  # three coffees that day: three ids


def test_keeps_the_copy_somebody_filled_in():
    rows = [row(1, "2026-11-20", "5.00", "Cafe", ref="T"), row(2, "2026-11-21", "5.00", "Cafe", ref="T")]
    rows[1]["attributes"]["transactions"][0]["category_name"] = "Dining"
    keep, gone = dedupe.repeats(rows)[0]
    assert keep["id"] == "2" and [r["id"] for r in gone] == ["1"]


class FakeFirefly:
    seen: list = []
    deleted: list = []
    fail_on = ""
    rows: list = []

    def __init__(self, url, token):
        self.seen.append((url, token))

    def accounts(self):
        return [{"id": "3", "attributes": {"name": "Card"}}]

    def transactions(self, _account_id, _since):
        return self.rows

    def delete(self, tid):
        if tid == self.fail_on:
            raise urllib.error.URLError("gone")
        self.deleted.append(tid)


def run_main(monkeypatch, argv, env=None, file=None, fail_on=""):
    for name in ("FIREFLY_URL", "FIREFLY_VANITY_URL", "FIREFLY_TOKEN"):
        monkeypatch.delenv(name, raising=False)
    for name, value in (env or {}).items():
        monkeypatch.setenv(name, value)
    fake = type("F", (FakeFirefly,), {"seen": [], "deleted": [], "fail_on": fail_on})
    fake.rows = [row(i, "2026-11-20", "5.00", "Cafe", ref="T") for i in (1, 2, 3)]
    monkeypatch.setattr(dedupe, "Firefly", fake)
    monkeypatch.setattr(dedupe, "read_env", lambda _p: file or {"FIREFLY_VANITY_URL": "http://live", "FIREFLY_TOKEN": "t"})
    return dedupe.main(argv), fake


def test_the_address_on_the_command_line_wins(monkeypatch, capsys):
    code, fake = run_main(monkeypatch, ["--apply"], env={"FIREFLY_URL": "http://test"})
    assert code == 0 and fake.seen == [("http://test", "t")] and fake.deleted == ["2", "3"]
    assert "http://test" in capsys.readouterr().out
    assert run_main(monkeypatch, [])[1].seen == [("http://live", "t")]


def test_a_dry_run_deletes_nothing_and_a_failure_says_how_far_it_got(monkeypatch, capsys):
    code, fake = run_main(monkeypatch, [])
    assert code == 0 and fake.deleted == [] and "nothing deleted" in capsys.readouterr().out
    code, fake = run_main(monkeypatch, ["--apply"], fail_on="3")
    assert code == 1 and fake.deleted == ["2"] and "Removed 1 so far" in capsys.readouterr().err
    assert run_main(monkeypatch, ["--account", "99"])[0] == 2
