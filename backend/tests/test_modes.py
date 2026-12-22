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
    state = build_state(get_settings(), db_path=str(tmp_path_factory.mktemp("db") / "test.db"))
    app.state.fc = state
    c = TestClient(app)
    c.post("/api/auth/login", json={"password": "anything"})
    return c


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
