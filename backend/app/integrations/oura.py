"""Oura ring: sleep, readiness, activity, stress, SpO2, resilience, vitals and the ring battery, from the v2 API.

Read only. Oura retired personal access tokens in December 2025, so the sign-in is OAuth2 with PKCE (see oauth.py),
and its refresh tokens are single use. Gen3 and newer rings need an active Oura Membership for the API to return data.
"""

from __future__ import annotations

import base64
import hashlib
import secrets
from datetime import date, datetime, timedelta
from typing import Any

import httpx

from ..logsetup import redact_text
from ..util import iso, local_tz, today_local, utcnow
from .base import Degraded, TokenRejected, bearer_headers, describe_error, load_fixture, make_client, request, shift_date, together
from .oauth import AccessRejected, OAuthClient, OAuthIntegration, post_form

API = "https://api.ouraring.com"
AUTHORIZE_URL = "https://cloud.ouraring.com/oauth/authorize"
TOKEN_URL = "https://api.ouraring.com/oauth/token"  # noqa: S105 - an endpoint, not a credential
SCOPES = "daily heartrate workout spo2 heart_health stress"  # stress covers daily_stress and daily_resilience
HISTORY_DAYS = 14
CORE = frozenset({"daily_sleep", "daily_readiness", "daily_activity", "sleep"})
FIXTURE_ANCHOR = date(2026, 11, 30)


COLLECTIONS = (
    "daily_sleep",
    "daily_readiness",
    "daily_activity",
    "sleep",
    "daily_stress",
    "daily_spo2",
    "daily_resilience",
    "workout",
    "vO2_max",
    "daily_cardiovascular_age",
    "ring_battery_level",
)


class ScopeMissing(Exception):
    """A collection answered 403: its scope was not granted when Oura asked for consent."""


# ------------------------------------------------------------------------- OAuth
def pkce_pair() -> tuple[str, str]:
    """(code_verifier, code_challenge) per RFC 7636 with S256."""
    verifier = secrets.token_urlsafe(64)[:96]
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    return verifier, challenge


def oauth_error(resp: httpx.Response) -> str:
    """The `error` code of an OAuth error reply (RFC 6749), or an empty string."""
    try:
        body = resp.json()
    except ValueError:
        return ""
    return str(body.get("error") or "") if isinstance(body, dict) else ""


class OuraAuth(OAuthClient):
    name = "oura"
    label = "Oura"
    authorize_url = AUTHORIZE_URL
    scopes = SCOPES

    def authorize_extra(self) -> tuple[dict[str, str], dict[str, str]]:
        verifier, challenge = pkce_pair()
        return {"code_challenge": challenge, "code_challenge_method": "S256"}, {"verifier": verifier}

    def exchange_extra(self, pending: dict[str, Any]) -> dict[str, str]:
        return {"code_verifier": pending["verifier"]}

    async def token_request(self, form: dict[str, str]) -> dict[str, Any]:
        resp = await post_form(TOKEN_URL, form)
        if resp.status_code in (400, 401, 403):
            # a refused client id or secret is a mistake in .env: the stored sign-in is fine and must not be thrown away
            if oauth_error(resp) in ("invalid_client", "unauthorized_client"):
                raise PermissionError("Oura refused the client id or secret; check OURA_CLIENT_ID and OURA_CLIENT_SECRET in .env")
            raise TokenRejected("Oura rejected the sign-in; reconnect Oura in Settings")
        if resp.status_code >= 400:
            raise httpx.HTTPStatusError(f"{resp.status_code}", request=resp.request, response=resp)
        body: dict[str, Any] = resp.json()
        return body


# ------------------------------------------------------------------------- data
def _secs_to_min(value: Any) -> int | None:
    return None if value is None else round(float(value) / 60)


def _pick_night(rows: list[dict[str, Any]], day: str) -> dict[str, Any] | None:
    """The main sleep period for `day`: long_sleep first, then sleep, never naps or rest."""
    for wanted in ("long_sleep", "sleep"):
        for r in rows:
            if r.get("day") == day and r.get("type") == wanted:
                return r
    return None


