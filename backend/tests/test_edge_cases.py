"""Cases a normal day never shows: odd input, restarts, midnight, and secrets in the wrong place."""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest
import respx

from app import auth
from app.cache import Cache
from app.config_loader import CardConfig, DashboardConfig, FinanceConfig, get_dashboard_config
from app.db import Database
from app.integrations.base import BaseIntegration
from app.integrations.firefly import normalize_accounts
from app.main import app, build_state
from app.routes.health import ALLOWED_KEYS
from app.scheduler import Scheduler
from app.services.attention import MAX_ITEMS, build_attention, item_id
from app.services.brief.rules import in_days, sentence
from app.services.cards import card_metrics
from app.services.cashback import category_of
from app.services.finance import freshness
from app.services.fitness.build import _strength
from app.services.fitness.calc import SetRow
from app.services.fitness.muscle_map import validate_entry
from app.services.live_video import newest
from app.services.paycheck import build_paycheck
from app.settings import get_settings
from app.util import money, money_or_none

from .conftest import api_client, live_settings
from .test_paycheck import ACCOUNTS, CARDS, CFG, FIN, pay

TOKENS = {"access_token": "oura-access-secret", "refresh_token": "oura-refresh-secret"}


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    return api_client(tmp_path_factory, load=("firefly",), login=True)


# ------------------------------------------------------------------ secrets
def test_the_settings_route_lists_preferences_and_never_what_else_the_table_holds(client):
    db = app.state.fc.db
    db.set_setting("oura_tokens", json.dumps(TOKENS))
    db.set_setting("mode_location_token", "a-hash")
    db.set_setting("card_account:amex_gold", "4")
    try:
        for reply in (client.get("/api/settings"), client.post("/api/settings", json={"values": {"weather_location": "Toms River", "oura_tokens": "x"}})):
            assert reply.status_code == 200
            assert "secret" not in reply.text and "a-hash" not in reply.text
            shown = reply.json()["values"]
            assert shown["card_account:amex_gold"] == "4"
            assert all(k in ALLOWED_KEYS or k.startswith("card_account:") for k in shown)
    finally:
        db.execute("DELETE FROM settings WHERE key IN ('oura_tokens', 'mode_location_token', 'card_account:amex_gold')")


def test_the_push_topic_is_redacted_like_a_password():
    assert "my-private-topic" in live_settings(ntfy_topic="my-private-topic")().secret_values()


# ------------------------------------------------------------------ sign in and URLs
def test_a_kiosk_token_outside_ascii_is_refused_not_a_crash():
    assert auth.kiosk_token_valid("é") is False
    assert auth.kiosk_token_valid(get_settings().kiosk_token) is True


def test_a_password_longer_than_bcrypt_reads_is_wrong_not_a_crash():
    import bcrypt

    settings = live_settings(dashboard_password_hash=bcrypt.hashpw(b"right", bcrypt.gensalt(4)).decode())()
    assert auth.verify_password("right", settings) is True
    assert auth.verify_password("x" * 100, settings) is False


def test_a_null_byte_in_a_path_is_not_found(client):
    assert client.get("/x%00y").status_code == 404


# ------------------------------------------------------------------ money that is not a number
@pytest.mark.parametrize("bad", ["NaN", "Infinity", "-inf"])
def test_money_must_be_finite(bad):
    with pytest.raises(ArithmeticError):
        money(bad)
    assert money_or_none(bad) is None


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("/api/finance/goals", {"name": "Boat", "target": "NaN", "account_id": "1"}),
        ("/api/salary", {"starts": "2026-01", "base": "NaN"}),
        ("/api/salary", {"starts": "2026-01", "base": "Infinity"}),
    ],
)
def test_routes_refuse_an_amount_that_is_not_a_number(client, path, body):
    assert client.post(path, json=body).status_code in (400, 422)


def test_a_benefit_mark_needs_a_period_of_its_own_kind(client):
    monthly = next(b for b in app.state.fc.engine.benefits if b.period == "monthly")
    good = {"benefit_id": monthly.id, "period_key": "2026-M12"}
    assert client.post("/api/benefits/manual", json={**good, "period_key": "2026-Q4"}).status_code == 400
    assert client.post("/api/benefits/manual", json={**good, "amount": "NaN"}).status_code in (400, 422)


