"""The character sheet and the Sunday reset: what earns points, what is kept, how a week and a boss are judged."""

from __future__ import annotations

from collections import Counter
from datetime import date, timedelta
from decimal import Decimal
from types import SimpleNamespace

import pytest

from app.config_loader import PlanLine
from app.db import Database
from app.services import adventure, loot, saga, weekly, xp, years
from app.services import progress as progress_mod
from app.services.avatar import OUTFITS, body, build, measure, outfit, ride
from app.services.character import BOSS_HP, beaten, bestiary, build_character, fight, level_of
from app.services.climb import FORMS, LEVEL_GOAL, STAT_GOAL, build_climb
from app.services.fitness.calc import SetRow
from app.util import iso, utcnow

from .conftest import api_client

SUNDAY = date(2027, 2, 14)
MONDAY = date(2027, 2, 8)
RENT = PlanLine(name="Rent", group="fixed", monthly=Decimal(4000), match="(?i)^rent")
MARCUS = {"id": "2", "name": "Marcus"}


def row(day: date | str, amount: str, description="Lunch", kind="withdrawal", category="Dining", dest="9", dest_name="Shop") -> dict:
    return {
        "date": str(day),
        "amount": amount,
        "description": description,
        "type": kind,
        "category_name": category,
        "source_id": "1",
        "destination_id": dest,
        "destination_name": dest_name,
    }


def ev(kind: str, day: date, n: int = 0, stat: str = "strength") -> xp.Event:
    return xp.Event(f"{kind}:{day}:{n}", kind, stat, day.isoformat(), xp.XP[kind], kind)


def many(kind: str, n: int, start: date = MONDAY) -> list[xp.Event]:
    return [ev(kind, start + timedelta(days=i)) for i in range(n)]


# ---- what earns points
def test_a_spend_free_day_ignores_bills_waits_to_settle_and_distrusts_a_dead_feed():
    today = date(2027, 1, 20)
    rows = [row("2027-01-01", "5"), row("2027-01-02", "4000", "Rent"), row("2027-01-04", "9"), row("2027-01-19", "3")]
    rows.append(row("2027-01-04", "300", kind="transfer", dest="2", dest_name="Marcus"))
    got = {e.key for e in xp.money_events(rows, [RENT], MARCUS, set(), today)}
    # the 2nd had only rent, the 3rd nothing; the two weeks without a row are a feed that stopped
    assert got == {"no_spend:2027-01-02", "no_spend:2027-01-03", "saved:2027-01-04"}


def test_a_first_session_is_not_a_record_and_unfinished_ones_do_not_count():
    export = {"sessions": [{"id": "a", "date": "2027-01-01", "completedAt": 1}, {"id": "b", "date": "2027-01-02", "completedAt": None}]}
    points = [{"date": "2027-01-01", "pr": True}, {"date": "2027-01-05", "pr": True}, {"date": "2027-01-07", "pr": False}]
    fitness = {"strength": {"exercises": [{"name": "Bench", "points": points}, {"name": "Row", "points": points}]}}
    assert [(e.key, e.label) for e in xp.lockin_events(export, fitness)] == [
        ("session:a", "Workout done"),
        ("pr:2027-01-05", "New best: Bench and 1 more"),
    ]


def test_the_ledger_takes_back_only_what_the_source_still_covers(tmp_path):
    ledger = xp.Ledger(Database(tmp_path / "x.db"))
    old, mid, new = ev("night", date(2027, 1, 1)), ev("night", date(2027, 2, 1)), ev("night", date(2027, 2, 2))
    ledger.settle("oura", [old, mid], xp.always)
    ledger.settle("other", [ev("task", date(2027, 2, 1))], xp.always)
    ledger.settle("oura", [new], lambda e: e.day >= "2027-02-01")
    assert [e.key for e in ledger.rows("oura")] == [old.key, new.key]
    assert len(ledger.rows()) == 3


def test_a_reading_that_goes_missing_does_not_wipe_the_kept_one(tmp_path):
    health = xp.HealthDays(Database(tmp_path / "h.db"))
    day = {"day": "2027-02-01", "sleep_min": 430, "sleep_score": 80, "readiness": 70, "steps": 9000}
    health.record([day])
    health.record([day | {"sleep_min": None, "steps": 9500}])
    assert health.all() == [day | {"steps": 9500}]


