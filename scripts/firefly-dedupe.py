#!/usr/bin/env python3
"""Remove repeated imports from Firefly III: the same transaction booked more than once in one account.

The SimpleFIN importer can run from more than one trigger (its own schedule, the dashboard's daily sync, an old
timer), and when the saved configuration does not catch duplicates between runs the same purchase lands two or
three times. The importer stamps each transaction with the bank's own transaction id (Firefly's internal_reference and
external_id), so a repeat is two rows carrying the same id in the same account. Two subway taps on the same day
at the same price are two ids, and stay. This script keeps the oldest row of each id and lists the rest.
Rows without an id (hand entered, or from another importer) are only matched with --loose, by account, day,
amount, description and other side; read that list with care before applying it.

    python3 scripts/firefly-dedupe.py                 # dry run: list what would go, delete nothing
    python3 scripts/firefly-dedupe.py --apply         # delete the repeats
    python3 scripts/firefly-dedupe.py --account 12    # one account only (Firefly's account id)
    python3 scripts/firefly-dedupe.py --since 2026-06-01
    python3 scripts/firefly-dedupe.py --loose           # also match rows that carry no bank id, by content

FIREFLY_URL and FIREFLY_TOKEN come from the environment or from .env next to the repository root. The URL is the
one the browser uses (http://host:port), not the container name. Nothing is logged but counts and the rows it
keeps or removes; the token never appears in the output.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path
from typing import Any

Key = tuple[str, str, str, str, str, str]


def read_env(path: Path) -> dict[str, str]:
    """KEY=value lines of a .env file, comments and quotes stripped; missing file gives an empty map."""
    out: dict[str, str] = {}
    if not path.exists():
        return out
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        value = value.split(" #", 1)[0].strip().strip("'\"")
        out[key.strip()] = value
    return out


def reference(split: dict[str, Any]) -> str:
    """The bank's transaction id the importer stored, or an empty string."""
    return str(split.get("internal_reference") or split.get("external_id") or "").strip()


def key_of(split: dict[str, Any]) -> Key:
    """What makes two splits the same transaction when they carry no bank id: account, day, amount, description, other side."""
    return (
        str(split.get("source_id") or ""),
        str(split.get("destination_id") or ""),
        str(split.get("date") or "")[:10],
        f"{float(split.get('amount') or 0):.2f}",
        (split.get("description") or "").strip().lower(),
        str(split.get("type") or ""),
    )


def repeats(rows: list[dict[str, Any]], loose: bool = False) -> list[tuple[dict[str, Any], list[dict[str, Any]]]]:
    """Groups of repeated single-split transactions: (the one to keep, the ones to remove). Oldest id is kept.

    A row with a bank id groups only with rows carrying the same id in the same account. A row without one is
    skipped unless loose is set, and then groups by content with the other id-less rows.
    """
    groups: dict[Any, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        splits = row["attributes"]["transactions"]
        if len(splits) != 1:
            continue  # a split transaction is never an import repeat
        split = splits[0]
        ref = reference(split)
        if ref:
            groups[("ref", str(split.get("source_id") or ""), str(split.get("destination_id") or ""), ref)].append(row)
        elif loose:
            groups[("loose", *key_of(split))].append(row)
    out = []
    for members in groups.values():
        if len(members) < 2:
            continue
        members.sort(key=lambda r: int(r["id"]))
        out.append((members[0], members[1:]))
    out.sort(key=lambda pair: pair[0]["attributes"]["transactions"][0]["date"])
    return out


class Firefly:
    def __init__(self, url: str, token: str) -> None:
        self.url = url.rstrip("/")
        self.token = token

    def call(self, method: str, path: str, params: dict[str, Any] | None = None) -> Any:
        query = f"?{urllib.parse.urlencode(params)}" if params else ""
        if not self.url.startswith(("http://", "https://")):
            raise ValueError("FIREFLY_URL must start with http:// or https://")
        req = urllib.request.Request(  # noqa: S310 (scheme checked above; the URL is the operator's own Firefly)
            f"{self.url}/api/v1{path}{query}",
            method=method,
            headers={"Authorization": f"Bearer {self.token}", "Accept": "application/vnd.api+json"},
        )
        with urllib.request.urlopen(req, timeout=60) as resp:  # noqa: S310
            body = resp.read()
        return json.loads(body) if body else None

    def pages(self, path: str, params: dict[str, Any]) -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        page = 1
        while True:
            data = self.call("GET", path, {**params, "page": page, "limit": 200})
            rows.extend(data.get("data") or [])
            meta = (data.get("meta") or {}).get("pagination") or {}
            if page >= int(meta.get("total_pages") or 1):
                return rows
            page += 1

    def accounts(self) -> list[dict[str, Any]]:
        return [a for a in self.pages("/accounts", {"type": "asset"}) if a["attributes"].get("active", True)]

    def transactions(self, account_id: str, since: str | None) -> list[dict[str, Any]]:
        params: dict[str, Any] = {"type": "all"}
        if since:
            params["start"] = since
        return self.pages(f"/accounts/{account_id}/transactions", params)

    def delete(self, transaction_id: str) -> None:
        self.call("DELETE", f"/transactions/{transaction_id}")


def describe(row: dict[str, Any]) -> str:
    s = row["attributes"]["transactions"][0]
    ref = reference(s)
    tag = f"bank id {ref[-12:]}" if ref else "no bank id"
    return f"{s['date'][:10]}  {float(s['amount']):>10.2f}  {s.get('description', '')[:44]:44}  (id {row['id']}, {tag})"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--apply", action="store_true", help="delete the repeats; without it only list them")
    parser.add_argument("--account", help="only this Firefly account id")
    parser.add_argument("--since", help="only transactions on or after this date (YYYY-MM-DD)")
    parser.add_argument("--loose", action="store_true", help="also match rows without a bank id, by account, day, amount and description")
    args = parser.parse_args(argv)

    env = {**read_env(Path(__file__).resolve().parent.parent / ".env"), **os.environ}
    url, token = env.get("FIREFLY_VANITY_URL") or env.get("FIREFLY_URL") or "", env.get("FIREFLY_TOKEN") or ""
    if not url or not token:
        print("FIREFLY_URL and FIREFLY_TOKEN are needed (environment or .env).", file=sys.stderr)
        return 2
    api = Firefly(url, token)
    try:
        accounts = api.accounts()
    except (urllib.error.URLError, OSError) as exc:
        print(f"Firefly did not answer at {url}: {exc.__class__.__name__}", file=sys.stderr)
        return 1
    if args.account:
        accounts = [a for a in accounts if str(a["id"]) == str(args.account)]

    total_removed = 0
    for account in accounts:
        rows = api.transactions(account["id"], args.since)
        # a withdrawal from this account and a deposit into it are both listed; dedupe within the listing once
        seen: set[str] = set()
        rows = [r for r in rows if not (r["id"] in seen or seen.add(r["id"]))]
        groups = repeats(rows, args.loose)
        if not groups:
            continue
        extra = sum(len(gone) for _, gone in groups)
        print(f"\n{account['attributes']['name']}: {len(groups)} repeated transactions, {extra} copies to remove")
        for keep, gone in groups:
            print(f"  keep    {describe(keep)}")
            for row in gone:
                print(f"  remove  {describe(row)}")
                if args.apply:
                    api.delete(row["id"])
                    total_removed += 1
    if args.apply:
        print(f"\nRemoved {total_removed} repeated transactions. Reconcile the accounts to the bank balances next.")
    else:
        print("\nDry run: nothing deleted. Run again with --apply to remove them.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
