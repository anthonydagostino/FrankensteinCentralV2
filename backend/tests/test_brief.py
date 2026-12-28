"""The daily brief: a world model over the cache, rules that join sources into actions and notes, and a one-action headline."""

from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from app.cache import Cache
from app.services.brief import brief_as_text, build_brief, build_world
from app.services.brief.rules import free_window
from app.services.brief.world import wind_chill

NY = ZoneInfo("America/New_York")
UTC = ZoneInfo("UTC")
MORNING = datetime(2026, 12, 9, 7, 0, tzinfo=NY)  # a Wednesday
AFTERNOON = datetime(2026, 12, 9, 14, 0, tzinfo=NY)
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


def transit(*departs: datetime, delay: int = 0, inbound: list[datetime] | None = None, track: str | None = None) -> dict:
    return {
        "from": {"code": "UV", "name": "Union"},
        "to": {"code": "NY", "name": "New York Penn Station"},
        "outbound": [{"departs": d.isoformat(), "state": "on_time", "delay_min": delay, "via": None, "line": "RVL", "track": track} for d in departs],
        "inbound": [{"departs": d.isoformat(), "state": "on_time", "delay_min": 0, "via": None, "line": "RVL", "track": track} for d in inbound or []],
    }


def weather(
    feels: int = 50,
    hours: list[tuple[datetime, int, int]] | None = None,
    pop: list[tuple[datetime, int]] | None = None,
    tomorrow: tuple[int, int, int] | None = None,
    wind: int = 5,
    codes: dict[int, int] | None = None,
    aqi: int | None = None,
    alerts: list[dict] | None = None,
) -> dict:
    """`hours` are (time, temp, wind); `pop` adds rain chances by hour; `codes` sets a WMO code by hour."""
    rows = {t: {"time": t.isoformat(), "temp": temp, "wind_mph": w, "pop": 0, "code": 1} for t, temp, w in (hours or [])}
    for t, chance in pop or []:
        rows.setdefault(t, {"time": t.isoformat(), "temp": feels, "wind_mph": wind, "pop": 0, "code": 1})["pop"] = chance
    for hour, code in (codes or {}).items():
        t = MORNING.replace(hour=hour)
        rows.setdefault(t, {"time": t.isoformat(), "temp": 30, "wind_mph": wind, "pop": 0, "code": 1})["code"] = code
    daily = [{"date": "2026-12-09", "hi": 55, "lo": 40, "pop": 10, "uv": 3}]
    if tomorrow:
        daily.append({"date": "2026-12-10", "hi": tomorrow[0], "lo": tomorrow[1], "pop": tomorrow[2]})
    loc = {
        "current": {"feels_like": feels, "temp": feels, "wind_mph": wind, "gust_mph": wind},
        "next_12h": [rows[k] for k in sorted(rows)],
        "daily": daily,
        "badges": [],
        "alerts": alerts or [],
    }
    if aqi is not None:
        loc["aqi"] = aqi
    return {"default": "NYC", "locations": {"NYC": loc}}


def finance(bills: list[dict] | None = None, left: str | None = "566.26", checking: str | None = "3000.00", stale_hours: float | None = None) -> dict:
    assets = [{"name": "Checking", "role": "defaultAsset", "balance": checking}] if checking is not None else []
    assets.append({"name": "Savings", "role": "savingAsset", "balance": "9000.00"})
    return {
        "bills": bills or [],
        "left_to_spend": left,
        "pace": "behind",
        "freshness": {"stale": stale_hours is not None, "hours_since": stale_hours or 0.5},
        "accounts": {"assets": assets, "credit_cards": [], "liabilities": []},
        "cash": {"checking": {"id": "1", "name": "Checking", "balance": checking} if checking is not None else None},
    }


def cache_with(**modules: dict) -> Cache:
    cache = Cache()
    for name, data in modules.items():
        cache.configure(name, 60, True)
        cache.set_ok(name, data)
    return cache


def brief(cache: Cache, now: datetime = MORNING, finance: dict | None = None, benefits: dict | None = None, attention: list | None = None) -> dict:
    return build_brief(cache, finance, benefits, attention or [], now.astimezone(UTC), "NYC", commute_min=60)


