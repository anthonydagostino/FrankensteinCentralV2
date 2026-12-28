"""Inference rules: each reads the world and says what to do (an action) or what to know (a note).

An action is imperative and short ("Wear the heavy coat"), with the reason in `detail`. A note is a fact worth a
glance ("Slept 7h25, readiness 82"). Rules return nothing when their sources are missing, and most join two or more
sources: the coat rule reads the forecast at the hour the calendar and the commute say you leave; the trip rule reads
the calendar for anything that looks like travel; the bedtime rule reads tomorrow's first meeting and the commute.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any

from ..cashback import DEADLINE_WARN_DAYS, and_list
from ..plans import PACK_WINDOW_DAYS
from ..tasks import reminder
from .world import MORNING_END_HOUR, RAIN_POP, Event, World

TONE_RANK = {"bad": 0, "warn": 1, "info": 2, "good": 2}  # good and info tie, so the rule order decides between them
SLEEP_TARGET_MIN = 7 * 60 + 30
GET_READY_MIN = 45
BEDTIME_WORTH_SAYING = 23 * 60 + 30  # minutes past midnight: a bedtime later than this is no constraint
LAST_TRAIN_NOTE_MIN = 90  # say "x min from now" only when the train is this close


def item(key: str, kind: str, icon: str, tone: str, title: str, detail: str | None, sources: Iterable[str]) -> dict[str, Any]:
    return {"key": key, "kind": kind, "icon": icon, "tone": tone, "title": title, "detail": detail, "sources": sorted(set(sources))}


def action(key: str, icon: str, tone: str, title: str, detail: str | None, *sources: str) -> dict[str, Any]:
    return item(key, "action", icon, tone, title, detail, sources)


def note(key: str, icon: str, tone: str, title: str, detail: str | None, *sources: str) -> dict[str, Any]:
    return item(key, "note", icon, tone, title, detail, sources)


def clock(dt: datetime | None, tz: Any) -> str:
    if dt is None:
        return ""
    local = dt.astimezone(tz)
    return local.strftime("%-I:%M %p").replace(":00 ", " ") if local.minute else local.strftime("%-I %p")


def hours(minutes: int | None) -> str:
    if minutes is None:
        return "?"
    h, m = divmod(int(minutes), 60)
    return f"{h}h{m:02d}" if h else f"{m} min"


def money(value: Decimal | None) -> str:
    if value is None:
        return "?"
    sign = "-" if value < 0 else ""
    return f"{sign}${abs(value).quantize(Decimal('1')):,}"


def deg(value: float) -> str:
    return f"{round(value)}°"


def plural(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


def in_days(n: int) -> str:
    return "today" if n <= 0 else "tomorrow" if n == 1 else f"in {n} days"


def sentence(text: str) -> str:
    """The first letter up and the rest as it is: `capitalize` would turn HRV into hrv."""
    return text[:1].upper() + text[1:]


# ------------------------------------------------------------------------- what to wear
def rule_clothing(w: World) -> dict[str, Any] | None:
    """What to put on, from the coldest feels-like while you are likely outside, plus rain, snow and wind."""
    wx = w.weather
    if wx is None or w.evening:
        return None
    leave = w.leave_time()
    out_start = max(w.now, leave[0]) if leave else w.now
    out_end = max(w.local(21), w.now + timedelta(hours=3))
    coldest = wx.coldest(out_start, out_end, now=w.now)
    if coldest is None:
        coldest = wx.feels_now
    if coldest is None:
        return None
    warmest = wx.warmest(out_start, out_end)
    wind = wx.max_wind(out_start, out_end)
    rain = wx.rain_between(out_start, out_end)
    sources = ["weather"] + (["calendar"] if leave else [])

    if warmest is not None and warmest >= 90:
        title, tone, icon = "Dress light and carry water", "warn", "thermometer"
    elif coldest <= 15:
        title, tone, icon = "Heavy coat, hat, gloves and scarf", "warn", "freeze"
    elif coldest <= 32:
        title, tone, icon = "Wear the heavy coat, hat and gloves", "warn", "freeze"
    elif coldest <= 45:
        title, tone, icon = "Wear a warm jacket", "info", "shirt"
    elif coldest <= 55:
        title, tone, icon = "Bring a jacket", "info", "shirt"
    else:
        title, tone, icon = "", "info", "shirt"

    extras = []
    if rain is not None:
        extras.append({"snow": "boots", "ice": "boots and careful footing", "storm": "the umbrella", "rain": "the umbrella"}[rain.kind])
    if wind is not None and wind >= 30 and coldest <= 55:
        extras.append("something windproof")
    if title and extras:
        title += ", and " + " and ".join(extras)
    elif extras:
        title = ("Take " + " and ".join(extras)).replace("Take boots", "Wear boots")
        tone = "warn" if rain is not None and rain.kind != "rain" else "info"
        icon = "umbrella" if rain is not None and rain.kind == "rain" else "cloud-snow"
    if not title:
        return None

    when = f"when you leave at {clock(leave[0], w.tz)}" if leave and leave[0] > w.now else "now"
    hot = warmest is not None and warmest >= 90
    detail = f"Feels like {deg(warmest)} at the hottest" if hot and warmest is not None else f"Feels like {deg(coldest)} {when}"
    if not hot and warmest is not None and warmest - coldest >= 12:
        detail += f", up to {deg(warmest)} later"
    if rain is not None:
        word = {"snow": "Snow", "ice": "Freezing rain", "storm": "Storms", "rain": "Rain"}[rain.kind]
        start = clock(rain.start, w.tz) if rain.start > w.now + timedelta(minutes=30) else "now"
        detail += f". {word} {'from ' + start if start != 'now' else 'now'}" + (f" ({rain.peak}%)" if rain.kind == "rain" else "")
    if wind is not None and wind >= 30:
        detail += f". Gusts to {round(wind)} mph"
    return action("clothing", icon, tone, title, detail + ".", *sources)


def rule_weather_alert(w: World) -> dict[str, Any] | None:
    """A National Weather Service warning is an action in its own right."""
    if w.weather is None:
        return None
    severe = [a for a in w.weather.alerts if str(a.get("severity", "")).lower() in ("severe", "extreme")]
    if not severe:
        return None
    a = severe[0]
    return action("weather-alert", "triangle-alert", "bad", f"{a.get('event', 'Weather warning')}: plan around it", a.get("headline"), "weather")


def rule_air(w: World) -> dict[str, Any] | None:
    """Poor air is a reason to keep a run indoors; the calendar says whether that bites today."""
    wx = w.weather
    if wx is None or wx.aqi is None or wx.aqi < 100:
        return None
    outdoor = w.day.outdoor
    if outdoor:
        return action("air", "wind", "warn", f"Move {outdoor[0].title} indoors", f"Air quality is poor (AQI {wx.aqi}).", "weather", "calendar")
    return note("air", "wind", "warn", f"Air quality is poor (AQI {wx.aqi})", "Skip hard effort outside.", "weather")


def rule_outdoor_event(w: World) -> dict[str, Any] | None:
    """Something outdoors on the calendar that rain or cold will hit."""
    wx = w.weather
    if wx is None:
        return None
    for ev in w.day.outdoor:
        if ev.end <= w.now:
            continue
        rain = wx.rain_between(ev.start, ev.end)
        cold = wx.coldest(ev.start, ev.end)
        if rain is not None:
            word = {"snow": "Snow", "ice": "Freezing rain", "storm": "Storms", "rain": f"{rain.peak}% rain"}[rain.kind]
            return action(
                "outdoor",
                "cloud-rain",
                "warn",
                f"{word} during {ev.title}",
                f"{ev.title} at {clock(ev.start, w.tz)}: move it or bring a shell.",
                "weather",
                "calendar",
            )
        if cold is not None and cold <= 20:
            return action(
                "outdoor",
                "freeze",
                "warn",
                f"{ev.title} will feel like {deg(cold)}",
                f"At {clock(ev.start, w.tz)}. Layer up or move it.",
                "weather",
                "calendar",
            )
    return None


# ------------------------------------------------------------------------- going places
def rule_planned_trip(w: World) -> dict[str, Any] | None:
    """A planned trip: packing in the two days before it (with the forecast there), and a daily note while away."""
    t = w.trip
    if t is None:
        return None
    weather = t.weather_line(w.today)
    if t.status == "upcoming":
        if t.days_until > PACK_WINDOW_DAYS:
            return None
        when = in_days(t.days_until)
        leg = f" {t.depart}." if t.depart else ""
        detail = f"{t.name} {when}, {plural(t.nights, 'night')}.{leg}" + (f" {weather}." if weather else "")
        if t.unpacked > 0:
            return action("trip", "luggage", "warn" if t.days_until <= 1 else "info", f"Pack for {t.place}: {t.unpacked} of {t.total} left", detail, "plans")
        return action("trip", "luggage", "info", f"Packed for {t.place}, charge the portable battery", detail, "plans")
    home = datetime.fromisoformat(t.ends).strftime("%A")
    back = f" {t.back}." if t.back else ""
    last = t.days_left == 0
    title = f"Last day in {t.place}, home today" if last else f"Day {t.day_of} of {t.nights + 1} in {t.place}"
    detail = (f"{weather}. " if weather else "") + (f"Home {home}.{back}" if not last else back.strip() or "Safe travels.")
    return note("trip", "plane", "info", title, detail, "plans")


def rule_trip(w: World) -> dict[str, Any] | None:
    """Travel on the calendar today or tomorrow: charge and pack before it, check in for a flight."""
    planned = rule_planned_trip(w)
    if planned is not None:
        return planned
    today = [e for e in w.day.travel if e.end > w.now]
    tomorrow = w.tomorrow.travel
    ev: Event | None
    if today:
        ev = today[0]
        when = "today" if ev.all_day else f"at {clock(ev.start, w.tz)}"
        packing = ["Charge the portable battery", "pack chargers"]
        if ev.flight:
            packing.append("check in")
        title = ", ".join(packing[:-1]) + f" and {packing[-1]}" if len(packing) > 1 else packing[0]
        return action("trip", "luggage", "warn", title, f"{ev.title} {when}{' from ' + ev.location if ev.location else ''}.", "calendar")
    if tomorrow and w.now_local.hour >= 12:
        ev = tomorrow[0]
        when = "tomorrow" if ev.all_day else f"tomorrow at {clock(ev.start, w.tz)}"
        title = "Charge the portable battery and pack tonight"
        detail = f"{ev.title} {when}{' from ' + ev.location if ev.location else ''}." + (" Check in for the flight." if ev.flight else "")
        return action("trip", "luggage", "info", title, detail, "calendar")
    return None


def rule_commute(w: World) -> dict[str, Any] | None:
    """For the first in-person event ahead: the latest train that still makes it, or just the time to leave."""
    leave = w.leave_time()
    if leave is None or w.evening:
        return None
    must_leave, ev = leave
    if must_leave <= w.now:
        return None
    sources = ["calendar"]
    minutes_until = int((must_leave - w.now).total_seconds() // 60)
    disrupted = w.subway.routes if w.subway else []
    train = w.transit.latest_before(w.now, must_leave) if w.transit else None
    # a canceled train that would have been the pick (later than the one chosen) is the thing to know
    cancelled = [d for d in (w.transit.cancelled_before(w.now, must_leave) if w.transit else []) if train is None or d.departs > train.departs]
    if train is not None:
        sources.append("transit")
        minutes_until = int((train.departs - w.now).total_seconds() // 60)
        title = f"Take the {clock(train.departs, w.tz)} from {w.transit.origin if w.transit else 'home'}"
        detail = f"{ev.title} at {clock(ev.start, w.tz)}" + (f", via {train.via}" if train.via else "") + (f", track {train.track}" if train.track else "")
        if train.delay_min:
            detail += f". Running {train.delay_min} min late"
    else:
        if cancelled:
            sources.append("transit")
        title = f"Leave by {clock(must_leave, w.tz)} for {ev.title}"
        detail = f"{ev.title} at {clock(ev.start, w.tz)}{' at ' + ev.location if ev.location else ''}"
    if cancelled:
        detail += f". The {' and '.join(clock(d.departs, w.tz) for d in cancelled)} {'is' if len(cancelled) == 1 else 'are'} canceled"
    if minutes_until <= LAST_TRAIN_NOTE_MIN:
        detail += f". {minutes_until} min from now"
    if disrupted:
        sources.append("subway")
        detail += f". The {'/'.join(disrupted)} {'is' if len(disrupted) == 1 else 'are'} delayed, allow extra time"
    tone = "warn" if minutes_until <= 20 or disrupted or cancelled or (train is not None and train.delay_min) else "info"
    return action("commute", "train-front", tone, title, detail + ".", *sorted(set(sources)))


def rule_trip_home(w: World) -> dict[str, Any] | None:
    """In the afternoon of a day you went in: the next trains home, and the one that is canceled or late."""
    t = w.transit
    if t is None or not t.inbound or w.evening or w.now_local.hour < MORNING_END_HOUR:
        return None
    if w.mode != "OFFICE" and not w.day.went_out(w.now):
        return None
    nxt = t.next_home(w.now)
    cancelled = t.cancelled_home(w.now)
    if not nxt and not cancelled:
        return None
    parts = [f"{clock(d.departs, w.tz)}" + (f" on track {d.track}" if d.track else "") for d in nxt]
    title = f"Home from {t.destination}: " + (", then ".join(parts) if parts else "no train in the next while")
    bits = []
    if cancelled:
        bits.append(f"The {' and '.join(clock(d.departs, w.tz) for d in cancelled)} {'is' if len(cancelled) == 1 else 'are'} canceled")
    late = [d for d in nxt if d.delay_min]
    if late:
        bits.append(f"The {clock(late[0].departs, w.tz)} is running {late[0].delay_min} min late")
    if nxt and nxt[0].via:
        bits.append(f"Change at {nxt[0].via}")
    tone = "warn" if cancelled or late else "info"
    return note("trip_home", "train-front", tone, title, ". ".join(bits) + "." if bits else None, "transit")


def rule_subway(w: World) -> dict[str, Any] | None:
    """Trouble on your lines: a note, unless the commute rule already folded it into the train."""
    if not w.subway or not w.subway.disruptions:
        return None
    first = w.subway.disruptions[0]
    extra = f" and {len(w.subway.disruptions) - 1} more" if len(w.subway.disruptions) > 1 else ""
    return note("subway", "train-track", "warn", f"Delays on the {'/'.join(w.subway.routes)}", str(first.get("header") or "") + extra, "subway")


# ------------------------------------------------------------------------- the body
def rule_health(w: World) -> dict[str, Any] | None:
    b = w.body
    if b is None or b.status not in ("watch", "alert"):
        return None
    labels = ", ".join(b.signals[:3])
    if b.status == "alert":
        return action("health", "heart-pulse", "bad", "Take it easy today", f"Body under strain: {labels}.{' ' + b.advice if b.advice else ''}", "oura")
    return note("health", "heart-pulse", "warn", f"Watch your body: {labels}", b.advice, "oura")


def rule_sleep(w: World) -> dict[str, Any] | None:
    b = w.body
    if b is None or not b.synced or w.evening or (b.slept_min is None and b.readiness is None):
        return None
    if w.training is not None and not w.training.trained_today and w.training.verdict in ("light", "rest"):
        return None  # the training item already says what the night was
    parts = []
    if b.slept_min is not None:
        parts.append(f"Slept {hours(b.slept_min)}")
    if b.readiness is not None:
        parts.append(f"readiness {b.readiness}")
    poor = (b.readiness is not None and b.readiness < 60) or (b.slept_min is not None and b.slept_min < 360)
    return note("sleep", "moon", "warn" if poor else "info", ", ".join(parts), "A short night: go easy on caffeine after noon." if poor else None, "oura")


def free_window(w: World) -> str | None:
    """When today has room for a workout: the morning before the first event, or the evening after the last."""
    spans = [(e.start, e.end) for e in w.day.timed]
    if not spans:
        return "The calendar is clear all day."
    first_start = min(s for s, _ in spans).astimezone(w.tz)
    last_end = max(e for _, e in spans).astimezone(w.tz)
    if w.now_local.hour < MORNING_END_HOUR and first_start >= w.local(MORNING_END_HOUR):
        return f"The morning is clear until {clock(first_start, w.tz)}."
    if last_end <= w.now_local:
        return "The rest of the day is clear."
    if last_end < w.local(20):  # as an instant: something that ends at 1 AM is not "free after 1 AM"
        return f"Free after {clock(last_end, w.tz)}."
    return None


def rule_training(w: World) -> dict[str, Any] | None:
    """The lift verdict with the free hours of the day, the streak folded in instead of said twice."""
    t = w.training
    if t is None:
        return None
    if w.workout_hint == "paused":
        return note("training", "pause", "info", "Workout paused", "Sick day. The streak can wait.", "lockin")
    if t.trained_today:
        return note("training", "dumbbell", "good", f"Trained: {t.last_session}" if t.last_session else "Trained today", None, "lockin")
    if t.verdict == "unknown" and not t.session:
        return None
    if w.evening:
        streak_note = f"Keeps the {t.streak_days} day streak if you still go." if t.streak_at_risk and t.streak_days else None
        return note("training", "dumbbell", "warn" if t.streak_at_risk else "info", f"Not trained yet: {t.session or 'your session'}", streak_note, "lockin")
    window = free_window(w)
    streak = f" Keeps the {t.streak_days} day streak." if t.streak_at_risk and t.streak_days else ""
    sources = ["lockin"] + (["calendar"] if window else []) + (["oura"] if t.verdict != "unknown" else [])
    if t.verdict == "rest":
        return note("training", "moon", "info", "Rest day", sentence(", ".join(t.factors[:3]) or t.reason.rstrip(".")) + ".", "oura", "lockin")
    session = t.session or "your session"
    gym_bag = " Pack the gym bag." if window and window.startswith("Free after") and w.day.first_in_person(w.now) else ""
    hint = {
        "evening": " Evening session after the office.",
        "midday": " Midday slot, you are home.",
        "hotel": " Hotel workout: bodyweight or whatever the hotel gym has.",
    }.get(w.workout_hint, "")
    rest_of_day = f"{window or ''}{streak}{gym_bag}{hint}".strip()
    if t.verdict == "light":
        return action("training", "dumbbell", "info", f"Go light: {session}", f"{sentence(', '.join(t.factors[:2]))}. {rest_of_day}".strip(), *sources)
    if t.verdict == "unknown":
        return action("training", "dumbbell", "info", f"Next up: {session}", rest_of_day or None, *sources)
    return action("training", "dumbbell", "warn" if t.streak_at_risk else "good", f"Lift: {session}", rest_of_day or None, *sources)


# ------------------------------------------------------------------------- Discover 5%
CASHBACK_NEW_QUARTER_DAYS = 7  # say which card to use for the first week of a quarter, then only when money goes elsewhere


def rule_cashback(w: World) -> dict[str, Any] | None:
    """Activating next quarter's categories is a one minute action; which card to reach for is a note, said in
    the quarter's first week and whenever those categories are going on other cards."""
    c = w.cashback
    if c is None:
        return None
    if c.activate_label and c.activate_days is not None:
        soon = c.activate_days <= DEADLINE_WARN_DAYS
        when = "today" if c.activate_days <= 0 else f"by {datetime.fromisoformat(c.activate_deadline or '').strftime('%b %-d')}"
        return action(
            "cashback",
            "percent",
            "warn" if soon else "info",
            f"Activate Discover 5% for {c.activate_label}",
            f"{sentence(and_list(c.activate_categories))}; takes a minute at discover.com, {when}.",
            "cashback",
        )
    if not c.categories or (c.day_of_quarter > CASHBACK_NEW_QUARTER_DAYS and c.elsewhere <= 0):
        return None
    detail = f"{money(c.spent)} of {money(c.cap)} at 5% so far this quarter."
    if c.elsewhere > 0:
        detail += f" {money(c.elsewhere)} in those categories went on other cards."
    if not c.activated:
        detail += " Not marked as activated here."
    return note("cashback", "percent", "info", f"Use Discover for {and_list(c.categories)}", detail, "cashback")


