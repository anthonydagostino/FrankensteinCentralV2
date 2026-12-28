"""Life Modes, phase 1: the pure engine, the manager's bookkeeping, and the override routes."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from app.db import Database
from app.main import app, build_state
from app.services.modes.engine import CalendarMode, Decision, Inputs, LocationEvent, Override, decide, override_expiry
from app.services.modes.manager import ModeManager
from app.services.modes.settings import ModeSettings, load_mode_settings
from app.settings import get_settings

from .conftest import api_client

NY = ZoneInfo("America/New_York")
# work has started (default work_start_date is 2027-01-26); Monday Feb 1 2027 is an ordinary workday
S = ModeSettings()
MON = date(2027, 2, 1)
FRI = date(2027, 2, 5)
SAT = date(2027, 2, 6)
SUN = date(2027, 2, 7)


def at(day: date, hh: int, mm: int = 0, tz: ZoneInfo = NY) -> datetime:
    return datetime(day.year, day.month, day.day, hh, mm, tzinfo=tz)


def arrive(zone: str, when: datetime) -> LocationEvent:
    return LocationEvent(zone, "arrive", when)


def leave(zone: str, when: datetime) -> LocationEvent:
    return LocationEvent(zone, "leave", when)


def run(now: datetime, settings: ModeSettings = S, **kw) -> Decision:
    return decide(Inputs(**kw), now, settings)


# ---- priority order


def test_default_is_home_outside_the_workday():
    d = run(at(MON, 20))
    assert d.mode == "HOME" and d.source == "default" and d.reason == "evening, workday over"
    assert d.next_change_at == at(MON + timedelta(days=1), 7)
    assert run(at(SAT, 12)).mode == "HOME"


def test_schedule_assumes_office_on_a_workday():
    d = run(at(MON, 9))
    assert (d.mode, d.source) == ("OFFICE", "schedule")
    assert d.reason == "workday, 7:00 AM to 6:00 PM, phone location unknown"
    assert d.expires_at == at(MON, 18)
    assert run(at(MON, 6, 59)).mode == "HOME"
    assert run(at(MON, 18)).mode == "HOME"


def test_first_match_wins_in_the_stated_order():
    now = at(MON, 9)
    override = Override("SICK", at(MON, 8), at(MON, 12), "4h")
    cal = (CalendarMode("VACATION", "Beach #vacation", at(MON, 0), at(MON + timedelta(days=3), 0), all_day=True),)
    loc = (arrive("office", at(MON, 8, 52)),)
    assert run(now, override=override, calendar=cal, locations=loc).source == "manual"
    assert run(now, calendar=cal, locations=loc).source == "calendar"
    assert run(now, locations=loc).source == "location"
    assert run(now).source == "schedule"
    assert run(at(SUN, 9)).source == "default"


# ---- manual override


def test_override_reason_and_expiry():
    d = run(at(MON, 9), override=Override("WFH", at(MON, 8, 52), at(MON, 12, 52), "4h"))
    assert d.mode == "WFH" and d.reason == "set by hand at 8:52 AM, until 12:52 PM" and d.expires_at == at(MON, 12, 52)
    cleared = run(at(MON, 9), override=Override("VACATION", at(MON, 8), None))
    assert cleared.reason == "set by hand at 8:00 AM, until cleared" and cleared.expires_at is None
    later = run(at(MON, 9), override=Override("VACATION", at(MON, 8), at(FRI, 0), "date"))
    assert later.reason == "set by hand at 8:00 AM, until Fri 12:00 AM"


def test_expired_override_is_ignored():
    d = run(at(MON, 13), override=Override("SICK", at(MON, 8), at(MON, 12), "4h"))
    assert d.mode == "OFFICE" and d.source == "schedule"


def test_override_expiry_choices():
    now = at(MON, 8, 52)
    assert override_expiry("4h", now, S) == at(MON, 12, 52)
    assert override_expiry("end_of_day", now, S) == at(MON + timedelta(days=1), 0)
    assert override_expiry("date", now, S, FRI) == at(SAT, 0)
    assert override_expiry("until_cleared", now, S) is None
    with pytest.raises(ValueError):
        override_expiry("date", now, S, date(2026, 1, 1))
    with pytest.raises(ValueError):
        override_expiry("date", now, S)
    with pytest.raises(ValueError):
        override_expiry("next_week", now, S)


# ---- calendar (the engine side; tagging the events is phase 2)


def test_overlapping_tagged_events_use_the_priority_order():
    cal = (
        CalendarMode("WFH", "Deep work #wfh", at(MON, 9), at(MON, 12)),
        CalendarMode("WORK_TRAVEL", "Denver #worktrip", at(MON, 6), at(MON + timedelta(days=2), 20)),
        CalendarMode("OFFICE", "Town hall #office", at(MON, 10), at(MON, 11)),
    )
    d = run(at(MON, 10, 30), calendar=cal)
    assert d.mode == "WORK_TRAVEL" and d.reason == "on the calendar: Denver #worktrip"
    assert d.expires_at == at(MON + timedelta(days=2), 20)
    assert "also" not in d.details  # the others end before the trip does
    d2 = run(at(MON, 10, 30), calendar=cal[:1] + cal[2:])
    assert d2.mode == "OFFICE" and [a["mode"] for a in d2.details["also"]] == ["WFH"]


def test_all_day_event_covers_its_days_and_not_the_exclusive_end():
    # Google sends an all-day Monday to Wednesday event as start Mon, end Thu (exclusive); the parser keeps that
    cal = (CalendarMode("VACATION", "Cabo #vacation", at(MON, 0), at(MON + timedelta(days=3), 0), all_day=True),)
    assert run(at(MON, 0, 1), calendar=cal).mode == "VACATION"
    assert run(at(MON + timedelta(days=2), 23, 59), calendar=cal).mode == "VACATION"
    assert run(at(MON + timedelta(days=3), 9), calendar=cal).mode == "OFFICE"


def test_future_tagged_event_sets_the_next_change():
    cal = (CalendarMode("WFH", "#wfh", at(MON, 13), at(MON, 15)),)
    d = run(at(MON, 9), calendar=cal)
    assert d.mode == "OFFICE" and d.next_change_at == at(MON, 13)


def test_stale_calendar_data_is_said_in_the_reason():
    cal = (CalendarMode("WFH", "#wfh", at(MON, 8), at(MON, 15)),)
    d = run(at(MON, 9), calendar=cal, calendar_stale=True)
    assert d.mode == "WFH" and d.reason.endswith(", using stale calendar data") and d.details["stale"] is True


# ---- location


def test_arrive_office_on_a_workday():
    d = run(at(MON, 9), locations=(arrive("office", at(MON, 8, 52)),))
    assert d.mode == "OFFICE" and d.source == "location" and d.reason == "arrived at 8:52 AM"
    assert d.expires_at == at(MON, 8, 52) + timedelta(hours=18)


def test_arrive_office_on_a_weekend_or_before_work_starts_means_nothing():
    assert run(at(SAT, 9), locations=(arrive("office", at(SAT, 8, 52)),)).mode == "HOME"
    early = date(2027, 1, 20)  # a Wednesday before the default work start date
    d = run(at(early, 9), locations=(arrive("office", at(early, 8, 52)),))
    assert d.mode == "HOME" and "work starts Jan 26" in d.reason


def test_stale_location_falls_through_to_the_schedule():
    d = run(at(MON + timedelta(days=1), 9), locations=(arrive("office", at(MON, 8, 52)),))
    assert d.source == "schedule" and d.mode == "OFFICE"
    assert run(at(MON + timedelta(days=1), 3), locations=(arrive("office", at(MON, 8, 52)),)).mode == "HOME"


def test_missed_leave_event_ends_with_the_expiry():
    loc = (arrive("office", at(MON, 8, 52)),)
    assert run(at(MON, 23), locations=loc).mode == "OFFICE"  # still in force, 18 hours
    assert run(at(MON + timedelta(days=1), 2, 53), locations=loc).mode == "HOME"


def test_leave_office_keeps_office_until_home_or_eight():
    loc = (arrive("office", at(MON, 8, 52)), leave("office", at(MON, 17, 30)))
    d = run(at(MON, 18, 30), locations=loc)
    assert d.mode == "OFFICE" and d.reason == "left the office at 5:30 PM, home not seen yet" and d.expires_at == at(MON, 20)
    assert run(at(MON, 20), locations=loc).mode == "HOME"
    home = (*loc, arrive("home", at(MON, 18, 10)))
    assert run(at(MON, 18, 30), locations=home).mode == "HOME"


def test_arrive_home_ends_the_location_mode_and_reevaluates():
    loc = (arrive("office", at(MON, 8, 52)), arrive("home", at(MON, 12)))
    d = run(at(MON, 12, 30), locations=loc)
    assert d.source == "schedule" and d.mode == "OFFICE"  # the schedule still says workday


def test_duplicate_location_events_change_nothing():
    once = (arrive("office", at(MON, 8, 52)),)
    twice = (arrive("office", at(MON, 8, 52)), arrive("office", at(MON, 8, 53)))
    assert run(at(MON, 9), locations=once).mode == run(at(MON, 9), locations=twice).mode == "OFFICE"


def test_weekend_away_from_friday_afternoon_until_monday_six():
    loc = (arrive("union", at(FRI, 16)),)
    d = run(at(SAT, 12), locations=loc)
    assert d.mode == "WEEKEND_AWAY" and d.reason == "arrived at union Fri 4:00 PM, until Mon 6:00 AM"
    assert d.expires_at == at(MON + timedelta(days=7), 6)
    assert run(at(MON + timedelta(days=7), 5, 59), locations=loc).mode == "WEEKEND_AWAY"
    assert run(at(MON + timedelta(days=7), 6), locations=loc).mode == "HOME"
    # leaving the zone does not end it, arriving home does
    assert run(at(SUN, 18), locations=(*loc, leave("union", at(SUN, 17)))).mode == "WEEKEND_AWAY"
    assert run(at(SUN, 18), locations=(*loc, leave("union", at(SUN, 17)), arrive("home", at(SUN, 17, 50)))).mode == "HOME"


def test_union_outside_the_weekend_window_is_not_a_weekend_away():
    assert run(at(FRI, 12), locations=(arrive("union", at(FRI, 11)),)).mode == "OFFICE"  # workday schedule
    assert run(at(MON, 9), locations=(arrive("union", at(MON, 8)),)).mode == "OFFICE"


# ---- schedule details


def test_holidays_and_weekends_are_not_workdays():
    holiday = ModeSettings(holidays=[MON])
    d = run(at(MON, 9), holiday)
    assert d.mode == "HOME" and d.source == "default"
    assert run(at(MON, 9), holiday, locations=(arrive("office", at(MON, 8, 52)),)).mode == "HOME"


def test_before_the_work_start_date_nothing_infers_office_or_wfh():
    day = date(2027, 1, 20)
    assert run(at(day, 9)).mode == "HOME"
    assert run(at(day, 11), locations=(arrive("home", at(day, 7)),)).mode == "HOME"
    later = ModeSettings(work_start_date=date(2027, 3, 1))
    assert run(at(MON, 9), later).mode == "HOME"


def test_still_home_at_ten_thirty_switches_to_wfh():
    home = (arrive("home", at(MON - timedelta(days=1), 19)),)
    before = run(at(MON, 10), locations=home)
    assert before.mode == "OFFICE" and before.next_change_at == at(MON, 10, 30)
    after = run(at(MON, 10, 30), locations=home)
    assert after.mode == "WFH" and after.reason == "still home at 10:30 AM" and after.expires_at == at(MON, 18)
    assert run(at(MON, 17, 59), locations=home).mode == "WFH"
    assert run(at(MON, 18), locations=home).mode == "HOME"
    left = (*home, leave("home", at(MON, 10, 15)))
    assert run(at(MON, 10, 30), locations=left).mode == "OFFICE"
    assert run(at(MON, 10, 30)).mode == "OFFICE"  # location unknown: stay on OFFICE


def test_travel_timezone_moves_the_schedule():
    la = ModeSettings(travel_timezone="America/Los_Angeles")
    now = at(MON, 8, tz=ZoneInfo("America/Los_Angeles"))  # 11 AM New York
    d = run(now, la)
    assert d.mode == "OFFICE" and d.expires_at == at(MON, 18, tz=ZoneInfo("America/Los_Angeles"))


# ---- daylight saving


def test_spring_forward_keeps_the_schedule_on_wall_clock_time():
    day = date(2027, 3, 15)  # the Monday after US clocks spring forward on Mar 14 2027
    d = run(at(day, 7))
    assert d.mode == "OFFICE" and d.expires_at == at(day, 18)
    assert d.expires_at.utcoffset() == timedelta(hours=-4)
    sunday = date(2027, 3, 14)
    four = override_expiry("4h", at(sunday, 0, 30), S)
    assert four == datetime(2027, 3, 14, 5, 30, tzinfo=NY)  # four real hours, three on the wall clock
    assert (four - at(sunday, 0, 30)) == timedelta(hours=4)
    end = override_expiry("end_of_day", at(sunday, 0, 30), S)
    assert end == at(date(2027, 3, 15), 0) and (end.astimezone(UTC) - at(sunday, 0, 30).astimezone(UTC)) == timedelta(hours=22, minutes=30)


def test_fall_back_keeps_the_schedule_and_the_expiry_right():
    sunday = date(2027, 11, 7)  # US clocks fall back
    day = date(2027, 11, 8)
    d = run(at(day, 9))
    assert d.mode == "OFFICE" and d.expires_at == at(day, 18) and d.expires_at.utcoffset() == timedelta(hours=-5)
    four = override_expiry("4h", at(sunday, 0, 30), S)
    assert (four - at(sunday, 0, 30)) == timedelta(hours=4)
    assert four.astimezone(NY).hour == 3 and four.astimezone(NY).utcoffset() == timedelta(hours=-5)  # 0:30 EDT plus four real hours is 3:30 EST
    arrival = arrive("office", datetime(2027, 11, 5, 8, 52, tzinfo=NY))  # Friday before
    loc = run(datetime(2027, 11, 6, 2, 0, tzinfo=NY), locations=(arrival,))
    assert loc.mode == "OFFICE" and loc.expires_at - arrival.at == timedelta(hours=18)


def test_now_must_be_aware():
    with pytest.raises(ValueError):
        decide(Inputs(), datetime(2027, 2, 1, 9), S)


# ---- settings


def test_settings_load_merge_and_validate():
    assert load_mode_settings(None) == ModeSettings()
    assert load_mode_settings("not json") == ModeSettings()
    loaded = load_mode_settings('{"office_start": "08:00", "holidays": ["2027-07-05"], "zones": {"weekend": "lake"}}')
    assert loaded.office_start == "08:00" and loaded.holidays == [date(2027, 7, 5)] and loaded.zones.weekend == "lake" and loaded.zones.home == "home"
    with pytest.raises(ValueError):
        ModeSettings(office_start="8am")
    with pytest.raises(ValueError):
        ModeSettings(timezone="Mars/Olympus")
    assert ModeSettings(travel_timezone="").travel_timezone is None
    assert ModeSettings().tz().key == "America/New_York"


# ---- the manager


class Clock:
    def __init__(self, now: datetime) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now


def manager(now: datetime) -> tuple[ModeManager, Clock]:
    clock = Clock(now)
    return ModeManager(Database(":memory:"), clock=clock), clock


def test_manager_records_history_only_on_change_and_tells_subscribers():
    m, clock = manager(at(MON, 9))
    seen: list[tuple[str, str | None]] = []
    m.subscribe(lambda new, prev: seen.append((new.mode, prev.mode if prev else None)))
    assert m.evaluate("startup").mode == "OFFICE"
    m.evaluate("timer")
    m.evaluate("timer")
    assert [h["mode"] for h in m.history()] == ["OFFICE"] and seen == [("OFFICE", None)]
    clock.now = at(MON, 18, 5)
    assert m.evaluate("timer").mode == "HOME"
    assert [h["mode"] for h in m.history()] == ["HOME", "OFFICE"] and seen[-1] == ("HOME", "OFFICE")
    assert m.history()[0]["trigger"] == "timer" and m.since() == at(MON, 18, 5)


def test_manager_restart_does_not_add_a_row_for_the_same_mode():
    db = Database(":memory:")
    first = ModeManager(db, clock=Clock(at(MON, 9)))
    first.evaluate("startup")
    second = ModeManager(db, clock=Clock(at(MON, 9, 30)))
    second.evaluate("startup")
    assert len(second.history()) == 1


def test_manager_override_set_and_clear():
    m, clock = manager(at(MON, 9))
    d = m.set_override("SICK", "end_of_day")
    assert d.mode == "SICK" and d.expires_at == at(MON + timedelta(days=1), 0)
    status = m.status()
    assert status["override"]["mode"] == "SICK" and status["override"]["until"] == "end_of_day" and status["since"] == "2027-02-01T09:00:00-05:00"
    clock.now = at(MON + timedelta(days=1), 9)
    assert m.evaluate("timer").mode == "OFFICE" and m.status()["override"] is None  # expired, gone from the status
    m.set_override("VACATION", "until_cleared")
    assert m.evaluate("timer").mode == "VACATION"
    assert m.clear_override().mode == "OFFICE"
    with pytest.raises(ValueError):
        m.set_override("NAP", "4h")  # type: ignore[arg-type]


def test_manager_async_subscriber_is_spawned():
    spawned = []
    m = ModeManager(Database(":memory:"), spawn=spawned.append, clock=Clock(at(MON, 9)))

    async def bridge(new: Decision, prev: Decision | None) -> None:
        return None

    m.subscribe(bridge)
    m.evaluate("startup")
    assert len(spawned) == 1
    spawned[0].close()


def test_manager_reads_location_rows():
    m, _ = manager(at(MON, 9))
    m.db.execute(
        "INSERT INTO location_events(zone, event, at, received_at) VALUES(?,?,?,?)",
        ("office", "arrive", "2027-02-01T08:52:00-05:00", "2027-02-01T08:52:10-05:00"),
    )
    d = m.evaluate("location")
    assert d.mode == "OFFICE" and d.source == "location"


# ---- routes


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    return api_client(tmp_path_factory, load=(), login=True)


def test_mode_route_envelope_and_override(client):
    r = client.get("/api/mode")
    assert r.status_code == 200
    body = r.json()
    assert body["module"] == "mode" and body["data"]["mode"] in ("HOME", "OFFICE", "WFH") and body["data"]["modes"][0] == "HOME"
    assert body["data"]["manual_only"] == ["SICK"] and body["data"]["settings"]["zones"]["home"] == "home"
    r = client.post("/api/mode/override", json={"mode": "SICK"})
    assert r.status_code == 200 and r.json()["data"]["mode"] == "SICK" and r.json()["data"]["override"]["until"] == "end_of_day"
    r = client.post("/api/mode/override", json={"mode": "VACATION", "until": "date", "date": "2020-01-01"})
    assert r.status_code == 400
    r = client.post("/api/mode/override", json={"mode": "NAP"})
    assert r.status_code == 422
    r = client.delete("/api/mode/override")
    assert r.status_code == 200 and r.json()["data"]["override"] is None and r.json()["data"]["source"] != "manual"


def test_mode_settings_route(client):
    r = client.put("/api/mode/settings", json={"office_start": "08:00", "holidays": ["2027-07-05"]})
    assert r.status_code == 200 and r.json()["office_start"] == "08:00"
    assert client.get("/api/mode/settings").json()["holidays"] == ["2027-07-05"]
    assert client.put("/api/mode/settings", json={"office_start": "8am"}).status_code == 400
    assert client.put("/api/mode/settings", json={"timezone": "Mars/Olympus"}).status_code == 400
    client.put("/api/mode/settings", json={"office_start": "07:00", "holidays": []})


def test_kiosk_may_read_but_not_override(tmp_path):
    state = build_state(get_settings(), db_path=str(tmp_path / "k.db"))
    app.state.fc = state
    c = TestClient(app)
    assert c.get("/api/mode").status_code == 401
    c.get(f"/kiosk?token={get_settings().kiosk_token}", follow_redirects=False)
    assert c.get("/api/mode").status_code == 200
    assert c.post("/api/mode/override", json={"mode": "SICK"}).status_code == 403


# ---- phase 2: calendar tags


def _ev(title, start, end, all_day=False, description=None, location=None, id=None):
    return {
        "id": id or f"{title}@{start.isoformat()}",
        "title": title,
        "description": description,
        "location": location,
        "start": start.isoformat(),
        "end": end.isoformat(),
        "all_day": all_day,
    }


def _payload(*events):
    """Shape of the calendar module's payload: the same event listed under every day it touches."""
    days = {}
    for e in events:
        days.setdefault(e["start"][:10], []).append(e)
        days.setdefault(e["end"][:10], []).append(e)
    return {"days": [{"date": d, "events": evs} for d, evs in sorted(days.items())]}


