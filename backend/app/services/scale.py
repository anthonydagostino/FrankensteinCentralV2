"""Readings of the scale data: pace against the Lock-In target, where the trend lands by the goal date, whether
the weight that moved was fat or lean, how noisy the daily number is, and the signals worth a warning.

Pure functions over the built Withings payload (plus Lock-In's summary for the target rate and goal date, and the
Fitness settings for the pace band), computed on the way out of /api/withings, so a change in a rule applies to
the current data at once. Everything compares Anthony with his own recent weeks, never with population tables,
except the visceral fat index, where the scale maker's own bands are the only scale there is. Not medical advice.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from .fitness.settings import FitnessSettings

RATE_WINDOW_DAYS = 28
RATE_MIN_POINTS = 6
RATE_MIN_SPAN_DAYS = 10
DAYS_PER_MONTH = 30.4375
COMPOSITION_DAYS = 30
NO_WEIGH_IN_DAYS = 3
RAPID_WEEK_PCT = 1.5  # trend moved this much in seven days: mostly water, not fat
JUMP_LB = 3.0  # a raw day over day move this big is a water or scale story
WATER_LOW_PCT = 50.0
WATER_DROP_PTS = 2.0  # water percent this far under the two week average
HR_HIGH_DELTA = 10  # standing heart rate this far over the two week average
HR_MIN_SAMPLES = 5
VISCERAL_WATCH = 10.0  # Withings' own index: 1-9 normal, 10-14 elevated, 15+ high
VISCERAL_HIGH = 15.0
FLAT_WEEKS = 3


def _slope(xs: list[float], ys: list[float]) -> float:
    n = len(xs)
    if n < 2:
        return 0.0
    mx = sum(xs) / n
    my = sum(ys) / n
    den = sum((x - mx) ** 2 for x in xs)
    return sum((x - mx) * (y - my) for x, y in zip(xs, ys, strict=True)) / den if den else 0.0


def _r(value: float | None, digits: int = 1) -> float | None:
    return None if value is None else round(value, digits)


def _signed(value: float, digits: int = 1) -> str:
    text = f"{abs(value):.{digits}f}"
    return f"+{text}" if value > 0 else f"-{text}" if value < 0 else text


def _day(p: dict[str, Any]) -> date:
    return date.fromisoformat(p["date"])


def _valid(series: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [p for p in series if p.get("weight_lb") is not None and not p.get("outlier")]


def _mean(values: list[float]) -> float | None:
    return sum(values) / len(values) if values else None


# ------------------------------------------------------------------------- pace
def pace(series: list[dict[str, Any]], today: date) -> dict[str, Any] | None:
    """Regression slope of the trend over the last four weeks, as lb per week and percent of bodyweight per month."""
    start = today - timedelta(days=RATE_WINDOW_DAYS - 1)
    window = [p for p in _valid(series) if p.get("trend_lb") is not None and _day(p) >= start]
    if len(window) < RATE_MIN_POINTS or (_day(window[-1]) - _day(window[0])).days < RATE_MIN_SPAN_DAYS:
        return None
    slope = _slope([float((_day(p) - start).days) for p in window], [float(p["trend_lb"]) for p in window])
    current = float(window[-1]["trend_lb"])
    per_week = slope * 7
    pct_month = slope * DAYS_PER_MONTH / current * 100 if current else 0.0
    direction = "flat" if abs(per_week) < 0.15 else "losing" if per_week < 0 else "gaining"
    return {
        "lb_per_week": _r(per_week, 2),
        "pct_per_month": _r(pct_month, 2),
        "direction": direction,
        "window_days": RATE_WINDOW_DAYS,
        "points": len(window),
    }


def target_from_lockin(lockin: dict[str, Any] | None) -> dict[str, Any] | None:
    """Lock-In's target weekly change (signed, lb) and its goal date, when the summary carries them."""
    if not lockin:
        return None
    weight = lockin.get("weight") or {}
    target = weight.get("target_weekly_change")
    goal_date = lockin.get("goal_date")
    if target is None and not goal_date:
        return None
    return {"lb_per_week": None if target is None else float(target), "goal_date": goal_date}