def test_two_plan_lines_with_one_name_are_refused(client):
    plan = client.get("/api/finance/paycheck").json()["data"]
    assert plan
    line = {"name": "Rent", "group": "fixed", "monthly": "10.00", "match": ""}
    reply = client.put("/api/finance/paycheck", json={"lines": [line, {**line, "name": "rent "}]})
    assert reply.status_code in (400, 422)


def test_a_salary_field_can_be_emptied_and_the_others_stay(client):
    entry = client.get("/api/salary").json()["data"]["entries"][0]
    assert client.patch(f"/api/salary/{entry['id']}", json={"age": None}).status_code == 200
    after = next(e for e in client.get("/api/salary").json()["data"]["entries"] if e["id"] == entry["id"])
    assert after["age"] is None and after["base"] == entry["base"] and after["starts"] == entry["starts"]


def test_a_visit_field_can_be_emptied_and_its_notes_keep_their_lines(client):
    visit = client.post("/api/trips", json={"place": "Rome", "country": "Italy", "lat": 41.9, "lon": 12.5, "started": "2025-05-01", "notes": "one\n  two  \n"})
    assert visit.status_code == 200
    visit_id = next(v["id"] for v in client.get("/api/trips").json()["data"]["visits"] if v["place"] == "Rome")
    row = app.state.fc.trips.get(visit_id)
    assert row["notes"] == "one\ntwo"
    assert client.patch(f"/api/trips/{visit_id}", json={"started": None}).status_code == 200
    row = app.state.fc.trips.get(visit_id)
    assert row["started"] is None and row["place"] == "Rome" and row["notes"] == "one\ntwo"
    assert client.patch(f"/api/trips/{visit_id}", json={"place": None}).status_code == 400  # a visit needs a place


# ------------------------------------------------------------------ the refresh loop and the cache
class Counting(BaseIntegration):
    name = "counting"
    interval_seconds = 3600

    def __init__(self) -> None:
        super().__init__(live_settings()(), get_dashboard_config())
        self.runs = 0
        self.started = asyncio.Event()
        self.go_on = asyncio.Event()

    def is_configured(self) -> bool:
        return True

    def is_mocked(self) -> bool:
        return False

    async def fetch(self) -> dict:
        self.runs += 1
        self.started.set()
        await self.go_on.wait()
        return {"runs": self.runs}

    def mock(self) -> dict:
        return {}


async def test_a_refresh_asked_for_during_a_refresh_is_not_lost(monkeypatch):
    monkeypatch.setattr("app.scheduler.random.random", lambda: 0.0)
    scheduler, integration = Scheduler(Cache(None)), Counting()
    scheduler.register(integration)
    await scheduler.start()
    try:
        await asyncio.wait_for(integration.started.wait(), 2)
        integration.started.clear()
        scheduler.trigger("counting")  # the first refresh is still running
        integration.go_on.set()
        await asyncio.wait_for(integration.started.wait(), 2)
        assert integration.runs == 2
    finally:
        await scheduler.stop()


def test_a_module_that_no_longer_exists_leaves_the_cache(tmp_path):
    db = Database(tmp_path / "c.db")
    old = Cache(db)
    for name in ("weather", "retired"):
        old.configure(name, 60, True, [])
        old.set_ok(name, {"x": 1})
    cache = Cache(db)
    cache.configure("weather", 60, True, [])
    cache.forget_unregistered()
    assert cache.data("weather") == {"x": 1} and cache.data("retired") is None
    assert db.fetchone("SELECT count(*) AS n FROM cache WHERE key = 'retired'")["n"] == 0


async def test_a_background_crash_is_logged_and_shutdown_waits_for_the_rest(tmp_path, caplog):
    state = build_state(get_settings(), db_path=str(tmp_path / "b.db"))
    closed = []

    async def crash() -> None:
        raise ValueError("boom")

    async def forever() -> None:
        try:
            await asyncio.sleep(3600)
        finally:
            closed.append(True)

    with caplog.at_level(logging.ERROR):
        state.spawn(crash())
        state.spawn(forever())
        await asyncio.sleep(0.01)
    assert any("crash" in r.getMessage() for r in caplog.records)
    await state.stop_background()
    assert closed == [True] and not state.background_tasks