def rule_weigh(w: World) -> dict[str, Any] | None:
    t = w.training
    if t is None or t.weighed_today or t.trained_today or w.now_local.hour < 10 or w.evening:
        return None
    return note("weigh", "scale", "info", "No weigh-in yet today", None, "lockin")


# ------------------------------------------------------------------------- the evening
def rule_bedtime(w: World) -> dict[str, Any] | None:
    """Tomorrow's first meeting, minus the commute, minus getting ready, minus a full night: the bedtime it implies."""
    if not w.evening:
        return None
    first = next((e for e in sorted(w.tomorrow.timed, key=lambda e: e.start)), None)
    if first is None:
        return None
    commute = w.commute_min if first.in_person else 0
    bed = first.start - timedelta(minutes=commute + GET_READY_MIN + SLEEP_TARGET_MIN)
    bed_local = bed.astimezone(w.tz)
    bed_minutes = (bed_local - w.now_local.replace(hour=0, minute=0, second=0, microsecond=0)).total_seconds() / 60
    if bed_minutes > BEDTIME_WORTH_SAYING or bed <= w.now:  # already past: nothing left to do about it
        return None
    leave = f", out the door by {clock(first.start - timedelta(minutes=commute), w.tz)}" if commute else ""
    return action(
        "bedtime",
        "bed",
        "info",
        f"In bed by {clock(bed, w.tz)}",
        f"{first.title} at {clock(first.start, w.tz)} tomorrow{leave}. That is 7.5 hours of sleep.",
        "calendar",
    )