def find(result: dict, key: str) -> dict | None:
    return next((it for it in result["actions"] + result["notes"] if it["key"] == key), None)


def keys(result: dict, kind: str) -> list[str]:
    return [it["key"] for it in result[kind]]


# ------------------------------------------------------------------------- the world
def test_world_reads_typed_facts_and_spots_travel_outdoor_and_remote_events():
    cache = cache_with(
        calendar=calendar(
            event("Flight to Denver", MORNING.replace(hour=17), 240, location="EWR Terminal C"),
            event("Morning run", MORNING.replace(hour=7, minute=30)),
            event("1:1", MORNING.replace(hour=11), join_url="https://teams", location=None),
            {"title": "Ski weekend", "start": "2026-12-09", "end": "2026-12-11", "all_day": True, "multi_day": True, "location": "Hunter Mountain"},
        ),
        weather=weather(feels=28, hours=[(MORNING.replace(hour=8), 25, 20)]),
        transit=transit(MORNING.replace(hour=8)),
        lockin=lockin(),
        oura=oura(),
    )
    w = build_world(cache, finance(), None, [], MORNING.astimezone(UTC), "NYC", 45)
    titles = {e.title: e for e in w.day.events}
    assert titles["Flight to Denver"].travel and titles["Flight to Denver"].flight and titles["Flight to Denver"].in_person
    assert titles["Ski weekend"].travel and titles["Ski weekend"].all_day and not titles["Ski weekend"].flight
    assert titles["Morning run"].outdoor and not titles["Morning run"].travel
    assert titles["1:1"].remote and not titles["1:1"].in_person
    # the first in-person event sets the leave time: the run at 7:30 minus 45 minutes door to door
    leave, ev = w.leave_time()
    assert ev.title == "Morning run" and leave.astimezone(NY).strftime("%H:%M") == "06:45"
    assert w.weather is not None and w.weather.feels_now == 28
    # an hour without a feels-like gets the wind chill: 25° in a 20 mph wind is about 11°
    assert round(w.weather.hours[0].feels) == 11
    assert w.money is not None and w.money.checking == 3000 and w.body is not None and w.body.slept_min == 445
    assert w.training is not None and w.training.session == "Legs A" and w.transit is not None and w.transit.origin == "Union"
    assert w.day_part == "morning" and not w.evening


def test_wind_chill_matches_the_weather_service_table():
    assert round(wind_chill(30, 10)) == 21
    assert round(wind_chill(0, 20)) == -22
    assert wind_chill(55, 30) == 55  # no chill above 50°
    assert wind_chill(20, 2) == 20  # nor in calm air


# ------------------------------------------------------------------------- joins
def test_the_coat_is_picked_for_the_hour_you_leave_not_the_hour_you_wake():
    standup = MORNING.replace(hour=9, minute=30)
    hours = [(MORNING.replace(hour=h), temp, 12) for h, temp in [(7, 40), (8, 24), (9, 26), (12, 38), (15, 44)]]
    cache = cache_with(calendar=calendar(event("Standup", standup, location="Office")), weather=weather(feels=40, hours=hours))
    result = brief(cache)
    coat = find(result, "clothing")
    # at 8:30 (9:30 minus 60) it feels like about 15° with the wind, which is heavy coat weather even though 7 AM reads 40°
    assert coat["title"] == "Wear the heavy coat, hat and gloves"
    assert coat["detail"] == "Feels like 15° when you leave at 8:30 AM, up to 38° later."
    assert coat["kind"] == "action" and coat["tone"] == "warn" and coat["sources"] == ["calendar", "weather"]
    assert result["headline"] == "Wear the heavy coat, hat and gloves"


