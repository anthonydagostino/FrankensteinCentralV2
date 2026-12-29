"""Withings scale: weight and body composition from the Withings public API (measure getmeas).

Read only, behind an OAuth2 sign-in (see oauth.py). Access tokens live three hours. Withings answers HTTP 200 for
everything and puts the real result in a `status` field (0 is success), so the body is checked, never the HTTP code.
"""

from __future__ import annotations

import logging
from datetime import date, datetime, timedelta
from typing import Any

import httpx

from ..services.stats import rounded
from ..util import iso, local_tz, parse_iso, today_local, utcnow
from .base import TokenRejected, bearer_headers, load_fixture, make_client, request
from .oauth import AccessRejected, OAuthClient, OAuthIntegration, post_form

AUTHORIZE_URL = "https://account.withings.com/oauth2_user/authorize2"
TOKEN_URL = "https://wbsapi.withings.net/v2/oauth2"  # noqa: S105 - an endpoint, not a credential
MEASURE_URL = "https://wbsapi.withings.net/measure"
SCOPES = "user.metrics"
log = logging.getLogger("frankenstein.withings")

HISTORY_DAYS = 120
SERIES_DAYS = 90
FIXTURE_ANCHOR = date(2026, 11, 30)
KG_TO_LB = 2.2046226218
TREND_ALPHA = 0.1  # exponentially smoothed trend weight, one step per weigh-in day

# Withings measure types (the number Withings uses, the key we expose, the unit Withings reports in)
MEASURE_TYPES: dict[int, tuple[str, str]] = {
    1: ("weight", "kg"),
    4: ("height", "m"),
    5: ("lean_mass", "kg"),  # fat free mass
    6: ("fat_pct", "%"),  # fat ratio
    8: ("fat_mass", "kg"),
    11: ("heart_rate", "bpm"),
    76: ("muscle_mass", "kg"),
    77: ("water_mass", "kg"),  # hydration
    88: ("bone_mass", "kg"),
    91: ("pulse_wave_velocity", "m/s"),
    155: ("vascular_age", "years"),
    168: ("extracellular_water", "kg"),
    169: ("intracellular_water", "kg"),
    170: ("visceral_fat", "index"),
    226: ("basal_metabolic_rate", "kcal"),
    227: ("metabolic_age", "years"),
}
# a raw weigh-in this far from the running trend is a misread (wet feet, a guest the scale attributed, a bag held):
# it stays in the series flagged, and does not move the trend
OUTLIER_PCT = 3.0
OUTLIER_MIN_LB = 4.0
OUTLIER_AFTER = 3  # weigh-ins the trend needs before it can call one an outlier
NOISE_DAYS = 30
MOCK_HEIGHT_M = 1.8
# attrib 1 is a weigh-in the scale could not attribute to a user for sure; everything else is Anthony's
AMBIGUOUS_ATTRIB = 1
REAL_MEASURE = 1  # category 1 is a measurement, 2 is a user objective


# ------------------------------------------------------------------------- OAuth
class WithingsAuth(OAuthClient):
    name = "withings"
    label = "Withings"
    authorize_url = AUTHORIZE_URL
    scopes = SCOPES
    form_extra = {"action": "requesttoken"}

    async def token_request(self, form: dict[str, str]) -> dict[str, Any]:
        resp = await post_form(TOKEN_URL, form)
        if resp.status_code >= 400:
            raise httpx.HTTPStatusError(f"{resp.status_code}", request=resp.request, response=resp)
        reply: dict[str, Any] = resp.json()
        status = int(reply.get("status") or 0)
        if status != 0:
            raise TokenRejected(f"Withings rejected the sign-in (status {status}); reconnect Withings in Settings")
        body = reply.get("body")
        return body if isinstance(body, dict) else {}


# ------------------------------------------------------------------------- data
def _lb(kg: float | None) -> float | None:
    return None if kg is None else round(kg * KG_TO_LB, 1)


def _mean(values: list[float]) -> float | None:
    return round(sum(values) / len(values), 2) if values else None


def _readings(group: dict[str, Any]) -> dict[str, float]:
    """The measures of one group as {key: value in Withings' unit}; value times ten to the unit power."""
    out: dict[str, float] = {}
    for m in group.get("measures") or []:
        spec = MEASURE_TYPES.get(int(m.get("type") or 0))
        if spec is None or m.get("value") is None:
            continue
        out[spec[0]] = float(m["value"]) * (10 ** int(m.get("unit") or 0))
    return out


def _day_rows(groups: list[dict[str, Any]], tz: Any) -> list[dict[str, Any]]:
    """One row per local day, newest measure of each metric winning, oldest day first."""
    days: dict[str, dict[str, Any]] = {}
    for g in sorted(groups, key=lambda g: int(g.get("date") or 0)):
        if int(g.get("category") or REAL_MEASURE) != REAL_MEASURE or int(g.get("attrib") or 0) == AMBIGUOUS_ATTRIB:
            continue
        values = _readings(g)
        if not values:
            continue
        at = datetime.fromtimestamp(int(g["date"]), tz=tz)
        key = at.date().isoformat()
        row = days.setdefault(key, {"date": key, "at": iso(at), "device": None})
        row.update(values)
        row["at"] = iso(at)
        if g.get("model"):
            row["device"] = str(g["model"])
    return [days[k] for k in sorted(days)]


