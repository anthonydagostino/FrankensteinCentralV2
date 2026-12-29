"""The character sheet and the Sunday reset, wired to the caches and the database.

Sample data (mock mode, or one mocked source) is counted in memory and never written, so it cannot end up in the real
record.
"""

from __future__ import annotations

import json
import logging
from collections import Counter
from datetime import date, timedelta
from typing import TYPE_CHECKING, Any

from ..util import iso, today_local, utcnow
from . import adventure, loot, saga, weekly, xp, years
from .avatar import body, build, measure, outfit, ride
from .cash import card_ids, resolve_cash_accounts
from .character import BADGES, LEVEL_STEP, STAT_STEP, TIERS, beaten, bestiary, build_character, calendar, fight, level_of, level_ups
from .climb import FORMS, LEVEL_GOAL, build_climb
from .fitness.calc import SetRow, dated_sets
from .letters import Letters
from .paycheck import build_paycheck, month_bounds

if TYPE_CHECKING:
    from ..state import AppState

log = logging.getLogger("frankenstein.progress")

SINCE_KEY = "character_since"
FIGHTS_KEY = "character_fights"
QUESTS_KEY = "character_quests"
EASY_MODES = ("SICK", "VACATION")  # the only quest is to rest
GEAR_KEY = "character_gear"
CAMPAIGN_KEY = "character_campaign"
MOCK_CHAPTERS = (75, 45)  # sample data: this many days ago the first chapters ended
MOCK_OATHS = (("pr", "steady"), ("session", "steady"), ("saved", "brave"))  # sample data, for the year that is going
MONTHS_KEY = "character_months"  # the last body fat, size and net worth of every month: their sources forget
WEEKLY_LAST_KEY = "weekly_last"
VOW_DAYS = 21  # a kept decision is recounted for this long, for charges and nights that arrive late
TIRED_MIN = 390  # under six and a half hours a night over the last week shows on the face
FIGHT_SETTLE_DAYS = 4  # a month is judged this many days after it ends, once its last charges have posted