def test_mild_days_say_jacket_or_nothing_and_rain_adds_the_umbrella():
    mild = brief(cache_with(weather=weather(feels=50, hours=[(MORNING.replace(hour=h), 50 + h, 4) for h in range(8, 18)])))
    assert find(mild, "clothing")["title"] == "Bring a jacket"
    warm = brief(cache_with(weather=weather(feels=68, hours=[(MORNING.replace(hour=h), 70, 4) for h in range(8, 18)])))
    assert find(warm, "clothing") is None and warm["headline"] == "Nothing needs you right now."
    rainy = brief(cache_with(weather=weather(feels=66, pop=[(MORNING.replace(hour=14), 65), (MORNING.replace(hour=15), 70)])))
    umbrella = find(rainy, "clothing")
    assert umbrella["title"] == "Take the umbrella" and umbrella["detail"] == "Feels like 66° now. Rain from 2 PM (70%)."
    # a hot day is judged by its hottest hour, not its coolest: 78° at 8 AM and 94° at 3 PM is a dress-light day
    hot = brief(cache_with(weather=weather(feels=78, hours=[(MORNING.replace(hour=h), t, 4) for h, t in [(8, 78), (11, 86), (15, 94), (17, 91)]])))
    assert find(hot, "clothing")["title"] == "Dress light and carry water"
    assert find(hot, "clothing")["detail"] == "Feels like 94° at the hottest."
    # an hourly feels-like from the feed wins over the wind chill estimate (85° in humid air feels like 95°)
    rows = weather(feels=85, hours=[(MORNING.replace(hour=14), 85, 4)])
    rows["locations"]["NYC"]["next_12h"][0]["feels_like"] = 95
    assert find(brief(cache_with(weather=rows)), "clothing")["title"] == "Dress light and carry water"
    cold_and_wet = brief(cache_with(weather=weather(feels=18, pop=[(MORNING.replace(hour=14), 65)], hours=[(MORNING.replace(hour=10), 20, 8)])))
    assert find(cold_and_wet, "clothing")["title"] == "Heavy coat, hat, gloves and scarf, and the umbrella"
    snowy = brief(cache_with(weather=weather(feels=30, codes={9: 73, 10: 73}, wind=35)))
    assert find(snowy, "clothing")["title"] == "Heavy coat, hat, gloves and scarf, and boots and something windproof"  # 30° in a 35 mph wind feels like 12°
    assert "Snow from 9 AM" in find(snowy, "clothing")["detail"] and "Gusts to 35 mph" in find(snowy, "clothing")["detail"]


def test_a_trip_on_the_calendar_means_charge_and_pack():
    flight = MORNING.replace(hour=17)
    today = brief(cache_with(calendar=calendar(event("Flight to Denver", flight, 240, location="EWR"))))
    trip = find(today, "trip")
    assert trip["title"] == "Charge the portable battery, pack chargers and check in"
    assert trip["detail"] == "Flight to Denver at 5 PM from EWR." and trip["kind"] == "action"
    # the evening before: pack tonight, and the flight check-in reminder rides along
    tomorrow = brief(
        cache_with(calendar=calendar(day=EVENING, tomorrow=[event("Flight to Denver", flight + timedelta(days=1), 240, location="EWR")])), now=EVENING
    )
    assert find(tomorrow, "trip")["title"] == "Charge the portable battery and pack tonight"
    assert find(tomorrow, "trip")["detail"] == "Flight to Denver tomorrow at 5 PM from EWR. Check in for the flight."
    # a trip tomorrow is not a morning thought, and a plain meeting is not a trip
    assert find(brief(cache_with(calendar=calendar(tomorrow=[event("Flight to Denver", flight + timedelta(days=1))]))), "trip") is None
    assert find(brief(cache_with(calendar=calendar(event("Budget review", MORNING.replace(hour=15))))), "trip") is None


def test_the_train_that_still_makes_the_first_meeting_and_the_delayed_subway_fold_into_one_action():
    standup = MORNING.replace(hour=9, minute=30)
    cache = cache_with(
        calendar=calendar(event("Standup", standup, location="Office")),
        transit=transit(MORNING.replace(hour=7, minute=52), MORNING.replace(hour=8, minute=12), MORNING.replace(hour=8, minute=41)),
        subway={"alerts": [{"routes": ["2", "3"], "disruption": True, "header": "Downtown [2] and [3] trains are running with delays."}]},
    )
    result = brief(cache)
    commute = find(result, "commute")
    # 9:30 minus 60 minutes is 8:30, so the 8:12 is the latest train that still makes it
    assert commute["title"] == "Take the 8:12 AM from Union"
    assert commute["detail"] == "Standup at 9:30 AM. 72 min from now. The 2/3 are delayed, allow extra time."
    assert commute["tone"] == "warn" and commute["sources"] == ["calendar", "subway", "transit"]
    # the subway note still exists for the detail, but the headline is the one thing to do
    assert find(result, "subway")["title"] == "Delays on the 2/3"
    assert result["headline"] == "Take the 8:12 AM from Union"