def test_tags_match_whole_words_in_title_or_description_ignoring_case():
    from app.services.modes.calendar_tags import tagged_events, unique_events

    mon = date(2027, 2, 1)
    events = unique_events(
        _payload(
            _ev("Client visit #WorkTrip", at(mon, 9), at(mon, 17)),
            _ev("Quiet day", at(mon, 8), at(mon, 12), description="no meetings, #wfh"),
            _ev("Hashtag soup #wfhx", at(mon, 8), at(mon, 12)),
            _ev("wfh without the hash", at(mon, 8), at(mon, 12)),
            _ev("Twice listed", at(mon, 8), at(mon + timedelta(days=1), 12), description="#office", id="same"),
        )
    )
    assert len(events) == 5  # the two-day event appears once
    tagged = tagged_events(events, S)
    assert sorted((c.mode, c.title) for c in tagged) == [("OFFICE", "Twice listed"), ("WFH", "Quiet day"), ("WORK_TRAVEL", "Client visit #WorkTrip")]


def test_all_day_event_keeps_the_exclusive_end_and_ends_the_mode_on_time():
    from app.services.modes.calendar_tags import tagged_events

    tue = date(2027, 2, 2)
    out = tagged_events([_ev("Beach week #vacation", at(tue, 0), at(date(2027, 2, 5), 0), all_day=True)], S)
    assert out[0].all_day and out[0].end == at(date(2027, 2, 5), 0)
    assert run(at(date(2027, 2, 4), 23, 59), calendar=tuple(out)).mode == "VACATION"
    assert run(at(date(2027, 2, 5), 0, 0), calendar=tuple(out)).mode != "VACATION"


