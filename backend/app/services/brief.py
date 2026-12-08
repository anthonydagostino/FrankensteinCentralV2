"""The daily brief: a few sentences that join what the modules know, instead of a row of numbers.

Every rule here reads cached data only and joins at least two sources where it can (sleep with the first meeting,
the first meeting with the train, the lift verdict with the free hours of the day, rain with the commute, bills with
what is left to spend). Rules return None when their sources are missing, and the brief says which sources it had.
The same text is what the morning push sends.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any

from ..cache import Cache
from ..util import local_tz, parse_iso
from .body import health_signals, training_verdict

RAIN_POP = 40  # percent chance in an upcoming hour that earns a line
COLD_FEELS = 25  # feels-like at or under this is "bundle up"
HOT_FEELS = 90
BILL_WINDOW_DAYS = 7
BENEFIT_WINDOW_DAYS = 7
MORNING_END_HOUR = 10  # a morning lift needs the calendar clear until about here
EVENING_START_HOUR = 18
TONE_RANK = {"bad": 0, "warn": 1, "good": 2, "info": 3}
MAX_LINES = 8


def _line(key: str, icon: str, tone: str, short: str, text: str, sources: list[str], detail: str | None = None) -> dict[str, Any]:
    return {"key": key, "icon": icon, "tone": tone, "short": short, "text": text, "detail": detail, "sources": sources}


def _clock(dt: datetime | None, tz: Any) -> str:
    if dt is None:
        return ""
    local = dt.astimezone(tz)
    return local.strftime("%-I:%M %p").replace(":00 ", " ") if local.minute else local.strftime("%-I %p")


def _hours(minutes: int | None) -> str:
    if minutes is None:
        return "?"
    h, m = divmod(int(minutes), 60)
    return f"{h}h{m:02d}" if h else f"{m} min"


def _money(value: Any) -> str | None:
    try:
        return f"${Decimal(str(value)).quantize(Decimal('1')):,}"
    except (InvalidOperation, TypeError, ValueError):
        return None


def day_part(now_local: datetime) -> str:
    hour = now_local.hour
    if hour < 5:
        return "night"
    if hour < 12:
        return "morning"
    if hour < EVENING_START_HOUR:
        return "afternoon"
    return "evening"


# ------------------------------------------------------------------------- pieces of the day
def todays_events(calendar: dict[str, Any] | None, day: str) -> list[dict[str, Any]]:
    for d in (calendar or {}).get("days") or []:
        if d.get("date") == day:
            events: list[dict[str, Any]] = [e for e in d.get("events") or [] if not e.get("all_day")]
            return events
    return []


def first_upcoming(events: list[dict[str, Any]], now: datetime) -> dict[str, Any] | None:
    """The first timed event that has not ended yet, by start."""
    upcoming = []
    for e in events:
        start = parse_iso(e.get("start"))
        end = parse_iso(e.get("end")) or start
        if start and end and end > now:
            upcoming.append((start, e))
    upcoming.sort(key=lambda p: p[0])
    return upcoming[0][1] if upcoming else None


def free_window(events: list[dict[str, Any]], now: datetime, tz: Any) -> str | None:
    """A sentence about when today has room for a workout: the morning before the first event, or the evening after the last."""
    local = now.astimezone(tz)
    spans = [(s, parse_iso(e.get("end"))) for e in events if (s := parse_iso(e.get("start"))) is not None]
    if not spans:
        return "The calendar is clear all day."
    first_start = min(s for s, _ in spans)
    ends = [e for _, e in spans if e is not None]
    last_end = max(ends) if ends else None
    morning_cutoff = local.replace(hour=MORNING_END_HOUR, minute=0, second=0, microsecond=0)
    if local.hour < MORNING_END_HOUR and first_start.astimezone(tz) >= morning_cutoff:
        return f"The morning is clear until {_clock(first_start, tz)}."
    if last_end is not None:
        evening = last_end.astimezone(tz)
        if evening.hour < 20:
            return f"Free after {_clock(last_end, tz)}."
    return None


# ------------------------------------------------------------------------- rules
def rule_sleep_and_day(oura: dict[str, Any] | None, events: list[dict[str, Any]], now: datetime, tz: Any) -> dict[str, Any] | None:
    """Last night, then the first thing on the calendar: the two facts that set the shape of a morning."""
    if not oura or not oura.get("has_data") or not oura.get("synced_today"):
        return None
    night = (oura.get("sleep") or {}).get("night") or {}
    readiness = (oura.get("readiness") or {}).get("score")
    slept = night.get("total_sleep_min")
    if slept is None and readiness is None:
        return None
    parts = []
    if slept is not None:
        parts.append(f"Slept {_hours(slept)}")
    if readiness is not None:
        parts.append(f"readiness {readiness}")
    sentence = ", ".join(parts) + "."
    nxt = first_upcoming(events, now)
    if nxt:
        sentence += f" First thing: {nxt.get('title')} at {_clock(parse_iso(nxt.get('start')), tz)}."
    tone = "warn" if (readiness is not None and readiness < 60) or (slept is not None and slept < 360) else "info"
    short = f"slept {_hours(slept)}" if slept is not None else f"readiness {readiness}"
    return _line("sleep", "moon", tone, short, sentence, ["oura", "calendar"] if nxt else ["oura"])


def rule_training(oura: dict[str, Any] | None, lockin: dict[str, Any] | None, events: list[dict[str, Any]], now: datetime, tz: Any) -> dict[str, Any] | None:
    """The lift verdict joined with the free hours of the day."""
    if not oura and not lockin:
        return None
    verdict = training_verdict(oura, lockin)
    window = free_window(events, now, tz)
    if verdict["trained_today"]:
        last = (lockin or {}).get("last_session") or {}
        return _line("training", "dumbbell", "good", "trained already", f"Already trained today{': ' + last['name'] if last.get('name') else ''}.", ["lockin"])
    if verdict["verdict"] == "unknown":
        session = verdict.get("session")
        if not session:
            return None
        return _line(
            "training",
            "dumbbell",
            "info",
            f"next up {session}",
            f"Next up: {session}.{' ' + window if window else ''}",
            ["lockin", "calendar"] if window else ["lockin"],
        )
    session = verdict.get("session") or "your session"
    if verdict["verdict"] == "rest":
        return _line("training", "moon", "warn", "rest day", f"Rest day: {', '.join(verdict['factors'][:3]) or verdict['reason']}.", ["oura", "lockin"])
    head = f"Lift today: {session}." if verdict["verdict"] == "go" else f"Go light today: {session} ({', '.join(verdict['factors'][:2])})."
    return _line(
        "training",
        "dumbbell",
        "good" if verdict["verdict"] == "go" else "info",
        f"lift {session}" if verdict["verdict"] == "go" else "go light",
        f"{head}{' ' + window if window else ''}",
        ["oura", "lockin", "calendar"] if window else ["oura", "lockin"],
    )


def rule_commute(events: list[dict[str, Any]], transit: dict[str, Any] | None, now: datetime, tz: Any, commute_min: int) -> dict[str, Any] | None:
    """For the first event ahead, the latest train that still gets there: the one decision a morning turns on."""
    nxt = first_upcoming(events, now)
    if not nxt or not transit:
        return None
    start = parse_iso(nxt.get("start"))
    if start is None or start <= now:
        return None
    location = (nxt.get("location") or "").strip()
    remote = bool(nxt.get("join_url")) and not location
    if remote:
        return None
    must_leave = start - timedelta(minutes=commute_min)
    candidates = []
    for row in transit.get("outbound") or []:
        departs = parse_iso(row.get("departs"))
        if departs and row.get("state") != "cancelled" and now <= departs <= must_leave:
            candidates.append((departs, row))
    if not candidates:
        return None
    departs, row = max(candidates, key=lambda p: p[0])
    minutes_until = int((departs - now).total_seconds() // 60)
    text = f"{nxt.get('title')} at {_clock(start, tz)}: take the {_clock(departs, tz)} from {transit.get('from', {}).get('name', 'home')}"
    text += f" via {row['via']}" if row.get("via") else ""
    text += f" ({minutes_until} min from now)." if minutes_until <= 90 else "."
    if row.get("delay_min"):
        text += f" It is running {row['delay_min']} min late."
    tone = "warn" if minutes_until <= 20 or row.get("delay_min") else "info"
    return _line("commute", "train-front", tone, f"{_clock(departs, tz)} train", text, ["calendar", "transit"])


def rule_subway(subway: dict[str, Any] | None) -> dict[str, Any] | None:
    """Live trouble on the lines you ride."""
    if not subway:
        return None
    trouble = [a for a in subway.get("alerts") or [] if a.get("disruption")]
    if not trouble:
        return None
    routes = sorted({r for a in trouble for r in a.get("routes") or []})
    first = trouble[0]
    return _line(
        "subway",
        "train-track",
        "warn",
        f"{'/'.join(routes)} delays",
        f"Subway: {first['header']}",
        ["subway"],
        detail=f"{len(trouble)} alerts" if len(trouble) > 1 else None,
    )


def rule_weather(weather_loc: dict[str, Any] | None, now: datetime, tz: Any) -> dict[str, Any] | None:
    """Rain ahead or an extreme feels-like, said as what to do about it."""
    if not weather_loc:
        return None
    current = weather_loc.get("current") or {}
    feels = current.get("feels_like")
    hours = weather_loc.get("next_12h") or []
    wet = [h for h in hours if (h.get("pop") or 0) >= RAIN_POP]
    bits = []
    short = None
    tone = "info"
    if wet:
        start = parse_iso(wet[0].get("time"))
        peak = max(h.get("pop") or 0 for h in wet)
        when = _clock(start, tz) if start and start > now + timedelta(minutes=30) else "now"
        bits.append(f"Rain {'from ' + when if when != 'now' else 'now'} ({peak}%): take the umbrella.")
        short = f"rain from {when}" if when != "now" else "rain now"
    if feels is not None and feels <= COLD_FEELS:
        bits.append(f"Feels like {round(feels)}°: bundle up.")
        short = short or f"feels like {round(feels)}°"
        tone = "warn"
    elif feels is not None and feels >= HOT_FEELS:
        bits.append(f"Feels like {round(feels)}°: water and shade.")
        short = short or f"feels like {round(feels)}°"
        tone = "warn"
    if not bits:
        return None
    return _line("weather", "umbrella" if wet else "thermometer", tone, short or "weather", " ".join(bits), ["weather"])


def rule_money(finance: dict[str, Any] | None, benefits: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Bills due this week against what is left to spend, and Amex credits about to expire."""
    out: list[dict[str, Any]] = []
    if finance:
        due = [b for b in finance.get("bills") or [] if not b.get("paid") and b.get("days") is not None and 0 <= int(b["days"]) <= BILL_WINDOW_DAYS]
        total = sum(Decimal(str(b.get("amount") or "0")) for b in due)
        left = finance.get("left_to_spend")
        left_dec: Decimal | None
        try:
            left_dec = Decimal(str(left)) if left is not None else None
        except InvalidOperation:
            left_dec = None
        if due:
            names = ", ".join(f"{b['name']} ({_money(b['amount'])})" for b in sorted(due, key=lambda b: int(b["days"]))[:2])
            text = f"Bills this week: {_money(total)} ({names})."
            tone = "info"
            if left_dec is not None:
                text += f" {_money(left_dec)} left to spend after bills and budgets."
                tone = "warn" if left_dec < 0 else "info"
            out.append(_line("bills", "receipt", tone, f"{_money(total)} in bills", text, ["finance"]))
        elif left_dec is not None:
            pace = finance.get("pace")
            pace_text = {"ahead": "spending more than last month", "behind": "under last month's pace", "on_track": "on last month's pace"}.get(str(pace))
            text = f"No bills due this week. {_money(left_dec)} left to spend{', ' + pace_text if pace_text else ''}."
            out.append(_line("bills", "wallet", "warn" if left_dec < 0 else "good", f"{_money(left_dec)} left", text, ["finance"]))
        fresh = finance.get("freshness") or {}
        if fresh.get("stale"):
            out.append(
                _line(
                    "finance-stale",
                    "database-zap",
                    "warn",
                    "bank data stale",
                    f"Bank data is {fresh.get('hours_since', 0):.0f} hours old; the numbers above may be behind.",
                    ["finance"],
                )
            )
    if benefits:
        soon = [e for e in benefits.get("expiring_soon") or [] if e.get("days_left") is not None and int(e["days_left"]) <= BENEFIT_WINDOW_DAYS]
        if soon:
            soon.sort(key=lambda e: int(e["days_left"]))
            e = soon[0]
            more = f" and {len(soon) - 1} more" if len(soon) > 1 else ""
            out.append(
                _line(
                    "benefits",
                    "badge-dollar-sign",
                    "warn",
                    f"${e['remaining']} credit expiring",
                    f"{e['card_label'].replace('Amex ', '')}: ${e['remaining']} {e['name']} credit expires in {e['days_left']} day{'s' if int(e['days_left']) != 1 else ''}{more}.",
                    ["benefits"],
                )
            )
    return out


