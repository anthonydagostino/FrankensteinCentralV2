"""Running independent calls at once: order, the limit, what a failure does, and the Firefly paging built on it."""

from __future__ import annotations

import asyncio

import httpx
import pytest
import respx

from app.db import Database
from app.integrations import firefly
from app.integrations.base import attempt, error_text, together
from app.settings import Settings


async def test_together_keeps_order_and_respects_the_limit():
    running = peak = 0

    async def call(n: int) -> int:
        nonlocal running, peak
        running += 1
        peak = max(peak, running)
        await asyncio.sleep(0.001 * (10 - n))  # the first one finishes last
        running -= 1
        return n

    assert await together((call(n) for n in range(10)), limit=3) == list(range(10))
    assert peak == 3


@pytest.mark.filterwarnings("error")
async def test_together_stops_the_others_when_one_fails():
    seen: list[str] = []

    async def slow(name: str) -> None:
        seen.append(name)
        try:
            await asyncio.sleep(5)
            seen.append(f"{name} finished")
        except asyncio.CancelledError:
            seen.append(f"{name} stopped")
            raise

    async def bad() -> None:
        await asyncio.sleep(0.001)
        raise KeyError("boom")

    with pytest.raises(KeyError):
        await together([slow("a"), bad(), slow("waiting")], limit=2)
    # nothing is still running afterward, whether or not the waiting call got to start before the stop
    assert seen[:1] == ["a"] and "a stopped" in seen and not any(s.endswith("finished") for s in seen)


async def test_attempt_notes_the_failure_and_the_text_keeps_a_fixed_order():
    errors: dict[str, str] = {}

    async def fail(text: str) -> None:
        raise ConnectionError(text)

    assert await attempt("second", fail("two"), errors, [], "X") == []
    assert await attempt("first", fail("one"), errors, None, "X") is None
    assert error_text(errors, ["first", "missing", "second"]) == "first: one; second: two"


@respx.mock
async def test_firefly_pages_come_together_but_at_most_four_at_a_time_and_in_order():
    running = peak = 0

    async def page(req: httpx.Request) -> httpx.Response:
        nonlocal running, peak
        running += 1
        peak = max(peak, running)
        await asyncio.sleep(0.002)
        running -= 1
        n = int(req.url.params["page"])
        return httpx.Response(200, json={"data": [{"id": n}], "meta": {"pagination": {"total_pages": 12}}})

    respx.get("http://ff/api/v1/transactions").mock(side_effect=page)
    async with firefly.firefly_client(Settings(_env_file=None, firefly_url="http://ff/", firefly_token="t" * 20)) as ff:
        assert [r["id"] for r in await ff.paged("/transactions")] == list(range(1, 13))
    assert peak == firefly.MAX_REQUESTS


def test_get_json_only_returns_what_was_asked_for(tmp_path):
    db = Database(tmp_path / "j.db")
    assert db.get_json("k", dict) is None
    for raw, kind, expected in (('{"a": 1}', dict, {"a": 1}), ("[1]", dict, None), ("[1]", list, [1]), ("not json", dict, None), ("", dict, None)):
        db.set_setting("k", raw)
        assert db.get_json("k", kind) == expected
