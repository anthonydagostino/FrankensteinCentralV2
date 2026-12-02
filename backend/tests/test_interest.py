"""Monthly savings interest: APY from search results, the daily balance math, and posting once per month."""

from __future__ import annotations

import json
from datetime import date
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
    page = "<b>3.50%</b> APY ... pays 3.50% APY ... a CD at 4.10% APY ... <script>9.99% APY</script> 3.50 % apy"
    assert apy_from_text(page) == Decimal("3.50")


def test_apy_needs_two_agreeing_results():
    assert apy_from_text("only once: 3.65% APY") is None
    assert apy_from_text("nothing here") is None
    assert apy_from_text("99.00% APY 99.00% APY") is None  # outside the sane range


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


def _firefly(existing_external: str | None = None) -> respx.Route:
    respx.get(f"{FF}/accounts").mock(return_value=httpx.Response(200, json={"data": [{"id": "3", "attributes": {"name": "Marcus"}}]}))
    respx.get(f"{FF}/accounts/3").mock(return_value=httpx.Response(200, json={"data": {"attributes": {"current_balance": "30000.00"}}}))
    splits = [{"date": "2026-11-20T00:00:00-05:00", "amount": "500", "source_id": "1", "destination_id": "3"}]
    if existing_external:
        splits.append({"date": "2026-11-29T00:00:00-05:00", "amount": "88", "source_id": "50", "destination_id": "3", "external_id": existing_external})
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
    respx.get("https://html.duckduckgo.com/html/").mock(return_value=httpx.Response(202, text="3.50% APY 3.50% APY challenge"))
    respx.get("https://www.bing.com/search").mock(return_value=httpx.Response(200, text="3.50% APY and 3.50% APY"))
    assert await lookup_apy("marcus apy") == (Decimal("3.50"), "www.bing.com")


@respx.mock
async def test_search_tries_other_wordings_before_giving_up():
    respx.get("https://html.duckduckgo.com/html/").mock(side_effect=[httpx.Response(200, text="no rate"), httpx.Response(200, text="3.50% APY, 3.50% APY")])
    assert await lookup_apy("marcus apy") == (Decimal("3.50"), "html.duckduckgo.com")