# ---- the sheet
def test_levels():
    assert level_of(0, 100) == {"level": 1, "xp": 0, "into": 0, "needs": 100}
    assert level_of(99, 100)["level"] == 1
    assert level_of(100, 100) == {"level": 2, "xp": 100, "into": 0, "needs": 200}
    assert level_of(300, 100)["level"] == 3


def test_the_class_follows_the_last_thirty_days():
    old = [ev("session", date(2026, 6, 1), i) for i in range(50)]
    sheet = build_character([*old, ev("night", SUNDAY, stat="recovery")], SUNDAY, {}, {})
    assert sheet["class"]["name"] == "Monk"
    assert sheet["stats"][0]["xp"] == 2500 and sheet["week_xp"] == 30
    assert next(b for b in sheet["badges"] if b["key"] == "session")["tier"] == "Silver"
    assert build_character([], SUNDAY, {}, {})["class"] == {"name": "Wanderer", "motto": "No story yet", "stat": None}


@pytest.mark.parametrize(
    ("workouts", "spent", "today", "status"),
    [
        (10, "100", date(2027, 2, 20), "fighting"),
        (25, "100", date(2027, 2, 20), "boss_down"),
        (25, "1200", date(2027, 2, 20), "knocked_out"),
        (25, "100", date(2027, 3, 4), "won"),
        (25, "1200", date(2027, 3, 4), "lost"),
        (24, "100", date(2027, 3, 4), "lost"),
    ],
)
def test_the_boss_needs_the_work_and_the_budget(workouts, spent, today, status):
    events = many("session", workouts, date(2027, 2, 1)) + many("session", 5, date(2027, 1, 1)) + many("pr", 10, date(2027, 2, 1))
    f = fight(events, date(2027, 2, 10), {"planned": "1000", "spent": spent, "unplanned": "0"}, today)
    assert (f["hp"], f["status"]) == (max(0, BOSS_HP - 50 - 10 * workouts), status)


def test_a_month_without_a_plan_has_no_shield():
    assert fight(many("session", 28, date(2027, 2, 1)) + many("pr", 4, date(2027, 2, 1)), date(2027, 2, 1), None, date(2027, 3, 4))["status"] == "won"


# ---- the figure
def test_muscle_grows_from_work_and_strength_and_only_where_it_was_trained():
    muscles = {"bench": {"name": "Bench", "primary": ["chest"], "secondary": ["triceps"]}}
    rows = [SetRow(date(2027, 1, 1) + timedelta(days=i), str(i), "bench", 0, 100 + 5 * i, 5) for i in range(5)]
    by = {r["key"]: r for r in body(rows, muscles)}
    assert by["chest"]["sets"] == 5 and by["chest"]["gain_pct"] == 20 and by["chest"]["score"] == 11
    assert 0 <= by["arms"]["score"] < 2 and by["legs"] == {"key": "legs", "score": 0, "sets": 0, "gain_pct": None}
    more = {r["key"]: r for r in body(rows * 100, muscles)}
    assert by["chest"]["score"] < more["chest"]["score"] <= 100
    assert all(r["score"] == 0 for r in body([], muscles))


def test_clothes_follow_net_worth():
    assert outfit(None) is None
    assert outfit("-14500.00") == {"tier": 0, "name": "Old gym clothes", "part": 0.0, "next": "Tee and jeans", "to_next": "19500.00"}
    assert outfit("15000.00")["name"] == "Oxford shirt and chinos"
    assert outfit("750000")["part"] == 0.5 and outfit("750000")["next"] == "Velvet smoking jacket"
    assert outfit("9999999.99")["tier"] == len(OUTFITS) - 2 and outfit("10000000")["next"] is None
    assert ride("10000000")["name"] == "A rocket" and ride(None) is None


def test_the_body_is_an_average_of_four_weeks_and_stops_paying_at_the_goal():
    day = lambda back, fat, kg, **k: {"date": (SUNDAY - timedelta(days=back)).isoformat(), "fat_pct": fat, "weight_kg": kg, **k}  # noqa: E731
    series = [day(60, 40, 120), day(9, 30, 90), day(3, 5, 20, outlier=True), day(0, 20, 90)]
    got = measure(series, 1.8, SUNDAY)
    assert got == {"fat_pct": 25.0, "ffmi": 20.8}
    assert build(got)["lean"] == 25 and build(got)["size"] == 40
    assert measure(series[:1], 1.8, SUNDAY) is None and measure(series, None, SUNDAY)["ffmi"] is None
    assert build({"fat_pct": 10, "ffmi": 25}) | build({"fat_pct": 6, "ffmi": 29}) == {"fat_pct": 6, "ffmi": 29, "size": 100, "lean": 100}
    assert build(None)["size"] is None