def band(rate: dict[str, Any] | None, target: dict[str, Any] | None, settings: FitnessSettings) -> str | None:
    """How the pace sits against the plan: in, below, above, or wrong_direction. None without a signed target."""
    if rate is None or target is None or target.get("lb_per_week") is None or target["lb_per_week"] == 0:
        return None
    want_gain = target["lb_per_week"] > 0
    pct = float(rate["pct_per_month"])
    if rate["direction"] != "flat" and (pct > 0) != want_gain:
        return "wrong_direction"
    size = abs(pct)
    if size < settings.band_low_pct:
        return "below"
    return "in" if size <= settings.band_high_pct else "above"


# ------------------------------------------------------------------------- projection
def projection(latest: dict[str, Any] | None, rate: dict[str, Any] | None, target: dict[str, Any] | None, today: date) -> dict[str, Any] | None:
    """Where the trend lands on the goal date at the current pace, and when it crosses the next round five pounds."""
    if latest is None or latest.get("trend_lb") is None or rate is None:
        return None
    per_day = float(rate["lb_per_week"]) / 7
    current = float(latest["trend_lb"])
    out: dict[str, Any] = {"goal_date": None, "goal_lb": None, "milestone_lb": None, "milestone_date": None}
    if target and target.get("goal_date"):
        try:
            goal = date.fromisoformat(str(target["goal_date"]))
        except ValueError:
            goal = None
        if goal and goal > today:
            out["goal_date"] = goal.isoformat()
            out["goal_lb"] = _r(current + per_day * (goal - today).days)
    if rate["direction"] != "flat":
        step = 5.0
        milestone = (int(current // step) * step) if per_day < 0 else (int(current // step) + 1) * step
        if per_day < 0 and milestone >= current:
            milestone -= step
        days = (milestone - current) / per_day
        if 0 < days <= 365:
            out["milestone_lb"] = milestone
            out["milestone_date"] = (today + timedelta(days=round(days))).isoformat()
    return out


# ------------------------------------------------------------------------- composition
def composition(series: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Of the weight that moved over the last 30 days, how much was fat and how much lean, from the scale's own
    fat mass. Needs a weigh-in with fat at both ends of the window."""
    valid = [p for p in _valid(series) if p.get("fat_mass_lb") is not None]
    if not valid:
        return None
    end = valid[-1]
    anchor = _day(end) - timedelta(days=COMPOSITION_DAYS)
    starts = [p for p in valid if anchor - timedelta(days=7) <= _day(p) <= anchor]
    if not starts:
        return None
    start = starts[-1]

    def avg_near(p: dict[str, Any], key: str) -> float:
        """Three weigh-ins around a point, so one wet morning does not decide the whole month."""
        idx = valid.index(p)
        chunk = valid[max(0, idx - 1) : idx + 2]
        return sum(float(q[key]) for q in chunk if q.get(key) is not None) / max(1, sum(1 for q in chunk if q.get(key) is not None))

    weight = avg_near(end, "weight_lb") - avg_near(start, "weight_lb")
    fat = avg_near(end, "fat_mass_lb") - avg_near(start, "fat_mass_lb")
    lean = weight - fat
    fat_share = fat / weight if weight else 0.0  # the share of the move that was fat, signed the same way as the move
    if abs(weight) < 0.8:
        quality, summary = "steady", f"Weight held within a pound over {COMPOSITION_DAYS} days"
    elif weight < 0:
        if fat_share >= 0.7:
            quality, summary = "fat_loss", f"Of the {abs(weight):.1f} lb lost, {abs(min(fat, 0)):.1f} lb was fat"
        elif fat_share < 0.45:
            quality, summary = "muscle_loss", f"Of the {abs(weight):.1f} lb lost, {abs(min(lean, 0)):.1f} lb was lean mass"
        else:
            quality, summary = "mixed_loss", f"Lost {abs(weight):.1f} lb: {abs(min(fat, 0)):.1f} fat, {abs(min(lean, 0)):.1f} lean"
    elif fat_share <= 0.4:
        quality, summary = "lean_gain", f"Of the {weight:.1f} lb gained, {max(lean, 0):.1f} lb was lean mass"
    elif fat_share >= 0.6:
        quality, summary = "fat_gain", f"Of the {weight:.1f} lb gained, {max(fat, 0):.1f} lb was fat"
    else:
        quality, summary = "mixed_gain", f"Gained {weight:.1f} lb: {max(lean, 0):.1f} lean, {max(fat, 0):.1f} fat"
    return {
        "window_days": COMPOSITION_DAYS,
        "from": start["date"],
        "to": end["date"],
        "weight_change_lb": _r(weight),
        "fat_change_lb": _r(fat),
        "lean_change_lb": _r(lean),
        "quality": quality,
        "summary": summary,
    }


# ------------------------------------------------------------------------- signals
def _signal(key: str, severity: str, title: str, detail: str | None) -> dict[str, Any]:
    return {"key": key, "severity": severity, "title": title, "detail": detail}


def signals(data: dict[str, Any], rate: dict[str, Any] | None, pace_band: str | None, target: dict[str, Any] | None) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    latest = data.get("latest")
    series: list[dict[str, Any]] = data.get("series") or []
    valid = _valid(series)
    days_since = data.get("days_since_weigh_in")

    if days_since is not None and days_since >= NO_WEIGH_IN_DAYS:
        out.append(_signal("no_weigh_in", "warn", f"No weigh-in for {days_since} days", "Step on the scale in the morning so the trend keeps up"))
    if latest is None:
        return out

    if latest.get("outlier"):
        out.append(_signal("outlier", "info", "Latest weigh-in looks like a misread", "It is far off your trend and was left out of it; weigh again tomorrow"))

    if latest.get("period") == "evening" and (data.get("periods") or {}).get("morning", 0) > (data.get("periods") or {}).get("evening", 0):
        out.append(_signal("evening", "info", "Evening weigh-in", "Evening reads run a pound or three heavier than your mornings; compare like with like"))

    # a big move in a week is water, glycogen or salt before it is fat
    if latest.get("trend_lb") is not None:
        week_ago = [p for p in valid if p.get("trend_lb") is not None and _day(p) <= _day(latest) - timedelta(days=7)]
        if week_ago:
            moved = float(latest["trend_lb"]) - float(week_ago[-1]["trend_lb"])
            if abs(moved) / float(latest["trend_lb"]) * 100 >= RAPID_WEEK_PCT:
                out.append(
                    _signal(
                        "rapid",
                        "warn",
                        f"Trend moved {_signed(moved)} lb in a week",
                        "That fast is mostly water and glycogen, not fat; check sleep, salt and whether you are eating",
                    )
                )
    if len(valid) >= 2 and not latest.get("outlier"):
        prev = valid[-2]
        jump = float(latest["weight_lb"]) - float(prev["weight_lb"])
        if abs(jump) >= JUMP_LB and (_day(latest) - _day(prev)).days <= 2:
            out.append(
                _signal(
                    "jump",
                    "info",
                    f"{_signed(jump)} lb since the last weigh-in",
                    "A day over day swing this size is water; the trend line is the number to watch",
                )
            )

    if pace_band == "wrong_direction" and rate and target:
        want = "gain" if target["lb_per_week"] > 0 else "lose"
        out.append(
            _signal(
                "direction",
                "warn",
                f"Trend is going the wrong way for a plan to {want}",
                f"{_signed(float(rate['lb_per_week']), 2)} lb a week over the last {rate['window_days']} days",
            )
        )
    elif pace_band == "above" and rate:
        out.append(
            _signal(
                "pace_fast",
                "warn",
                f"{abs(float(rate['lb_per_week'])):.2f} lb a week is faster than the plan",
                "Faster than the band costs muscle on a cut and adds fat on a bulk; ease the deficit or surplus",
            )
        )
    elif pace_band == "below" and rate and target:
        out.append(
            _signal(
                "pace_slow",
                "info",
                f"{abs(float(rate['lb_per_week'])):.2f} lb a week is under the plan",
                f"The plan wants about {abs(target['lb_per_week']):.1f} lb a week",
            )
        )
    if rate and rate["direction"] == "flat" and target and target.get("lb_per_week") and len(valid) >= 2:
        span = (_day(valid[-1]) - _day(valid[0])).days
        if span >= FLAT_WEEKS * 7:
            out.append(
                _signal(
                    "plateau",
                    "info",
                    f"Flat for {rate['window_days'] // 7} weeks",
                    "The trend has stopped moving; adjust calories by a couple hundred and give it two weeks",
                )
            )

    water = latest.get("water_pct")
    if water is not None:
        recent = [float(p["water_pct"]) for p in valid[-15:-1] if p.get("water_pct") is not None]
        avg = _mean(recent)
        if float(water) < WATER_LOW_PCT or (avg is not None and len(recent) >= HR_MIN_SAMPLES and avg - float(water) >= WATER_DROP_PTS):
            out.append(
                _signal("water", "warn", f"Body water {float(water):.1f}%", "Under your usual: drink before you read anything into today's weight or fat")
            )

    hr = latest.get("heart_rate")
    if hr is not None:
        recent_hr = [float(p["heart_rate"]) for p in valid[-15:-1] if p.get("heart_rate") is not None]
        avg_hr = _mean(recent_hr)
        if avg_hr is not None and len(recent_hr) >= HR_MIN_SAMPLES and float(hr) - avg_hr >= HR_HIGH_DELTA:
            out.append(
                _signal(
                    "heart_rate",
                    "info",
                    f"Standing pulse {int(hr)} bpm, {round(float(hr) - avg_hr)} over your usual",
                    "Could be coffee, a short night or a bug coming; Oura's night numbers will say which",
                )
            )

    visceral = latest.get("visceral_fat")
    if visceral is not None:
        if float(visceral) >= VISCERAL_HIGH:
            out.append(
                _signal(
                    "visceral", "bad", f"Visceral fat index {float(visceral):.0f}", "In the scale maker's high band; the one number here worth a doctor's look"
                )
            )
        elif float(visceral) >= VISCERAL_WATCH:
            out.append(
                _signal(
                    "visceral",
                    "warn",
                    f"Visceral fat index {float(visceral):.0f}",
                    "Above the normal band (under 10); it drops with the same cut that drops the scale",
                )
            )

    rank = {"bad": 0, "warn": 1, "info": 2}
    out.sort(key=lambda s: rank.get(s["severity"], 9))
    return out


# ------------------------------------------------------------------------- consistency and headline
def consistency(data: dict[str, Any], today: date) -> dict[str, Any]:
    series: list[dict[str, Any]] = data.get("series") or []
    start = today - timedelta(days=27)
    recent = [p for p in series if _day(p) >= start and p.get("weight_lb") is not None]
    periods = data.get("periods") or {}
    total = sum(periods.values()) or 0
    morning_share = periods.get("morning", 0) / total if total else None
    return {
        "days_per_week": _r(len(recent) / 4, 1),
        "morning_share": _r(morning_share * 100, 0) if morning_share is not None else None,
        "daily_swing_lb": data.get("daily_swing_lb"),
    }


def headline(rate: dict[str, Any] | None, pace_band: str | None, proj: dict[str, Any] | None, comp: dict[str, Any] | None, data: dict[str, Any]) -> str:
    if not data.get("has_data"):
        return "No weigh-ins yet"
    if rate is None:
        n = int(data.get("weigh_ins") or 0)
        return f"Collecting: {n} weigh-in{'s' if n != 1 else ''} so far, a pace shows after about two weeks"
    parts: list[str] = []
    if rate["direction"] == "flat":
        parts.append("Holding steady")
    else:
        verb = "Losing" if rate["direction"] == "losing" else "Gaining"
        parts.append(f"{verb} {abs(float(rate['lb_per_week'])):.1f} lb a week")
    if pace_band == "in":
        parts[-1] += ", on plan"
    elif pace_band == "above":
        parts[-1] += ", faster than the plan"
    elif pace_band == "below":
        parts[-1] += ", slower than the plan"
    elif pace_band == "wrong_direction":
        parts[-1] += ", against the plan"
    if proj and proj.get("goal_lb") is not None and proj.get("goal_date"):
        parts.append(f"about {float(proj['goal_lb']):.0f} lb by {date.fromisoformat(proj['goal_date']).strftime('%b %-d')} at this pace")
    elif proj and proj.get("milestone_lb") is not None and proj.get("milestone_date"):
        parts.append(f"{float(proj['milestone_lb']):.0f} lb around {date.fromisoformat(proj['milestone_date']).strftime('%b %-d')}")
    if comp and comp["quality"] not in ("steady",):
        parts.append(comp["summary"].lower())
    return "; ".join(parts)


def scale_insights(data: dict[str, Any], lockin: dict[str, Any] | None, settings: FitnessSettings, today: date) -> dict[str, Any]:
    """Everything computed on the Withings payload: pace, band, projection, composition, consistency, signals, headline."""
    series: list[dict[str, Any]] = data.get("series") or []
    rate = pace(series, today)
    target = target_from_lockin(lockin)
    pace_band = band(rate, target, settings)
    proj = projection(data.get("latest"), rate, target, today)
    comp = composition(series)
    return {
        "pace": {**rate, "band": pace_band} if rate else None,
        "target": target,
        "projection": proj,
        "composition": comp,
        "consistency": consistency(data, today),
        "signals": signals(data, rate, pace_band, target),
        "headline": headline(rate, pace_band, proj, comp, data),
    }