def test_renamed_tags_in_settings_are_honored():
    from app.services.modes.calendar_tags import tagged_events

    custom = load_mode_settings('{"tags": {"wfh": "#remote"}}')
    mon = date(2027, 2, 1)
    assert [c.mode for c in tagged_events([_ev("Remote day #remote", at(mon, 8), at(mon, 18))], custom)] == ["WFH"]
    assert tagged_events([_ev("Old tag #wfh", at(mon, 8), at(mon, 18))], custom) == []


def test_untagged_trip_is_suggested_not_switched():
    from app.services.modes.calendar_tags import trip_suggestions

    now = at(date(2027, 1, 10), 12)
    events = [
        _ev("Flight to Lisbon", at(date(2027, 1, 15), 0), at(date(2027, 1, 19), 0), all_day=True, location="Lisbon"),
        _ev("Offsite in Denver, client workshop", at(date(2027, 1, 20), 0), at(date(2027, 1, 23), 0), all_day=True, location="Denver"),
        _ev("Long weekend, no location", at(date(2027, 1, 28), 0), at(date(2027, 1, 31), 0), all_day=True),  # nothing says travel
        _ev("Dentist", at(date(2027, 1, 12), 9), at(date(2027, 1, 12), 10)),
        _ev("Trip to the cape", at(date(2026, 12, 1), 0), at(date(2026, 12, 4), 0), all_day=True),  # already over
        _ev("Hotel in Boston #worktrip", at(date(2027, 1, 25), 0), at(date(2027, 1, 27), 0), all_day=True),  # tagged: handled, not suggested
    ]
    s = trip_suggestions(events, S, now)
    assert [(x["title"], x["mode"], x["through"]) for x in s] == [
        ("Flight to Lisbon", "VACATION", "2027-01-18"),
        ("Offsite in Denver, client workshop", "WORK_TRAVEL", "2027-01-22"),
    ]
    # the engine never switches on a suggestion: only the tagged event counts
    from app.services.modes.calendar_tags import tagged_events

    assert run(at(date(2027, 1, 16), 12), calendar=tuple(tagged_events(events, S))).mode == "HOME"


