"""The energy tile: what the apartment draws now, what it used today, and what is left on while nobody is home.

Power sensors and energy meters come from Home Assistant through the smart home page's data (services/smarthome.py).
Today's kWh comes two ways: a daily meter (one with `last_reset`, as Home Assistant's utility meter helper makes)
says it directly; a lifetime meter (`total_increasing`) is read against the first reading the dashboard saw today,
kept in the energy_readings table on every refresh. The dashboard never asks Home Assistant for history.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

AWAY_MODES = ("OFFICE", "WORK_TRAVEL", "VACATION", "WEEKEND_AWAY")
DAYS_SHOWN = 7


def readings_rows(home: dict[str, Any] | None, today: date) -> list[tuple[str, str, float, float]]:
    """(day, entity, first, latest) for every lifetime meter in the home, to upsert: first stays, latest replaces."""
    return [
        (today.isoformat(), m["id"], float(m["kwh"]), float(m["kwh"])) for m in (home or {}).get("meters") or [] if not m.get("daily") and m.get("available")
    ]


def kwh_for_day(rows: list[dict[str, Any]]) -> float | None:
    """The day's use across its lifetime meters, or None with no reading. A meter that went backwards was reset:
    what it shows since is what it used."""
    if not rows:
        return None
    total = 0.0
    for r in rows:
        first, latest = float(r["first"]), float(r["latest"])
        total += latest if latest < first else latest - first
    return round(total, 2)


def is_away(mode: str | None, last_location: dict[str, Any] | None, home_zone: str) -> bool:
    """Nobody home: a mode that puts the owner elsewhere, or the phone's last word was leaving home or arriving
    somewhere else. No phone event and a home mode means home."""
    if mode in AWAY_MODES:
        return True
    if not last_location:
        return False
    zone, event = last_location.get("zone"), last_location.get("event")
    return (event == "leave" and zone == home_zone) or (event == "arrive" and zone != home_zone)


def left_on(home: dict[str, Any] | None) -> dict[str, list[str]]:
    """What is on in the apartment: the lights, and the switches the page shows."""
    rows = home or {}
    return {
        "lights": [x["name"] for x in rows.get("lights") or [] if x.get("on") and x.get("available")],
        "switches": [x["name"] for x in rows.get("switches") or [] if x.get("on") and x.get("available")],
    }


def build_energy(home: dict[str, Any] | None, readings: list[dict[str, Any]], today: date, rate: float | None, away: bool) -> dict[str, Any] | None:
    """The tile's data, or None when Home Assistant is not reporting."""
    if not home:
        return None
    energy = home.get("energy") or {}
    meters = [m for m in home.get("meters") or [] if m.get("available")]
    daily = [m for m in meters if m.get("daily")]
    by_day: dict[str, list[dict[str, Any]]] = {}
    for r in readings:
        by_day.setdefault(str(r["day"]), []).append(r)
    kwh_today: float | None
    kwh_today = round(sum(float(m["kwh"]) for m in daily), 2) if daily else kwh_for_day(by_day.get(today.isoformat(), []))
    days = []
    for back in range(DAYS_SHOWN - 1, -1, -1):
        day = today - timedelta(days=back)
        value = kwh_today if day == today else kwh_for_day(by_day.get(day.isoformat(), []))
        days.append({"day": day.isoformat(), "kwh": value})
    on = left_on(home)
    return {
        "watts_now": energy.get("watts_now"),
        "top": energy.get("top") or [],
        "kwh_today": kwh_today,
        "cost_today": round(kwh_today * rate, 2) if kwh_today is not None and rate else None,
        "rate_per_kwh": rate,
        "days": days,
        "away": away,
        "lights_on": on["lights"],
        "switches_on": on["switches"],
        "measured": bool(energy.get("watts_now") is not None or meters),
    }


def away_chip(home: dict[str, Any] | None, away: bool) -> dict[str, Any] | None:
    """One warning when the apartment is lit with nobody in it, or None."""
    if not away:
        return None
    on = left_on(home)
    if not on["lights"]:
        return None
    n = len(on["lights"])
    title = f"{n} light{'' if n == 1 else 's'} on while away"
    parts = [", ".join(on["lights"])]
    if on["switches"]:
        parts.append(f"and the {', '.join(on['switches']).lower()}")
    return {"title": title, "detail": " ".join(parts) + ". One press turns the lights off."}