# ---- the climb
def climb(level=LEVEL_GOAL, stat=STAT_GOAL, score=100, fat=10.0, ffmi=25.0, worth: str | None = "10000000", miles=24901.0, bosses=100, nights=3650):
    look = {"body": [{"score": score}], "build": build({"fat_pct": fat, "ffmi": ffmi}), "outfit": outfit(worth), "ride": ride(worth)}
    events = [ev("boss", date(2027, 1, 1), i) for i in range(bosses)] + [ev("night", date(2026, 1, 1), i) for i in range(nights)]
    return build_climb(events, SUNDAY, level, 100, dict.fromkeys(xp.STATS, stat), look, {"miles": miles}, [], 2100)


def test_the_final_form_takes_every_trial():
    top = climb()
    assert (top["pct"], top["form"]) == (100, len(FORMS))
    for short in (
        {"worth": "9999999"},
        {"level": 149},
        {"fat": 10.3},
        {"ffmi": 24.9},
        {"bosses": 99},
        {"nights": 3649},
        {"miles": 24900.0},
        {"score": 99},
        {"stat": 39},
    ):
        assert climb(**short)["form"] == len(FORMS) - 1, short


def test_a_trial_without_its_source_says_so_and_counts_nothing():
    got = {t["key"]: t for t in climb(fat=None, ffmi=None, worth=None)["trials"]}
    assert all(got[k]["missing"] and got[k]["pct"] == 0 and not got[k]["done"] for k in ("size", "lean", "fortune"))
    assert climb(level=1, stat=1, score=0, fat=35, ffmi=17, worth="-9000", miles=0, bosses=0, nights=0)["form"] == 1


def test_a_boss_comes_back_tougher_for_every_time_it_was_beaten():
    past = {"2027-02": {"status": "won"}, "2028-02": {"status": "won"}, "2028-03": {"status": "won"}, "2029-02": {"status": "lost"}}
    assert beaten(past, date(2030, 2, 1)) == 2 and beaten(past, date(2027, 2, 1)) == 0
    f = fight([], date(2030, 2, 1), None, date(2030, 2, 5), 2)
    assert (f["hp"], f["hp_max"], f["rank"]) == (BOSS_HP + 30, BOSS_HP + 30, 3)
    assert fight([], date(2030, 2, 1), None, date(2030, 2, 5), 50)["rank"] == 6


def test_the_time_machine_keeps_a_stop_for_every_year():
    stops = loot.month_ends(date(2027, 3, 5), date(2030, 6, 10))
    assert stops[:2] == [date(2027, 12, 31), date(2028, 12, 31)] and stops[-1] == date(2030, 6, 10)
    assert stops == sorted(set(stops)) and len(stops) == 14


# ---- quests, streaks and gear
def test_quests_turn_to_rest_after_three_training_days_or_a_bad_night():
    today = date(2027, 2, 11)
    trained = adventure.by_day(many("session", 3))  # the 8th, 9th and 10th
    assert adventure.pick_quests(today, trained, 90)[0] == "rest"
    assert adventure.pick_quests(today, {}, 50)[0] == "rest"
    assert adventure.pick_quests(today, {}, None)[0] in ("workout", "record")


def test_a_rest_quest_pays_only_once_the_day_is_over_and_all_three_pay_more():
    day, ids = MONDAY, ["rest", "steps", "task"]
    days = adventure.by_day([ev("steps", day), ev("task", day)])
    during = adventure.quest_events({day.isoformat(): ids}, days, day)
    after = adventure.quest_events({day.isoformat(): ids}, days, day + timedelta(days=1))
    assert [e.kind for e in during] == ["quest"] * 2 and [e.kind for e in after] == ["quest"] * 3 + ["quest_all"]
    broke = adventure.by_day([ev("session", day)])
    assert adventure.quest_rows(day, ["rest"], broke, day + timedelta(days=1))[0]["done"] is False


