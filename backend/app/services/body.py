"""Two readings of the Oura data: whether today is a day to lift, and whether the body looks like it is fighting
something. Pure functions over the built Oura payload and Lock-In's payload (the session name, and the export for
the load of the last weeks), so they are tested without a clock: Lock-In's own "today" is the day. Neither is
medical advice: they compare today with the wearer's own last weeks.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from typing import Any

# training
REST_READINESS = 60
LIGHT_READINESS = 70
REST_SLEEP_MIN = 5 * 60
LIGHT_SLEEP_MIN = 6 * 60
LIGHT_SLEEP_SCORE = 60
HRV_LOW_RATIO = 0.85  # tonight's HRV under 85 percent of the week's average reads as unrecovered
RHR_HIGH_DELTA = 5.0  # resting heart rate 5 bpm over the week's average
# load: what the last weeks of lifting add to the verdict
ROW_LIGHT_DAYS = 3  # after three session days in a row, the next one is light
HRV_TREND_DOWN_PCT = -8.0  # this week's HRV average this far under last week's reads as not recovering
LOAD_RISING_MIN = 1.15  # three rising weeks, the last at least 15 percent over the first, reads as a build
# health
TEMP_WATCH = 0.5  # degrees C over the wearer's baseline
TEMP_ALERT = 1.0
BREATH_HIGH_DELTA = 1.5  # breaths per minute over the week's average
SPO2_LOW = 95.0


def _avg(values: list[float | int | None]) -> float | None:
    nums = [float(v) for v in values if v is not None]
    return sum(nums) / len(nums) if len(nums) >= 3 else None


def baselines(oura: dict[str, Any]) -> dict[str, float | None]:
    """Seven day averages from the series, leaving out the newest day so today is compared with the week before it."""
    series = list(oura.get("series") or [])
    week = series[-8:-1] if len(series) > 1 else []
    return {
        "hrv": _avg([p.get("average_hrv") for p in week]),
        "rhr": _avg([p.get("lowest_heart_rate") for p in week]),
        "sleep_min": _avg([p.get("total_sleep_min") for p in week]),
        "breath": _avg([p.get("average_breath") for p in week]),
    }


def _iso_day(value: Any) -> date | None:
    try:
        return date.fromisoformat(str(value or "")[:10])
    except ValueError:
        return None


def training_load(lockin: dict[str, Any] | None) -> dict[str, Any] | None:
    """What the last three weeks of lifting look like, from Lock-In's export: session days in a row, sessions in
    the last seven days against the plan, and the tonnage (weight times reps) of each of the last three seven-day
    windows, newest last. None when the export is not there."""
    export = (lockin or {}).get("_export") or {}
    today = _iso_day((lockin or {}).get("today"))
    sessions: list[tuple[date, str]] = []
    for s in export.get("sessions") or []:
        d = _iso_day(s.get("date"))
        if d is not None and s.get("completedAt") is not None:
            sessions.append((d, str(s.get("id"))))
    if today is None or not sessions:
        return None
    days = {d for d, _ in sessions}
    by_session: dict[str, float] = defaultdict(float)
    for st in export.get("sets") or []:
        by_session[str(st.get("sessionId"))] += float(st.get("weightLb") or 0) * float(st.get("reps") or 0)
    tonnage_by_day: dict[date, float] = defaultdict(float)
    for d, sid in sessions:
        tonnage_by_day[d] += by_session.get(sid, 0.0)
    # days in a row, counted back from today if trained today, else from yesterday
    row = 0
    day = today if today in days else today - timedelta(days=1)
    while day in days:
        row += 1
        day -= timedelta(days=1)
    windows = []
    for back in (2, 1, 0):
        end = today - timedelta(days=7 * back)
        start = end - timedelta(days=6)
        windows.append(round(sum(v for d, v in tonnage_by_day.items() if start <= d <= end)))
    sessions_7d = sum(1 for d in days if today - timedelta(days=6) <= d <= today)
    planned = int((lockin or {}).get("sessions_planned") or 0)
    rising = windows[0] > 0 and windows[0] < windows[1] < windows[2] and windows[2] >= windows[0] * LOAD_RISING_MIN
    return {
        "days_in_a_row": row,
        "sessions_7d": sessions_7d,
        "planned": planned,
        "tonnage_weeks": windows,
        "rising": rising,
    }


def hrv_trend(oura: dict[str, Any] | None) -> dict[str, Any] | None:
    """This week's average HRV against last week's, from the series. None without three nights with a reading on each side."""
    series = list((oura or {}).get("series") or [])
    this_week = _avg([p.get("average_hrv") for p in series[-7:]])
    last_week = _avg([p.get("average_hrv") for p in series[-14:-7]])
    if this_week is None or last_week is None or last_week <= 0:
        return None
    return {"week": round(this_week), "last_week": round(last_week), "change_pct": round((this_week / last_week - 1) * 100)}


def health_signals(oura: dict[str, Any] | None) -> dict[str, Any]:
    """Signs the body is under strain, each one a comparison with the wearer's own week. Two or more is an alert."""
    if not oura or not oura.get("has_data"):
        return {"status": "unknown", "signals": [], "advice": None}
    base = baselines(oura)
    night = (oura.get("sleep") or {}).get("night") or {}
    readiness = oura.get("readiness") or {}
    temp = readiness.get("temperature_deviation")
    signals: list[dict[str, str]] = []
    if temp is not None and temp >= TEMP_WATCH:
        signals.append(
            {"key": "temperature", "label": f"Body temperature +{temp:.1f}°", "detail": "over your baseline" + (", fever range" if temp >= TEMP_ALERT else "")}
        )
    rhr = night.get("lowest_heart_rate")
    if rhr is not None and base["rhr"] is not None and rhr - base["rhr"] >= RHR_HIGH_DELTA:
        signals.append({"key": "resting_hr", "label": f"Resting heart rate {int(rhr)} bpm", "detail": f"{rhr - base['rhr']:+.0f} vs your week"})
    hrv = night.get("average_hrv")
    if hrv is not None and base["hrv"] is not None and base["hrv"] > 0 and hrv / base["hrv"] <= HRV_LOW_RATIO:
        signals.append({"key": "hrv", "label": f"HRV {int(hrv)} ms", "detail": f"{round((1 - hrv / base['hrv']) * 100)}% under your week"})
    breath = night.get("average_breath")
    week_breath = base["breath"]
    if breath is not None and week_breath is not None and breath - week_breath >= BREATH_HIGH_DELTA:
        signals.append({"key": "breathing", "label": f"Breathing {breath:.1f}/min", "detail": "faster than your week"})
    spo2 = (oura.get("spo2") or {}).get("average")
    if spo2 is not None and spo2 < SPO2_LOW:
        signals.append({"key": "spo2", "label": f"SpO2 {spo2:.1f}%", "detail": "under 95"})
    body_temp_contrib = (readiness.get("contributors") or {}).get("body_temperature")
    if body_temp_contrib is not None and body_temp_contrib < 60 and not any(s["key"] == "temperature" for s in signals):
        signals.append({"key": "temperature_contributor", "label": "Oura flags body temperature", "detail": f"contributor {body_temp_contrib}"})
    if not oura.get("synced_today"):
        status = "stale"
        advice = "Last night is not synced yet; open the Oura app."
    elif len(signals) >= 2 or any(s["key"] == "temperature" and "fever" in s["detail"] for s in signals):
        status = "alert"
        advice = "Your body looks like it is fighting something: take it easy, drink water, get to bed early. Vitamin C and zinc will not hurt. See a doctor if you feel ill."
    elif signals:
        status = "watch"
        advice = "One sign of strain: nothing to act on yet, keep an eye on it tomorrow."
    else:
        status = "clear"
        advice = None
    return {"status": status, "signals": signals, "advice": advice}


