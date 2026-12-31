"""Shared application state: settings, config, db, cache, scheduler, engine, derived views."""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from collections.abc import Callable, Coroutine
from datetime import UTC, datetime, time, timedelta
from decimal import Decimal
from typing import Any

from pydantic import ValidationError

from .auth import password_configured
from .cache import Cache
from .config_loader import BenefitsCatalog, DashboardConfig, PaycheckConfig
from .db import Database
from .integrations.firefly import create_piggy_bank, set_recurrence_active, trigger_importer
from .integrations.home_assistant import HomeAssistantIntegration
from .integrations.interest import month_posted, post_month, posting_day, resolve_apy
from .scheduler import Scheduler
from .services.attention import build_attention, without_dismissed
from .services.benefits.engine import BenefitsEngine, strip_internal
from .services.brief import brief_as_text, build_brief
from .services.bucket import BucketList
from .services.cards import card_metrics, resolve_card_accounts
from .services.cash import card_ids
from .services.cashback import build as build_cashback
from .services.city import City
from .services.energy import build_energy, is_away, readings_rows
from .services.finance import build_summary, firefly_links
from .services.fitness.build import build_fitness
from .services.fitness.muscle_map import MuscleMap, load_map
from .services.fitness.settings import MAP_KEY_SETTING, SETTINGS_KEY, FitnessSettings, load_settings
from .services.kiosk import set_screen
from .services.milestones import build as build_milestones
from .services.modes import calendar_tags
from .services.modes.manager import ModeManager
from .services.modes.reactions import filter_attention, is_urgent
from .services.music import Music
from .services.networth import history as networth_history
from .services.networth import snapshot_rows
from .services.plans import Plans
from .services.progress import Progress
from .services.push import send_ntfy
from .services.recurring import detect as detect_recurring
from .services.renewals import Renewals
from .services.restock import detect as detect_restock
from .services.salary import Salary
from .services.subscriptions import audit as audit_subscriptions
from .services.subscriptions import clean_decision
from .services.tasks import Tasks
from .services.trips import Trips
from .services.year import build_year
from .settings import Settings
from .util import compile_pattern, iso, local_now, local_tz, money, today_local, utcnow
from .version import VERSION

SYNC_LAST_KEY = "firefly_sync_last"
PAYCHECK_PLAN_KEY = "paycheck_plan"
POT_MOVES_KEY = "paycheck_pot_moves"
BRIEF_LAST_KEY = "brief_last"
INTEREST_LAST_KEY = "interest_last"
DISMISSED_KEY = "attention_dismissed"
MILESTONES_SEEN_KEY = "milestones_seen"
SUBSCRIPTION_DECISIONS_KEY = "subscription_decisions"
RESTOCK_IGNORE_KEY = "restock_ignore"
RESTOCK_BOUGHT_KEY = "restock_bought"
CASHBACK_KEY = "cashback_activated"  # {"2027Q1": iso timestamp}
DISMISSED_KEEP_DAYS = 180  # a "got it" outlives anything the strip repeats; after this the entry is forgotten
INTEREST_APY_KEY = "interest_apy_last"
INTEREST_RETRY_SECONDS = 3600


def parse_clock(value: str) -> tuple[int, int] | None:
    """(hour, minute) from "HH:MM", or None when it is not a time of day."""
    parts = value.strip().split(":")
    if len(parts) != 2 or not all(p.isdigit() for p in parts):
        return None
    hour, minute = int(parts[0]), int(parts[1])
    return (hour, minute) if 0 <= hour < 24 and 0 <= minute < 60 else None


def next_daily(now: datetime, hour: int, minute: int) -> datetime:
    """The first hour:minute after `now` on the local clock, in UTC. Two local datetimes in one zone subtract as wall
    clock time, which is an hour off across a daylight saving change, so callers compare and sleep on this instead."""
    due = now.replace(hour=hour, minute=minute, second=0, microsecond=0, fold=0)
    if due.astimezone(UTC) <= now.astimezone(UTC):
        due += timedelta(days=1)
    return due.astimezone(UTC)


async def sleep_until(due: datetime) -> None:
    """Sleep to a UTC instant, going back to sleep if the timer fires early."""
    while (wait := (due - utcnow()).total_seconds()) > 0:
        await asyncio.sleep(wait)


async def daily_at(name: str, clock: str, enabled: Callable[[], bool], run: Callable[[], Coroutine[Any, Any, Any]]) -> None:
    """Run every day at a local time for as long as `enabled` says so. A bad time string logs once and exits."""
    parsed = parse_clock(clock)
    if parsed is None:
        log.error("%s must look like 07:00 (got %r); it is off", name, clock)
        return
    while True:
        await sleep_until(next_daily(local_now(), *parsed))
        if enabled():
            await run()


MEMO_SLOTS = 16  # benefits per year plus finance, recurring, cards: cleared wholesale if a client asks for many years

log = logging.getLogger("frankenstein.state")