def test_without_trains_the_commute_is_a_leave_by_time_and_remote_meetings_need_none():
    standup = MORNING.replace(hour=9, minute=30)
    result = brief(cache_with(calendar=calendar(event("Standup", standup, location="Office"))))
    assert (
        find(result, "commute")["title"] == "Leave by 8:30 AM for Standup"
        and find(result, "commute")["detail"] == "Standup at 9:30 AM at Office. 90 min from now."
    )
    remote = brief(cache_with(calendar=calendar(event("Standup", standup, join_url="https://meet", location=None)), transit=transit(MORNING.replace(hour=9))))
    assert find(remote, "commute") is None


def test_a_board_that_ends_hours_before_an_evening_event_says_nothing_about_its_train():
    t = transit(MORNING.replace(hour=7, minute=40), MORNING.replace(hour=8, minute=12))
    t["outbound"][0]["state"] = "cancelled"
    evening = brief(cache_with(calendar=calendar(event("Gym", MORNING.replace(hour=18, minute=30), location="Gym")), transit=t))
    assert find(evening, "commute")["title"] == "Leave by 5:30 PM for Gym"
    assert "canceled" not in find(evening, "commute")["detail"]
    assert evening["leave"]["train"] is None and evening["leave"]["at"] == MORNING.replace(hour=17, minute=30).isoformat()


def test_cancelled_and_late_trains():
    standup = MORNING.replace(hour=9, minute=0)
    t = transit(MORNING.replace(hour=7, minute=40), MORNING.replace(hour=7, minute=58), delay=4, track="2")
    t["outbound"][1]["state"] = "cancelled"
    result = brief(cache_with(calendar=calendar(event("Standup", standup, location="Office")), transit=t))
    # the 7:58 would have been the pick; it is canceled, so take the 7:40 and hear why
    assert find(result, "commute")["title"] == "Take the 7:40 AM from Union"
    assert find(result, "commute")["detail"] == "Standup at 9 AM, track 2. Running 4 min late. The 7:58 AM is canceled. 40 min from now."
    assert find(result, "commute")["tone"] == "warn"
    # every train that makes it is canceled: the leave-by time, with the cancellation named
    only = transit(MORNING.replace(hour=7, minute=50))
    only["outbound"][0]["state"] = "cancelled"
    gone = find(brief(cache_with(calendar=calendar(event("Standup", standup, location="Office")), transit=only)), "commute")
    assert gone["title"] == "Leave by 8 AM for Standup" and gone["detail"] == "Standup at 9 AM at Office. The 7:50 AM is canceled. 60 min from now."
    assert gone["tone"] == "warn" and gone["sources"] == ["calendar", "transit"]


def test_the_trip_home_is_a_note_in_the_afternoon_of_a_day_you_went_in():
    from app.services.modes.reactions import DEFAULTS, resolve

    afternoon = MORNING.replace(hour=16, minute=30)
    home = [afternoon.replace(minute=52), afternoon.replace(hour=17, minute=14), afternoon.replace(hour=17, minute=40)]
    t = transit(inbound=home, track="7")
    t["inbound"][1]["state"] = "cancelled"
    t["inbound"][2]["delay_min"] = 6
    t["inbound"][0]["via"] = "Newark Penn Station"
    went_in = cache_with(calendar=calendar(event("Standup", MORNING.replace(hour=9, minute=30), location="Office")), transit=t)
    note_ = find(brief(went_in, now=afternoon), "trip_home")
    assert note_["kind"] == "note" and note_["title"] == "Home from New York Penn: 4:52 PM on track 7, then 5:40 PM on track 7"
    assert note_["detail"] == "The 5:14 PM is canceled. The 5:40 PM is running 6 min late. Change at Newark Penn Station."
    assert note_["tone"] == "warn" and note_["sources"] == ["transit"]
    # not in the morning, not on a day with no in-person event, unless the mode says you are at the office
    assert find(brief(went_in), "trip_home") is None
    stayed_home = cache_with(calendar=calendar(), transit=t)
    assert find(brief(stayed_home, now=afternoon), "trip_home") is None
    office = build_brief(stayed_home, None, None, [], afternoon.astimezone(UTC), "NYC", 60, reactions=resolve("OFFICE", DEFAULTS))
    assert find(office, "trip_home")["title"].startswith("Home from New York Penn")
    # a mode that drops the commute drops the trip home with it
    wfh = build_brief(went_in, None, None, [], afternoon.astimezone(UTC), "NYC", 60, reactions=resolve("WFH", DEFAULTS))
    assert find(wfh, "trip_home") is None