async def test_a_viewer_is_let_go_when_the_camera_stream_breaks():
    async def broken():
        yield b"one"
        raise ValueError("a bad frame")

    async def watch() -> list[bytes]:
        return [frame async for frame in newest(broken())]

    with pytest.raises(ValueError, match="bad frame"):
        await asyncio.wait_for(watch(), 2)


# ------------------------------------------------------------------ the attention strip
def rainy() -> Cache:
    cache = Cache(None)
    cache.set_ok("weather", {"default": "A", "locations": {"A": {"alerts": [], "badges": ["umbrella"]}}})
    return cache


def test_got_it_to_todays_umbrella_does_not_hide_the_next_one():
    noon = datetime(2026, 12, 9, 17, 0, tzinfo=UTC)
    today, later, tomorrow = (build_attention(rainy(), None, None, noon + timedelta(hours=h))[0]["id"] for h in (0, 3, 24))
    assert today == later != tomorrow
    assert item_id("a", "b") == item_id("a", "b") != item_id("a", "b", "2026-12-09")


def test_the_strip_is_cut_after_the_hidden_items_and_counts_only_those_hiding_now(tmp_path, monkeypatch):
    state = build_state(get_settings(), db_path=str(tmp_path / "a.db"))
    items = [{"id": f"i{n}", "severity": "warning", "title": f"t{n}", "source": "x"} for n in range(MAX_ITEMS + 2)]
    monkeypatch.setattr(state, "_attention_items", lambda _location: items)
    monkeypatch.setattr(state, "dismissed_attention", lambda: {"i0", "gone-long-ago"})
    view = state.attention_view()
    assert [i["id"] for i in view["items"]] == [f"i{n}" for n in range(1, MAX_ITEMS + 1)]
    assert view["dismissed"] == 1


def test_the_calendar_countdown_is_worked_out_when_it_is_read():
    start = datetime(2026, 12, 9, 17, 0, tzinfo=UTC)
    cache = Cache(None)
    event = {"title": "Standup", "minutes_until": 29, "in_progress": False, "start": start.isoformat(), "end": (start + timedelta(minutes=15)).isoformat()}
    cache.set_ok("calendar", {"next_event": event})

    def titles(at: datetime) -> list[str]:
        return [i["title"] for i in build_attention(cache, None, None, at) if i["source"] == "calendar"]

    assert titles(start - timedelta(minutes=5)) == ["Standup in 5 min"]
    assert titles(start + timedelta(minutes=5)) == ["Now: Standup"]
    assert titles(start + timedelta(minutes=16)) == [] and titles(start - timedelta(hours=2)) == []


def test_brief_words_for_days_and_sentences():
    assert [in_days(n) for n in (0, 1, 2)] == ["today", "tomorrow", "in 2 days"]
    assert sentence("low HRV") == "Low HRV" and sentence("") == ""


# ------------------------------------------------------------------ money rules
def test_paying_the_card_is_not_a_refund():
    day = date(2026, 12, 9)
    card = {"id": "3", "name": "Gold", "type": "asset", "role": "ccAsset", "balance": "-50.00"}

    def row(kind: str, amount: str, text: str) -> dict:
        ends = {"source_id": "3", "destination_id": "9"} if kind == "withdrawal" else {"source_id": "9", "destination_id": "3"}
        return {"type": kind, "amount": amount, "date": day.isoformat(), "description": text, "category_name": None, "tags": [], **ends}

    bought, back, paid = row("withdrawal", "80.00", "GROCER"), row("deposit", "30.00", "GROCER REFUND"), row("deposit", "500.00", "PAYMENT RECEIVED, THANK YOU")
    config = CardConfig(id="gold", label="Amex Gold", firefly_account_match="(?i)gold", annual_fee=325)
    out = card_metrics(config, card, [card], [bought, back, paid], [], None, day, {})
    assert (out["spend_month"], out["spend_30d"], out["back_month"]) == ("50.00", "50.00", "30.00")