def rule_tomorrow(w: World) -> dict[str, Any] | None:
    """In the evening the useful fact is tomorrow: its first event and its weather, in one note."""
    if not w.evening:
        return None
    bits = []
    sources = []
    first = next(iter(sorted(w.tomorrow.timed, key=lambda e: e.start)), None)
    if first is not None:
        bits.append(f"{first.title} at {clock(first.start, w.tz)}")
        sources.append("calendar")
    row = w.weather.tomorrow if w.weather else None
    if row and row.get("hi") is not None and row.get("lo") is not None:
        pop = int(row.get("pop") or 0)
        bits.append(f"{round(float(row['hi']))}°/{round(float(row['lo']))}°" + (f", {pop}% rain" if pop >= RAIN_POP else ""))
        sources.append("weather")
    if not bits:
        return None
    detail = None
    if row and row.get("lo") is not None and float(row["lo"]) <= 32:
        detail = "Heavy coat weather in the morning."
    elif row and int(row.get("pop") or 0) >= RAIN_POP:
        detail = "Umbrella by the door."
    return note("tomorrow", "sunrise", "info", "Tomorrow: " + ", ".join(bits), detail, *sources)


# ------------------------------------------------------------------------- money
def rule_money_shortfall(w: World) -> dict[str, Any] | None:
    """Bills due this week against the checking balance: the one transfer that stops an overdraft."""
    m = w.money
    if m is None or not m.bills_due or m.checking is None:
        return None
    total = m.bills_total
    if total <= m.checking:
        return None
    gap = total - m.checking
    biggest = max(m.bills_due, key=lambda b: b.amount)
    return action(
        "shortfall",
        "arrow-right-left",
        "bad",
        f"Move {money(gap)} to checking",
        f"{money(total)} in bills due this week ({biggest.name} {money(biggest.amount)} {in_days(biggest.days)}) against {money(m.checking)} in checking.",
        "finance",
    )