def test_bedtime_comes_from_tomorrows_first_meeting_minus_commute_and_a_full_night():
    dentist = EVENING.replace(hour=8, minute=15) + timedelta(days=1)
    cache = cache_with(calendar=calendar(day=EVENING, tomorrow=[event("Dentist", dentist, location="Midtown")]), weather=weather(tomorrow=(44, 30, 70)))
    result = brief(cache, now=EVENING)
    bed = find(result, "bedtime")
    # 8:15 minus 60 commute, 45 to get ready and 7.5 hours of sleep is 11 PM
    assert bed["title"] == "In bed by 11 PM" and bed["kind"] == "action"
    assert bed["detail"] == "Dentist at 8:15 AM tomorrow, out the door by 7:15 AM. That is 7.5 hours of sleep."
    assert find(result, "tomorrow")["title"] == "Tomorrow: Dentist at 8:15 AM, 44°/30°, 70% rain"
    assert find(result, "tomorrow")["detail"] == "Heavy coat weather in the morning."
    assert result["day_part"] == "evening" and find(result, "clothing") is None
    # a late start needs no bedtime, and a remote call needs no commute in the sum
    late = brief(cache_with(calendar=calendar(day=EVENING, tomorrow=[event("Lunch", dentist.replace(hour=12))])), now=EVENING)
    assert find(late, "bedtime") is None
    remote = brief(
        cache_with(calendar=calendar(day=EVENING, tomorrow=[event("Call", dentist.replace(hour=7, minute=30), join_url="https://meet")])), now=EVENING
    )
    assert find(remote, "bedtime")["title"] == "In bed by 11:15 PM" and "out the door" not in find(remote, "bedtime")["detail"]


def test_bills_against_checking_become_one_transfer():
    bills = [
        {"name": "Verizon", "amount": "85.00", "due": "2026-12-12", "days": 3, "paid": False},
        {"name": "Rent", "amount": "2400.00", "days": 6, "paid": False},
        {"name": "Paid one", "amount": "9.00", "days": 1, "paid": True},
        {"name": "Far off", "amount": "900.00", "days": 20, "paid": False},
    ]
    short = brief(cache_with(), finance=finance(bills, left="-120.50", checking="1900.00", stale_hours=94.2))
    move = find(short, "shortfall")
    assert move["title"] == "Move $585 to checking" and move["tone"] == "bad" and move["kind"] == "action"
    assert move["detail"] == "$2,485 in bills due this week (Rent $2,400 in 6 days) against $1,900 in checking."
    assert short["headline"] == "Move $585 to checking"
    assert (
        find(short, "bills")["title"] == "$2,485 in bills this week"
        and find(short, "bills")["detail"] == "Verizon $85, Rent $2,400. -$120 left to spend after bills and budgets."
    )
    assert find(short, "finance-stale")["title"] == "Bank data is 94 hours old"
    covered = brief(cache_with(), finance=finance(bills, checking="3000.00"))
    assert find(covered, "shortfall") is None and find(covered, "bills")["kind"] == "note"
    quiet = brief(cache_with(), finance=finance())
    assert (
        find(quiet, "bills")["title"] == "$566 left to spend" and find(quiet, "bills")["detail"] == "No bills due this week. You are under last month's pace."
    )
    over = brief(cache_with(), finance=finance(left="-40.00"))
    assert find(over, "bills")["title"] == "Over budget by $40" and find(over, "bills")["tone"] == "warn"
    no_checking = brief(cache_with(), finance=finance(bills, checking=None))
    assert find(no_checking, "shortfall") is None  # no checking account known, so no claim about one


