"""Shared by the fixture generators: how a fixture file is laid out."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent


def layout(node: Any, depth: int = 0) -> str:
    """JSON with one record per line: objects are spread out by key, and every item of a list of records gets one line."""
    pad = " " * (depth + 1)
    if isinstance(node, dict) and node:
        rows = [f"{pad}{json.dumps(key)}: {layout(value, depth + 1)}" for key, value in node.items()]
        return "{\n" + ",\n".join(rows) + "\n" + " " * depth + "}"
    if isinstance(node, list) and any(isinstance(item, dict | list) for item in node):
        return "[\n" + ",\n".join(pad + json.dumps(item) for item in node) + "\n" + " " * depth + "]"
    return json.dumps(node)


def write_fixture(name: str, data: Any) -> None:
    path = HERE / name
    path.parent.mkdir(exist_ok=True)
    path.write_text(layout(data) + "\n", encoding="utf-8")
    print("wrote", path)