def rule_health(oura: dict[str, Any] | None) -> dict[str, Any] | None:
    if not oura:
        return None
    health = health_signals(oura)
    if health["status"] not in ("watch", "alert"):
        return None
    labels = ", ".join(s["label"] for s in health["signals"][:3])
    text = f"{'Body under strain' if health['status'] == 'alert' else 'Watch your body'}: {labels}.{' ' + health['advice'] if health.get('advice') else ''}"
    return _line(
        "health",
        "thermometer",
        "bad" if health["status"] == "alert" else "warn",
        "under strain" if health["status"] == "alert" else "watch health",
        text,
        ["oura"],
    )


def rule_streak(lockin: dict[str, Any] | None, now_local: datetime) -> dict[str, Any] | None:
    if not lockin or lockin.get("trained_today"):
        return None
    streak = lockin.get("day_streak") or {}
    if streak.get("at_risk") and streak.get("days"):
        return _line("streak", "flame", "warn", "streak at risk", f"Train today to keep the {streak['days']} day streak.", ["lockin"])
    if not lockin.get("weighed_today") and now_local.hour >= 10:
        return _line("weigh", "scale", "info", "weigh in", "No weigh-in yet today.", ["lockin"])
    return None


def rule_tomorrow(calendar: dict[str, Any] | None, weather_loc: dict[str, Any] | None, now_local: datetime, tz: Any) -> dict[str, Any] | None:
    """In the evening the useful fact is tomorrow: its first event and its weather."""
    if now_local.hour < EVENING_START_HOUR:
        return None
    tomorrow = (now_local + timedelta(days=1)).date().isoformat()
    events = todays_events(calendar, tomorrow)
    bits = []
    sources = []
    if events:
        first = min(events, key=lambda e: e.get("start") or "")
        bits.append(f"{first.get('title')} at {_clock(parse_iso(first.get('start')), tz)}")
        sources.append("calendar")
    for d in (weather_loc or {}).get("daily") or []:
        if d.get("date") == tomorrow:
            hi, lo, pop = d.get("hi"), d.get("lo"), d.get("pop") or 0
            if hi is not None and lo is not None:
                bits.append(f"{round(hi)}°/{round(lo)}°" + (f", {pop}% rain" if pop >= RAIN_POP else ""))
                sources.append("weather")
            break
    if not bits:
        return None
    return _line("tomorrow", "sunrise", "info", "tomorrow", "Tomorrow: " + "; ".join(bits) + ".", sources)