def test_from_cache_marks_stale_after_a_failed_sync_and_keeps_the_events(tmp_path):
    from app.cache import Cache
    from app.services.modes.calendar_tags import from_cache

    cache = Cache(Database(str(tmp_path / "c.db")))
    assert from_cache(cache, S) == ([], False)
    mon = date(2027, 2, 1)
    cache.set_ok("calendar", _payload(_ev("Home day #wfh", at(mon, 0), at(mon + timedelta(days=1), 0), all_day=True)))
    modes, stale = from_cache(cache, S)
    assert [c.mode for c in modes] == ["WFH"] and stale is False
    cache.set_error("calendar", "feed Personal: HTTP 503")
    modes, stale = from_cache(cache, S)
    assert [c.mode for c in modes] == ["WFH"] and stale is True
    d = run(at(mon, 9), calendar=tuple(modes), calendar_stale=stale)
    assert d.mode == "WFH" and d.reason == "on the calendar: Home day #wfh, using stale calendar data"


def test_manager_reevaluates_on_calendar_sync(tmp_path):
    db = Database(str(tmp_path / "m.db"))
    clock = [at(date(2027, 2, 1), 9)]
    feed: list[CalendarMode] = []
    m = ModeManager(
        db, calendar=lambda: (list(feed), False), suggestions=lambda _now: [{"title": "x", "mode": "VACATION", "through": "2027-02-05"}], clock=lambda: clock[0]
    )
    assert m.evaluate("startup").mode == "OFFICE"
    feed.append(CalendarMode("WORK_TRAVEL", "Client visit #worktrip", at(date(2027, 2, 1), 8), at(date(2027, 2, 2), 0), False))
    m.on_calendar_sync()
    assert m.current is not None and m.current.mode == "WORK_TRAVEL" and m.last_trigger == "calendar"
    assert sorted(h["mode"] for h in m.history()) == ["OFFICE", "WORK_TRAVEL"]
    assert m.status()["suggestions"][0]["title"] == "x"