def rule_bills(w: World) -> dict[str, Any] | None:
    m = w.money
    if m is None or (not m.bills_due and m.left_to_spend is None):
        return None
    if m.bills_due:
        names = ", ".join(f"{b.name} {money(b.amount)}" for b in m.bills_due[:2])
        detail = f"{names}." + (f" {money(m.left_to_spend)} left to spend after bills and budgets." if m.left_to_spend is not None else "")
        tone = "warn" if m.left_to_spend is not None and m.left_to_spend < 0 else "info"
        return note("bills", "receipt", tone, f"{money(m.bills_total)} in bills this week", detail, "finance")
    pace = {"ahead": "spending more than last month", "behind": "under last month's pace", "on_track": "on last month's pace"}.get(str(m.pace))
    left = m.left_to_spend
    if left is None:
        return None
    if left < 0:
        return note("bills", "wallet", "warn", f"Over budget by {money(-left)}", "No bills due this week." + (f" You are {pace}." if pace else ""), "finance")
    return note("bills", "wallet", "good", f"{money(left)} left to spend", "No bills due this week." + (f" You are {pace}." if pace else ""), "finance")


def rule_stale_bank(w: World) -> dict[str, Any] | None:
    m = w.money
    if m is None or m.stale_hours is None:
        return None
    return note("finance-stale", "database-zap", "warn", f"Bank data is {m.stale_hours:.0f} hours old", "The money numbers may be behind.", "finance")


