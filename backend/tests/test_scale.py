"""Scale readings: pace against the plan, projection, what moved (fat or lean), consistency, the signals, the headline,
and their place on the attention strip. Synthetic series, no clock."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from app.services.fitness.settings import FitnessSettings
from app.services.scale import band, composition, pace, projection, scale_insights, target_from_lockin

TODAY = date(2026, 11, 30)
SETTINGS = FitnessSettings()  # band 1.0 to 1.5 percent of bodyweight per month


def point(day: date, weight: float, *, trend: float | None = None, fat_mass: float | None = None, **extra: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "date": day.isoformat(),
        "at": f"{day.isoformat()}T07:05:00-05:00",
        "period": "morning",
        "weight_lb": weight,
        "trend_lb": weight if trend is None else trend,
        "fat_mass_lb": fat_mass,
        "water_pct": None,
        "heart_rate": None,
        "visceral_fat": None,
        "outlier": False,
    }
    base.update(extra)
    return base


def series(days: int, start_lb: float, per_day: float, *, fat_share: float = 0.7, every: int = 1) -> list[dict[str, Any]]:
    """A straight line trend ending today: `per_day` lb a day, with fat carrying `fat_share` of the change."""
    out = []
    for back in range(days - 1, -1, -every):
        day = TODAY - timedelta(days=back)
        w = start_lb + per_day * (days - 1 - back)
        fat = 36.0 + fat_share * per_day * (days - 1 - back)
        out.append(point(day, w, fat_mass=fat))
    return out


def data_for(pts: list[dict[str, Any]], **extra: Any) -> dict[str, Any]:
    latest = pts[-1] if pts else None
    base = {
        "has_data": bool(pts),
        "latest": latest,
        "days_since_weigh_in": (TODAY - date.fromisoformat(latest["date"])).days if latest else None,
        "weigh_ins": len(pts),
        "series": pts,
        "periods": {"morning": sum(1 for p in pts if p["period"] == "morning"), "afternoon": 0, "evening": sum(1 for p in pts if p["period"] == "evening")},
        "daily_swing_lb": 0.9,
    }
    base.update(extra)
    return base


# ------------------------------------------------------------------ pace and band
def test_pace_is_the_four_week_slope_and_needs_enough_points():
    cut = pace(series(40, 184.0, -0.07), TODAY)
    assert cut and cut["direction"] == "losing" and abs(cut["lb_per_week"] - (-0.49)) < 0.02 and cut["points"] == 28
    assert cut["pct_per_month"] < 0 and cut["window_days"] == 28
    assert pace(series(5, 180.0, -0.1), TODAY) is None  # five points, too few
    assert pace(series(9, 180.0, -0.1), TODAY) is None  # nine days of span is too short
    flat = pace(series(30, 180.0, 0.0), TODAY)
    assert flat and flat["direction"] == "flat" and flat["lb_per_week"] == 0


def test_pace_ignores_outliers():
    pts = series(30, 180.0, -0.1)
    pts[-2] = {**pts[-2], "weight_lb": 190.0, "trend_lb": 189.0, "outlier": True}
    clean = pace(series(30, 180.0, -0.1), TODAY)
    assert pace(pts, TODAY) == {**clean, "points": 27}


def test_band_reads_the_pace_against_a_signed_target():
    losing = pace(series(40, 184.0, -0.07), TODAY)  # about 1.2 percent a month
    assert band(losing, {"lb_per_week": -0.5, "goal_date": None}, SETTINGS) == "in"
    assert band(losing, {"lb_per_week": 0.5, "goal_date": None}, SETTINGS) == "wrong_direction"
    assert band(losing, None, SETTINGS) is None and band(None, {"lb_per_week": -0.5}, SETTINGS) is None
    fast = pace(series(40, 184.0, -0.15), TODAY)
    assert band(fast, {"lb_per_week": -0.5, "goal_date": None}, SETTINGS) == "above"
    slow = pace(series(40, 184.0, -0.03), TODAY)
    assert band(slow, {"lb_per_week": -0.5, "goal_date": None}, SETTINGS) == "below"
    assert band(pace(series(30, 180.0, 0.0), TODAY), {"lb_per_week": -0.5, "goal_date": None}, SETTINGS) == "below"


def test_target_comes_from_lockin():
    assert target_from_lockin(None) is None and target_from_lockin({"weight": {}}) is None
    assert target_from_lockin({"weight": {"target_weekly_change": 0.5}, "goal_date": "2027-06-01"}) == {"lb_per_week": 0.5, "goal_date": "2027-06-01"}
    assert target_from_lockin({"goal_date": "2027-06-01"}) == {"lb_per_week": None, "goal_date": "2027-06-01"}


# ------------------------------------------------------------------ projection
def test_projection_lands_on_the_goal_date_and_the_next_round_five():
    pts = series(40, 184.0, -0.07)
    rate = pace(pts, TODAY)
    proj = projection(pts[-1], rate, {"lb_per_week": -0.5, "goal_date": "2027-01-29"}, TODAY)
    assert proj and proj["goal_date"] == "2027-01-29" and abs(proj["goal_lb"] - (181.27 - 0.07 * 60)) < 0.3
    assert proj["milestone_lb"] == 180.0 and date.fromisoformat(proj["milestone_date"]) == TODAY + timedelta(days=18)
    gaining = series(40, 170.0, 0.07)
    up = projection(gaining[-1], pace(gaining, TODAY), None, TODAY)
    assert up and up["goal_lb"] is None and up["milestone_lb"] == 175.0
    assert projection(pts[-1], None, None, TODAY) is None
    past = projection(pts[-1], rate, {"lb_per_week": -0.5, "goal_date": "2026-01-01"}, TODAY)
    assert past and past["goal_lb"] is None  # a goal date behind us is not projected
    flat = series(30, 180.0, 0.0)
    assert projection(flat[-1], pace(flat, TODAY), None, TODAY)["milestone_lb"] is None


# ------------------------------------------------------------------ composition
def test_composition_says_what_the_lost_or_gained_weight_was():
    fat_cut = composition(series(45, 184.0, -0.1, fat_share=0.9))
    assert fat_cut and fat_cut["quality"] == "fat_loss" and fat_cut["weight_change_lb"] == -3.0 and fat_cut["fat_change_lb"] == -2.7
    assert fat_cut["summary"].startswith("Of the 3.0 lb lost, 2.7 lb was fat")
    muscle_cut = composition(series(45, 184.0, -0.1, fat_share=0.2))
    assert muscle_cut and muscle_cut["quality"] == "muscle_loss"
    mixed = composition(series(45, 184.0, -0.1, fat_share=0.5))
    assert mixed and mixed["quality"] == "mixed_loss"
    lean_bulk = composition(series(45, 170.0, 0.1, fat_share=0.3))
    assert lean_bulk and lean_bulk["quality"] == "lean_gain" and lean_bulk["lean_change_lb"] == 2.1
    fat_bulk = composition(series(45, 170.0, 0.1, fat_share=0.8))
    assert fat_bulk and fat_bulk["quality"] == "fat_gain"
    steady = composition(series(45, 180.0, 0.0))
    assert steady and steady["quality"] == "steady"
    assert composition(series(10, 180.0, -0.1)) is None  # no weigh-in a month back
    assert composition([{**p, "fat_mass_lb": None} for p in series(45, 184.0, -0.1)]) is None


# ------------------------------------------------------------------ signals
def sig_keys(data: dict[str, Any], lockin: dict[str, Any] | None = None) -> list[str]:
    ins = scale_insights(data, lockin, SETTINGS, TODAY)
    return [s["key"] for s in ins["signals"]]


def test_no_weigh_in_and_outlier_and_evening_signals():
    pts = series(30, 180.0, -0.05)
    assert sig_keys(data_for(pts)) == []
    stale = data_for(pts[:-3])
    assert "no_weigh_in" in sig_keys(stale)
    assert next(s for s in scale_insights(stale, None, SETTINGS, TODAY)["signals"] if s["key"] == "no_weigh_in")["title"] == "No weigh-in for 3 days"
    misread = series(30, 180.0, -0.05)
    misread[-1] = {**misread[-1], "weight_lb": 190.0, "trend_lb": misread[-2]["trend_lb"], "outlier": True}
    assert "outlier" in sig_keys(data_for(misread))
    evening = series(30, 180.0, -0.05)
    evening[-1] = {**evening[-1], "period": "evening", "at": f"{TODAY.isoformat()}T21:10:00-05:00"}
    assert "evening" in sig_keys(data_for(evening))


def test_rapid_and_jump_signals_read_water_not_fat():
    pts = series(30, 180.0, 0.0)
    pts[-1] = {**pts[-1], "weight_lb": 176.0, "trend_lb": 176.9}  # the trend fell 3.1 lb in a week: 1.7 percent
    keys = sig_keys(data_for(pts))
    assert "rapid" in keys and "jump" in keys
    titles = {s["key"]: s["title"] for s in scale_insights(data_for(pts), None, SETTINGS, TODAY)["signals"]}
    assert titles["rapid"] == "Trend moved -3.1 lb in a week" and titles["jump"] == "-4.0 lb since the last weigh-in"
    gentle = series(30, 180.0, -0.07)
    assert not {"rapid", "jump"} & set(sig_keys(data_for(gentle)))


def test_pace_signals_follow_the_band():
    cut = {"weight": {"target_weekly_change": -0.5}, "goal_date": "2027-06-01"}
    bulk = {"weight": {"target_weekly_change": 0.5}, "goal_date": "2027-06-01"}
    on_plan = data_for(series(40, 184.0, -0.07))
    assert sig_keys(on_plan, cut) == []
    assert sig_keys(on_plan, bulk) == ["direction"]
    assert sig_keys(data_for(series(40, 184.0, -0.15)), cut) == ["pace_fast"]
    assert sig_keys(data_for(series(40, 184.0, -0.03)), cut) == ["pace_slow"]
    plateau = sig_keys(data_for(series(40, 180.0, 0.0)), cut)
    assert "plateau" in plateau and "pace_slow" in plateau
    assert sig_keys(data_for(series(40, 180.0, 0.0)), None) == []  # no plan, no plateau call


def test_water_heart_rate_and_visceral_signals_compare_with_the_last_two_weeks():
    pts = [{**p, "water_pct": 56.0, "heart_rate": 60, "visceral_fat": 7.0} for p in series(30, 180.0, -0.05)]
    assert sig_keys(data_for(pts)) == []
    dry = [*pts[:-1], {**pts[-1], "water_pct": 53.5}]
    assert sig_keys(data_for(dry)) == ["water"]
    low = [*pts[:-1], {**pts[-1], "water_pct": 49.0}]
    assert "water" in sig_keys(data_for(low))
    racing = [*pts[:-1], {**pts[-1], "heart_rate": 71}]
    assert sig_keys(data_for(racing)) == ["heart_rate"]
    assert "11 over your usual" in scale_insights(data_for(racing), None, SETTINGS, TODAY)["signals"][0]["title"]
    few = [*pts[-3:-1], {**pts[-1], "heart_rate": 90}]
    assert sig_keys(data_for(few)) == []  # not enough history to call a baseline
    watch = [*pts[:-1], {**pts[-1], "visceral_fat": 11.0}]
    assert [(s["key"], s["severity"]) for s in scale_insights(data_for(watch), None, SETTINGS, TODAY)["signals"]] == [("visceral", "warn")]
    high = [*pts[:-1], {**pts[-1], "visceral_fat": 16.0}]
    assert [(s["key"], s["severity"]) for s in scale_insights(data_for(high), None, SETTINGS, TODAY)["signals"]] == [("visceral", "bad")]


def test_signals_sort_worst_first():
    pts = [{**p, "water_pct": 56.0, "visceral_fat": 7.0} for p in series(30, 180.0, -0.05)]
    pts[-1] = {**pts[-1], "period": "evening", "water_pct": 49.0, "visceral_fat": 16.0}
    sev = [s["severity"] for s in scale_insights(data_for(pts), None, SETTINGS, TODAY)["signals"]]
    assert sev == sorted(sev, key={"bad": 0, "warn": 1, "info": 2}.get)
    assert sev[0] == "bad" and sev[-1] == "info"


# ------------------------------------------------------------------ headline and consistency
def test_headline_tells_the_story_in_one_line():
    cut = {"weight": {"target_weekly_change": -0.5}, "goal_date": "2027-01-29"}
    ins = scale_insights(data_for(series(45, 184.0, -0.07, fat_share=0.9)), cut, SETTINGS, TODAY)
    assert ins["headline"].startswith("Losing 0.5 lb a week, on plan; about 177 lb by Jan 29 at this pace; of the 2.1 lb lost")
    no_plan = scale_insights(data_for(series(45, 184.0, -0.07, fat_share=0.9)), None, SETTINGS, TODAY)
    assert "180 lb around" in no_plan["headline"] and "on plan" not in no_plan["headline"]
    flat = scale_insights(data_for(series(45, 180.0, 0.0)), None, SETTINGS, TODAY)
    assert flat["headline"] == "Holding steady"
    young = scale_insights(data_for(series(4, 180.0, -0.1)), None, SETTINGS, TODAY)
    assert young["headline"] == "Collecting: 4 weigh-ins so far, a pace shows after about two weeks" and young["pace"] is None
    assert scale_insights(data_for([]), None, SETTINGS, TODAY)["headline"] == "No weigh-ins yet"


def test_consistency_counts_days_per_week_and_mornings():
    ins = scale_insights(data_for(series(28, 180.0, -0.05, every=2)), None, SETTINGS, TODAY)
    assert ins["consistency"] == {"days_per_week": 3.5, "morning_share": 100.0, "daily_swing_lb": 0.9}


def test_pace_carries_its_band_in_the_insights():
    cut = {"weight": {"target_weekly_change": -0.5}, "goal_date": "2027-06-01"}
    ins = scale_insights(data_for(series(40, 184.0, -0.07)), cut, SETTINGS, TODAY)
    assert ins["pace"]["band"] == "in" and ins["target"] == {"lb_per_week": -0.5, "goal_date": "2027-06-01"}
    assert ins["projection"]["goal_lb"] and ins["composition"]["quality"]