def test_mode_route_reads_tags_from_the_calendar_cache(client):
    state = app.state.fc
    today = datetime.now(NY).date()
    mon, trip = today + timedelta(days=7), today + timedelta(days=30)  # a suggestion is only for a trip still to come
    state.cache.set_ok(
        "calendar",
        _payload(
            _ev("Beach week #vacation", at(mon, 0), at(mon + timedelta(days=4), 0), all_day=True),
            _ev("Flight to Lisbon", at(trip, 0), at(trip + timedelta(days=3), 0), all_day=True, location="Lisbon"),
        ),
    )
    assert "calendar" in state.scheduler.after_success and state.modes.on_calendar_sync in state.scheduler.after_success["calendar"]
    state.modes.on_calendar_sync()
    body = client.get("/api/mode").json()["data"]
    assert body["suggestions"][0]["title"] == "Flight to Lisbon" and body["suggestions"][0]["mode"] == "VACATION"
    state.cache.set_ok("calendar", {"days": []})
    state.modes.on_calendar_sync()


# ---- phase 3: phone location


def _mgr(tmp_path, start: datetime):
    db = Database(str(tmp_path / "loc.db"))
    clock = [start]
    m = ModeManager(db, clock=lambda: clock[0])
    return m, clock


def test_location_token_is_hashed_rotated_and_revoked(tmp_path):
    m, _ = _mgr(tmp_path, at(date(2027, 2, 1), 8))
    assert m.location_token_set() is False and m.location_token_valid("anything") is False
    token, since = m.create_location_token()
    assert len(token) > 30 and m.location_token_valid(token) and not m.location_token_valid(token[:-1])
    assert token not in (m.db.get_setting("modes_location_token") or "")  # only the hash is stored
    assert m.location_status()["token_set"] and m.location_status()["token_since"] == since.isoformat()
    second, _ = m.create_location_token()
    assert m.location_token_valid(second) and not m.location_token_valid(token)  # rotated: the old one is dead
    m.revoke_location_token()
    assert not m.location_token_valid(second) and m.location_status()["token_set"] is False


def test_location_events_drive_the_mode_and_duplicates_are_dropped(tmp_path):
    mon = date(2027, 2, 1)
    m, clock = _mgr(tmp_path, at(mon, 8, 52))
    assert m.evaluate("startup").mode == "OFFICE" and m.current.source == "schedule"
    r = m.record_location("Office", "arrive")
    assert r["accepted"] and r["mode"] == "OFFICE" and m.current.source == "location" and m.current.reason == "arrived at 8:52 AM"
    clock[0] = at(mon, 9, 10)
    assert m.record_location("office", "arrive") == {
        "accepted": False,
        "reason": "duplicate",
        "zone": "office",
        "event": "arrive",
        "at": at(mon, 9, 10).astimezone(UTC).isoformat(),
    }
    assert m.db.fetchone("SELECT count(*) AS n FROM location_events")["n"] == 1
    clock[0] = at(mon, 17, 30)
    m.record_location("office", "leave")
    assert m.current.mode == "OFFICE" and "home not seen yet" in m.current.reason
    clock[0] = at(mon, 18, 5)
    m.record_location("home", "arrive")
    assert m.current.mode == "HOME" and m.last_trigger == "location"
    assert m.location_status()["last_event"] == {"zone": "home", "event": "arrive", "at": at(mon, 18, 5).astimezone(UTC).isoformat()}