def test_the_quarterly_deposit_is_not_a_paycheck():
    cfg = CFG.model_copy(update={"quarterly_match": "(?i)quarterly"})
    lump = {**pay(9, "2027-01-20", "12000.00"), "description": "PALANTIR PAYROLL QUARTERLY"}
    data = {"accounts": ACCOUNTS, "transactions": [pay(1, "2027-01-15"), lump]}
    with_lump = build_paycheck(cfg, FIN, data, date(2027, 1, 21), CARDS)
    without = build_paycheck(cfg, FIN, {**data, "transactions": [pay(1, "2027-01-15")]}, date(2027, 1, 21), CARDS)
    assert with_lump["checks"] == without["checks"]


def test_interest_this_dashboard_posts_is_not_news_from_the_bank():
    now = datetime(2026, 12, 9, 17, 0, tzinfo=UTC)
    accounts = [{"id": "1", "name": "Savings", "type": "asset", "role": "savingAsset"}]

    def row(day: str, external: str) -> dict:
        return {"type": "deposit", "date": f"{day}T12:00:00-05:00", "source_id": "9", "destination_id": "1", "external_id": external, "amount": "1.00"}

    data = {"transactions": [row("2026-12-01", "bank-1"), row("2026-12-09", "fc-interest-1-2026-12")]}
    only_bank = {"transactions": data["transactions"][:1]}
    cfg = FinanceConfig()
    assert freshness(data, accounts, now, cfg.stale_after_hours) == freshness(only_bank, accounts, now, cfg.stale_after_hours)


def test_a_zero_virtual_balance_is_no_credit_limit():
    def limit(value: str | None):
        return normalize_accounts([{"id": 1, "attributes": {"name": "x", "type": "asset", "virtual_balance": value, "current_balance": "1"}}])[0][
            "credit_limit"
        ]

    assert limit("0.000000000000") is None and limit(None) is None and limit("5000") == "5000.00"


def test_a_phone_bill_is_not_gas():
    gas = ["Gas stations and EV charging"]
    assert category_of({"description": "T-MOBILE AUTOPAY"}, gas) is None
    assert category_of({"description": "MOBIL 4411 TOMS RIVER"}, gas) == gas[0]


# ------------------------------------------------------------------ fitness
def test_the_first_day_of_a_high_rep_exercise_is_a_baseline_not_a_record():
    first, later = date(2026, 12, 1), date(2026, 12, 8)
    rows = [SetRow(first, "a", "calf", 0, 100.0, 20), SetRow(first, "a", "calf", 1, 120.0, 18), SetRow(later, "b", "calf", 0, 130.0, 18)]
    out = _strength(rows, {}, {}, date(2026, 12, 7))
    assert [(p["date"], p["weight"]) for p in out["recent_prs"]] == [("2026-12-08", 130.0)] and out["prs_this_week"] == 1


def test_a_muscle_named_twice_counts_once():
    assert validate_entry("x", {"primary": ["chest", "chest"], "secondary": ["triceps", "triceps"]})["primary"] == ["chest"]


# ------------------------------------------------------------------ routes to services that are down
@respx.mock
def test_a_service_that_does_not_answer_is_a_bad_gateway_not_a_crash(client, monkeypatch):
    state = app.state.fc
    live = live_settings(plex_url="http://plex:32400", plex_token="ptok", docker_host="tcp://proxy:2375", docker_allow_restart=True)()
    monkeypatch.setattr(state, "settings", live)
    for name in ("plex", "docker"):
        monkeypatch.setattr(state.integrations[name], "settings", live)
    monkeypatch.setattr(state.cache, "data", lambda _name: {"groups": [{"containers": [{"id": "abc123abc123"}]}]})
    respx.route(host="plex").mock(side_effect=httpx.ConnectError("down"))
    respx.route(host="proxy").mock(side_effect=httpx.ReadTimeout("slow"))
    assert client.get("/api/plex/image", params={"path": "/library/metadata/1/thumb/2"}).status_code == 502
    assert client.post("/api/containers/abc123abc123/restart").status_code == 502


