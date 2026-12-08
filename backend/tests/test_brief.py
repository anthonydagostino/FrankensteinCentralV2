"""The daily brief: each rule joins sources, says nothing without them, and the headline ranks the worst first."""

from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from app.cache import Cache
from app.services.brief import brief_as_text, build_brief, free_window, rule_commute, rule_money, rule_weather

NY = ZoneInfo("America/New_York")
MORNING = datetime(2026, 12, 9, 7, 5, tzinfo=NY)  # a Wednesday
EVENING = datetime(2026, 12, 9, 19, 30, tzinfo=NY)


def event(title: str, start: datetime, minutes: int = 30, **extra) -> dict:
    return {"title": title, "start": start.isoformat(), "end": (start + timedelta(minutes=minutes)).isoformat(), "all_day": False, **extra}


def calendar(*events: dict, day: datetime = MORNING, tomorrow: list[dict] | None = None) -> dict:
    days = [{"date": day.date().isoformat(), "events": list(events)}]
    if tomorrow is not None:
        days.append({"date": (day + timedelta(days=1)).date().isoformat(), "events": tomorrow})
    return {"days": days, "next_event": None}


def oura(readiness: int = 82, slept: int = 445, synced: bool = True, temp: float = 0.0) -> dict:
    nights = [
        {"day": f"2026-12-0{d}", "total_sleep_min": 430, "average_hrv": 45, "lowest_heart_rate": 50, "average_breath": 14.5, "type": "long_sleep"}
        for d in range(1, 8)
    ]
    return {
        "has_data": True,
        "synced_today": synced,
        "today": "2026-12-09",
        "readiness": {
            "score": readiness,
            "contributors": {"body_temperature": 60 if temp else 90},
            "temperature_deviation": temp,
            "temperature_trend_deviation": 0,
        },
        "sleep": {"score": 80, "night": {"total_sleep_min": slept, "average_hrv": 45, "lowest_heart_rate": 50, "average_breath": 14.5}},
        "series": [
            *nights,
            {"day": "2026-12-09", "total_sleep_min": slept, "average_hrv": 45, "lowest_heart_rate": 50, "average_breath": 14.5, "type": "long_sleep"},
        ],
        "spo2": None,
        "battery": None,
    }


def lockin(trained: bool = False, at_risk: bool = False, weighed: bool = True) -> dict:
    return {
        "next_session": {"name": "Legs A"},
        "last_session": {"name": "Pull A"},
        "trained_today": trained,
        "weighed_today": weighed,
        "day_streak": {"days": 12, "at_risk": at_risk},
    }


def transit(*departs: datetime, delay: int = 0) -> dict:
    return {
        "from": {"code": "UV", "name": "Union"},
        "to": {"code": "NY", "name": "New York Penn Station"},
        "outbound": [{"departs": d.isoformat(), "state": "on_time", "delay_min": delay, "via": None, "line": "RVL"} for d in departs],
        "inbound": [],
    }


def weather(feels: int = 50, rain_hours: list[tuple[datetime, int]] | None = None, tomorrow: tuple[int, int, int] | None = None) -> dict:
    hours = [{"time": t.isoformat(), "pop": pop, "temp": 50} for t, pop in (rain_hours or [])]
    daily = [{"date": "2026-12-09", "hi": 55, "lo": 40, "pop": 10}]
    if tomorrow:
        daily.append({"date": "2026-12-10", "hi": tomorrow[0], "lo": tomorrow[1], "pop": tomorrow[2]})
    return {"default": "NYC", "locations": {"NYC": {"current": {"feels_like": feels}, "next_12h": hours, "daily": daily, "badges": [], "alerts": []}}}


def cache_with(**modules: dict) -> Cache:
    cache = Cache()
    for name, data in modules.items():
        cache.configure(name, 60, True)
        cache.set_ok(name, data)
    return cache


def brief(cache: Cache, now: datetime = MORNING, finance: dict | None = None, benefits: dict | None = None, attention: list | None = None) -> dict:
    return build_brief(cache, finance, benefits, attention or [], now.astimezone(ZoneInfo("UTC")), "NYC", commute_min=60)


def line(result: dict, key: str) -> dict | None:
    return next((ln for ln in result["lines"] if ln["key"] == key), None)