def test_credits_expiring_are_actions_and_missing_ones_are_a_quiet_note():
    benefits = {
        "expiring_soon": [
            {"card_label": "Amex Gold", "name": "Uber Cash", "remaining": "10", "days_left": 3},
            {"card_label": "Amex Platinum", "name": "Saks", "remaining": "50", "days_left": 5},
            {"card_label": "Amex Platinum", "name": "Digital", "remaining": "20", "days_left": 20},
        ],
        "missing_credits": [
            {"card_label": "Amex Platinum", "name": "Uber One membership", "message": "Platinum: missing Uber One membership credit (limit $120.00 per year)"},
            {"card_label": "Amex Gold", "name": "Uber One membership", "message": "Gold: missing Uber One membership (limit $120.00 per year)"},
        ],
    }
    result = brief(cache_with(), benefits=benefits)
    credit = find(result, "credit")
    assert (
        credit["title"] == "Use the $10 Uber Cash credit" and credit["detail"] == "Gold, expires in 3 days, and 1 more expiring." and credit["kind"] == "action"
    )
    missing = find(result, "missing-credit")
    assert missing["title"] == "Uber One membership credit not posted on Platinum and 1 more" and missing["kind"] == "note" and missing["tone"] == "info"
    assert result["headline"] == "Use the $10 Uber Cash credit"
    # eight to fourteen days out the credits are one quiet line, both cards in it, never an action
    later = brief(
        cache_with(),
        benefits={
            "expiring_soon": [
                {"card_label": "Amex Platinum", "name": "Digital entertainment", "remaining": "5.01", "days_left": 9},
                {"card_label": "Amex Gold", "name": "Resy", "remaining": "50.00", "days_left": 9},
                {"card_label": "Amex Platinum", "name": "Hotel credit", "remaining": "300.00", "days_left": 9},
            ],
            "missing_credits": [],
        },
    )
    quiet = find(later, "credit")
    assert quiet["kind"] == "note" and quiet["title"] == "3 credits expire in 9 days, $355 left"
    assert quiet["detail"] == "$5.01 Digital entertainment (Platinum), $50.00 Resy (Gold), $300.00 Hotel credit (Platinum)."
    assert later["headline"] != quiet["title"]


def test_training_joins_the_verdict_with_the_free_hours_and_the_streak_once():
    standup = MORNING.replace(hour=9, minute=30)
    cache = cache_with(oura=oura(readiness=82, slept=445), calendar=calendar(event("Standup", standup, location="Office")), lockin=lockin(at_risk=True))
    result = brief(cache)
    lift = find(result, "training")
    assert lift["title"] == "Lift: Legs A" and lift["kind"] == "action" and lift["tone"] == "warn"
    assert lift["detail"] == "Free after 10 AM. Keeps the 12 day streak. Pack the gym bag."
    assert find(result, "streak") is None and find(result, "sleep")["title"] == "Slept 7h25, readiness 82" and find(result, "sleep")["kind"] == "note"
    assert set(result["sources"]) >= {"oura", "calendar", "lockin"}
    light = brief(cache_with(oura=oura(readiness=61, slept=385), lockin=lockin(), calendar=calendar()))
    assert find(light, "training")["title"] == "Go light: Legs A" and find(light, "training")["detail"].endswith("The calendar is clear all day.")
    assert find(light, "sleep") is None  # the night is already in the training reason, not said twice
    rest = brief(cache_with(oura=oura(readiness=48, slept=290, temp=1.1), lockin=lockin(), calendar=calendar()))
    assert find(rest, "training")["title"] == "Rest day" and find(rest, "training")["kind"] == "note"
    assert find(rest, "health")["title"] == "Take it easy today" and find(rest, "health")["tone"] == "bad" and rest["headline"] == "Take it easy today"
    done = brief(cache_with(oura=oura(synced=False), lockin=lockin(trained=True), calendar=calendar()))
    assert find(done, "training")["title"] == "Trained: Pull A" and find(done, "sleep") is None
    unknown = brief(cache_with(lockin=lockin(), calendar=calendar()))
    assert find(unknown, "training")["title"] == "Next up: Legs A" and find(unknown, "training")["sources"] == ["calendar", "lockin"]
    evening = brief(cache_with(lockin=lockin(at_risk=True), calendar=calendar(day=EVENING)), now=EVENING)
    assert find(evening, "training")["title"] == "Not trained yet: Legs A" and find(evening, "training")["detail"] == "Keeps the 12 day streak if you still go."