def test_a_bounty_is_paid_on_the_day_it_was_earned():
    week = next(w for i in range(4) if "tasks" in adventure.BOUNTY_ROTA[((w := MONDAY + timedelta(weeks=i)).toordinal() // 7) % 4])
    days = adventure.by_day(many("task", 6, week))
    (got,) = [e for e in adventure.bounty_events([week], days, week + timedelta(days=6)) if e.key.endswith("tasks")]
    assert got.day == (week + timedelta(days=4)).isoformat() and got.xp == 60


def test_a_streak_survives_until_the_day_is_over():
    marks = {MONDAY + timedelta(days=i) for i in (0, 1, 2, 4, 5)}
    assert adventure.runs(marks, 1, MONDAY + timedelta(days=6)) == (2, 3)
    assert adventure.runs(marks, 1, MONDAY + timedelta(days=7)) == (0, 3)
    assert adventure.runs(set(), 1, MONDAY) == (0, 0)


def test_curses_lift_and_a_trip_is_no_rust():
    old = many("session", 1, MONDAY - timedelta(days=9))
    names = lambda **k: [e["key"] for e in adventure.effects(old, [], MONDAY, 0, None, False, **k)]  # noqa: E731
    assert names() == ["rust"] and names(trip=True) == []


def test_the_month_boss_takes_double_from_its_weakness():
    f = fight(many("steps", 3, date(2027, 2, 1)), date(2027, 2, 1), None, date(2027, 2, 5))
    assert f["hp"] == BOSS_HP - 12 and f["trail"] == [BOSS_HP - 4, BOSS_HP - 8, BOSS_HP - 12, BOSS_HP - 12, BOSS_HP - 12]


def test_gear_is_worn_only_when_owned_and_an_empty_slot_stays_empty():
    def worn(**chosen):
        return loot.wardrobe(Counter(session=30, night=12), 12, {"strength": 3}, {}, chosen)["worn"]

    assert worn()["back"] == "cape" and worn()["head"] is None
    assert worn(back=None)["back"] is None and worn(head="nightcap")["head"] == "nightcap"
    assert worn(back="wings")["back"] == "cape"
    assert len({i[0] for i in loot.ITEMS}) == len(loot.ITEMS)


def test_a_weapon_names_the_weight_for_its_next_rarity():
    muscles = {"bench": {"name": "Bench", "primary": ["chest"], "secondary": []}}
    rows = [SetRow(MONDAY + timedelta(days=i), str(i), "bench", 0, w, 1) for i, w in enumerate((100, 116))]
    (w,) = loot.arsenal(rows, muscles)
    assert (w["weapon"], w["rarity"], w["best_lb"], w["next"], w["next_lb"]) == ("Warhammer", "Enchanted", 116, "Epic", 130)


def test_the_forecast_follows_the_pace_and_stays_quiet_without_one():
    today = MONDAY + timedelta(days=27)
    events = many("session", 28)  # one a day, 50 XP each: level 5 is 1,000 and level 6 is 1,500
    items = loot.wardrobe(Counter(session=28), 5, {"strength": 8}, {}, {})["items"]
    got = {g["name"]: g["day"] for g in loot.forecast(events, today, 5, items, 100, 50)}
    assert got["Level 6"] == (today + timedelta(days=2)).isoformat()
    assert "Nightcap" not in got and list(got.values()) == sorted(got.values())
    assert loot.forecast([], today, 1, items, 100, 50) == []


def test_the_bestiary_keeps_the_latest_meeting():
    now = fight([], date(2027, 2, 1), None, date(2027, 2, 5))
    book = bestiary(date(2027, 2, 5), now, {"2026-12": {"status": "won"}, "2027-01": {"status": "lost"}})
    assert [b["status"] for b in book[:3]] == ["lost", "fighting", None] and book[11]["wins"] == 1


# ---- the saga
def test_a_chapter_counts_only_what_came_after_it_began():
    first = dict(saga.CHAPTERS[0][4])
    early = [ev(k, MONDAY - timedelta(days=1), i) for k, n in first.items() for i in range(n)]
    assert saga.finish_days(early, MONDAY.isoformat(), []) == []
    now = [ev(k, MONDAY + timedelta(days=i)) for k, n in first.items() for i in range(n)]
    done = saga.finish_days(early + now, MONDAY.isoformat(), [])
    assert done == [(MONDAY + timedelta(days=max(first.values()) - 1)).isoformat()]
    # what finished the first chapter does not also count for the second
    story = saga.campaign(early + now, MONDAY.isoformat(), done)
    assert story["now"]["number"] == 2 and all(g["have"] == 0 for g in story["now"]["goals"])
    # and a finished chapter is kept when its deeds are gone
    assert saga.finish_days([], MONDAY.isoformat(), done) == done


def test_every_chapter_can_be_counted_and_the_last_one_ends_the_story():
    assert len(saga.CHAPTERS) == len(saga.BOOKS) * saga.A_BOOK and len({c[3] for c in saga.CHAPTERS}) == len(saga.CHAPTERS)
    assert {k for c in saga.CHAPTERS for k, _ in c[4]} <= set(saga.GOAL_WORDS) & set(xp.XP)
    over = saga.campaign([], MONDAY.isoformat(), [MONDAY.isoformat()] * len(saga.CHAPTERS))
    assert over["now"] is None and over["book"] == len(saga.BOOKS)


def test_seasons_are_quarters_and_keep_their_cup():
    got = saga.seasons([*many("session", 60, date(2026, 10, 1)), *many("session", 40, date(2027, 1, 1))], date(2027, 2, 14))
    assert [(s["name"], s["cup_name"]) for s in got["past"]] == [("Fall 2026", "Bronze")]
    now = got["now"]
    assert (now["name"], now["end"], now["xp"], now["cup"], now["next"], now["pace"]) == ("Winter 2027", "2027-03-31", 2000, 0, "Bronze", "Bronze")
    assert saga.seasons([], date(2027, 1, 2))["now"]["pace"] is None


def test_a_letter_stays_sealed_until_its_day(client, monkeypatch):
    url = "/api/character/letters"
    box = client.get(url).json()["data"]
    today = progress_mod.today_local()
    for bad in (
        ("date", today.isoformat()),
        ("date", "soon"),
        ("level", str(box["level"])),
        ("level", "151"),
        ("form", "-3"),
        ("form", "\u00b2"),
        ("mood", "1"),
    ):
        assert client.post(url, json={"text": "Hello", "kind": bad[0], "target": bad[1]}).status_code == 400, bad
    assert client.post(url, json={"text": "  ", "kind": "form", "target": "10"}).status_code == 400
    assert client.post(url, json={"text": "Did we do it?", "kind": "date", "target": (today + timedelta(days=30)).isoformat()}).status_code == 200
    reply = client.get(url)
    (letter,) = reply.json()["data"]["letters"]
    assert letter["state"] == "sealed" and "Did we do it?" not in reply.text
    assert client.post(f"{url}/{letter['id']}/open").status_code == 400
    monkeypatch.setattr(progress_mod, "today_local", lambda: today + timedelta(days=30))
    reply = client.get(url)
    assert reply.json()["data"]["letters"][0]["state"] == "ready" and "Did we do it?" not in reply.text
    assert client.post(f"{url}/{letter['id']}/open").status_code == 200
    (letter,) = client.get(url).json()["data"]["letters"]
    assert letter["text"] == "Did we do it?" and letter["then"]["level"] == box["level"] and letter["then"]["look"]["body"]
    assert client.delete(f"{url}/{letter['id']}").status_code == 200 and client.delete(f"{url}/{letter['id']}").status_code == 404


# ---- the year
def test_an_oath_is_kept_on_the_day_it_is_reached_and_judged_by_pace():
    events = many("session", 130, date(2027, 1, 1))
    (paid,) = years.oath_events(events, [(2027, "session", "steady"), (2027, "session", "brave"), (2028, "session", "steady")])
    assert (paid.day, paid.xp) == ("2027-04-30", 400)
    today = date(2027, 5, 20)
    sworn = [(2026, "pr", "steady"), (2027, "session", "steady"), (2027, "night", "steady"), (2027, "task", "steady"), (2028, "pr", "brave")]
    board = years.oath_board([*events, paid, *many("task", 60, date(2027, 1, 1))], sworn, today)
    assert {r["kind"]: r["status"] for r in board["now"] if r["year"] == 2027} == {"session": "kept", "night": "behind", "task": "on_pace"}
    assert [r["status"] for r in board["now"] if r["year"] == 2028] == ["ahead"] and board["past"][0]["status"] == "broken"
    assert next(r for r in board["now"] if r["kind"] == "night")["a_week"] == pytest.approx(180 / (225 / 7), abs=0.1)
    late = years.oath_board(events[:100], [(2027, "session", "steady")], date(2027, 12, 20))
    assert (late["now"][0]["status"], late["now"][0]["a_week"]) == ("out_of_reach", None)
    assert [years.open_year(date(2027, m, 15)) for m in (1, 2, 11, 12)] == [2027, None, None, 2028]
    assert set(years.OATHS) <= set(saga.GOAL_WORDS) & set(xp.XP)


def test_the_yearbook_compares_only_what_was_watched_and_only_to_the_same_day():
    old = many("session", 40, date(2026, 1, 1)) + many("session", 30, date(2026, 8, 1)) + many("night", 10, date(2026, 12, 1))
    new = many("session", 45, date(2027, 1, 1)) + many("night", 20, date(2027, 1, 1))
    this, last = years.yearbook(old + new, date(2027, 3, 1))
    assert (this["year"], this["going"], last["year"], last["going"]) == (2027, True, 2026, False)
    assert {r["kind"]: (r["count"], r["before"]) for r in this["rows"]} == {"session": (45, 40), "night": (20, None)}
    assert last["level_from"] == 1 and this["level_from"] == last["level_to"] and sum(this["months"]) == this["xp"]
    assert this["title"] == "The Year of Iron" and this["streak"] == "20 nights of 7 hours in a row"
    assert years.yearbook([], date(2027, 3, 1)) == []


def test_oaths_are_sworn_only_around_new_year(client, monkeypatch):
    url = "/api/character/oath"
    put = lambda **body: client.put(url, json={"year": 2027, **body}).status_code  # noqa: E731
    monkeypatch.setattr(progress_mod, "today_local", lambda: date(2026, 12, 30))
    assert put(kind="session", size="brave") == 200 and put(kind="session", size="heroic") == 200
    assert put(kind="night", size="steady") == 200 and put(kind="pr", size="steady") == 200
    assert put(kind="task", size="steady") == 400  # a fourth
    for bad in ({"kind": "nap", "size": "steady"}, {"kind": "pr", "size": "tiny"}, {"kind": "pr", "size": "steady", "year": 2026}):
        assert client.put(url, json={"year": 2027, **bad}).status_code == 400
    assert put(kind="pr") == 200 and put(kind="task", size="steady") == 200
    board = client.get("/api/character").json()["data"]["oaths"]
    assert [(r["kind"], r["size"]) for r in board["now"] if r["year"] == 2027] == [("session", "heroic"), ("night", "steady"), ("task", "steady")]
    monkeypatch.setattr(progress_mod, "today_local", lambda: date(2027, 2, 1))
    assert put(kind="session") == 400 and put(kind="session", size="steady") == 400


# ---- the week
def facts(**over) -> weekly.Facts:
    return weekly.Facts(**{"today": SUNDAY, "events": [], "health": [], **over})


def test_the_week_to_review():
    assert weekly.review_week(SUNDAY) == MONDAY
    assert weekly.review_week(SUNDAY + timedelta(days=1)) == MONDAY
    assert weekly.review_week(SUNDAY - timedelta(days=1)) == MONDAY - timedelta(weeks=1)


def test_recap_compares_and_names_wins_and_slips():
    health = [{"day": (MONDAY + timedelta(days=i)).isoformat(), "sleep_min": 360 if i >= 0 else 420, "steps": None} for i in range(-7, 7)]
    rows = [row(MONDAY - timedelta(days=d), "70") for d in range(1, 30)] + [row(MONDAY, "700"), row(MONDAY, "4000", "Rent")]
    got = weekly.recap(facts(events=many("session", 6), health=health, target_sessions=6, rows=rows, lines=[RENT]), MONDAY)
    by = {r["key"]: r for r in got["rows"]}
    assert by["workouts"]["value"] == "6 of 6" and by["workouts"]["tone"] == "good"
    assert by["sleep"]["value"] == "6h 00m" and by["sleep"]["detail"] == "60 min less a night"
    assert by["spend"]["money"] == "700.00" and by["spend"]["detail"] == "42% more than your usual week"
    assert got["wins"] == ["Hit your target of 6 workouts"]
    assert got["slips"] == ["Averaged 6h 00m of sleep", "Spent 42% more than usual, mostly Dining"]


def test_nothing_connected_is_left_out_not_zero():
    got = weekly.build_week(facts(), {})
    assert [r["key"] for r in got["rows"]] == ["tasks"]
    assert got["options"] == [] and got["due"]


def test_options_are_a_small_step_from_the_real_week():
    health = [{"day": (MONDAY + timedelta(days=i)).isoformat(), "sleep_min": 400, "steps": 9000} for i in range(7)]
    got = weekly.options(facts(events=many("session", 2) + many("night", 1), health=health, target_sessions=6), MONDAY)
    assert [(o["kind"], o["target"]) for o in got][:2] == [("sleep", "3"), ("workouts", "3")]


def test_judging_a_decision():
    base = {"week": MONDAY.isoformat(), "text": "", "kept": None}
    f = facts(events=many("session", 3), rows=[row(MONDAY, "120")])
    later = facts(events=f.events, rows=f.rows, today=SUNDAY + timedelta(days=1))
    workouts = base | {"kind": "workouts", "target": "4"}
    assert weekly.judge(f, workouts)["status"] == "going" and weekly.judge(later, workouts)["status"] == "missed"
    assert weekly.judge(f, base | {"kind": "workouts", "target": "3"})["status"] == "kept"
    assert weekly.judge(f, base | {"kind": "spend", "target": "100"})["status"] == "missed"
    assert weekly.judge(f, base | {"kind": "spend", "target": "150"})["status"] == "going"
    assert weekly.judge(later, base | {"kind": "spend", "target": "150"})["status"] == "kept"
    own = base | {"kind": "custom", "target": None, "text": "Call home"}
    assert weekly.judge(later, own)["status"] == "ask" and weekly.judge(later, own | {"kept": 0})["status"] == "missed"


@pytest.mark.parametrize(
    ("kind", "target", "text"),
    [
        ("nap", "1", None),
        ("sleep", "8", None),
        ("workouts", "2.5", None),
        ("spend", "NaN", None),
        ("tasks", None, None),
        ("custom", None, "  "),
        ("custom", None, "x" * 121),
    ],
)
def test_bad_decisions_are_refused(kind, target, text):
    with pytest.raises(ValueError):
        weekly.clean_decision(kind, target, text)


def test_the_push_has_no_amounts():
    data = weekly.build_week(facts(target_sessions=5, rows=[row(MONDAY, "700")]), {})
    assert "700" not in weekly.push_text(data) and "Workouts: 0 of 5" in weekly.push_text(data)


# ---- the routes, and what is written down
@pytest.fixture(scope="module")
def client(tmp_path_factory):
    return api_client(tmp_path_factory, login=True)


def test_sample_data_never_reaches_the_ledger(client):
    from app.main import app

    data = client.get("/api/character").json()["data"]
    assert data["level"]["xp"] > 0 and len(data["stats"]) == 6 and data["past"] == []
    assert max(r["score"] for r in data["look"]["body"]) > 0 and data["look"]["outfit"]["tier"] >= 0
    db = app.state.fc.db
    assert db.fetchall("SELECT * FROM xp_log") == [] and db.fetchall("SELECT * FROM health_days") == []


def test_wearing_needs_the_item(client):
    gear = client.get("/api/character").json()["data"]["gear"]
    mine = next(i for i in gear["items"] if i["owned"] and i["slot"] == "head")
    locked = next(i for i in gear["items"] if not i["owned"])
    assert client.put("/api/character/gear", json={"slot": "head", "item": mine["key"]}).status_code == 200
    assert client.get("/api/character").json()["data"]["gear"]["worn"]["head"] == mine["key"]
    assert client.put("/api/character/gear", json={"slot": "head", "item": None}).status_code == 200
    for bad in ({"slot": locked["slot"], "item": locked["key"]}, {"slot": "tail", "item": None}, {"slot": "face", "item": mine["key"]}):
        assert client.put("/api/character/gear", json=bad).status_code == 400


def test_deciding_replaces_clears_and_refuses_another_week(client):
    week = client.get("/api/weekly").json()["data"]
    url = f"/api/weekly/{week['next_week']}/decision"
    assert client.put(url, json={"kind": "workouts", "target": "4"}).status_code == 200
    assert client.put(url, json={"kind": "custom", "text": " Call  home "}).status_code == 200
    now = client.get("/api/weekly").json()["data"]
    assert now["decision"]["text"] == "Call home" and not now["due"]
    assert client.put(f"/api/weekly/{week['week']}/decision", json={"kind": "sleep", "target": "5"}).status_code == 400
    assert client.put(url, json={"kind": "sleep", "target": "9"}).status_code == 400
    assert client.post("/api/weekly/2020-01-06/answer", json={"kept": True}).status_code == 404
    assert client.delete(url).status_code == 200
    assert client.get("/api/weekly").json()["data"]["decision"] is None


def test_the_kiosk_reads_but_does_not_decide(tmp_path_factory):
    from .conftest import os

    kiosk = api_client(tmp_path_factory, load=())
    assert kiosk.get("/api/weekly").status_code == 401
    kiosk.get(f"/kiosk?token={os.environ['KIOSK_TOKEN']}", follow_redirects=False)
    week = kiosk.get("/api/weekly").json()["data"]["next_week"]
    assert kiosk.get("/api/character").status_code == 200
    assert kiosk.get("/api/character/letters").status_code in (401, 403)
    assert kiosk.put("/api/character/oath", json={"year": 2027, "kind": "pr", "size": "steady"}).status_code in (401, 403)
    assert kiosk.put(f"/api/weekly/{week}/decision", json={"kind": "sleep", "target": "5"}).status_code in (401, 403)


def test_a_real_month_is_judged_once_and_a_kept_decision_pays(tmp_path_factory, monkeypatch):
    """Live rows: points are written, February is beaten, the fight is not judged again when its workouts vanish."""
    from app.main import app

    api_client(tmp_path_factory)
    state = app.state.fc
    monkeypatch.setattr(type(state.settings), "is_mocked", lambda *_: False)
    monkeypatch.setattr(state.settings, "mock_mode", False)
    p = state.progress
    for name in ("lockin", "oura", "firefly"):
        monkeypatch.setattr(state.cache.get(name), "source", "live")
    events = many("session", 26, date(2027, 2, 1)) + many("pr", 10, date(2027, 2, 1))
    monkeypatch.setattr(progress_mod.xp, "lockin_events", lambda *_: list(events))
    monkeypatch.setattr(p, "_budget", lambda *_: (False, None))
    state.db.set_setting(progress_mod.SINCE_KEY, "2027-02")
    state.db.execute("INSERT INTO week_decisions VALUES('2027-02-22', 'workouts', '4', '', NULL, ?)", (iso(utcnow()),))
    monkeypatch.setattr(progress_mod, "today_local", lambda: date(2027, 3, 2))
    assert p.character()["past"] == []  # late charges can still arrive
    monkeypatch.setattr(progress_mod, "today_local", lambda: date(2027, 3, 5))
    sheet = p.character()
    assert [f["status"] for f in sheet["past"]] == ["won"]
    keys = {r["key"] for r in state.db.fetchall("SELECT key FROM xp_log")}
    assert {"boss:2027-02", "vow:2027-02-22"} <= keys
    # the campaign starts the day it is first seen: February's workouts do not finish chapters
    assert state.db.get_json(progress_mod.CAMPAIGN_KEY, dict) == {"since": "2027-03-02", "done": []}
    # the month's net worth is kept for the time machine; the sample scale is not, and a bank outage does not wipe it
    kept = state.db.get_json(progress_mod.MONTHS_KEY, dict)
    assert set(kept) == {"2027-03"} and set(kept["2027-03"]) == {"net_worth"}
    monkeypatch.setattr(state.cache.get("firefly"), "status", "error")
    p.character()
    assert state.db.get_json(progress_mod.MONTHS_KEY, dict) == kept
    monkeypatch.setattr(state.cache.get("firefly"), "status", "ok")
    # the day's quests are drawn once: a workout that syncs late does not swap them, a sick day turns them into rest
    drawn = [q["key"] for q in sheet["quests"]]
    events.extend(many("session", 3, date(2027, 3, 2)))
    assert [q["key"] for q in p.character()["quests"]] == drawn and len(drawn) == 3
    monkeypatch.setattr(state.modes, "current", SimpleNamespace(mode="SICK"))
    assert [q["key"] for q in p.character()["quests"]] == ["rest"]
    events.clear()
    after = p.character()
    assert [f["status"] for f in after["past"]] == ["won"]
    keys = {r["key"] for r in state.db.fetchall("SELECT key FROM xp_log")}
    assert "boss:2027-02" in keys and not any(k.startswith("session:") for k in keys)