def test_morning_joins_sleep_with_the_first_meeting_and_the_train():
    standup = MORNING.replace(hour=9, minute=30)
    cache = cache_with(
        oura=oura(readiness=82, slept=445),
        calendar=calendar(event("Standup", standup, location="Office")),
        lockin=lockin(),
        transit=transit(MORNING.replace(hour=7, minute=52), MORNING.replace(hour=8, minute=12), MORNING.replace(hour=8, minute=41)),
    )
    result = brief(cache)
    assert result["day_part"] == "morning"
    assert line(result, "sleep")["text"] == "Slept 7h25, readiness 82. First thing: Standup at 9:30 AM."
    # 9:30 minus 60 minutes of door to desk is 8:30, so the 8:12 is the latest train that still makes it
    commute = line(result, "commute")
    assert commute["text"] == "Standup at 9:30 AM: take the 8:12 AM from Union (67 min from now)."
    assert commute["sources"] == ["calendar", "transit"]
    assert line(result, "training")["text"] == "Lift today: Legs A. Free after 10 AM."
    assert set(result["sources"]) >= {"oura", "calendar", "transit", "lockin"}
    assert result["headline"] == "Lift Legs A, slept 7h25, 8:12 AM train."


def test_a_remote_meeting_needs_no_train_and_a_clear_morning_is_said():
    standup = MORNING.replace(hour=11, minute=0)
    cache = cache_with(
        calendar=calendar(event("Standup", standup, join_url="https://meet", location=None)),
        transit=transit(MORNING.replace(hour=9)),
        lockin=lockin(),
        oura=oura(),
    )
    result = brief(cache)
    assert line(result, "commute") is None
    assert line(result, "training")["text"] == "Lift today: Legs A. The morning is clear until 11 AM."


def test_rest_day_and_strain_rank_above_everything_in_the_headline():
    cache = cache_with(oura=oura(readiness=48, slept=290, temp=1.1), lockin=lockin(), calendar=calendar())
    result = brief(cache)
    training = line(result, "training")
    assert training["tone"] == "warn" and training["text"].startswith("Rest day: ")
    health = line(result, "health")
    assert health["tone"] == "bad" and "Body temperature" in health["text"]
    assert result["lines"][0]["key"] == "health"
    assert result["headline"].startswith("Under strain, ")


def test_already_trained_and_unsynced_ring():
    result = brief(cache_with(oura=oura(synced=False), lockin=lockin(trained=True), calendar=calendar()))
    assert line(result, "sleep") is None  # nothing to say about a night the ring has not sent
    assert line(result, "training")["text"] == "Already trained today: Pull A."


def test_weather_rule_speaks_in_actions():
    tz = NY
    now = MORNING.astimezone(ZoneInfo("UTC"))
    loc = weather(feels=18, rain_hours=[(MORNING.replace(hour=14, minute=0), 65), (MORNING.replace(hour=15, minute=0), 70)])["locations"]["NYC"]
    result = rule_weather(loc, now, tz)
    assert result["text"] == "Rain from 2 PM (70%): take the umbrella. Feels like 18°: bundle up."
    assert result["tone"] == "warn" and result["short"] == "rain from 2 PM"
    assert rule_weather(weather(feels=55)["locations"]["NYC"], now, tz) is None


def test_money_rule_sets_bills_against_what_is_left():
    finance = {
        "bills": [
            {"name": "Verizon", "amount": "85.00", "due": "2026-12-12", "days": 3, "paid": False},
            {"name": "Rent", "amount": "2400.00", "days": 6, "paid": False},
            {"name": "Paid one", "amount": "9.00", "days": 1, "paid": True},
        ],
        "left_to_spend": "-120.50",
        "pace": "ahead",
        "freshness": {"stale": True, "hours_since": 61.2},
    }
    benefits = {
        "expiring_soon": [
            {"card_label": "Amex Gold", "name": "Uber Cash", "remaining": "10", "days_left": 3},
            {"card_label": "Amex Platinum", "name": "Saks", "remaining": "50", "days_left": 20},
        ]
    }
    lines = rule_money(finance, benefits)
    assert [ln["key"] for ln in lines] == ["bills", "finance-stale", "benefits"]
    assert lines[0]["text"] == "Bills this week: $2,485 (Verizon ($85), Rent ($2,400)). $-120 left to spend after bills and budgets."
    assert lines[0]["tone"] == "warn"
    assert lines[2]["text"] == "Gold: $10 Uber Cash credit expires in 3 days."
    quiet = rule_money({"bills": [], "left_to_spend": "566.26", "pace": "behind", "freshness": {}}, None)
    assert quiet[0]["text"] == "No bills due this week. $566 left to spend, under last month's pace." and quiet[0]["tone"] == "good"