CREDIT_ACT_DAYS = 7


def rule_credits(w: World) -> dict[str, Any] | None:
    """Inside a week an expiring credit is something to do; up to two weeks out it is one quiet line for all of them."""
    m = w.money
    if m is None or not m.expiring:
        return None
    c = m.expiring[0]
    if c.days_left > CREDIT_ACT_DAYS:
        n = len(m.expiring)
        total = sum((Decimal(x.remaining) for x in m.expiring), Decimal("0"))
        listed = [f"${x.remaining} {x.name} ({x.card})" for x in m.expiring[:4]]
        rest = f" and {n - 4} more" if n > 4 else ""
        return note(
            "credit",
            "badge-dollar-sign",
            "info",
            f"{plural(n, 'credit')} expire{'s' if n == 1 else ''} in {plural(c.days_left, 'day')}, {money(total)} left",
            ", ".join(listed) + rest + ".",
            "benefits",
        )
    more = f", and {len(m.expiring) - 1} more expiring" if len(m.expiring) > 1 else ""
    return action(
        "credit",
        "badge-dollar-sign",
        "warn",
        f"Use the ${c.remaining} {c.name} credit",
        f"{c.card}, expires {in_days(c.days_left)}{more}.",
        "benefits",
    )


def rule_missing_credits(w: World) -> dict[str, Any] | None:
    m = w.money
    if m is None or not m.missing:
        return None
    first = m.missing[0]
    card = str(first.get("card_label") or "").replace("Amex ", "")
    more = f" and {len(m.missing) - 1} more" if len(m.missing) > 1 else ""
    return note(
        "missing-credit",
        "badge-dollar-sign",
        "info",
        f"{first.get('name', 'A')} credit not posted on {card}{more}",
        str(first.get("message") or "") or None,
        "benefits",
    )