def rule_attention(attention: list[dict[str, Any]], severity: str, exclude_sources: set[str] | None = None, limit: int = 2) -> list[dict[str, Any]]:
    """Attention items of one severity, in the strip's own words, skipping sources a brief rule already covered."""
    tone = "bad" if severity == "critical" else "warn"
    exclude_sources = exclude_sources or set()
    return [
        _line(f"attention-{i['source']}-{n}", i["icon"], tone, i["title"][:40], i["title"] + (f" ({i['detail']})" if i.get("detail") else ""), [i["source"]])
        for n, i in enumerate(attention)
        if i.get("severity") == severity and i.get("source") not in exclude_sources
    ][:limit]


# ------------------------------------------------------------------------- the brief
def build_brief(
    cache: Cache,
    finance: dict[str, Any] | None,
    benefits: dict[str, Any] | None,
    attention: list[dict[str, Any]],
    now: datetime,
    location: str | None = None,
    commute_min: int = 60,
) -> dict[str, Any]:
    tz = local_tz()
    now_local = now.astimezone(tz)
    today = now_local.date().isoformat()
    oura = cache.data("oura") if (cache.get("oura") and cache.get("oura").status != "disabled") else None  # type: ignore[union-attr]
    lockin = cache.data("lockin") or None
    calendar = cache.data("calendar") or None
    transit = cache.data("transit") or None
    subway = cache.data("subway") or None
    weather = cache.data("weather") or {}
    locs = weather.get("locations") or {}
    weather_loc = locs.get(location or weather.get("default") or "") or (next(iter(locs.values())) if locs else None)
    events = todays_events(calendar, today)

    lines: list[dict[str, Any]] = []
    evening = now_local.hour >= EVENING_START_HOUR
    lines.extend(rule_attention(attention, "critical"))
    candidates = (
        rule_health(oura),
        # in the evening last night is old news and tomorrow is the point
        rule_tomorrow(calendar, weather_loc, now_local, tz) if evening else None,
        None if evening else rule_sleep_and_day(oura, events, now, tz),
        rule_training(oura, lockin, events, now, tz),
        rule_commute(events, transit, now, tz, commute_min),
        rule_subway(subway),
        rule_weather(weather_loc, now, tz),
        rule_streak(lockin, now_local),
    )
    lines.extend(c for c in candidates if c)
    # warnings the strip knows about that no rule above spoke to (a price increase, a weather advisory, an old backup)
    covered = {src for ln in lines for src in ln["sources"]}
    lines.extend(rule_attention(attention, "warning", covered, limit=3))
    lines.extend(rule_money(finance, benefits))
    lines = lines[:MAX_LINES]

    shorts = [ln["short"] for ln in sorted(lines, key=lambda ln: TONE_RANK.get(ln["tone"], 9))[:3]]
    joined = ", ".join(shorts)
    headline = (joined[0].upper() + joined[1:] + ".") if joined else "Nothing needs you right now."
    used = sorted({s for ln in lines for s in ln["sources"]})
    return {
        "date": today,
        "day_part": day_part(now_local),
        "headline": headline,
        "lines": lines,
        "sources": used,
        "generated_at": now.isoformat(),
    }


def brief_as_text(brief: dict[str, Any]) -> str:
    """The push body: the headline, then one line per fact."""
    return "\n".join([brief["headline"], *(ln["text"] for ln in brief["lines"])])