def test_commute_skips_cancelled_and_mentions_a_late_train():
    now = MORNING.astimezone(ZoneInfo("UTC"))
    standup = MORNING.replace(hour=9, minute=0)
    t = transit(MORNING.replace(hour=7, minute=40), MORNING.replace(hour=7, minute=58), delay=4)
    t["outbound"][1]["state"] = "cancelled"
    result = rule_commute([event("Standup", standup, location="Office")], t, now, NY, 60)
    assert result["text"] == "Standup at 9 AM: take the 7:40 AM from Union (35 min from now). It is running 4 min late."
    assert result["tone"] == "warn"
    assert rule_commute([event("Standup", standup)], None, now, NY, 60) is None


def test_subway_disruptions_and_streak_and_critical_attention_items():
    subway = {
        "alerts": [
            {"routes": ["2", "3"], "disruption": True, "header": "Downtown [2] and [3] trains are running with delays."},
            {"routes": ["C"], "disruption": False, "header": "Planned."},
        ]
    }
    attention = [
        {"severity": "critical", "icon": "shield-off", "title": "Vaultwarden is down", "detail": "connection refused", "source": "vault"},
        {"severity": "info", "title": "x", "icon": "i", "detail": None, "source": "y"},
        {"severity": "warning", "icon": "receipt", "title": "Netflix went up to $17.99", "detail": "Was $15.49 per month", "source": "recurring"},
        {"severity": "warning", "icon": "dumbbell", "title": "Train today to keep your 12 day streak", "detail": None, "source": "lockin"},
    ]
    result = brief(cache_with(subway=subway, lockin=lockin(at_risk=True), calendar=calendar()), attention=attention)
    assert result["lines"][0]["text"] == "Vaultwarden is down (connection refused)" and result["lines"][0]["tone"] == "bad"
    # the warning from a source no rule covered comes along; the Lock-In one is already said by the streak rule
    assert [ln["text"] for ln in result["lines"] if ln["key"].startswith("attention-")] == [
        "Vaultwarden is down (connection refused)",
        "Netflix went up to $17.99 (Was $15.49 per month)",
    ]
    assert line(result, "subway")["short"] == "2/3 delays"
    assert line(result, "streak")["text"] == "Train today to keep the 12 day streak."
    assert line(result, "training")["text"] == "Next up: Legs A. The calendar is clear all day."


def test_evening_looks_at_tomorrow_instead_of_last_night():
    dentist = EVENING.replace(hour=8, minute=15) + timedelta(days=1)
    cache = cache_with(
        oura=oura(), lockin=lockin(trained=True), calendar=calendar(day=EVENING, tomorrow=[event("Dentist", dentist)]), weather=weather(tomorrow=(44, 36, 70))
    )
    result = brief(cache, now=EVENING)
    assert result["day_part"] == "evening"
    assert line(result, "sleep") is None
    assert line(result, "tomorrow")["text"] == "Tomorrow: Dentist at 8:15 AM; 44°/36°, 70% rain."


def test_empty_cache_says_so_and_the_text_form_lists_the_lines():
    result = brief(Cache())
    assert result["lines"] == [] and result["headline"] == "Nothing needs you right now." and result["sources"] == []
    full = brief(cache_with(lockin=lockin(at_risk=True), calendar=calendar()))
    assert brief_as_text(full).splitlines()[0] == full["headline"]
    assert "Train today to keep the 12 day streak." in brief_as_text(full)


def test_free_window_wording():
    now = MORNING.astimezone(ZoneInfo("UTC"))
    assert free_window([], now, NY) == "The calendar is clear all day."
    assert free_window([event("Early", MORNING.replace(hour=8, minute=0))], now, NY) == "Free after 8:30 AM."  # the morning is taken, the day is open after
    assert free_window([event("Lunch", MORNING.replace(hour=12, minute=0), 60)], now, NY) == "The morning is clear until 12 PM."
    assert free_window([event("Late", MORNING.replace(hour=21, minute=0))], now, NY) == "The morning is clear until 9 PM."