def test_outdoor_plans_meet_the_forecast_and_bad_air():
    run = event("Morning run", MORNING.replace(hour=7, minute=30), 45)
    wet = brief(cache_with(calendar=calendar(run), weather=weather(feels=50, pop=[(MORNING.replace(hour=7), 60), (MORNING.replace(hour=8), 80)])))
    assert (
        find(wet, "outdoor")["title"] == "80% rain during Morning run" and find(wet, "outdoor")["detail"] == "Morning run at 7:30 AM: move it or bring a shell."
    )
    cold = brief(cache_with(calendar=calendar(run), weather=weather(feels=18, hours=[(MORNING.replace(hour=7), 15, 15), (MORNING.replace(hour=8), 16, 15)])))
    assert find(cold, "outdoor")["title"] == "Morning run will feel like 1°"
    smoky = brief(cache_with(calendar=calendar(run), weather=weather(feels=70, aqi=132)))
    assert find(smoky, "air")["title"] == "Move Morning run indoors" and find(smoky, "air")["kind"] == "action"
    assert find(brief(cache_with(weather=weather(feels=70, aqi=132))), "air")["kind"] == "note"
    assert find(brief(cache_with(weather=weather(feels=70, aqi=40))), "air") is None
    warned = brief(cache_with(weather=weather(alerts=[{"event": "Winter Storm Warning", "severity": "Severe", "headline": "Heavy snow expected."}])))
    assert find(warned, "weather-alert")["title"] == "Winter Storm Warning: plan around it" and warned["headline"] == "Winter Storm Warning: plan around it"


def test_a_severe_alert_is_said_once_even_though_the_strip_also_carries_it():
    alert = {"event": "Flood Watch", "severity": "Severe", "headline": "Flood Watch until Thursday 7 AM."}
    strip = [{"severity": "critical", "icon": "triangle-alert", "title": "Flood Watch", "detail": alert["headline"], "source": "weather"}]
    result = brief(cache_with(weather=weather(alerts=[alert])), attention=strip)
    weather_items = [it for it in result["actions"] + result["notes"] if "weather" in it["sources"] and "Flood" in it["title"]]
    assert [it["title"] for it in weather_items] == ["Flood Watch: plan around it"]
    # a critical from a source no rule covers still leads
    down = [{"severity": "critical", "icon": "shield-off", "title": "Vaultwarden is down", "detail": None, "source": "vault"}]
    assert brief(cache_with(weather=weather(alerts=[alert])), attention=strip + down)["actions"][0]["title"] == "Vaultwarden is down"


# ------------------------------------------------------------------------- composing
def test_critical_attention_is_an_action_and_warnings_are_notes_unless_a_rule_already_covered_them():
    attention = [
        {"severity": "critical", "icon": "shield-off", "title": "Vaultwarden is down", "detail": "connection refused", "source": "vault"},
        {"severity": "info", "title": "x", "icon": "i", "detail": None, "source": "y"},
        {"severity": "warning", "icon": "receipt", "title": "Netflix went up to $17.99", "detail": "Was $15.49 per month", "source": "recurring"},
        {"severity": "warning", "icon": "database-zap", "title": "Finance data looks stale", "detail": "94 hours old", "source": "finance"},
        {"severity": "warning", "icon": "dumbbell", "title": "Train today to keep your 12 day streak", "detail": None, "source": "lockin"},
    ]
    result = brief(cache_with(lockin=lockin(at_risk=True), calendar=calendar()), finance=finance(stale_hours=94.2), attention=attention)
    assert result["actions"][0]["title"] == "Vaultwarden is down" and result["actions"][0]["tone"] == "bad"
    assert result["headline"] == "Vaultwarden is down"
    # the Netflix warning comes along as a note; the stale bank and the streak are already said by their own rules, once each
    titles = [it["title"] for it in result["notes"]]
    assert "Netflix went up to $17.99" in titles
    assert titles.count("Bank data is 94 hours old") == 1 and "Finance data looks stale" not in titles
    assert (
        "Train today to keep your 12 day streak" not in titles
        and find(result, "training")["detail"] == "The calendar is clear all day. Keeps the 12 day streak."
    )