def test_location_rejects_unknown_zones_bad_events_and_very_old_times(tmp_path):
    m, _ = _mgr(tmp_path, at(date(2027, 2, 1), 8))
    with pytest.raises(ValueError, match="unknown zone"):
        m.record_location("40.7,-74.0", "arrive")
    with pytest.raises(ValueError, match="arrive or leave"):
        m.record_location("home", "enter")
    with pytest.raises(ValueError, match="older than"):
        m.record_location("home", "arrive", at(date(2026, 12, 1), 8))
    assert m.db.fetchone("SELECT count(*) AS n FROM location_events")["n"] == 0


def test_second_location_change_within_five_minutes_waits_for_the_gap(tmp_path):
    mon = date(2027, 2, 1)
    m, clock = _mgr(tmp_path, at(mon, 18, 30))
    assert m.evaluate("startup").mode == "HOME"  # the workday is over
    assert m.record_location("office", "arrive")["mode"] == "OFFICE"  # the first location-driven change
    clock[0] = at(mon, 18, 32)
    r = m.record_location("home", "arrive")  # a flap two minutes later
    assert r["accepted"] and r["deferred_until"] == at(mon, 18, 35).astimezone(UTC).isoformat()
    assert m.current.mode == "OFFICE"  # not applied yet
    assert m.db.fetchone("SELECT count(*) AS n FROM location_events")["n"] == 2  # but stored
    clock[0] = at(mon, 18, 36)
    assert m.evaluate("timer").mode == "HOME"  # the loop applies it once the gap has passed


def test_manual_override_applies_immediately_even_inside_the_gap(tmp_path):
    mon = date(2027, 2, 1)
    m, clock = _mgr(tmp_path, at(mon, 8, 30))
    m.evaluate("startup")
    m.record_location("office", "arrive")
    clock[0] = at(mon, 8, 31)
    assert m.set_override("SICK", "end_of_day").mode == "SICK"


def test_location_events_older_than_the_retention_window_are_deleted(tmp_path):
    mon = date(2027, 2, 1)
    m, clock = _mgr(tmp_path, at(mon, 8))
    m.record_location("office", "arrive")
    clock[0] = at(mon + timedelta(days=31), 8)
    m.evaluate("timer")
    assert m.db.fetchone("SELECT count(*) AS n FROM location_events")["n"] == 0
    assert m.location_status()["last_event"] is None and m.location_status()["retention_days"] == 30


