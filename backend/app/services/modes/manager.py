"""Keeps the current mode: gathers the inputs, runs the engine, records a change, tells the subscribers."""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Callable, Coroutine
from datetime import UTC, date, datetime, timedelta
from typing import Any

from ...db import Database
from ...util import iso, parse_iso, utcnow
from .engine import MODES, CalendarMode, Decision, Inputs, LocationEvent, Mode, Override, decide, override_expiry
from .settings import SETTINGS_KEY, ModeSettings, load_mode_settings

log = logging.getLogger("frankenstein.modes")

OVERRIDE_KEY = "modes_override"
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

    # ---- settings
    def settings(self) -> ModeSettings:
        return load_mode_settings(self.db.get_setting(SETTINGS_KEY))

    def save_settings(self, settings: ModeSettings) -> Decision:
        self.db.set_setting(SETTINGS_KEY, settings.model_dump_json())
        return self.evaluate("settings")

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
            try:
                await asyncio.wait_for(self._wake.wait(), timeout=delay)
                continue  # something else evaluated; sleep again from the new state
            except TimeoutError:
                pass
            try:
                self.evaluate("timer")
            except Exception as exc:  # pragma: no cover - the loop must survive a bad row
                log.exception("mode evaluation failed: %s", exc)