class AppState:
    """Everything a request handler needs, built once at startup and stored on app.state.fc.

    Views derived from the Firefly cache (finance summary, cards, benefits, recurring charges) are
    computed on demand and memoized until the next Firefly refresh, override change, or day change,
    so the continuously polled routes (/api/attention, /api/finance/summary) cost O(1) after the first call.
    """

    def __init__(self, settings: Settings, config: DashboardConfig, catalog: BenefitsCatalog, db: Database, cache: Cache):
        self.settings = settings
        self.config = config
        self.catalog = catalog
        self.db = db
        self.cache = cache
        self.scheduler = Scheduler(cache)
        self.engine = BenefitsEngine(catalog, config.cards)
        self.integrations: dict[str, Any] = {}
        self._memo: dict[str, tuple[tuple[Any, ...], Any]] = {}  # view name -> (key it was computed for, value)
        self.bucket = BucketList(db)
        self.tasks = Tasks(db, settings)
        self.trips = Trips(db, settings)
        self.city = City(db, settings)
        self.salary = Salary(db, settings)
        self.plans = Plans(db, settings)
        self.renewals = Renewals(db)
        self.renewals.seed_config(config.renewals)
        if not settings.is_mocked("trips"):  # mock mode shows the fixture demo, never the real trips
            self.plans.seed_config(config.trips)
        self.progress = Progress(self)
        self._overrides_version = 0  # bumped whenever overrides, manual usage, or UI settings change
        self.background_tasks: set[asyncio.Task[Any]] = set()  # keeps fire-and-forget tasks alive until done

        # ---- daily bank import (the importer is asked once a day; Firefly is re-read 90 seconds later)
        self.modes = ModeManager(
            self.db,
            calendar=self._mode_calendar,
            suggestions=lambda now: calendar_tags.suggestions_from_cache(self.cache, self.modes.settings(), now),
            spawn=self.spawn,
        )

    def add_music(self, ha: HomeAssistantIntegration) -> None:
        async def notify(title: str, body: str) -> None:
            if self.settings.ntfy_topic and self.settings.ntfy_url:
                try:
                    await send_ntfy(self.settings, title=title, body=body, tags=["musical_note"])
                except Exception as exc:
                    log.warning("music push failed: %s", exc.__class__.__name__)

        self.music = Music(
            self.db,
            ha,
            ha.home.music,
            clock=local_now,
            away=self._music_away,
            screen=lambda want: set_screen(self.settings, want),
            notify=notify,
            refresh=lambda: self.scheduler.trigger("smarthome"),
        )

    def _music_away(self) -> str | None:
        """Why music would play to an empty apartment. An office day counts as home until the phone leaves: the
        calendar says office from midnight, and the morning alarm comes before the train."""
        if (self.modes.current or self.modes.evaluate("read")).mode in ("WORK_TRAVEL", "WEEKEND_AWAY", "VACATION"):
            return "you are away"
        return "your phone is not home" if is_away(None, self.modes.last_location(), self.modes.settings().zones.home) else None

    def _mode_calendar(self) -> tuple[list[Any], bool]:
        """Tagged calendar events plus every planned trip, as the mode engine's calendar input."""
        events, stale = calendar_tags.from_cache(self.cache, self.modes.settings())
        return sorted([*events, *self.plans.calendar_modes()], key=lambda c: c.start), stale

    async def warm_trip_weather(self) -> None:
        """Scheduler hook after each weather refresh: the destination forecast for the next trip stays fresh for the brief."""
        try:
            await self.plans.view(utcnow())
        except Exception as exc:
            log.warning("trip weather failed: %s", exc.__class__.__name__)

    def sync_configured(self) -> bool:
        s = self.settings
        integration = self.integrations.get("firefly")
        return bool(s.firefly_importer_url and s.firefly_importer_secret and s.firefly_sync_at) and not (integration is not None and integration.is_mocked())

    def sync_status(self) -> dict[str, Any]:
        """The last automatic import attempt, for the status page and the finance widget."""
        return {"configured": self.sync_configured(), "at": self.settings.firefly_sync_at or None, "last": self.db.get_json(SYNC_LAST_KEY, dict)}

    async def run_sync(self, reason: str = "schedule") -> dict[str, Any]:
        """One import attempt, recorded whatever the outcome; the Firefly refresh follows 90 seconds later."""
        record: dict[str, Any] = {"at": iso(utcnow()), "reason": reason}
        try:
            result = await trigger_importer(self.settings)
            record.update(ok=bool(result["ok"]), status_code=result["status_code"], mode=result["mode"], error=None)
        except Exception as exc:
            record.update(ok=False, status_code=None, mode=None, error=f"{exc.__class__.__name__}: {exc}"[:200])
            log.warning("bank import (%s) failed: %s", reason, record["error"])
        self.db.set_setting(SYNC_LAST_KEY, json.dumps(record))
        if record["ok"]:

            async def refresh_after_import() -> None:
                await asyncio.sleep(90)
                self.scheduler.trigger("firefly")

            self.spawn(refresh_after_import())
        return record

    async def sync_loop(self) -> None:
        """Import once a day at FIREFLY_SYNC_AT."""
        await daily_at("FIREFLY_SYNC_AT", self.settings.firefly_sync_at, self.sync_configured, self.run_sync)

    # ---- monthly savings interest (the day before the last day of each month)
    def interest_configured(self) -> bool:
        s = self.settings
        integration = self.integrations.get("firefly")
        return bool(s.firefly_url and s.firefly_token and s.interest_account) and not (integration is not None and integration.is_mocked())

    async def run_interest(self, year: int, month: int, reason: str = "schedule") -> dict[str, Any]:
        """Post the month's interest if it is not there yet, and record the attempt.

        Whether the month is already posted is checked before the rate is looked up, so a restart or a retry
        of a finished month costs one Firefly read and no web search."""
        record: dict[str, Any] = {"at": iso(utcnow()), "reason": reason, "month": f"{year:04d}-{month:02d}"}
        try:
            if await month_posted(self.settings, year, month):
                record.update(account=self.settings.interest_account, posted=False, skipped="already posted", ok=True, error=None)
            else:
                apy, source = await resolve_apy(self.settings, self.db.get_setting(INTEREST_APY_KEY))
                if apy is None:
                    raise LookupError(f"no APY found ({source}); set INTEREST_APY in .env")
                if source.startswith("search"):
                    self.db.set_setting(INTEREST_APY_KEY, str(apy))
                record.update(await post_month(self.settings, year, month, apy, source), ok=True, error=None)
        except Exception as exc:
            record.update(ok=False, error=f"{exc.__class__.__name__}: {exc}"[:200])
            log.warning("interest for %04d-%02d (%s) failed: %s", year, month, reason, record["error"])
        self.db.set_setting(INTEREST_LAST_KEY, json.dumps(record))
        if record.get("posted"):
            log.info("posted %s interest for %s: %s at %s%% APY", record["account"], record["month"], record["amount"], record["apy"])
            self.scheduler.trigger("firefly")
        return record

    def interest_due(self, year: int, month: int) -> datetime:
        """When a month's interest is posted: INTEREST_POST_AT local time on the day before month end."""
        hour, minute = parse_clock(self.settings.interest_post_at) or (9, 0)
        return datetime.combine(posting_day(year, month), time(hour, minute), tzinfo=local_tz())

    async def interest_until_done(self, year: int, month: int, reason: str) -> None:
        """Run the month, and after a failure retry hourly until the next month's posting time."""
        nxt = (year + 1, 1) if month == 12 else (year, month + 1)
        deadline = self.interest_due(*nxt)
        while True:
            record = await self.run_interest(year, month, reason)
            if record["ok"] or utcnow() + timedelta(seconds=INTEREST_RETRY_SECONDS) >= deadline:
                return
            await asyncio.sleep(INTEREST_RETRY_SECONDS)
            reason = "retry"

    async def interest_loop(self) -> None:
        """Catch up the last month (and this one if its time has passed), then wake at each posting time.
        Sleeps are measured in UTC so a daylight saving change cannot wake the loop an hour early."""
        if parse_clock(self.settings.interest_post_at) is None:
            log.error("INTEREST_POST_AT must look like 09:00 (got %r); monthly interest is off", self.settings.interest_post_at)
            return
        now = local_now()
        prev = (now.year - 1, 12) if now.month == 1 else (now.year, now.month - 1)
        await self.run_interest(*prev, reason="catch up")
        if now >= self.interest_due(now.year, now.month):
            await self.interest_until_done(now.year, now.month, reason="catch up")
        while True:
            now = local_now()
            year, month = now.year, now.month
            if now >= self.interest_due(year, month):
                year, month = (year + 1, 1) if month == 12 else (year, month + 1)
            await sleep_until(self.interest_due(year, month))
            if self.interest_configured():
                await self.interest_until_done(year, month, reason="schedule")

    def interest_status(self) -> dict[str, Any]:
        account = self.settings.interest_account or None
        return {"configured": self.interest_configured(), "account": account, "last": self.db.get_json(INTEREST_LAST_KEY, dict)}

    def spawn(self, coro: Coroutine[Any, Any, Any]) -> None:
        """Run a coroutine in the background without losing the task reference."""
        task = asyncio.create_task(coro)
        self.background_tasks.add(task)
        task.add_done_callback(self.background_tasks.discard)

    def derived_envelope(self, module: str, builder: Callable[[], Any], source: str = "firefly") -> dict[str, Any]:
        """Envelope for a view computed from a cached module: same status and freshness as its source,
        the module name of the view, and a clear error (never a 500) if the derivation itself fails."""
        env = self.cache.envelope(source)
        env["module"] = module
        if env["data"] is not None:
            try:
                env["data"] = builder()
            except Exception as exc:
                log.exception("%s view failed", module)
                env["status"] = "error"
                env["error"] = f"Could not compute {module}: {exc.__class__.__name__}"
                env["data"] = None
        return env

    # ---- the paycheck plan: dashboard.yaml is the default, an edit on the page is saved over it
    def paycheck_plan(self) -> PaycheckConfig:
        """The plan in force: the one saved from the page when it validates, else the config."""
        saved = self.db.get_json(PAYCHECK_PLAN_KEY, dict)
        if saved is not None:
            try:
                return PaycheckConfig.model_validate(saved)
            except ValidationError:
                log.warning("saved paycheck plan no longer validates; using the config")
        return self.config.paycheck

    def save_paycheck_plan(self, plan: PaycheckConfig) -> None:
        self.db.set_setting(PAYCHECK_PLAN_KEY, plan.model_dump_json())

    def reset_paycheck_plan(self) -> None:
        self.db.execute("DELETE FROM settings WHERE key = ?", (PAYCHECK_PLAN_KEY,))

    def paycheck_plan_saved(self) -> bool:
        return self.db.get_json(PAYCHECK_PLAN_KEY, dict) is not None

    def pot_moves(self) -> dict[str, dict[str, str]]:
        """Set-aside contributions marked as moved to savings: line name -> {"YYYY-MM": amount}."""
        raw = self.db.get_json(POT_MOVES_KEY, dict) or {}
        return {str(k): {str(m): str(a) for m, a in v.items()} for k, v in raw.items() if isinstance(v, dict)}

    def set_pot_move(self, name: str, month: str, amount: str | None) -> dict[str, dict[str, str]]:
        """Mark (amount given) or unmark (None) one line's contribution for one month."""
        moves = self.pot_moves()
        months = moves.setdefault(name, {})
        if amount is None:
            months.pop(month, None)
            if not months:
                moves.pop(name, None)
        else:
            months[month] = amount
        self.db.set_setting(POT_MOVES_KEY, json.dumps(moves))
        return moves

    # ---- firefly derived
    def firefly_data(self) -> dict[str, Any] | None:
        data: dict[str, Any] | None = self.cache.data("firefly")
        return data

    def card_accounts(self) -> dict[str, dict[str, Any] | None]:
        """Firefly account per configured card id (None when unresolved), honoring pins saved in settings."""
        data = self.firefly_data() or {}
        return resolve_card_accounts(self.config.cards, data.get("accounts") or [], self.db)

    def overrides(self) -> dict[int, dict[str, Any]]:
        rows = self.db.fetchall("SELECT * FROM benefit_overrides")
        return {int(r["firefly_journal_id"]): dict(r) for r in rows}

    def manual_usage(self) -> dict[str, dict[str, Decimal]]:
        out: dict[str, dict[str, Decimal]] = {}
        for r in self.db.fetchall("SELECT benefit_id, period_key, amount FROM benefit_manual_usage"):
            out.setdefault(r["benefit_id"], {})[r["period_key"]] = money(r["amount"])
        return out

    def invalidate_benefits(self) -> None:
        """Call after anything that changes a derived view's input other than Firefly data itself."""
        self._overrides_version += 1
        self._memo.clear()

    def _firefly_key(self) -> tuple[Any, ...]:
        """Memo key shared by every Firefly derived view: it changes on refresh, override edits, and at midnight."""
        entry = self.cache.get("firefly")
        return (iso(entry.fetched_at) if entry else None, self._overrides_version, today_local().isoformat())

    def _memoized(self, name: str, key: tuple[Any, ...], builder: Callable[[], Any]) -> Any:
        hit = self._memo.get(name)
        if hit is not None and hit[0] == key:
            return hit[1]
        if len(self._memo) >= MEMO_SLOTS:
            self._memo.clear()
        value = builder()
        self._memo[name] = (key, value)
        return value

    def benefits(self, year: int | None = None) -> dict[str, Any] | None:
        """Engine result for the year, memoized per year on the Firefly key."""
        data = self.firefly_data()
        if data is None:
            return None
        today = today_local()
        year = year or today.year
        result: dict[str, Any] = self._memoized(
            f"benefits:{year}",
            self._firefly_key(),
            lambda: self.engine.compute(data.get("transactions") or [], self.card_accounts(), self.overrides(), self.manual_usage(), today, year),
        )
        return result

    def benefits_public(self, year: int | None = None, compact: bool = False) -> dict[str, Any] | None:
        """The benefits view without the internal classification rows; compact also drops each benefit's history and evidence."""
        result = self.benefits(year)
        if not result:
            return None
        public = strip_internal(result)
        if compact:
            slim = [{**c, "benefits": [{k: v for k, v in b.items() if k not in ("history", "evidence")} for b in c["benefits"]]} for c in public["cards"]]
            public = {**public, "cards": slim}
        return public

    def finance_summary(self) -> dict[str, Any] | None:
        """Finance summary view, memoized to the minute (freshness hours are reported to one decimal)."""
        data = self.firefly_data()
        if data is None:
            return None
        now = local_now()
        summary: dict[str, Any] = self._memoized(
            "finance",
            (*self._firefly_key(), now.strftime("%H:%M")),
            lambda: build_summary(data, self.config, self.settings.firefly_vanity_url, now.date(), now, self.spend_sources()),
        )
        return summary

    # ---- which account a purchase is paid from (the marks behind "from Marcus")
    def spend_sources(self) -> dict[int, dict[str, Any]]:
        return {int(r["journal_id"]): dict(r) for r in self.db.fetchall("SELECT * FROM spend_sources")}

    def set_spend_source(self, journal_id: int, account_id: str | None) -> dict[str, Any] | None:
        """Mark a purchase as paid from `account_id` (the savings account), or clear the mark with None. The row keeps the
        purchase's description, amount and date so the mark still reads once the purchase leaves the transaction window."""
        data = self.firefly_data() or {}
        row = next((t for t in data.get("transactions") or [] if int(t["journal_id"]) == journal_id), None)
        if account_id is None:
            self.db.execute("DELETE FROM spend_sources WHERE journal_id = ?", (journal_id,))
            self.invalidate_benefits()
            return None
        if row is None:
            raise ValueError("that transaction is not in the Firefly window")
        if row.get("type") != "withdrawal":
            raise ValueError("only a purchase can be paid from savings")
        self.db.execute(
            "INSERT INTO spend_sources (journal_id, account_id, description, amount, date, created_at) VALUES (?, ?, ?, ?, ?, ?) "
            "ON CONFLICT(journal_id) DO UPDATE SET account_id = excluded.account_id",
            (journal_id, account_id, row["description"], row["amount"], row["date"], iso(utcnow())),
        )
        self.invalidate_benefits()
        return {"journal_id": journal_id, "account_id": account_id}

    # ---- Firefly's recurring transactions
    def recurrences(self) -> list[dict[str, Any]]:
        """Firefly's own scheduled transactions. In mock mode a switch is remembered locally so the page behaves."""
        data = self.firefly_data() or {}
        rows = [dict(r) for r in data.get("recurrences") or []]
        integration = self.integrations.get("firefly")
        if integration is not None and integration.is_mocked():
            overrides = self.db.get_json("recurrence_active", dict) or {}
            for r in rows:
                if r["id"] in overrides:
                    r["active"] = bool(overrides[r["id"]])
            rows.sort(key=lambda r: (not r["active"], r["title"].lower()))
        return rows

    async def set_recurrence_active(self, recurrence_id: str, active: bool) -> None:
        integration = self.integrations.get("firefly")
        if integration is not None and integration.is_mocked():
            overrides = self.db.get_json("recurrence_active", dict) or {}
            overrides[recurrence_id] = active
            self.db.set_setting("recurrence_active", json.dumps(overrides))
            return
        await set_recurrence_active(self.settings, recurrence_id, active)
        self.scheduler.trigger("firefly")

    # ---- Savings goals (Firefly piggy banks)
    def goals(self) -> list[dict[str, Any]]:
        """Firefly's piggy banks. In mock mode a goal added from the page is kept locally so the form works."""
        data = self.firefly_data() or {}
        rows = [dict(g) for g in data.get("piggy_banks") or []]
        integration = self.integrations.get("firefly")
        if integration is not None and integration.is_mocked():
            rows.extend(self.db.get_json("goals_local", list) or [])
        return rows

    def goal_accounts(self) -> list[dict[str, Any]]:
        """Asset accounts a goal can live on (savings first), never a card."""
        data = self.firefly_data() or {}
        rows = [a for a in data.get("accounts") or [] if a.get("type") == "asset" and a.get("role") != "ccAsset"]
        rows.sort(key=lambda a: (a.get("role") != "savingAsset", str(a.get("name") or "").lower()))
        return [{"id": a["id"], "name": a["name"], "role": a.get("role")} for a in rows]

    async def add_goal(self, name: str, target: str, account_id: str, target_date: str | None, notes: str) -> dict[str, Any]:
        account = next((a for a in self.goal_accounts() if a["id"] == account_id), None)
        if account is None:
            raise ValueError("a goal lives on a checking or savings account")
        integration = self.integrations.get("firefly")
        if integration is not None and integration.is_mocked():
            rows = self.db.get_json("goals_local", list) or []
            goal = {
                "id": f"local-{len(rows) + 1}",
                "name": name,
                "account_id": account_id,
                "account_name": account["name"],
                "target": target,
                "saved": "0.00",
                "left": target,
                "pct": 0.0,
                "this_month": "0.00",
                "start_date": local_now().date().isoformat(),
                "target_date": target_date,
                "notes": notes,
                "order": 99,
            }
            rows.append(goal)
            self.db.set_setting("goals_local", json.dumps(rows))
            return goal
        new_id = await create_piggy_bank(self.settings, name, account_id, target, target_date, notes)
        self.scheduler.trigger("firefly")
        return {"id": new_id, "name": name, "account_id": account_id, "account_name": account["name"], "target": target}

    # ---- Discover 5% calendar
    def cashback_activated(self) -> dict[str, Any]:
        stored = self.db.get_json(CASHBACK_KEY, dict) or {}
        return {str(k): v for k, v in stored.items()}

    def set_cashback_activated(self, quarter: str, activated: bool) -> dict[str, Any]:
        quarter = quarter.upper()
        if not (len(quarter) == 6 and quarter[:4].isdigit() and quarter[4] == "Q" and quarter[5] in "1234"):
            raise ValueError(f"not a quarter: {quarter}")
        stored = self.cashback_activated()
        if activated:
            stored[quarter] = iso(utcnow())
        else:
            stored.pop(quarter, None)
        self.db.set_setting(CASHBACK_KEY, json.dumps(stored))
        self._memo.pop("cashback", None)
        return stored

    def cashback(self) -> dict[str, Any] | None:
        data = self.firefly_data()
        if data is None:
            return None
        activated = self.cashback_activated()
        result: dict[str, Any] = self._memoized(
            "cashback",
            (*self._firefly_key(), tuple(sorted(activated))),
            lambda: build_cashback(self.config.cashback, data.get("accounts") or [], data.get("transactions") or [], today_local(), activated),
        )
        return result

    # ---- energy
    def away_now(self) -> bool:
        """Nobody home, by the mode and the phone's last zone event."""
        decision = self.modes.current or self.modes.evaluate("read")
        return is_away(decision.mode, self.modes.last_location(), self.modes.settings().zones.home)

    def record_energy(self) -> None:
        """Today's first and latest reading of every lifetime meter, on every smart home refresh."""
        rows = readings_rows(self.cache.data("smarthome"), today_local())
        if rows:
            self.db.executemany(
                "INSERT INTO energy_readings (day, entity, first, latest) VALUES (?, ?, ?, ?) ON CONFLICT(day, entity) DO UPDATE SET latest = excluded.latest",
                rows,
            )

    def energy(self) -> dict[str, Any] | None:
        today = today_local()
        rows = [
            dict(r)
            for r in self.db.fetchall("SELECT day, entity, first, latest FROM energy_readings WHERE day >= ?", ((today - timedelta(days=7)).isoformat(),))
        ]
        ha = self.integrations.get("smarthome")
        rate = ha.home.energy.rate_per_kwh if ha is not None else None
        return build_energy(self.cache.data("smarthome"), rows, today, rate, bool(self._safe("away", self.away_now)))

    # ---- net worth over time
    def record_balances(self) -> None:
        """One balance row per account for today, replaced on every Firefly refresh so the day ends with its last reading."""
        data = self.firefly_data()
        rows = snapshot_rows((data or {}).get("accounts") or [], today_local())
        if rows:
            self.db.executemany("INSERT OR REPLACE INTO balance_snapshots (date, account_id, name, type, balance, include) VALUES (?, ?, ?, ?, ?, ?)", rows)

    def net_worth_history(self, days: int = 90) -> dict[str, Any] | None:
        data = self.firefly_data()
        if data is None:
            return None
        snapshots = [
            dict(r)
            for r in self.db.fetchall(
                "SELECT date, account_id, type, balance, include FROM balance_snapshots WHERE date >= ?", ((today_local() - timedelta(days=days)).isoformat(),)
            )
        ]
        result: dict[str, Any] = self._memoized(
            f"networth:{days}",
            (*self._firefly_key(), len(snapshots)),
            lambda: networth_history(data.get("accounts") or [], data.get("transactions") or [], snapshots, today_local(), days),
        )
        return result

    # ---- the year so far
    def finance_year(self, year: int) -> dict[str, Any] | None:
        data = self.firefly_data()
        if data is None:
            return None
        plan, moves = self.paycheck_plan(), self.pot_moves()
        span = (f"{year}-01-01", f"{year}-12-31")
        # only the first and the last day are needed: the change over the year is one minus the other
        snapshots = [
            dict(r)
            for r in self.db.fetchall(
                "SELECT date, account_id, type, balance, include FROM balance_snapshots WHERE date IN ("
                "(SELECT MIN(date) FROM balance_snapshots WHERE date BETWEEN ? AND ?), (SELECT MAX(date) FROM balance_snapshots WHERE date BETWEEN ? AND ?))",
                (*span, *span),
            )
        ]
        cards = card_ids(data.get("accounts") or [], self.config.finance)
        result: dict[str, Any] = self._memoized(
            f"year:{year}",
            (*self._firefly_key(), plan.model_dump_json(), json.dumps(moves, sort_keys=True), len(snapshots)),
            lambda: build_year(today_local(), plan, self.config.finance, data, snapshots, cards, moves, year),
        )
        return result

    def recurring_ignored(self) -> set[str]:
        raw = self.db.get_setting("recurring_ignore") or ""
        return {k for k in raw.split("\n") if k}

    def set_recurring_ignored(self, key: str, ignore: bool) -> set[str]:
        keys = self.recurring_ignored()
        if ignore:
            keys.add(key)
        else:
            keys.discard(key)
        self.db.set_setting("recurring_ignore", "\n".join(sorted(keys)))
        self.invalidate_benefits()
        return keys

    # ---- restock: what runs out and when
    def restock_ignored(self) -> set[str]:
        raw = self.db.get_setting(RESTOCK_IGNORE_KEY) or ""
        return {k for k in raw.split("\n") if k}

    def set_restock_ignored(self, key: str, ignore: bool) -> set[str]:
        keys = self.restock_ignored()
        (keys.add if ignore else keys.discard)(key)
        self.db.set_setting(RESTOCK_IGNORE_KEY, "\n".join(sorted(keys)))
        self.invalidate_benefits()
        return keys

    def restock_bought(self) -> dict[str, str]:
        stored = self.db.get_json(RESTOCK_BOUGHT_KEY, dict) or {}
        return {str(k): str(v) for k, v in stored.items() if isinstance(v, str)}

    def set_restock_bought(self, key: str, bought: bool) -> dict[str, str]:
        """Record that a thing was bought today (or take the tick back). Firefly's row replaces the tick once imported."""
        marks = self.restock_bought()
        if bought:
            marks[key] = today_local().isoformat()
        else:
            marks.pop(key, None)
        self.db.set_setting(RESTOCK_BOUGHT_KEY, json.dumps(marks))
        self.invalidate_benefits()
        return marks

    def restock(self) -> dict[str, Any] | None:
        """Restock predictor output, memoized on the Firefly key; the recurring detector's clusters are left out."""
        data = self.firefly_data()
        if data is None:
            return None
        cfg = self.config.restock

        def build() -> dict[str, Any]:
            subs = {i["key"] for i in (self.recurring() or {}).get("items") or []}
            return detect_restock(
                data.get("transactions") or [],
                today_local(),
                subscriptions=subs,
                bought=self.restock_bought(),
                ignored=self.restock_ignored(),
                labels=cfg.labels,
                exclude_match=cfg.exclude_match,
                min_days=cfg.min_days,
                max_days=cfg.max_days,
                links=firefly_links(self.settings.firefly_vanity_url),
            )

        restock: dict[str, Any] = self._memoized("restock", self._firefly_key(), build)
        return restock

    # ---- the subscription audit: keep or cancel, and the price creep
    def subscription_decisions(self) -> dict[str, dict[str, Any]]:
        raw = self.db.get_json(SUBSCRIPTION_DECISIONS_KEY, dict) or {}
        return {str(k): v for k, v in raw.items() if isinstance(v, dict)}

    def set_subscription_decision(self, key: str, body: dict[str, Any]) -> dict[str, dict[str, Any]]:
        """Keep, cancel by a day, or clear (decision None). Raises ValueError with words for the form."""
        decisions = self.subscription_decisions()
        cleaned = clean_decision(body)
        if cleaned is None:
            decisions.pop(key, None)
        else:
            decisions[key] = {**cleaned, "at": today_local().isoformat()}
        self.db.set_setting(SUBSCRIPTION_DECISIONS_KEY, json.dumps(decisions))
        return decisions

    def subscriptions(self) -> dict[str, Any] | None:
        recurring = self.recurring()
        if recurring is None:
            return None
        decisions = self.subscription_decisions()
        result: dict[str, Any] = self._memoized(
            "subscriptions",
            (*self._firefly_key(), json.dumps(decisions, sort_keys=True)),
            lambda: audit_subscriptions(recurring, decisions, today_local(), compile_pattern(self.config.subscriptions.exclude_match)),
        )
        return result

    def recurring(self) -> dict[str, Any] | None:
        """Recurring charge detector output, memoized on the Firefly key (the ignore list bumps the key)."""
        data = self.firefly_data()
        if data is None:
            return None
        recurring: dict[str, Any] = self._memoized(
            "recurring",
            self._firefly_key(),
            lambda: detect_recurring(data.get("transactions") or [], today_local(), self.recurring_ignored(), firefly_links(self.settings.firefly_vanity_url)),
        )
        return recurring

    # ---- fitness (derived from the Lock-In export)
    def fitness_settings(self) -> FitnessSettings:
        return load_settings(self.db.get_setting(SETTINGS_KEY))

    def save_fitness_settings(self, settings: FitnessSettings) -> None:
        self.db.set_setting(SETTINGS_KEY, settings.model_dump_json())
        self.invalidate_benefits()

    def muscle_map(self) -> MuscleMap:
        return load_map(self.db.get_setting(MAP_KEY_SETTING))

    def save_muscle_entry(self, key: str, entry: dict[str, Any]) -> None:
        """Store one exercise's entry as an override on top of the seed map."""
        raw = self.db.get_setting(MAP_KEY_SETTING)
        overrides = json.loads(raw) if raw else {}
        overrides[key] = entry
        self.db.set_setting(MAP_KEY_SETTING, json.dumps(overrides))
        self.invalidate_benefits()

    def fitness(self) -> dict[str, Any] | None:
        """The fitness analytics payload, memoized on the Lock-In refresh and the settings version."""
        data = self.cache.data("lockin") or {}
        export = data.get("_export")
        if not export:
            return None
        entry = self.cache.get("lockin")
        key = (iso(entry.fetched_at) if entry else None, self._overrides_version, today_local().isoformat())
        result: dict[str, Any] = self._memoized("fitness", key, lambda: build_fitness(export, today_local(), self.fitness_settings(), self.muscle_map()))
        return result

    def cards(self) -> dict[str, Any] | None:
        """Card balances, limits, and benefit totals for the cards widget."""
        data = self.firefly_data()
        if data is None:
            return None
        benefits = self.benefits() or {}
        by_card = {c["card"]: c for c in benefits.get("cards", [])}
        classified = benefits.get("_classified", {})
        accounts = self.card_accounts()
        links = firefly_links(self.settings.firefly_vanity_url)
        today = today_local()
        return {
            "cards": [
                card_metrics(
                    card,
                    accounts.get(card.id),
                    data.get("accounts") or [],
                    data.get("transactions") or [],
                    classified.get(card.id, []),
                    by_card.get(card.id),
                    today,
                    links,
                )
                for card in self.config.cards
            ]
        }

    @staticmethod
    def _safe[T](label: str, builder: Callable[[], T]) -> T | None:
        """A view for the strip or the brief, or None if it fails: one broken view must not take the others down."""
        try:
            return builder()
        except Exception as exc:
            log.warning("%s view failed: %s", label, exc)
            return None

    def attention(self, location: str | None = None) -> list[dict[str, Any]]:
        """Items for the attention strip, built only from cached data so it never calls out. What the user has
        said "got it" to is left out here, so the brief, the push and every view agree."""
        benefits = self._safe("benefits", self.benefits_public)
        finance = self._safe("finance", self.finance_summary)
        recurring = self._safe("recurring", self.recurring)
        cashback = self._safe("cashback", self.cashback)
        trip = self._safe("plans", self.plans.next_trip)
        tasks = self._safe("tasks", self.tasks.open)
        restock = self._safe("restock", self.restock)
        renewals = self._safe("renewals", lambda: self.renewals.summary(today_local()))
        subscriptions = self._safe("subscriptions", self.subscriptions)
        away = bool(self._safe("away", self.away_now))
        items = build_attention(
            self.cache, benefits, finance, utcnow(), location, recurring, self.fitness_settings(), cashback, trip, tasks, restock, renewals, subscriptions, away
        )
        items = without_dismissed(items, self.dismissed_attention())
        return filter_attention(items, self.modes.reaction()["notification_level"])

    def attention_view(self, location: str | None = None) -> dict[str, Any]:
        return {"items": self.attention(location), "dismissed": len(self.dismissed_attention())}

    # ---- milestones: round numbers crossed and coming, streaks
    def milestones_seen(self) -> dict[str, str]:
        raw = self.db.get_json(MILESTONES_SEEN_KEY, dict) or {}
        return {str(k): str(v) for k, v in raw.items()}

    def mark_milestone_seen(self, item_id: str) -> dict[str, str]:
        seen = self.milestones_seen()
        seen[item_id] = today_local().isoformat()
        if len(seen) > 200:  # the oldest fall off; a milestone that old is not new anyway
            seen = dict(sorted(seen.items(), key=lambda kv: kv[1])[-200:])
        self.db.set_setting(MILESTONES_SEEN_KEY, json.dumps(seen))
        return seen

    def milestones(self) -> dict[str, Any]:
        history = self._safe("networth", lambda: self.net_worth_history(90))
        return build_milestones(today_local(), history, self.cache.data("lockin"), self.pot_moves(), self.milestones_seen())

    # ---- "got it": chips the user has waved away
    def dismissed_attention(self) -> dict[str, dict[str, Any]]:
        stored = self.db.get_json(DISMISSED_KEY, dict) or {}
        cutoff = iso(utcnow() - timedelta(days=DISMISSED_KEEP_DAYS)) or ""
        return {k: v for k, v in stored.items() if isinstance(v, dict) and str(v.get("at") or "") >= cutoff}

    def dismiss_attention(self, item_id: str, location: str | None = None) -> dict[str, Any]:
        """Hide one chip. Only an item the strip is showing right now can be dismissed, and never a critical one."""
        match = next((i for i in self.attention(location) if i["id"] == item_id), None)
        if match is None:
            raise KeyError(item_id)
        if not match["dismissable"]:
            raise ValueError("a critical item cannot be dismissed")
        stored = self.dismissed_attention()
        stored[item_id] = {"at": iso(utcnow()), "title": match["title"], "source": match["source"]}
        self.db.set_setting(DISMISSED_KEY, json.dumps(stored))
        return stored[item_id]

    def restore_attention(self) -> int:
        """Bring every dismissed chip back."""
        count = len(self.dismissed_attention())
        self.db.set_setting(DISMISSED_KEY, "{}")
        return count

    def brief(self, location: str | None = None) -> dict[str, Any]:
        """The daily brief, built from cached data only."""
        benefits = self._safe("benefits", self.benefits_public)
        finance = self._safe("finance", self.finance_summary)
        now = utcnow()
        return build_brief(
            self.cache,
            finance,
            benefits,
            self.attention(location),
            now,
            location,
            self.settings.brief_commute_min,
            reactions=self.modes.reaction(),
            cashback=self._safe("cashback", self.cashback),
            trip=self._safe("plans", lambda: (self.plans.summary() or {}).get("next")),
            tasks=self._safe("tasks", self.tasks.open),
        )

    # ---- the morning push (ntfy)
    def brief_push_configured(self) -> bool:
        return bool(self.settings.ntfy_topic and self.settings.ntfy_url and self.settings.brief_at)

    def brief_push_status(self) -> dict[str, Any]:
        return {"configured": self.brief_push_configured(), "at": self.settings.brief_at or None, "last": self.db.get_json(BRIEF_LAST_KEY, dict)}

    async def send_brief(self, reason: str = "schedule") -> dict[str, Any]:
        """Build the brief and push it to the phone; the attempt is recorded whatever happens."""
        record: dict[str, Any] = {"at": iso(utcnow()), "reason": reason}
        try:
            brief = self.brief()
            reaction = self.modes.reaction()
            if reaction["notification_level"] == "urgent" and reason != "manual" and not any(is_urgent(i) for i in self.attention()):
                record.update(ok=True, error=None, headline=brief["headline"], skipped=f"{reaction['mode']}: urgent alerts only, nothing urgent today")
                self.db.set_setting(BRIEF_LAST_KEY, json.dumps(record))
                log.info("brief push (%s) skipped: %s", reason, record["skipped"])
                return record
            await send_ntfy(
                self.settings,
                title=f"{brief['day_part'].capitalize()} brief",
                body=brief_as_text(brief),
                tags=["sunrise"] if brief["day_part"] == "morning" else [],
                priority=4 if any(it["tone"] == "bad" for it in brief["actions"]) else 3,
            )
            record.update(ok=True, error=None, headline=brief["headline"])
        except Exception as exc:
            record.update(ok=False, error=f"{exc.__class__.__name__}: {exc}"[:200])
            log.warning("brief push (%s) failed: %s", reason, record["error"])
        self.db.set_setting(BRIEF_LAST_KEY, json.dumps(record))
        return record

    async def brief_loop(self) -> None:
        """Push the brief once a day at BRIEF_AT."""
        await daily_at("BRIEF_AT", self.settings.brief_at, self.brief_push_configured, self.send_brief)

    async def weekly_loop(self) -> None:
        """Ask for the week's decision on Sundays at WEEKLY_AT."""
        await daily_at("WEEKLY_AT", self.settings.weekly_at, self.weekly_push_configured, self.progress.send_weekly)

    def weekly_push_configured(self) -> bool:
        return bool(self.settings.ntfy_topic and self.settings.ntfy_url and self.settings.weekly_at)

    def plex_client_id(self) -> str:
        """Stable X-Plex-Client-Identifier, generated once and kept in the settings table."""
        existing = self.db.get_setting("plex_client_id")
        if existing:
            return existing
        value = str(uuid.uuid4())
        self.db.set_setting("plex_client_id", value)
        return value

    def public_config(self) -> dict[str, Any]:
        """Non-secret configuration for the browser: owner, timezone, locations, link tiles, cards, UI and privacy settings."""
        links = []
        for tile in self.config.links:
            url = self.settings.url_from_env(tile.env_url)
            if url:
                links.append({"name": tile.name, "url": url, "icon": tile.icon})
        ui_settings = self.db.all_settings()
        return {
            "version": VERSION,
            "owner_name": self.config.owner_name,
            "timezone": self.config.timezone,
            "locations": [{"name": loc.name, "default": loc.default} for loc in self.config.weather.locations],
            "selected_location": ui_settings.get("weather_location") or self.config.weather.default_location.name,
            "units": self.config.weather.units,
            "links": links,
            "cards": [{"id": c.id, "label": c.label} for c in self.config.cards],
            "ui": {
                "theme": self.config.ui.theme,
                "accent": self.config.ui.accent,
                "kiosk_rotate_seconds": self.config.ui.kiosk_rotate_seconds,
                # the page background, a preference saved from Settings so the kiosk box follows it too: smoke or true black
                "backdrop": "black" if ui_settings.get("backdrop") == "black" else "smoke",
            },
            "privacy": {
                "hide_amounts_by_default": ui_settings.get("privacy_blur", str(self.config.finance.hide_amounts_by_default).lower()) == "true",
                "kiosk_hide_amounts": self.config.finance.kiosk_hide_amounts,
            },
            "features": {
                "finance_sync": bool(self.settings.firefly_importer_url and self.settings.firefly_importer_secret),
                "docker_restart": bool(self.settings.docker_allow_restart),
                "writeback_tags": bool(self.settings.firefly_writeback_tags),
                "kiosk": bool(self.settings.kiosk_token),
                "mock_mode": self.settings.mock_mode,
            },
            "auth": {"password_configured": password_configured(self.settings)},
            "catalog_last_verified": self.catalog.last_verified.isoformat(),
            "currency": self.config.finance.currency,
        }
