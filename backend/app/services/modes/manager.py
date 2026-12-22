"""Keeps the current mode: gathers the inputs, runs the engine, records a change, tells the subscribers."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import logging
import secrets
from collections.abc import Callable, Coroutine
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal

from ...db import Database
from ...util import iso, parse_iso, utcnow
from .engine import MODES, CalendarMode, Decision, Inputs, LocationEvent, Mode, Override, decide, explain, override_expiry
from .reactions import REACTIONS_KEY, Reaction, load_reactions, resolve
from .settings import SETTINGS_KEY, ModeSettings, load_mode_settings

log = logging.getLogger("frankenstein.modes")

OVERRIDE_KEY = "modes_override"
LOCATION_TOKEN_KEY = "modes_location_token"  # noqa: S105 - a settings key, not a secret; it holds the sha256 of the token and the date it was made; the token itself is never stored
LOOP_SECONDS = 5 * 60
LOCATION_WINDOW_HOURS = 72

Subscriber = Callable[[Decision, Decision | None], Coroutine[Any, Any, None] | None]
CalendarProvider = Callable[[], tuple[list[CalendarMode], bool]]
SuggestionProvider = Callable[[datetime], list[dict[str, Any]]]


class ModeManager:
    """One per app. `evaluate` is synchronous so routes and tests can call it; async subscribers are spawned."""

    def __init__(
        self,
        db: Database,
        calendar: CalendarProvider | None = None,
        suggestions: SuggestionProvider | None = None,
        spawn: Callable[[Coroutine[Any, Any, Any]], None] | None = None,
        clock: Callable[[], datetime] = utcnow,
    ) -> None:
        self.db = db
        self._calendar = calendar or (lambda: ([], False))
        self._suggestions = suggestions or (lambda _now: [])
        self._spawn = spawn
        self._clock = clock
        self._subscribers: list[Subscriber] = []
        self.current: Decision | None = None
        self.evaluated_at: datetime | None = None
        self.last_trigger = ""
        self._wake = asyncio.Event()
        self._hold_until: datetime | None = None  # the five minute gap between location-driven changes

    # ---- settings
    def settings(self) -> ModeSettings:
        return load_mode_settings(self.db.get_setting(SETTINGS_KEY))

    def save_settings(self, settings: ModeSettings) -> Decision:
        self.db.set_setting(SETTINGS_KEY, settings.model_dump_json())
        return self.evaluate("settings")

    # ---- reactions: what each mode changes
    def reactions(self) -> dict[Mode, Reaction]:
        return load_reactions(self.db.get_setting(REACTIONS_KEY))

    def save_reactions(self, table: dict[str, Reaction]) -> None:
        current = self.reactions()
        current.update({m: r for m, r in table.items() if m in MODES})
        self.db.set_setting(REACTIONS_KEY, json.dumps({m: r.model_dump() for m, r in current.items()}))

    def reaction(self) -> dict[str, Any]:
        """The resolved row for the current mode (evaluating first if nothing has run yet)."""
        decision = self.current or self.evaluate("read")
        return resolve(decision.mode, self.reactions())

    # ---- subscribers (the seam a Home Assistant bridge would hang on)
    def subscribe(self, callback: Subscriber) -> None:
        """Called with (new, previous) only when the mode changes; a coroutine result is scheduled."""
        self._subscribers.append(callback)

    # ---- override
    def override(self) -> Override | None:
        raw = self.db.get_setting(OVERRIDE_KEY)
        if not raw:
            return None
        try:
            data = json.loads(raw)
            set_at, expires_at = parse_iso(data.get("set_at")), parse_iso(data.get("expires_at"))
            mode = data.get("mode")
            if mode not in MODES or set_at is None:
                return None
            return Override(mode, set_at, expires_at, str(data.get("until") or "until_cleared"))
        except (ValueError, TypeError, AttributeError):
            return None

    def set_override(self, mode: Mode, until: str, day: date | None = None) -> Decision:
        """Choose a mode by hand. SICK defaults to the end of the day; everything else to four hours."""
        if mode not in MODES:
            raise ValueError(f"unknown mode {mode!r}")
        now = self._clock()
        settings = self.settings()
        expires_at = override_expiry(until, now, settings, day)
        self.db.set_setting(OVERRIDE_KEY, json.dumps({"mode": mode, "set_at": iso(now), "expires_at": iso(expires_at), "until": until}))
        return self.evaluate("override")

    def clear_override(self) -> Decision:
        self.db.set_setting(OVERRIDE_KEY, "")
        return self.evaluate("override")

    # ---- phone location: a token of its own, zone names only, never coordinates
    def _token_record(self) -> dict[str, Any] | None:
        raw = self.db.get_setting(LOCATION_TOKEN_KEY)
        if not raw:
            return None
        try:
            data = json.loads(raw)
        except ValueError:
            return None
        return data if isinstance(data, dict) and data.get("hash") else None

    def location_token_set(self) -> bool:
        return self._token_record() is not None

    def create_location_token(self) -> tuple[str, datetime]:
        """Make (or rotate) the token the phone sends. Returned once; only its hash is kept."""
        token = secrets.token_urlsafe(32)
        now = self._clock()
        self.db.set_setting(LOCATION_TOKEN_KEY, json.dumps({"hash": hashlib.sha256(token.encode()).hexdigest(), "since": iso(now)}))
        return token, now

    def revoke_location_token(self) -> None:
        self.db.set_setting(LOCATION_TOKEN_KEY, "")

    def location_token_valid(self, token: str | None) -> bool:
        rec = self._token_record()
        if rec is None or not token:
            return False
        return hmac.compare_digest(hashlib.sha256(token.encode()).hexdigest(), str(rec["hash"]))

    def purge_locations(self, now: datetime) -> None:
        cutoff = now.astimezone(UTC) - timedelta(days=self.settings().location_retention_days)
        self.db.execute("DELETE FROM location_events WHERE at < ?", (iso(cutoff),))

    def last_location(self) -> dict[str, Any] | None:
        row = self.db.fetchone("SELECT zone, event, at, received_at FROM location_events ORDER BY at DESC, id DESC LIMIT 1")
        return dict(row) if row else None

    def record_location(self, zone: str, event: str, at: datetime | None = None) -> dict[str, Any]:
        """Store one phone event and re-evaluate. Duplicates are dropped, and a change that follows another
        location-driven change within the minimum gap waits until the gap has passed (the loop finishes it)."""
        settings = self.settings()
        zones = settings.zones
        name = zone.strip().lower()
        if name not in (zones.home, zones.office, zones.weekend):
            raise ValueError(f"unknown zone {zone!r}: use {zones.home}, {zones.office} or {zones.weekend}")
        if event not in ("arrive", "leave"):
            raise ValueError("event must be arrive or leave")
        now = self._clock()
        when = (now if at is None else at).astimezone(UTC)
        if when > now + timedelta(minutes=5):
            when = now
        if when < now - timedelta(days=settings.location_retention_days):
            raise ValueError("event is older than the retention window")
        self.purge_locations(now)
        last = self.last_location()
        if last and last["zone"] == name and last["event"] == event:
            return {"accepted": False, "reason": "duplicate", "zone": name, "event": event, "at": iso(when)}
        self.db.execute("INSERT INTO location_events(zone, event, at, received_at) VALUES(?,?,?,?)", (name, event, iso(when), iso(now)))
        gap = timedelta(minutes=settings.location_min_gap_minutes)
        prev = self.db.fetchone("SELECT started_at FROM mode_history WHERE source = 'location' ORDER BY id DESC LIMIT 1")
        prev_at = parse_iso(prev["started_at"]) if prev else None
        if prev_at is not None and now - prev_at < gap:
            self._hold_until = (prev_at + gap).astimezone(UTC)
            self._wake.set()  # the loop recomputes its delay and evaluates when the gap has passed
            return {"accepted": True, "deferred_until": iso(self._hold_until), "zone": name, "event": event, "at": iso(when)}
        decision = self.evaluate("location")
        return {"accepted": True, "zone": name, "event": event, "at": iso(when), "mode": decision.mode}

    def location_status(self) -> dict[str, Any]:
        rec = self._token_record()
        last = self.last_location()
        zones = self.settings().zones
        return {
            "token_set": rec is not None,
            "token_since": rec.get("since") if rec else None,
            "last_event": {"zone": last["zone"], "event": last["event"], "at": last["at"]} if last else None,
            "retention_days": self.settings().location_retention_days,
            "zones": [zones.home, zones.office, zones.weekend],
        }

    # ---- inputs
    def locations(self, now: datetime) -> tuple[LocationEvent, ...]:
        since = now.astimezone(UTC) - timedelta(hours=LOCATION_WINDOW_HOURS)
        rows = self.db.fetchall("SELECT zone, event, at FROM location_events WHERE at >= ? ORDER BY at, id", (iso(since),))
        out: list[LocationEvent] = []
        for r in rows:
            at = parse_iso(r["at"])
            if at is not None and r["event"] in ("arrive", "leave"):
                out.append(LocationEvent(str(r["zone"]), r["event"], at))
        return tuple(out)

    def inputs(self, now: datetime) -> Inputs:
        calendar, stale = self._calendar()
        return Inputs(override=self.override(), calendar=tuple(calendar), calendar_stale=stale, locations=self.locations(now))

    # ---- evaluation
    def evaluate(self, trigger: str) -> Decision:
        now = self._clock()
        self.purge_locations(now)
        decision = decide(self.inputs(now), now, self.settings())
        previous = self.current
        self.current, self.evaluated_at, self.last_trigger = decision, now, trigger
        last = self.db.fetchone("SELECT mode FROM mode_history ORDER BY id DESC LIMIT 1")
        changed = (last["mode"] if last else None) != decision.mode
        if changed:
            self.db.execute(
                "INSERT INTO mode_history(mode, reason, source, started_at, expires_at, trigger, details) VALUES(?,?,?,?,?,?,?)",
                (decision.mode, decision.reason, decision.source, iso(now), iso(decision.expires_at), trigger, json.dumps(decision.details)),
            )
            log.info("mode %s (%s: %s) after %s", decision.mode, decision.source, decision.reason, trigger)
            self._notify(decision, previous)
        self._wake.set()
        return decision

    def _notify(self, decision: Decision, previous: Decision | None) -> None:
        for cb in self._subscribers:
            try:
                result = cb(decision, previous)
                if asyncio.iscoroutine(result):
                    if self._spawn is not None:
                        self._spawn(result)
                    else:
                        result.close()
            except Exception as exc:  # a subscriber must never break the mode
                log.exception("mode subscriber failed: %s", exc)

    def since(self) -> datetime | None:
        row = self.db.fetchone("SELECT started_at FROM mode_history ORDER BY id DESC LIMIT 1")
        return parse_iso(row["started_at"]) if row else None

    def history(self, days: int = 30) -> list[dict[str, Any]]:
        since = self._clock().astimezone(UTC) - timedelta(days=days)
        rows = self.db.fetchall("SELECT * FROM mode_history WHERE started_at >= ? ORDER BY id DESC", (iso(since),))
        return [
            {
                "id": r["id"],
                "mode": r["mode"],
                "reason": r["reason"],
                "source": r["source"],
                "started_at": r["started_at"],
                "expires_at": r["expires_at"],
                "trigger": r["trigger"],
                "details": json.loads(r["details"] or "{}"),
            }
            for r in rows
        ]

    def simulate(
        self,
        at: datetime | None = None,
        override: Override | Literal[False] | None = False,
        calendar: tuple[CalendarMode, ...] | None = None,
        calendar_stale: bool | None = None,
        locations: tuple[LocationEvent, ...] | None = None,
    ) -> dict[str, Any]:
        """The decision for a time and inputs, with the trace, without saving anything. Any input left out is the live one.

        `override=False` means "use the stored override"; `None` means "simulate with no override"."""
        now = (at or self._clock()).astimezone(UTC)
        live = self.inputs(now)
        inputs = Inputs(
            override=live.override if override is False else override,
            calendar=live.calendar if calendar is None else calendar,
            calendar_stale=live.calendar_stale if calendar_stale is None else calendar_stale,
            locations=live.locations if locations is None else tuple(sorted(locations, key=lambda e: e.at)),
        )
        decision, trace = explain(inputs, now, self.settings())
        return {
            "at": iso(now),
            "inputs": {
                "override": None
                if inputs.override is None
                else {
                    "mode": inputs.override.mode,
                    "set_at": iso(inputs.override.set_at),
                    "expires_at": iso(inputs.override.expires_at),
                    "until": inputs.override.until,
                },
                "calendar": [{"mode": c.mode, "title": c.title, "start": iso(c.start), "end": iso(c.end), "all_day": c.all_day} for c in inputs.calendar],
                "calendar_stale": inputs.calendar_stale,
                "locations": [{"zone": e.zone, "event": e.event, "at": iso(e.at)} for e in inputs.locations],
            },
            **decision.payload(),
            "trace": trace,
        }

    def status(self) -> dict[str, Any]:
        decision = self.current or self.evaluate("read")
        o = self.override()
        now = self._clock()
        return {
            **decision.payload(),
            "since": iso(self.since()),
            "evaluated_at": iso(self.evaluated_at),
            "trigger": self.last_trigger,
            "override": None
            if o is None or (o.expires_at is not None and o.expires_at <= now)
            else {"mode": o.mode, "set_at": iso(o.set_at), "expires_at": iso(o.expires_at), "until": o.until},
            "suggestions": self._suggestions(now),
            "location": self.location_status(),
            "reactions": resolve(decision.mode, self.reactions()),
            "modes": list(MODES),
            "manual_only": ["SICK"],
            "settings": self.settings().payload(),
        }

    def on_calendar_sync(self) -> None:
        """Scheduler hook: the calendar module refreshed, so the tagged events may have changed."""
        self.evaluate("calendar")

    # ---- the loop: every five minutes, or sooner when the decision says it will change
    async def loop(self) -> None:
        while True:
            self._wake.clear()
            delay: float = LOOP_SECONDS
            nxt = self.current.next_change_at if self.current else None
            if nxt is not None:
                delay = max(1.0, min(delay, (nxt - self._clock()).total_seconds() + 1))
            if self._hold_until is not None:
                delay = max(1.0, min(delay, (self._hold_until - self._clock()).total_seconds() + 1))
            try:
                await asyncio.wait_for(self._wake.wait(), timeout=delay)
                continue  # something else evaluated; sleep again from the new state
            except TimeoutError:
                pass
            try:
                trigger = "timer"
                if self._hold_until is not None and self._clock() >= self._hold_until:
                    self._hold_until, trigger = None, "location"
                self.evaluate(trigger)
            except Exception as exc:  # pragma: no cover - the loop must survive a bad row
                log.exception("mode evaluation failed: %s", exc)