def _period(at: str | None) -> str | None:
    """morning (before noon), afternoon (before six) or evening, by the local hour of the weigh-in."""
    stamp = parse_iso(at)
    if stamp is None:
        return None
    hour = stamp.hour
    return "morning" if hour < 12 else "afternoon" if hour < 18 else "evening"


def _point(row: dict[str, Any]) -> dict[str, Any]:
    weight_kg = row.get("weight")
    water = row.get("water_mass")
    return {
        "date": row["date"],
        "at": row.get("at"),
        "period": _period(row.get("at")),
        "device": row.get("device"),
        "weight_lb": _lb(weight_kg),
        "weight_kg": rounded(weight_kg, 2),
        "fat_pct": rounded(row.get("fat_pct")),
        "fat_mass_lb": _lb(row.get("fat_mass")),
        "lean_mass_lb": _lb(row.get("lean_mass")),
        "muscle_mass_lb": _lb(row.get("muscle_mass")),
        "water_mass_lb": _lb(water),
        "water_pct": rounded(water / weight_kg * 100) if water is not None and weight_kg else None,
        "bone_mass_lb": _lb(row.get("bone_mass")),
        "heart_rate": None if row.get("heart_rate") is None else round(float(row["heart_rate"])),
        "visceral_fat": rounded(row.get("visceral_fat")),
        "pulse_wave_velocity": rounded(row.get("pulse_wave_velocity")),
        "vascular_age": None if row.get("vascular_age") is None else round(float(row["vascular_age"])),
        "basal_metabolic_rate": None if row.get("basal_metabolic_rate") is None else round(float(row["basal_metabolic_rate"])),
        "metabolic_age": None if row.get("metabolic_age") is None else round(float(row["metabolic_age"])),
        "extracellular_water_lb": _lb(row.get("extracellular_water")),
        "intracellular_water_lb": _lb(row.get("intracellular_water")),
        "outlier": False,
    }


def _stdev(values: list[float]) -> float | None:
    if len(values) < 3:
        return None
    mean = sum(values) / len(values)
    return float((sum((v - mean) ** 2 for v in values) / (len(values) - 1)) ** 0.5)


def build_withings(groups: list[dict[str, Any]], today: date, now: datetime, height_m: float | None = None) -> dict[str, Any]:
    """Everything the widget shows, from raw getmeas groups: the latest weigh-in, seven day averages against the
    week before, a 90 day series with a smoothed trend, and whether the scale saw Anthony today."""
    rows = _day_rows(groups, now.tzinfo or local_tz())
    points = [_point(r) for r in rows]
    trend: float | None = None
    seen = 0
    for p in points:
        if p["weight_lb"] is None:
            p["trend_lb"] = rounded(trend)
            continue
        if trend is not None and seen >= OUTLIER_AFTER and abs(p["weight_lb"] - trend) > max(trend * OUTLIER_PCT / 100, OUTLIER_MIN_LB):
            p["outlier"] = True
            p["trend_lb"] = rounded(trend)
            continue
        trend = p["weight_lb"] if trend is None else trend + TREND_ALPHA * (p["weight_lb"] - trend)
        seen += 1
        p["trend_lb"] = rounded(trend)
    latest = points[-1] if points else None
    by_date = {p["date"]: p for p in points}
    height_m = next((float(r["height"]) for r in reversed(rows) if r.get("height")), height_m)
    noise_from = (today - timedelta(days=NOISE_DAYS)).isoformat()
    residuals = [
        float(p["weight_lb"]) - float(p["trend_lb"])
        for p in points
        if p["date"] >= noise_from and not p["outlier"] and p["weight_lb"] is not None and p["trend_lb"] is not None
    ]

    def window(start: int, end: int, key: str) -> float | None:
        """Mean of `key` over the days today-start .. today-end inclusive (start further back)."""
        values = []
        for back in range(end, start + 1):
            p = by_date.get((today - timedelta(days=back)).isoformat())
            if p and p.get(key) is not None:
                values.append(float(p[key]))
        return _mean(values)

    def window_valid(start: int, end: int) -> float | None:
        values = []
        for back in range(end, start + 1):
            p = by_date.get((today - timedelta(days=back)).isoformat())
            if p and p.get("weight_lb") is not None and not p["outlier"]:
                values.append(float(p["weight_lb"]))
        return _mean(values)

    avg7 = window_valid(6, 0)
    avg7_prev = window_valid(13, 7)
    fat7 = window(6, 0, "fat_pct")
    fat7_prev = window(13, 7, "fat_pct")
    series_from = (today - timedelta(days=SERIES_DAYS)).isoformat()
    series = [p for p in points if p["date"] >= series_from]

    def change(days: int) -> float | None:
        """Trend now against the trend `days` ago (the nearest weigh-in at or before that day, within a week)."""
        if latest is None or latest.get("trend_lb") is None:
            return None
        target = date.fromisoformat(latest["date"]) - timedelta(days=days)
        earlier = [p for p in points if p.get("trend_lb") is not None and target - timedelta(days=7) <= date.fromisoformat(p["date"]) <= target]
        if not earlier:
            return None
        return round(float(latest["trend_lb"]) - float(earlier[-1]["trend_lb"]), 1)

    return {
        "today": today.isoformat(),
        "has_data": latest is not None,
        "latest": latest,
        "latest_day": latest["date"] if latest else None,
        "weighed_today": bool(latest and latest["date"] == today.isoformat()),
        "days_since_weigh_in": (today - date.fromisoformat(latest["date"])).days if latest else None,
        "weigh_ins": len(points),
        "avg7_lb": avg7,
        "avg7_prev_lb": avg7_prev,
        "weekly_change_lb": round(avg7 - avg7_prev, 1) if avg7 is not None and avg7_prev is not None else None,
        "fat_avg7_pct": fat7,
        "fat_weekly_change_pct": round(fat7 - fat7_prev, 1) if fat7 is not None and fat7_prev is not None else None,
        "change_30d_lb": change(30),
        "change_90d_lb": change(90),
        "series": series,
        "series_days": SERIES_DAYS,
        "height_m": rounded(height_m, 2),
        "bmi": rounded(float(latest["weight_kg"]) / (height_m**2)) if latest and latest.get("weight_kg") and height_m else None,
        "daily_swing_lb": rounded(_stdev(residuals)),
        "outliers": sum(1 for p in points if p["outlier"]),
        "periods": {k: sum(1 for p in points if p["date"] >= series_from and p.get("period") == k) for k in ("morning", "afternoon", "evening")},
    }