def training_verdict(oura: dict[str, Any] | None, lockin: dict[str, Any] | None) -> dict[str, Any]:
    """go, light or rest for today's lift, with the numbers that decided it. unknown when the ring has not synced."""
    nxt = ((lockin or {}).get("next_session") or {}).get("name")
    trained = bool((lockin or {}).get("trained_today"))
    load = training_load(lockin)
    hrv_week = hrv_trend(oura)
    in_deload = bool(((lockin or {}).get("phase") or {}).get("deload"))
    deload_due = bool(load and load["rising"] and hrv_week and hrv_week["change_pct"] <= HRV_TREND_DOWN_PCT and not in_deload)
    extra = {"load": load, "hrv_trend": hrv_week, "deload_due": deload_due}
    if not oura or not oura.get("has_data") or not oura.get("synced_today"):
        return {
            "verdict": "unknown",
            "title": "Sync the ring to get a verdict",
            "reason": "No sleep data for last night yet.",
            "factors": [],
            "session": nxt,
            "trained_today": trained,
            **extra,
        }
    base = baselines(oura)
    night = (oura.get("sleep") or {}).get("night") or {}
    readiness = (oura.get("readiness") or {}).get("score")
    sleep_score = (oura.get("sleep") or {}).get("score")
    slept = night.get("total_sleep_min")
    hrv = night.get("average_hrv")
    rhr = night.get("lowest_heart_rate")
    health = health_signals(oura)
    factors: list[str] = []
    level = 0  # 0 go, 1 light, 2 rest
    if readiness is not None:
        factors.append(f"readiness {readiness}")
        if readiness < REST_READINESS:
            level = max(level, 2)
        elif readiness < LIGHT_READINESS:
            level = max(level, 1)
    if slept is not None:
        factors.append(f"slept {slept // 60}h {slept % 60:02d}m")
        if slept < REST_SLEEP_MIN:
            level = max(level, 2)
        elif slept < LIGHT_SLEEP_MIN:
            level = max(level, 1)
    if sleep_score is not None and sleep_score < LIGHT_SLEEP_SCORE:
        factors.append(f"sleep score {sleep_score}")
        level = max(level, 1)
    if hrv is not None and base["hrv"] is not None and base["hrv"] > 0:
        factors.append(f"HRV {int(hrv)} vs {round(base['hrv'])}")
        if hrv / base["hrv"] <= HRV_LOW_RATIO:
            level = max(level, 1)
    if rhr is not None and base["rhr"] is not None and rhr - base["rhr"] >= RHR_HIGH_DELTA:
        factors.append(f"resting HR {int(rhr)} vs {round(base['rhr'])}")
        level = max(level, 1)
    if health["status"] == "alert":
        factors.append("body under strain")
        level = 2
    # the load: a third day in a row, more sessions than the plan, or three rising weeks with HRV falling
    lead = ""
    if load and not trained:
        if load["days_in_a_row"] >= ROW_LIGHT_DAYS:
            factors.append(f"{load['days_in_a_row']} days in a row")
            level = max(level, 1)
            lead = f"Day {load['days_in_a_row'] + 1} in a row: "
        if load["planned"] and load["sessions_7d"] > load["planned"]:
            factors.append(f"{load['sessions_7d']} sessions in 7 days, {load['planned']} planned")
            level = max(level, 1)
    if deload_due:
        factors.append(f"load up three weeks, HRV {hrv_week['change_pct']}%")  # type: ignore[index]
        level = max(level, 1)
        lead = "Three weeks of rising load with HRV falling, so this is a deload week: "
    verdict = ("go", "light", "rest")[level]
    if verdict == "go":
        title = f"Lift today: {nxt}" if nxt else "Lift today"
        reason = "Recovered. " + ", ".join(factors) + "."
    elif verdict == "light":
        title = f"Go light: {nxt}" if nxt else "Go light today"
        what = f"do {nxt} at 80 percent, or move it to tomorrow" if nxt else "train shorter and leave reps in the tank"
        reason = (lead or "Half recovered: ") + what + ". " + ", ".join(factors) + "."
    else:
        title = "Rest today"
        reason = "Under-recovered: a session now costs more than it builds. Walk, eat, sleep. " + ", ".join(factors) + "."
    if trained:
        title = "Already trained today"
    return {"verdict": verdict, "title": title, "reason": reason, "factors": factors, "session": nxt, "trained_today": trained, **extra}