class Progress:
    def __init__(self, state: AppState) -> None:
        self.state = state
        self.ledger = xp.Ledger(state.db)
        self.health = xp.HealthDays(state.db)
        self.letter_box = Letters(state.db)
        self.oaths = years.Oaths(state.db)

    # ---- reading the sources
    def _source(self, module: str) -> tuple[dict[str, Any] | None, bool]:
        """A module's data, only when its last refresh was good, and whether it is real."""
        entry = self.state.cache.get(module)
        if entry is None or entry.data is None or entry.status != "ok":
            return None, False
        return entry.data, entry.source != "mock"

    def _own(self, module: str) -> bool:
        """Whether the lists kept in the dashboard itself hold his own rows rather than the sample ones."""
        return not self.state.settings.is_mocked(module)

    def _health_days(self) -> list[dict[str, Any]]:
        data, real = self._source("oura")
        days = xp.HealthDays.from_series((data or {}).get("series") or [])
        if real:
            self.health.record(days)
        stored = {d["day"]: d for d in self.health.all()}
        if not real:
            stored |= {d["day"]: d for d in days}
        return [stored[k] for k in sorted(stored)]

    def _money(self) -> tuple[dict[str, Any], set[str], dict[str, Any] | None] | None:
        data = self.state.firefly_data()
        if data is None:
            return None
        accounts, finance = data.get("accounts") or [], self.state.config.finance
        return data, card_ids(accounts, finance), resolve_cash_accounts(finance, accounts)[1]

    def _collect(self, today: date, days: list[dict[str, Any]]) -> list[xp.Event]:
        """Every event known now: the ledger brought up to date, plus anything that is only sample data."""
        state = self.state
        sample: list[xp.Event] = []

        def settle(source: str, fresh: list[xp.Event], real: bool, covers: Any) -> None:
            if real:
                self.ledger.settle(source, fresh, covers)
            else:
                sample.extend(fresh)

        lockin, real = self._source("lockin")
        export = (lockin or {}).get("_export") or {}
        if export.get("sessions"):
            settle("lockin", xp.lockin_events(export, state.fitness()), real, xp.always)
        settle("oura", xp.health_events(days), self._source("oura")[1], xp.always)
        firefly, real = self._source("firefly")
        money = self._money() if firefly else None
        if money:
            data, cards, savings = money
            rows = data.get("transactions") or []
            first = min((str(t.get("date"))[:10] for t in rows), default="9999")
            settle("firefly", xp.money_events(rows, state.paycheck_plan().lines, savings, cards, today), real, lambda e: e.day >= first)
        tasks, items, visits = state.tasks.summary()["tasks"], state.bucket.items(), state.trips.all()
        for source, fresh, rows in (
            ("tasks", xp.task_events(tasks), tasks),
            ("bucket", xp.bucket_events(items), items),
            ("trips", xp.place_events(visits, today), visits),
        ):
            # a finished task that is deleted later keeps its points; one that is reopened gives them back
            listed = {str(r["id"]) for r in rows}
            settle(source, fresh, self._own(source), lambda e, listed=listed: e.key.split(":", 1)[1] in listed)
        stored = {e.key: e for e in self.ledger.rows()}
        return list({**{e.key: e for e in sample}, **stored}.values())

    def _facts(self, today: date) -> weekly.Facts:
        state = self.state
        days = self._health_days()
        f = weekly.Facts(today, self._collect(today, days), days)
        if state.cache.data("lockin"):
            f.target_sessions = state.fitness_settings().target_sessions
        if money := self._money():
            data, f.cards, f.savings = money
            f.rows, f.lines = data.get("transactions") or [], state.paycheck_plan().lines
            f.bills = (state.finance_summary() or {}).get("bills") or []
        scale = (state.cache.data("withings") or {}).get("series") or []
        f.weights = [(p["date"], p["trend_lb"]) for p in scale if p.get("trend_lb") is not None]
        if not f.weights:
            trend = ((state.fitness() or {}).get("weight") or {}).get("series") or []
            f.weights = [(p["date"], p["trend"]) for p in trend if p.get("trend") is not None]
        f.open_tasks = state.tasks.open()
        f.calendar = (state.cache.data("calendar") or {}).get("days") or []
        f.trip = state.plans.next_trip(today)
        self._settle_decisions(f)
        self._settle_quests(f)
        return f

    # ---- the week's decision
    def decisions(self) -> dict[str, dict[str, Any]]:
        return {r["week"]: dict(r) for r in self.state.db.fetchall("SELECT * FROM week_decisions")}

    def _settle_decisions(self, f: weekly.Facts) -> None:
        """A decision that was kept earns its points on the Sunday its week ends."""
        since = (f.today - timedelta(days=VOW_DAYS)).isoformat()
        kept = []
        unsure: set[str] = set()  # a source is missing just now: leave what was decided before alone
        for week, d in self.decisions().items():
            end = (date.fromisoformat(week) + timedelta(days=6)).isoformat()
            if not since <= end < f.today.isoformat():
                continue
            status = weekly.judge(f, d)["status"]
            if status == "going":
                unsure.add(end)
            elif status == "kept":
                kept.append(xp.Event(f"vow:{week}", "vow", "discipline", end, xp.XP["vow"], "Kept the week's decision"))
        if self.state.settings.mock_mode:
            f.events += kept
            return
        before = {e.key for e in f.events if e.kind == "vow"}
        self.ledger.settle("vow", kept, lambda e: e.day >= since and e.day not in unsure)
        after = self.ledger.rows("vow")
        if before != {e.key for e in after}:
            f.events = [e for e in f.events if e.kind != "vow"] + after

    def _settle_quests(self, f: weekly.Facts) -> None:
        """The day's quests are drawn once and kept, so a late sync cannot swap them; finished ones earn points."""
        mock = self.state.settings.mock_mode
        base = [e for e in (f.events if mock else self.ledger.rows()) if e.kind not in adventure.EARNED]
        days = adventure.by_day(base)
        ready = {d["day"]: d.get("readiness") for d in f.health}
        week = adventure.monday(f.today)
        if mock:
            back = [f.today - timedelta(days=i) for i in range(28)]
            f.quests = {d.isoformat(): adventure.pick_quests(d, days, ready.get(d.isoformat())) for d in back}
            weeks = [week - timedelta(weeks=i) for i in range(4)]
            f.events += adventure.quest_events(f.quests, days, f.today) + adventure.bounty_events(weeks, days, f.today)
            return
        db, today = self.state.db, f.today.isoformat()
        since = (f.today - timedelta(days=adventure.LATE_DAYS)).isoformat()
        stored: dict[str, Any] = db.get_json(QUESTS_KEY, dict) or {}
        started = stored.get("since") or week.isoformat()
        picks = {k: v for k, v in (stored.get("days") or {}).items() if k >= since}
        mode = self.state.modes.current.mode if self.state.modes.current else None
        drawn = ["rest"] if mode in EASY_MODES else picks.get(today) or adventure.pick_quests(f.today, days, ready.get(today))
        if picks.get(today) != drawn:
            picks[today] = drawn
            db.set_setting(QUESTS_KEY, json.dumps({"since": started, "days": picks}))
        f.quests = picks
        weeks = [w for i in range(adventure.LATE_WEEKS) if (w := week - timedelta(weeks=i)).isoformat() >= started]
        first = min(weeks).isoformat()
        self.ledger.settle("quest", adventure.quest_events(picks, days, f.today), lambda e: e.key.split(":")[1] in picks)
        self.ledger.settle("bounty", adventure.bounty_events(weeks, days, f.today), lambda e: e.key.split(":")[1] >= first)
        f.events = [e for e in f.events if e.kind not in adventure.QUEST_KINDS] + self.ledger.rows("quest") + self.ledger.rows("bounty")

    def wear(self, slot: str, item: str | None) -> None:
        """Put something on, or leave the slot empty (None). Only what has been earned."""
        if slot not in loot.SLOTS:
            raise ValueError("no such slot")
        if item is not None:
            thing = next((i for i in self.character()["gear"]["items"] if i["key"] == item), None)
            if thing is None or thing["slot"] != slot:
                raise ValueError("no such item")
            if not thing["owned"]:
                raise ValueError("not unlocked yet")
        chosen = self.state.db.get_json(GEAR_KEY, dict) or {}
        self.state.db.set_setting(GEAR_KEY, json.dumps({**chosen, slot: item}))

    def decide(self, week: str, kind: str, target: str | None, text: str | None) -> None:
        """Save the decision for the coming week. Only that week can be set, so the past is not rewritten."""
        expected = (weekly.review_week(today_local()) + timedelta(weeks=1)).isoformat()
        if week != expected:
            raise ValueError("that week is over: reload the page")
        kind, target, text = weekly.clean_decision(kind, target, text)
        self.state.db.execute(
            "INSERT OR REPLACE INTO week_decisions(week, kind, target, text, kept, created_at) VALUES(?, ?, ?, ?, NULL, ?)",
            (week, kind, target, text, iso(utcnow())),
        )

    def undecide(self, week: str) -> None:
        if week != (weekly.review_week(today_local()) + timedelta(weeks=1)).isoformat():
            raise ValueError("that week is over: reload the page")
        self.state.db.execute("DELETE FROM week_decisions WHERE week = ?", (week,))

    def answer(self, week: str, kept: bool) -> None:
        """Yes or no to a decision in his own words, from the last day of its week on."""
        row = self.decisions().get(week)
        if row is None:
            raise KeyError(week)
        if row["kind"] != "custom":
            raise ValueError("this one is counted for you")
        if today_local() < date.fromisoformat(week) + timedelta(days=6):
            raise ValueError("the week is not over yet")
        self.state.db.execute("UPDATE week_decisions SET kept = ? WHERE week = ?", (int(kept), week))

    def week(self) -> dict[str, Any]:
        return weekly.build_week(self._facts(today_local()), self.decisions())

    # ---- the boss
    def _budget(self, month: date) -> tuple[bool, dict[str, Any] | None]:
        """(whether the plan covers the month, the month's totals or None while the bank data is missing)."""
        plan = self.state.paycheck_plan()
        start, end = month_bounds(month)
        if not plan.lines or plan.anchor is None or end < plan.anchor:
            return False, None
        money = self._money()
        if money is None:
            return True, None
        data, cards, _ = money
        return True, build_paycheck(plan, self.state.config.finance, data, min(end, max(start, today_local())), cards, self.state.pot_moves())["totals"]

    def _fights(self, events: list[xp.Event], today: date) -> dict[str, dict[str, Any]]:
        """The finished months, each judged once and kept. Months from before the character existed are not judged."""
        if self.state.settings.mock_mode:
            return {}
        db = self.state.db
        since = db.get_setting(SINCE_KEY)
        if since is None:
            since = today.strftime("%Y-%m")
            db.set_setting(SINCE_KEY, since)
        past: dict[str, dict[str, Any]] = db.get_json(FIGHTS_KEY, dict) or {}
        month = date.fromisoformat(f"{since}-01")
        while True:
            _, end = month_bounds(month)
            if today < end + timedelta(days=FIGHT_SETTLE_DAYS):
                return past
            key = month.strftime("%Y-%m")
            if key not in past:
                covered, budget = self._budget(month)
                if covered and budget is None:
                    return past  # the bank data is missing: judge it next time
                past[key] = fight(events, month, budget, today, beaten(past, month))
                db.set_setting(FIGHTS_KEY, json.dumps(past))
            month = end + timedelta(days=1)

    def _months(self, today: date) -> dict[str, dict[str, Any]]:
        """The body and net worth at the end of each month, this one brought up to date. A missing reading keeps the last."""
        state = self.state
        kept: dict[str, dict[str, Any]] = {} if state.settings.mock_mode else state.db.get_json(MONTHS_KEY, dict) or {}
        scale, scale_real = self._source("withings")
        _, bank_real = self._source("firefly")
        measured = measure((scale or {}).get("series") or [], (scale or {}).get("height_m"), today) or {}
        worth = (state.finance_summary() or {}).get("net_worth")
        key = today.strftime("%Y-%m")
        before = kept.get(key, {})
        body_now = {k: v for k, v in measured.items() if v is not None}
        money_now = {} if worth is None else {"net_worth": worth}
        real = before | (body_now if scale_real else {}) | (money_now if bank_real else {})
        if real != before and not state.settings.mock_mode:
            state.db.set_setting(MONTHS_KEY, json.dumps({**kept, key: real}))
        return {**kept, key: real | body_now | money_now}

    @staticmethod
    def _at(months: dict[str, dict[str, Any]], month: str, field: str) -> Any:
        """The newest reading up to that month, else the first one ever taken."""
        known = [k for k in sorted(months) if months[k].get(field) is not None]
        upto = [k for k in known if k <= month]
        return months[upto[-1] if upto else known[0]][field] if known else None

    def _build(self, months: dict[str, dict[str, Any]], month: str) -> dict[str, Any]:
        return build({"fat_pct": self._at(months, month, "fat_pct"), "ffmi": self._at(months, month, "ffmi")})

    def _look(self, f: weekly.Facts, rows: list[SetRow], months: dict[str, dict[str, Any]]) -> dict[str, Any]:
        """What the figure on the page is drawn from."""
        state = self.state
        worth = (state.finance_summary() or {}).get("net_worth")
        slept = [d["sleep_min"] for d in f.health[-7:] if d.get("sleep_min")]
        return {
            "body": body(rows, state.muscle_map()),
            "build": self._build(months, f.today.strftime("%Y-%m")),
            "outfit": outfit(worth),
            "ride": ride(worth),
            "tired": bool(slept) and sum(slept) / len(slept) < TIRED_MIN,
        }

    def _lifts(self) -> list[SetRow]:
        export = (self.state.cache.data("lockin") or {}).get("_export") or {}
        sessions, sets = ([r for r in export.get(name) or [] if not r.get("deleted")] for name in ("sessions", "sets"))
        return dated_sets(sessions, sets)

    def _then(self, f: weekly.Facts, rows: list[SetRow], months: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
        """The figure at the end of each month so far, oldest first, for the time machine."""
        if not f.events:
            return []
        worth = {p["date"]: p["net_worth"] for p in (self.state.net_worth_history(365) or {}).get("series") or []}
        muscle_map = self.state.muscle_map()
        first = min([date.fromisoformat(min(e.day for e in f.events)), *(r.day for r in rows)])
        out = []
        for day in loot.month_ends(first, f.today):
            at = day.isoformat()
            level = level_of(sum(e.xp for e in f.events if e.day <= at), LEVEL_STEP)["level"]
            shape = body([r for r in rows if r.day <= day], muscle_map)
            then = worth.get(at) or months.get(at[:7], {}).get("net_worth")
            out.append(
                {
                    "day": at,
                    "level": level,
                    "home": loot.home(level),
                    "body": shape,
                    "build": self._build(months, at[:7]),
                    "outfit": outfit(then),
                    "ride": ride(then),
                }
            )
        return out

    def _campaign(self, f: weekly.Facts) -> dict[str, Any]:
        """The chapters so far. It starts the first day it is seen, so the past does not finish half of it at once."""
        mock, db = self.state.settings.mock_mode, self.state.db
        begin = f.today.isoformat()
        sample: dict[str, Any] = {"since": begin, "done": [(f.today - timedelta(days=n)).isoformat() for n in MOCK_CHAPTERS]}
        stored = sample if mock else db.get_json(CAMPAIGN_KEY, dict) or {}
        since, before = stored.get("since") or begin, stored.get("done") or []
        deeds = [e for e in f.events if e.kind != "chapter"]
        done = saga.finish_days(deeds, since, before)
        paid = saga.chapter_events(done)
        if not mock:
            if not stored or done != before:
                db.set_setting(CAMPAIGN_KEY, json.dumps({"since": since, "done": done}))
            self.ledger.settle("chapter", paid, xp.never)
        f.events = deeds + paid
        return saga.campaign(deeds, since, done)

    # ---- the year's oaths
    def _sworn(self, f: weekly.Facts) -> list[years.Oath]:
        """Every oath, and the points for those that were kept. A kept oath stays kept."""
        sworn = self.oaths.all()
        mock = self.state.settings.mock_mode
        if mock and not any(o[0] == f.today.year for o in sworn):
            sworn = [(f.today.year, *o) for o in MOCK_OATHS] + sworn
        deeds = [e for e in f.events if e.kind != "oath"]
        kept = years.oath_events(deeds, sworn)
        if not mock:
            before = {e.key for e in self.ledger.rows("oath")}
            self.ledger.settle("oath", [e for e in kept if e.key not in before], xp.never)
            kept = self.ledger.rows("oath")
        f.events = deeds + kept
        return sworn

    def swear(self, year: int, kind: str, size: str | None) -> None:
        """Swear or change an oath, or take it back (`size` None), while its year is open."""
        today = today_local()
        kept = {e.key for e in self.ledger.rows("oath")}
        if size is None:
            self.oaths.drop(year, kind, today, kept)
        else:
            self.oaths.swear(year, kind, size, today, kept)

    # ---- letters to a later self
    def letters(self) -> dict[str, Any]:
        sheet = self.character()
        level, form = sheet["level"]["level"], sheet["climb"]["form"]
        return {"letters": self.letter_box.all(today_local(), level, form), "level": level, "form": form, "last_level": LEVEL_GOAL, "last_form": len(FORMS)}

    def write_letter(self, text: str, kind: str, target: str) -> None:
        sheet = self.character()
        level, form = sheet["level"]["level"], sheet["climb"]["form"]
        then = {"level": level, "form": form, "form_name": FORMS[form - 1], "look": sheet["look"], "worn": sheet["gear"]["worn"]}
        self.letter_box.write(text, kind, target, today_local(), level, form, (LEVEL_GOAL, len(FORMS)), then)

    def open_letter(self, ident: int) -> None:
        sheet = self.character()
        self.letter_box.open(ident, today_local(), sheet["level"]["level"], sheet["climb"]["form"])

    def character(self) -> dict[str, Any]:
        today = today_local()
        f = self._facts(today)
        past = self._fights(f.events, today)
        won = [
            xp.Event(f"boss:{k}", "boss", "discipline", month_bounds(date.fromisoformat(f"{k}-01"))[1].isoformat(), xp.XP["boss"], f"Beat {v['name']}")
            for k, v in past.items()
            if v["status"] == "won"
        ]
        if won:
            self.ledger.settle("boss", won, xp.never)
            f.events = [e for e in f.events if e.kind != "boss"] + won
        story = self._campaign(f)
        sworn = self._sworn(f)
        year = saga.seasons(f.events, today)
        covered, budget = self._budget(today)
        boss = fight(f.events, today, budget, today, beaten(past, today)) | {"budget_missing": covered and budget is None}
        rows = self._lifts()
        months = self._months(today)
        look = self._look(f, rows, months)
        sheet = build_character(f.events, today, boss, past)
        level, stats = sheet["level"]["level"], {s["key"]: s["level"] for s in sheet["stats"]}
        runs = adventure.streaks(f.events, today, f.target_sessions)
        weapons = loot.arsenal(rows, self.state.muscle_map())
        base = adventure.by_day(e for e in f.events if e.kind not in adventure.EARNED)
        overdue = sum(1 for t in f.open_tasks if t.get("due_state") == "overdue")
        away = bool(f.trip and f.trip["starts"] <= today.isoformat() <= f.trip["ends"])
        counts = Counter(e.kind for e in f.events)
        counts["season"] = year["gold"]
        chosen = self.state.db.get_json(GEAR_KEY, dict) or {}
        gear = loot.wardrobe(counts, level, stats, {r["key"]: r["best"] for r in runs}, chosen)
        road = adventure.road(f.health)
        return sheet | {
            "climb": build_climb(f.events, today, level, LEVEL_STEP, stats, look, road, f.health, adventure.STEPS_PER_MILE),
            "campaign": story,
            "oaths": years.oath_board(f.events, sworn, today),
            "yearbook": years.yearbook(f.events, today),
            "seasons": year,
            "bestiary": bestiary(today, boss, past),
            "calendar": calendar(f.events, today),
            "forecast": loot.forecast(f.events, today, level, gear["items"], LEVEL_STEP, STAT_STEP),
            "look": look,
            "quests": adventure.quest_rows(today, f.quests.get(today.isoformat(), []), base, today),
            "bounties": adventure.bounty_rows(adventure.monday(today), base),
            "effects": adventure.effects(f.events, f.health, today, overdue, boss["shield"], look["tired"], away),
            "streaks": runs,
            "duel": adventure.duel(f.events, today),
            "records": adventure.records(f.events, f.health, weapons),
            "road": road,
            "gear": gear,
            "arsenal": weapons,
            "home": loot.home(level),
            "skills": loot.skills(stats),
            "chronicle": adventure.chronicle(f.events, level_ups(f.events), BADGES, TIERS),
            "then": self._then(f, rows, months),
        }

    def record(self) -> None:
        """Called after a source refreshes, so days are kept even when nobody opens the page. Never raises."""
        try:
            self.character()
        except Exception:
            log.exception("could not bring the character up to date")

    # ---- the Sunday message
    async def send_weekly(self) -> None:
        """The Sunday push. Runs every day at WEEKLY_AT and speaks only on a Sunday that has no decision yet."""
        from .push import send_ntfy

        if today_local().weekday() != 6:
            return
        record: dict[str, Any] = {"at": iso(utcnow())}
        try:
            data = self.week()
            if data["decision"] is not None or self.state.modes.reaction()["notification_level"] == "urgent":
                return
            await send_ntfy(self.state.settings, title="Sunday reset", body=weekly.push_text(data), tags=["crossed_swords"])
            record.update(ok=True, error=None)
        except Exception as exc:
            record.update(ok=False, error=f"{exc.__class__.__name__}: {exc}"[:200])
            log.warning("Sunday push failed: %s", record["error"])
        self.state.db.set_setting(WEEKLY_LAST_KEY, json.dumps(record))