def test_at_most_three_actions_and_the_rest_become_notes_worst_first():
    standup = MORNING.replace(hour=9, minute=30)
    cache = cache_with(
        calendar=calendar(event("Standup", standup, location="Office"), event("Flight to Denver", MORNING.replace(hour=17), 240, location="EWR")),
        weather=weather(feels=20, hours=[(MORNING.replace(hour=8), 20, 10)]),
        oura=oura(),
        lockin=lockin(),
        transit=transit(MORNING.replace(hour=8, minute=12)),
    )
    bills = [{"name": "Rent", "amount": "2400.00", "days": 2, "paid": False}]
    result = brief(
        cache,
        finance=finance(bills, checking="1000.00"),
        benefits={"expiring_soon": [{"card_label": "Amex Gold", "name": "Uber Cash", "remaining": "10", "days_left": 2}]},
    )
    assert len(result["actions"]) == 3 and len(result["notes"]) <= 5
    assert keys(result, "actions") == ["shortfall", "trip", "clothing"]  # bad first, then warn in rule order
    assert result["headline"] == "Move $1,400 to checking"
    # the overflow actions are still there, as notes, worst tone first and ahead of the quieter facts
    assert keys(result, "notes")[:2] == ["credit", "commute"]
    assert all(it["kind"] == "note" for it in result["notes"])


def test_empty_cache_and_the_push_text():
    empty = brief(Cache())
    assert empty == {
        "date": "2026-12-09",
        "day_part": "morning",
        "leave": None,
        "headline": "Nothing needs you right now.",
        "actions": [],
        "notes": [],
        "sources": [],
        "generated_at": MORNING.astimezone(UTC).isoformat(),
    }
    assert brief_as_text(empty) == "Nothing needs you right now."
    full = brief(
        cache_with(lockin=lockin(at_risk=True), calendar=calendar(), weather=weather(feels=22, hours=[(MORNING.replace(hour=9), 22, 5)])), finance=finance()
    )
    assert brief_as_text(full).splitlines() == [
        "• Wear the heavy coat, hat and gloves",
        "  Feels like 15° now.",
        "• Next up: Legs A",
        "  The calendar is clear all day. Keeps the 12 day streak.",
        "",
        "Also: $566 left to spend",
    ]


def test_free_window_wording():
    def window(now: datetime, *events: dict) -> str | None:
        return free_window(build_world(cache_with(calendar=calendar(*events)), None, None, [], now.astimezone(UTC), "NYC", 60))

    assert window(MORNING) == "The calendar is clear all day."
    assert window(MORNING, event("Early", MORNING.replace(hour=8))) == "Free after 8:30 AM."
    assert window(MORNING, event("Lunch", MORNING.replace(hour=12), 60)) == "The morning is clear until 12 PM."
    assert window(MORNING, event("Late", MORNING.replace(hour=21))) == "The morning is clear until 9 PM."
    assert window(AFTERNOON, event("Early", MORNING.replace(hour=8))) == "The rest of the day is clear."
    assert window(AFTERNOON, event("Late", MORNING.replace(hour=21))) is None


def test_the_withings_scale_counts_as_weighing_in():
    late_morning = MORNING.replace(hour=11)
    nag = brief(cache_with(lockin=lockin(weighed=False)), now=late_morning)
    assert find(nag, "weigh")["title"] == "No weigh-in yet today"
    stepped_on = brief(cache_with(lockin=lockin(weighed=False), withings={"weighed_today": True, "latest": {"date": "2026-12-09"}}), now=late_morning)
    assert find(stepped_on, "weigh") is None