async def test_a_model_named_without_a_tag_is_the_latest_one(monkeypatch):
    from app.routes import llm

    async def installed(_settings) -> list[str]:
        return ["dolphin-phi:latest"]

    monkeypatch.setattr(llm, "installed_models", installed)
    settings = live_settings(ollama_url="http://ollama:11434", ollama_model="dolphin-phi")()
    assert (await llm.status(settings))["status"] == "ok"
    settings = live_settings(ollama_url="http://ollama:11434", ollama_model="other")()
    assert (await llm.status(settings))["status"] == "degraded"


# ------------------------------------------------------------------ configuration
def test_a_misspelled_timezone_is_named_at_startup():
    with pytest.raises(ValueError, match="America/New_Yrok"):
        DashboardConfig(timezone="America/New_Yrok")


def test_a_month_missed_while_down_is_retried_like_the_scheduled_one(tmp_path, monkeypatch):
    state = build_state(get_settings(), db_path=str(tmp_path / "i.db"))
    asked = []

    async def until_done(year, month, reason):
        asked.append((year, month, reason))
        raise asyncio.CancelledError

    monkeypatch.setattr(state, "interest_until_done", until_done)
    loop = state.interest_loop
    with pytest.raises(asyncio.CancelledError):
        asyncio.run(loop())
    assert asked and asked[0][2] == "catch up"


# ---- keys and the shipped configuration


def test_a_compose_comment_is_not_a_value(monkeypatch):
    s = live_settings(kiosk_token="# long random string", ntfy_topic="  # note", session_days="# days")()
    assert s.kiosk_token == "" and s.ntfy_topic == "" and s.session_days == 30
    monkeypatch.setenv("GCAL_ICS_EXTRA", "# another feed")
    assert s.env_value("GCAL_ICS_EXTRA") == ""


@pytest.mark.parametrize("key", ["", "  ", "change-me-to-a-long-random-string"])
def test_a_public_signing_key_is_replaced_by_a_kept_random_one(tmp_path, key):
    from app.auth import signing_key

    s = live_settings(secret_key=key, data_dir=tmp_path / "data")()
    made = signing_key(s)
    assert len(made) >= 48 and signing_key(s) == made
    assert (tmp_path / "data/secret_key").stat().st_mode & 0o077 == 0
    assert signing_key(live_settings(secret_key="my-own-long-key", data_dir=tmp_path)()) == "my-own-long-key"


@pytest.mark.parametrize(
    ("category", "description", "line"),
    [
        ("Transportation", "NJ TRANSIT RAIL", "NJ Transit to Union"),
        (None, "NJT MOBILE", "NJ Transit to Union"),
        ("Transportation", "OMNY NYCT", "Subway"),
        ("Supplements", "OPTIMUM NUTRITION", "Supplements"),
        (None, "OPTIMUM CABLE", "Internet"),
        (None, "DELTA DENTAL", "Dental"),
        (None, "DELTA AIR LINES", "Trips"),
        (None, "UNITED HEALTHCARE", "Medical and copays"),
        (None, "UNITED AIRLINES", "Trips"),
        (None, "HOUSE OF PIZZA", None),
        ("Housing", "ACH", "Rent"),
        (None, "SKINCARE CO", None),
        (None, "HUNTER SKI RESORT", "Hobbies"),
    ],
)
def test_the_shipped_plan_puts_a_purchase_on_the_right_line(category, description, line):
    from app.config_loader import get_dashboard_config
    from app.services.paycheck import matches

    row = {"category_name": category, "description": description}
    assert next((p.name for p in get_dashboard_config().paycheck.lines if matches(p, row)), None) == line


def test_marcus_by_goldman_is_not_the_gold_card():
    from app.config_loader import compile_pattern, get_dashboard_config

    gold = compile_pattern(next(c for c in get_dashboard_config().cards if c.id == "amex_gold").firefly_account_match)
    assert gold.search("Amex Gold") and not gold.search("Marcus by Goldman Sachs")
