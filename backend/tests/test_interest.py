"""Monthly savings interest: APY from search results, the daily balance math, and posting once per month."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime
from decimal import Decimal

import httpx
import respx

from app.integrations.interest import (
    apy_from_text,
    balance_changes,
    external_id,
    lookup_apy,
    month_interest,
    post_month,
    posting_day,
    resolve_apy,
)
from app.settings import Settings

FF = "http://firefly:8080/api/v1"


def settings(**overrides) -> Settings:
    base = dict(mock_mode=False, firefly_url="http://firefly:8080", firefly_token="tok-tok-tok", interest_account="Marcus")
    base.update(overrides)
    return Settings(_env_file=None, **base)


def test_posting_day_is_the_day_before_month_end():
    assert posting_day(2026, 12) == date(2026, 12, 30)
    assert posting_day(2026, 11) == date(2026, 11, 29)
    assert posting_day(2028, 2) == date(2028, 2, 28)  # leap year
    assert posting_day(2027, 2) == date(2027, 2, 27)


def test_apy_takes_the_rate_results_agree_on():
    page = "<b>Marcus</b> savings: <b>3.50%</b> APY ... Marcus pays 3.50% APY ... <script>Marcus 9.99% APY</script> Marcus: 3.50 % apy"
    assert apy_from_text(page) == Decimal("3.50")


def test_apy_ignores_other_banks_cds_and_up_to_offers():
    roundup = (
        "Best savings: Ally 4.40% APY. SoFi 4.40% APY. Wealthfront 4.40% APY. "
        "Marcus by Goldman Sachs: 3.65% APY. Marcus 12 month CD 4.10% APY. Marcus 4.10% APY CD. "
        "Marcus offers up to 4.10% APY with a bonus. Marcus Online Savings pays 3.65% APY."
    )
    assert apy_from_text(roundup) == Decimal("3.65")


def test_apy_needs_two_agreeing_results():
    assert apy_from_text("only once: Marcus 3.65% APY") is None
    assert apy_from_text("nothing here") is None
    assert apy_from_text("Marcus 99.00% APY, Marcus 99.00% APY") is None  # outside the sane range


def test_one_month_at_a_flat_balance_matches_the_apy():
    # a full year at a flat balance must earn the APY exactly; one 30 day month earns about 30/365 of it
    year = month_interest(Decimal("10000"), {}, date(2025, 1, 1), date(2025, 12, 31), Decimal("3.50"))
    assert year == Decimal("350.00")
    month = month_interest(Decimal("10000"), {}, date(2026, 11, 1), date(2026, 11, 30), Decimal("3.50"))
    assert Decimal("28.00") < month < Decimal("28.50")


def test_deposits_count_from_the_day_they_land():
    flat = month_interest(Decimal("1000"), {}, date(2026, 11, 1), date(2026, 11, 30), Decimal("3.50"))
    late = month_interest(Decimal("1000"), {date(2026, 11, 30): Decimal("29000")}, date(2026, 11, 1), date(2026, 11, 30), Decimal("3.50"))
    early = month_interest(Decimal("1000"), {date(2026, 11, 1): Decimal("29000")}, date(2026, 11, 1), date(2026, 11, 30), Decimal("3.50"))
    assert flat < late < early


def test_direction_comes_from_source_and_destination():
    splits = [
        {"date": "2026-11-06T00:00:00-05:00", "amount": "500", "source_id": "1", "destination_id": "3"},
        {"date": "2026-11-06T00:00:00-05:00", "amount": "-100", "source_id": "3", "destination_id": "9"},
        {"date": "2026-11-20T00:00:00-05:00", "amount": "50", "source_id": "77", "destination_id": "3", "external_id": "skip-me"},
    ]
    assert balance_changes(splits, "3", "skip-me") == {date(2026, 11, 6): Decimal("400")}


def _firefly(existing_external: str | None = None, existing_on: str = "2026-11-29") -> respx.Route:
    respx.get(f"{FF}/accounts").mock(return_value=httpx.Response(200, json={"data": [{"id": "3", "attributes": {"name": "Marcus"}}]}))
    respx.get(f"{FF}/accounts/3").mock(return_value=httpx.Response(200, json={"data": {"attributes": {"current_balance": "30000.00"}}}))
    splits = [{"date": "2026-11-20T00:00:00-05:00", "amount": "500", "source_id": "1", "destination_id": "3"}]
    if existing_external:
        splits.append({"date": f"{existing_on}T00:00:00-05:00", "amount": "88", "source_id": "50", "destination_id": "3", "external_id": existing_external})
    respx.get(f"{FF}/accounts/3/transactions").mock(
        return_value=httpx.Response(200, json={"data": [{"attributes": {"transactions": splits}}], "meta": {"pagination": {"total_pages": 1}}})
    )
    return respx.post(f"{FF}/transactions").mock(return_value=httpx.Response(200, json={"data": {"id": "999"}}))


@respx.mock
async def test_posts_a_deposit_from_the_revenue_account_on_the_posting_day():
    post = _firefly()
    result = await post_month(settings(), 2026, 11, Decimal("3.50"), "search: test")
    assert result["posted"] and result["group_id"] == "999"
    split = json.loads(post.calls.last.request.content)["transactions"][0]
    assert split["type"] == "deposit" and split["date"] == "2026-11-29"
    assert split["source_name"] == "Marcus Interest" and split["destination_id"] == "3"
    assert split["external_id"] == external_id("3", 2026, 11) and split["amount"] == result["amount"]
    assert Decimal("85") < Decimal(split["amount"]) < Decimal("90")


@respx.mock
async def test_never_posts_the_same_month_twice():
    post = _firefly(existing_external=external_id("3", 2026, 11))
    result = await post_month(settings(), 2026, 11, Decimal("3.50"), "search: test")
    assert not result["posted"] and result["skipped"] == "already posted"
    assert not post.called


@respx.mock
async def test_search_falls_through_to_the_next_engine():
    respx.get("https://html.duckduckgo.com/html/").mock(return_value=httpx.Response(202, text="Marcus 3.50% APY Marcus 3.50% APY challenge"))
    respx.get("https://www.bing.com/search").mock(return_value=httpx.Response(200, text="Marcus 3.50% APY and Marcus 3.50% APY"))
    assert await lookup_apy("marcus apy") == (Decimal("3.50"), "www.bing.com")


@respx.mock
async def test_search_tries_other_wordings_before_giving_up():
    respx.get("https://html.duckduckgo.com/html/").mock(
        side_effect=[httpx.Response(200, text="no rate"), httpx.Response(200, text="Marcus 3.50% APY, Marcus 3.50% APY")]
    )
    assert await lookup_apy("marcus apy") == (Decimal("3.50"), "html.duckduckgo.com")


@respx.mock
async def test_posted_check_covers_the_whole_month_even_with_since():
    post = _firefly(existing_external=external_id("3", 2026, 11), existing_on="2026-11-29")
    result = await post_month(settings(), 2026, 11, Decimal("3.50"), "test", since=date(2026, 11, 30))
    assert result["skipped"] == "already posted" and not post.called
    listings = [c.request.url.params for c in respx.calls if c.request.url.path.endswith("/transactions")]
    first_read = listings[0]  # the posted check reads the whole month, not just the --since window
    assert first_read["start"] == "2026-11-01" and first_read["end"] == "2026-11-30"


@respx.mock
async def test_a_post_that_failed_after_firefly_saved_it_counts_as_posted():
    _firefly()
    saved = [{"date": "2026-11-29T00:00:00-05:00", "amount": "88", "source_id": "50", "destination_id": "3", "external_id": external_id("3", 2026, 11)}]
    page = {"meta": {"pagination": {"total_pages": 1}}}
    respx.get(f"{FF}/accounts/3/transactions").mock(
        side_effect=[
            httpx.Response(200, json={"data": [], **page}),  # posted check
            httpx.Response(200, json={"data": [], **page}),  # balances
            httpx.Response(200, json={"data": [{"attributes": {"transactions": saved}}], **page}),  # re-check after the error
        ]
    )
    post = respx.post(f"{FF}/transactions").mock(return_value=httpx.Response(504))
    result = await post_month(settings(), 2026, 11, Decimal("3.50"), "test")
    assert result["posted"] and post.call_count == 1  # never retried


@respx.mock
async def test_a_failed_post_that_did_not_save_is_an_error():
    _firefly()
    respx.post(f"{FF}/transactions").mock(return_value=httpx.Response(504))
    try:
        await post_month(settings(), 2026, 11, Decimal("3.50"), "test")
    except httpx.HTTPStatusError:
        pass
    else:
        raise AssertionError("expected the 504 to surface")


def _search(rate: str) -> None:
    respx.get("https://html.duckduckgo.com/html/").mock(return_value=httpx.Response(200, text=f"Marcus {rate}% APY. Marcus {rate}% APY."))


@respx.mock
async def test_a_search_rate_far_from_the_last_one_is_not_used():
    _search("4.90")
    apy, source = await resolve_apy(settings(), "3.50")
    assert apy == Decimal("3.50") and "too far" in source


@respx.mock
async def test_a_small_move_is_accepted_and_interest_apy_is_the_reference_when_set():
    _search("3.25")
    assert (await resolve_apy(settings(), "3.50"))[0] == Decimal("3.25")
    _search("4.90")
    assert (await resolve_apy(settings(interest_apy="4.75"), "3.50"))[0] == Decimal("4.90")


# ---- the scheduler side (AppState)


def _state(tmp_path):
    from app.main import build_state

    state = build_state(settings(), db_path=str(tmp_path / "interest.db"))
    state.scheduler.trigger = lambda _name: None
    return state


@respx.mock
async def test_a_posted_month_is_skipped_without_searching(tmp_path):
    _firefly(existing_external=external_id("3", 2026, 11))
    search = respx.get("https://html.duckduckgo.com/html/").mock(return_value=httpx.Response(200, text=""))
    record = await _state(tmp_path).run_interest(2026, 11, reason="catch up")
    assert record["ok"] and record["skipped"] == "already posted" and record["reason"] == "catch up"
    assert not search.called


async def test_a_failed_month_is_retried_until_it_works(tmp_path, monkeypatch):
    import app.state as state_mod

    state = _state(tmp_path)
    outcomes = iter([{"ok": False}, {"ok": False}, {"ok": True}])
    calls = []

    async def fake_run(year, month, reason="schedule"):
        calls.append(reason)
        return next(outcomes)

    monkeypatch.setattr(state, "run_interest", fake_run)
    monkeypatch.setattr(state_mod, "INTEREST_RETRY_SECONDS", 0)
    monkeypatch.setattr(state, "interest_due", lambda _y, _m: datetime(2999, 1, 1, tzinfo=UTC))
    await state.interest_until_done(2026, 11, reason="schedule")
    assert calls == ["schedule", "retry", "retry"]


def test_posting_time_is_local_and_survives_the_daylight_saving_change(tmp_path):
    state = _state(tmp_path)
    october, november = state.interest_due(2026, 10), state.interest_due(2026, 11)
    assert october.astimezone(UTC) == datetime(2026, 10, 30, 13, 0, tzinfo=UTC)  # 09:00 EDT
    assert november.astimezone(UTC) == datetime(2026, 11, 29, 14, 0, tzinfo=UTC)  # 09:00 EST
    # the loop sleeps for (due - utcnow()), which mixes timezones and so is real elapsed time
    assert (november - october.astimezone(UTC)).total_seconds() == 30 * 86400 + 3600