# ------------------------------------------------------------------------- the task board
def rule_tasks(w: World) -> dict[str, Any] | None:
    """What is late or due today from the task board, in the same words as the attention strip."""
    due = reminder(w.tasks)
    return action("tasks", "list-todo", "warn", due["title"], due["detail"], "tasks") if due else None


def rule_tasks_tomorrow(w: World) -> dict[str, Any] | None:
    """A day's warning for what is due tomorrow."""
    soon = [t["title"] for t in w.tasks if t["due_state"] == "soon"]
    if not soon:
        return None
    if len(soon) == 1:
        return note("tasks-tomorrow", "list-todo", "info", f"Due tomorrow: {soon[0]}", None, "tasks")
    more = f" and {len(soon) - 3} more" if len(soon) > 3 else ""
    return note("tasks-tomorrow", "list-todo", "info", f"{len(soon)} tasks due tomorrow", ", ".join(soon[:3]) + more, "tasks")


# ------------------------------------------------------------------------- the attention strip
def rule_critical(w: World, covered: set[str] | None = None) -> list[dict[str, Any]]:
    """Something down or broken is an action however it is worded, unless a rule already spoke for its source."""
    skip = covered or set()
    return [
        action(f"attention-{i['source']}-{n}", i.get("icon") or "triangle-alert", "bad", str(i["title"]), i.get("detail"), str(i["source"]))
        for n, i in enumerate(w.attention)
        if i.get("severity") == "critical" and i.get("source") not in skip
    ][:2]


def rule_uncovered_warnings(w: World, covered: set[str], limit: int = 2) -> list[dict[str, Any]]:
    """Warnings from sources no rule above spoke to (a price increase, an old backup), as notes."""
    return [
        note(f"attention-{i['source']}-{n}", i.get("icon") or "triangle-alert", "warn", str(i["title"]), i.get("detail"), str(i["source"]))
        for n, i in enumerate(w.attention)
        if i.get("severity") == "warning" and i.get("source") not in covered
    ][:limit]


Rule = Callable[[World], dict[str, Any] | None]

# in the order they matter when two tie on tone: the body first, then getting out the door, then the day, then money
RULES: tuple[Rule, ...] = (
    rule_weather_alert,
    rule_health,
    rule_tasks,
    rule_trip,
    rule_commute,
    rule_clothing,
    rule_outdoor_event,
    rule_air,
    rule_bedtime,
    rule_money_shortfall,
    rule_training,
    rule_credits,
    rule_sleep,
    rule_tomorrow,
    rule_tasks_tomorrow,
    rule_subway,
    rule_trip_home,
    rule_bills,
    rule_stale_bank,
    rule_missing_credits,
    rule_cashback,
    rule_weigh,
)