def test_location_route_needs_its_own_token_and_only_zone_names(client):
    state = app.state.fc
    assert client.post("/api/location", json={"zone": "office", "event": "arrive"}).status_code == 401  # no token yet
    token = client.post("/api/mode/location-token").json()["token"]
    fresh = TestClient(app)  # no session cookie at all: the phone never logs in
    assert fresh.post("/api/location", json={"zone": "office", "event": "arrive"}).status_code == 401
    assert fresh.post("/api/location", json={"zone": "office", "event": "arrive"}, headers={"Authorization": "Bearer nope"}).status_code == 401
    r = fresh.post("/api/location", json={"zone": "office", "event": "arrive"}, headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200 and r.json()["accepted"] is True
    r = fresh.post("/api/location", json={"zone": "office", "event": "arrive", "token": token})
    assert r.status_code == 200 and r.json() == {**r.json(), "accepted": False, "reason": "duplicate"}
    assert fresh.post("/api/location", json={"zone": "home", "event": "arrive", "lat": 40.7, "lon": -74.0, "token": token}).status_code == 422
    assert fresh.post("/api/location", json={"zone": "gym", "event": "arrive", "token": token}).status_code == 400
    assert fresh.post("/api/location", json={"zone": "home", "event": "arrive", "at": "2027-02-01T08:00:00", "token": token}).status_code == 400
    body = client.get("/api/mode").json()["data"]["location"]
    assert body["token_set"] and body["last_event"]["zone"] == "office" and body["zones"] == ["home", "office", "union"]
    assert client.delete("/api/mode/location-token").status_code == 200
    assert fresh.post("/api/location", json={"zone": "home", "event": "arrive", "token": token}).status_code == 401
    state.db.execute("DELETE FROM location_events")


def test_kiosk_cannot_make_a_location_token(tmp_path):
    state = build_state(get_settings(), db_path=str(tmp_path / "k2.db"))
    app.state.fc = state
    c = TestClient(app)
    c.get(f"/kiosk?token={get_settings().kiosk_token}", follow_redirects=False)
    assert c.post("/api/mode/location-token").status_code == 403


# ---- phase 4: reactions


def test_reaction_defaults_follow_the_spec_and_list_what_is_not_built():
    from app.services.modes.reactions import DEFAULTS, KNOWN_TILES, resolve

    office = resolve("OFFICE", DEFAULTS)
    assert office["tiles"][:3] == ["subway", "calendar", "training"] and office["hidden"] == [] and office["missing"] == []
    assert office["workout_hint"] == "evening" and office["notification_level"] == "all" and office["brief_first"][0] == "commute"
    wfh = resolve("WFH", DEFAULTS)
    assert "subway" in wfh["hidden"] and "subway" not in wfh["tiles"] and wfh["missing"] == ["lunch"] and wfh["workout_hint"] == "midday"
    assert "commute" in wfh["brief_drop"] and "subway" in wfh["brief_drop"]
    travel = resolve("WORK_TRAVEL", DEFAULTS)
    # the trip tile holds the packing list, the bag list, the return leg and the weather there (planned trips)
    assert travel["missing"] == ["expenses"] and travel["tiles"][:4] == ["trip", "cards", "calendar", "weather"] and travel["workout_hint"] == "hotel"
    away = resolve("WEEKEND_AWAY", DEFAULTS)
    assert away["missing"] == [] and away["tiles"][:3] == ["trip", "weather", "calendar"] and away["notification_level"] == "important"
    vacation = resolve("VACATION", DEFAULTS)
    assert vacation["notification_level"] == "urgent" and vacation["tiles"][:3] == ["trip", "finance", "weather"] and "training" in vacation["hidden"]
    sick = resolve("SICK", DEFAULTS)
    assert sick["tiles"] == ["attention", "brief", "calendar"] and sick["workout_hint"] == "paused" and sick["notification_level"] == "urgent"
    home = resolve("HOME", DEFAULTS)
    assert home["tiles"] == list(KNOWN_TILES) and home["hidden"] == [] and home["missing"] == []
    for row in (office, wfh, travel, away, vacation, sick, home):
        assert set(row["tiles"]).isdisjoint(row["hidden"]) and all(t in KNOWN_TILES for t in row["tiles"])


def test_reactions_table_merges_overrides_and_rejects_bad_rows():
    from app.services.modes.reactions import load_reactions, resolve, validate_table

    table = load_reactions('{"WFH": {"hidden": ["commute", "plex"], "workout_hint": "evening"}, "NAP": {"tiles": []}, "SICK": {"workout_hint": "lunch"}}')
    wfh = resolve("WFH", table)
    assert wfh["hidden"] == ["plex", "subway"] and wfh["workout_hint"] == "evening" and wfh["tiles"][0] == "calendar"  # the rest of the row is the default
    assert resolve("SICK", table)["workout_hint"] == "paused"  # the bad row fell back
    assert load_reactions("not json")["HOME"].tiles == []
    with pytest.raises(ValueError, match="unknown mode"):
        validate_table({"NAP": {}})
    with pytest.raises(ValueError, match="SICK"):
        validate_table({"SICK": {"notification_level": "loud"}})
    with pytest.raises(ValueError):
        validate_table({"SICK": {"colour": "red"}})
    assert validate_table({"OFFICE": {"tiles": ["weather"]}})["OFFICE"].workout_hint == "evening"


def test_urgent_means_bills_security_backups_and_anything_critical():
    from app.services.modes.reactions import filter_attention, is_urgent

    items = [
        {"severity": "info", "title": "Umbrella today", "source": "weather"},
        {"severity": "warning", "title": "Vaultwarden backup is old", "source": "vault"},
        {"severity": "warning", "title": "Rent due in 2 days", "source": "finance"},
        {"severity": "warning", "title": "NETFLIX.COM went up to $17.99", "source": "recurring"},
        {"severity": "critical", "title": "pihole is exited", "source": "containers"},
        {"severity": "info", "title": "Now: Standup", "source": "calendar"},
    ]
    assert [is_urgent(i) for i in items] == [False, True, True, False, True, False]
    assert [i["title"] for i in filter_attention(items, "urgent")] == ["Vaultwarden backup is old", "Rent due in 2 days", "pihole is exited"]
    assert [i["title"] for i in filter_attention(items, "important")] == [i["title"] for i in items if i["severity"] != "info"]
    assert filter_attention(items, "all") == items


def test_brief_drops_and_leads_sections_by_mode_and_carries_the_workout_hint():
    from app.services.brief import build_brief
    from app.services.modes.reactions import DEFAULTS, resolve
    from tests.test_brief import MORNING, cache_with, calendar, find, lockin, oura

    cache = cache_with(oura=oura(readiness=82, slept=445), calendar=calendar(), lockin=lockin())
    office = build_brief(cache, None, None, [], MORNING.astimezone(UTC), "NYC", 60, reactions=resolve("OFFICE", DEFAULTS))
    assert find(office, "training")["detail"].endswith("Evening session after the office.")
    wfh = build_brief(cache, None, None, [], MORNING.astimezone(UTC), "NYC", 60, reactions=resolve("WFH", DEFAULTS))
    assert find(wfh, "training")["detail"].endswith("Midday slot, you are home.") and find(wfh, "clothing") is None
    sick = build_brief(cache, None, None, [], MORNING.astimezone(UTC), "NYC", 60, reactions=resolve("SICK", DEFAULTS))
    assert find(sick, "training") == {**find(sick, "training"), "title": "Workout paused", "kind": "note"}
    # a critical attention item is never dropped, whatever the mode
    down = [{"severity": "critical", "title": "pihole is exited", "detail": None, "source": "containers", "icon": "box"}]
    vacation = build_brief(cache, None, None, down, MORNING.astimezone(UTC), "NYC", 60, reactions=resolve("VACATION", DEFAULTS))
    assert vacation["actions"][0]["title"] == "pihole is exited"
    # the table names the rules' own keys, so vacation really drops the credit lines (it used to say "credits")
    expiring = {"expiring_soon": [{"card_label": "Amex Gold", "name": "Uber Cash", "remaining": "10", "days_left": 2}], "missing_credits": []}
    assert find(build_brief(cache, None, expiring, [], MORNING.astimezone(UTC), "NYC", 60, reactions=resolve("HOME", DEFAULTS)), "credit")
    assert find(build_brief(cache, None, expiring, [], MORNING.astimezone(UTC), "NYC", 60, reactions=resolve("VACATION", DEFAULTS)), "credit") is None


def test_reactions_route_and_the_strip_follow_the_current_mode(client):
    r = client.get("/api/mode/reactions").json()
    assert r["modes"]["SICK"]["workout_hint"] == "paused" and "subway" in r["known_tiles"] and r["current"]["mode"] in ("HOME", "OFFICE", "WFH")
    assert client.put("/api/mode/reactions", json={"NAP": {}}).status_code == 400
    r = client.put("/api/mode/reactions", json={"OFFICE": {"hidden": ["plex"]}}).json()
    assert r["modes"]["OFFICE"]["hidden"] == ["plex"] and r["modes"]["OFFICE"]["workout_hint"] == "evening"
    full = client.get("/api/attention").json()["data"]["items"]
    assert client.post("/api/mode/override", json={"mode": "SICK"}).status_code == 200
    body = client.get("/api/mode").json()["data"]
    assert body["reactions"]["mode"] == "SICK" and body["reactions"]["tiles"] == ["attention", "brief", "calendar"]
    sick_items = client.get("/api/attention").json()["data"]["items"]
    assert len(sick_items) <= len(full) and all(
        i["severity"] == "critical" or i["source"] == "vault" or any(w in i["title"].lower() for w in ("bill", "due", "backup")) for i in sick_items
    )
    assert client.get("/api/brief").json()["data"]["actions"] is not None
    client.delete("/api/mode/override")
    client.put("/api/mode/reactions", json={"OFFICE": {"hidden": []}})


async def test_morning_push_is_skipped_on_urgent_only_modes_with_nothing_urgent(tmp_path, monkeypatch):
    from app import state as state_mod

    state = build_state(get_settings(), db_path=str(tmp_path / "p.db"))
    sent: list[str] = []

    async def fake_send(settings, title, body, tags=None, priority=3):
        sent.append(title)

    monkeypatch.setattr(state_mod, "send_ntfy", fake_send)
    monkeypatch.setattr(state, "attention", lambda _location=None: [{"severity": "info", "title": "Umbrella today", "source": "weather"}])
    state.modes.set_override("VACATION", "until_cleared")
    record = await state.send_brief("schedule")
    assert record["ok"] and record["skipped"].startswith("VACATION: urgent alerts only") and sent == []
    record = await state.send_brief("manual")  # pressing the button always sends
    assert record["ok"] and len(sent) == 1 and "skipped" not in record
    monkeypatch.setattr(state, "attention", lambda _location=None: [{"severity": "warning", "title": "Rent due tomorrow", "source": "finance"}])
    record = await state.send_brief("schedule")
    assert record["ok"] and "skipped" not in record and len(sent) == 2


# ---- phase 5: history and the simulator


def test_explain_lists_every_step_and_who_won():
    from app.services.modes.engine import explain

    settings = ModeSettings()
    now = datetime(2027, 2, 3, 14, 0, tzinfo=UTC)  # Wed 9 AM New York, a workday
    decision, trace = explain(Inputs(), now, settings)
    assert decision.mode == "OFFICE" and [t["step"] for t in trace] == ["override", "calendar", "location", "schedule", "default"]
    assert [t["won"] for t in trace] == [False, False, False, True, False] and trace[4]["mode"] == "HOME"
    o = Override("SICK", now, None)
    decision, trace = explain(Inputs(override=o), now, settings)
    assert decision.mode == "SICK" and trace[0]["won"] and not trace[3]["won"] and trace[3]["mode"] == "OFFICE"
    with pytest.raises(ValueError):
        explain(Inputs(), datetime(2027, 2, 3, 14), settings)


def test_simulate_saves_nothing_and_fills_in_live_inputs(client):
    for trip in app.state.fc.plans.all():
        app.state.fc.plans.delete(trip["id"])  # the demo trip starts in five days, which is one day the days used below
    before = client.get("/api/mode/history").json()
    assert before["days"] == 30 and isinstance(before["items"], list)
    r = client.post("/api/mode/simulate", json={"at": "2027-02-03T14:00:00Z", "no_override": True, "calendar": [], "locations": []})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["mode"] == "OFFICE" and body["at"] == "2027-02-03T14:00:00+00:00" and body["trace"][3]["won"] and body["inputs"]["override"] is None
    r = client.post(
        "/api/mode/simulate",
        json={
            "at": "2027-02-03T14:00:00Z",
            "override": {"mode": "WFH", "until": "4h"},
            "calendar": [{"mode": "VACATION", "title": "Beach", "start": "2027-02-03T05:00:00Z", "end": "2027-02-04T05:00:00Z", "all_day": True}],
            "locations": [{"zone": "office", "event": "arrive", "at": "2027-02-03T13:30:00Z"}],
        },
    ).json()
    assert r["mode"] == "WFH" and r["source"] == "manual" and r["expires_at"] == "2027-02-03T18:00:00+00:00"
    assert [t["mode"] for t in r["trace"]] == ["WFH", "VACATION", "OFFICE", "OFFICE", "HOME"] and r["inputs"]["calendar"][0]["title"] == "Beach"
    # leaving fields out uses the live inputs: set a real override and simulate without mentioning it
    client.post("/api/mode/override", json={"mode": "VACATION", "until": "until_cleared"})
    r = client.post("/api/mode/simulate", json={"at": "2027-02-03T14:00:00Z"}).json()
    assert r["mode"] == "VACATION" and r["inputs"]["override"]["mode"] == "VACATION"
    assert client.post("/api/mode/simulate", json={"at": "2027-02-03T14:00:00Z", "no_override": True}).json()["mode"] == "OFFICE"
    client.delete("/api/mode/override")
    # bad input is a 400 or 422, never a saved row
    assert client.post("/api/mode/simulate", json={"at": "2027-02-03T14:00:00"}).status_code == 400
    assert client.post("/api/mode/simulate", json={"locations": [{"zone": "gym", "event": "arrive", "at": "2027-02-03T13:30:00Z"}]}).status_code == 400
    assert client.post("/api/mode/simulate", json={"override": {"mode": "WFH", "until": "date"}}).status_code == 400
    assert client.post("/api/mode/simulate", json={"nope": 1}).status_code == 422
    after = client.get("/api/mode/history").json()
    # only the real override and its clearing added rows; simulations added none
    assert len(after["items"]) - len(before["items"]) <= 2 and all(i["trigger"] != "simulate" for i in after["items"])
    assert client.get("/api/mode/history?days=0").status_code == 422


def test_history_rows_carry_reason_source_and_trigger(tmp_path):
    db = Database(str(tmp_path / "h.db"))
    clock = [datetime(2027, 2, 3, 14, 0, tzinfo=UTC)]
    m = ModeManager(db, clock=lambda: clock[0])
    m.evaluate("startup")
    clock[0] += timedelta(hours=1)
    m.set_override("SICK", "end_of_day")
    clock[0] += timedelta(hours=1)
    m.clear_override()
    rows = m.history()
    assert [r["mode"] for r in rows] == ["OFFICE", "SICK", "OFFICE"]
    assert rows[1]["source"] == "manual" and rows[1]["trigger"] == "override" and rows[1]["reason"].startswith("set by hand")
    assert rows[0]["trigger"] == "override" and rows[2]["trigger"] == "startup"
    clock[0] += timedelta(days=31)
    assert m.history(days=30) == [] and len(m.history(days=60)) == 3