def build_oura(raw: dict[str, list[dict[str, Any]]], today: date, now: datetime) -> dict[str, Any]:
    """Turn the raw endpoint lists into the dashboard shape: today's numbers plus a HISTORY_DAYS series."""

    def by_day(rows: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
        return {r["day"]: r for r in rows if r.get("day")}

    sleep_scores = by_day(raw.get("daily_sleep", []))
    readiness = by_day(raw.get("daily_readiness", []))
    activity = by_day(raw.get("daily_activity", []))
    stress = by_day(raw.get("daily_stress", []))
    spo2 = by_day(raw.get("daily_spo2", []))
    resilience = by_day(raw.get("daily_resilience", []))
    nights = raw.get("sleep", [])

    # "today" for Oura is the day the night ended; before the ring syncs, yesterday is the newest complete day
    latest_day = max([d for d in list(sleep_scores) + list(readiness) if d <= today.isoformat()] or [today.isoformat()])
    night = _pick_night(nights, latest_day)
    ds = sleep_scores.get(latest_day)
    dr = readiness.get(latest_day)
    da = activity.get(today.isoformat()) or activity.get(latest_day)
    st = stress.get(latest_day)
    sp = spo2.get(latest_day)
    rs = resilience.get(latest_day)

    def night_out(n: dict[str, Any] | None) -> dict[str, Any] | None:
        if n is None:
            return None
        return {
            "day": n.get("day"),
            "type": n.get("type"),
            "bedtime_start": n.get("bedtime_start"),
            "bedtime_end": n.get("bedtime_end"),
            "total_sleep_min": _secs_to_min(n.get("total_sleep_duration")),
            "time_in_bed_min": _secs_to_min(n.get("time_in_bed")),
            "deep_min": _secs_to_min(n.get("deep_sleep_duration")),
            "rem_min": _secs_to_min(n.get("rem_sleep_duration")),
            "light_min": _secs_to_min(n.get("light_sleep_duration")),
            "awake_min": _secs_to_min(n.get("awake_time")),
            "latency_min": _secs_to_min(n.get("latency")),
            "efficiency": n.get("efficiency"),
            "average_hrv": n.get("average_hrv"),
            "average_heart_rate": n.get("average_heart_rate"),
            "lowest_heart_rate": n.get("lowest_heart_rate"),
            "average_breath": n.get("average_breath"),
            "restless_periods": n.get("restless_periods"),
        }

    series = []
    for i in range(HISTORY_DAYS - 1, -1, -1):
        d = (today - timedelta(days=i)).isoformat()
        n = _pick_night(nights, d)
        series.append(
            {
                "day": d,
                "sleep_score": (sleep_scores.get(d) or {}).get("score"),
                "readiness_score": (readiness.get(d) or {}).get("score"),
                "activity_score": (activity.get(d) or {}).get("score"),
                "steps": (activity.get(d) or {}).get("steps"),
                "total_sleep_min": _secs_to_min(n.get("total_sleep_duration")) if n else None,
                "average_hrv": n.get("average_hrv") if n else None,
                "lowest_heart_rate": n.get("lowest_heart_rate") if n else None,
                "average_breath": n.get("average_breath") if n else None,
                "temperature_deviation": (readiness.get(d) or {}).get("temperature_deviation"),
            }
        )

    workouts = [
        {
            "activity": w.get("activity"),
            "label": w.get("label"),
            "day": w.get("day"),
            "start": w.get("start_datetime"),
            "end": w.get("end_datetime"),
            "calories": w.get("calories"),
            "distance_m": w.get("distance"),
            "intensity": w.get("intensity"),
            "source": w.get("source"),
        }
        for w in sorted(raw.get("workout", []), key=lambda w: str(w.get("start_datetime") or ""), reverse=True)
        if w.get("day") and w["day"] >= (today - timedelta(days=7)).isoformat()
    ]
    battery_rows = raw.get("ring_battery_level", [])
    battery = max(battery_rows, key=lambda b: str(b.get("timestamp") or ""), default=None)
    vo2 = max(raw.get("vO2_max", []), key=lambda v: str(v.get("day") or ""), default=None)
    cardio = max([c for c in raw.get("daily_cardiovascular_age", []) if c.get("vascular_age") is not None], key=lambda c: str(c.get("day") or ""), default=None)
    synced_today = latest_day == today.isoformat()
    nights_in_window = sum(1 for n in nights if n.get("type") in ("long_sleep", "sleep"))
    return {
        "today": today.isoformat(),
        "latest_day": latest_day,
        "synced_today": synced_today,
        "nights_in_window": nights_in_window,
        "has_data": bool(ds or dr or da or night),
        "sleep": {"score": ds.get("score") if ds else None, "contributors": (ds.get("contributors") if ds else None) or {}, "night": night_out(night)}
        if ds or night
        else None,
        "readiness": {
            "score": dr.get("score"),
            "contributors": dr.get("contributors") or {},
            "temperature_deviation": dr.get("temperature_deviation"),
            "temperature_trend_deviation": dr.get("temperature_trend_deviation"),
        }
        if dr
        else None,
        "activity": {
            "day": da.get("day"),
            "score": da.get("score"),
            "steps": da.get("steps"),
            "active_calories": da.get("active_calories"),
            "total_calories": da.get("total_calories"),
            "target_calories": da.get("target_calories"),
            "walking_km": round(float(da.get("equivalent_walking_distance") or 0) / 1000, 1),
            "high_min": _secs_to_min(da.get("high_activity_time")),
            "medium_min": _secs_to_min(da.get("medium_activity_time")),
            "low_min": _secs_to_min(da.get("low_activity_time")),
            "sedentary_min": _secs_to_min(da.get("sedentary_time")),
            "inactivity_alerts": da.get("inactivity_alerts"),
            "contributors": da.get("contributors") or {},
        }
        if da
        else None,
        "stress": {
            "day_summary": st.get("day_summary"),
            "stress_min": _secs_to_min(st.get("stress_high")),
            "recovery_min": _secs_to_min(st.get("recovery_high")),
        }
        if st
        else None,
        "spo2": {"average": (sp.get("spo2_percentage") or {}).get("average"), "breathing_disturbance_index": sp.get("breathing_disturbance_index")}
        if sp
        else None,
        "resilience": {"level": rs.get("level"), "contributors": rs.get("contributors") or {}} if rs else None,
        "vo2_max": {"value": vo2.get("vo2_max"), "day": vo2.get("day")} if vo2 else None,
        "cardio_age": {"vascular_age": cardio.get("vascular_age"), "day": cardio.get("day")} if cardio else None,
        "battery": {"level": battery.get("level"), "charging": bool(battery.get("charging")), "at": battery.get("timestamp")} if battery else None,
        "workouts": workouts[:10],
        "series": series,
        "generated_at": iso(now),
    }


class OuraIntegration(OAuthIntegration):
    name = "oura"
    interval_seconds = 10 * 60
    required_env = ["OURA_CLIENT_ID", "OURA_CLIENT_SECRET"]
    auth_class = OuraAuth

    async def _get(self, client: httpx.AsyncClient, path: str, **params: str) -> list[dict[str, Any]]:
        """One collection, following next_token pages. 401 means the token is dead (the pair is cleared so Settings
        shows Connect again); 403 means this collection's scope was not granted and only it is skipped."""
        out: list[dict[str, Any]] = []
        query: dict[str, str] = dict(params)
        for _ in range(10):
            resp = await request(client, "GET", f"{API}/v2/usercollection/{path}", params=query, service="Oura", raise_on_auth=False)
            if resp.status_code == 401:
                raise AccessRejected(resp.text[:160])
            if resp.status_code == 403:
                raise ScopeMissing(f"{path}: not granted on Oura's consent screen (disconnect and connect again to grant it)")
            if resp.status_code == 426:
                raise RuntimeError("Oura needs an active Oura Membership for API data")
            if resp.status_code == 429:
                raise RuntimeError("Oura rate limit reached; it resets within five minutes")
            if resp.status_code >= 400:
                raise httpx.HTTPStatusError(f"{resp.status_code}", request=resp.request, response=resp)
            body = resp.json()
            out.extend(body.get("data") or [])
            nxt = body.get("next_token")
            if not nxt:
                break
            query = {**params, "next_token": str(nxt)}
        return out

    async def fetch_with(self, token: str) -> dict[str, Any]:
        today = today_local()
        now = utcnow()
        start = (today - timedelta(days=HISTORY_DAYS)).isoformat()
        end = (today + timedelta(days=1)).isoformat()
        errors: dict[str, str] = {}

        async def read(client: httpx.AsyncClient, path: str) -> list[dict[str, Any]]:
            """One collection, or [] with the reason noted. A dead token raises: every other call would fail too."""
            params = {"latest": "true"} if path == "ring_battery_level" else {"start_date": start, "end_date": end}
            try:
                return await self._get(client, path, **params)
            except TokenRejected:
                raise
            except AccessRejected as exc:
                # Oura answers 401, not 403, for a collection the token is not allowed (resilience on some
                # accounts); only the core collections speak for the token itself
                if path in CORE:
                    raise
                errors[path] = f"{path}: not available to this account ({redact_text(str(exc))[:60]})"
            except ScopeMissing as exc:
                errors[path] = str(exc)
            except Exception as exc:
                errors[path] = f"{path}: {describe_error(exc, 'Oura')}"
            return []

        async with make_client(timeout=20.0, headers=bearer_headers(token)) as client:
            # a few at a time: Oura limits how many requests it takes in five minutes
            rows = await together((read(client, path) for path in COLLECTIONS), limit=3)
        raw = dict(zip(COLLECTIONS, rows, strict=True))
        message = "; ".join(errors[path] for path in COLLECTIONS if path in errors)
        if errors.keys() >= CORE:
            raise RuntimeError(message)
        data = build_oura(raw, today, now)
        if errors:
            raise Degraded(data, message)
        return data

    def mock(self) -> dict[str, Any]:
        fx = load_fixture("oura/oura.json")
        today = today_local()
        delta = today - FIXTURE_ANCHOR
        shifted: dict[str, list[dict[str, Any]]] = {}
        for path, rows in fx.items():
            shifted[path] = [
                {
                    **r,
                    **{
                        k: shift_date(r.get(k), delta)
                        for k in ("day", "timestamp", "bedtime_start", "bedtime_end", "start_datetime", "end_datetime")
                        if r.get(k)
                    },
                }
                for r in rows
            ]
        # the mock ring is never behind: the newest night is "today"
        return build_oura(shifted, today, utcnow().astimezone(local_tz()))