class WithingsIntegration(OAuthIntegration):
    name = "withings"
    interval_seconds = 10 * 60
    required_env = ["WITHINGS_CLIENT_ID", "WITHINGS_CLIENT_SECRET"]
    auth_class = WithingsAuth

    _height_m: float | None = None
    _height_asked: date | None = None

    async def _page(self, client: httpx.AsyncClient, form: dict[str, str]) -> dict[str, Any]:
        resp = await request(client, "POST", MEASURE_URL, data=form, service="Withings", raise_on_auth=False)
        if resp.status_code >= 400:
            raise httpx.HTTPStatusError(f"{resp.status_code}", request=resp.request, response=resp)
        reply = resp.json()
        status = int(reply.get("status") or 0)
        if status == 401:
            raise AccessRejected(str(reply.get("error") or "invalid token")[:160])
        if status == 601:
            raise RuntimeError("Withings rate limit reached; it resets within a minute")
        if status != 0:
            raise RuntimeError(f"Withings answered status {status}: {str(reply.get('error') or '')[:120]}")
        body: dict[str, Any] = reply.get("body") or {}
        return body

    async def _height(self, client: httpx.AsyncClient, today: date) -> float | None:
        """Height is entered once, when the scale is set up, so it is asked for without a start date. At most once a
        day until it is known, and never a reason for the weigh-ins to fail."""
        if self._height_m is None and self._height_asked != today:
            self._height_asked = today
            try:
                body = await self._page(client, {"action": "getmeas", "meastypes": "4", "category": str(REAL_MEASURE)})
                found = sorted((g for g in body.get("measuregrps") or [] if _readings(g).get("height")), key=lambda g: int(g.get("date") or 0))
                self._height_m = _readings(found[-1])["height"] if found else None
            except Exception as exc:
                log.warning("Withings height lookup failed: %s", exc.__class__.__name__)
        return self._height_m

    async def fetch_with(self, token: str) -> dict[str, Any]:
        today = today_local()
        now = utcnow().astimezone(local_tz())
        start = datetime.combine(today - timedelta(days=HISTORY_DAYS), datetime.min.time(), tzinfo=local_tz())
        groups: list[dict[str, Any]] = []
        offset = 0
        async with make_client(timeout=20.0, headers=bearer_headers(token)) as client:
            for _ in range(20):
                body = await self._page(
                    client,
                    {
                        "action": "getmeas",
                        "meastypes": ",".join(str(t) for t in MEASURE_TYPES),
                        "category": str(REAL_MEASURE),
                        "startdate": str(int(start.timestamp())),
                        "enddate": str(int(now.timestamp()) + 60),
                        "offset": str(offset),
                    },
                )
                groups.extend(body.get("measuregrps") or [])
                if not body.get("more"):
                    break
                offset = int(body.get("offset") or 0)
            height_m = await self._height(client, today)
        return build_withings(groups, today, now, height_m)

    def mock(self) -> dict[str, Any]:
        groups: list[dict[str, Any]] = load_fixture("withings/measures.json")
        today = today_local()
        shift = (today - FIXTURE_ANCHOR).days * 86400
        shifted = [{**g, "date": int(g["date"]) + shift, "created": int(g.get("created") or g["date"]) + shift} for g in groups]
        # the mock scale is never behind: the newest weigh-in is this morning
        return build_withings(shifted, today, utcnow().astimezone(local_tz()), MOCK_HEIGHT_M)
