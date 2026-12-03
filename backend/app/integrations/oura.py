"""Oura ring: sleep, readiness, activity, stress, SpO2, resilience, vitals and the ring battery, from the v2 API.

Read only. Oura retired personal access tokens in December 2025, so this is an OAuth2 client: the dashboard sends
Anthony to cloud.ouraring.com once (routes/oura.py), stores the token pair in the settings table, and refreshes it
itself. Refresh tokens are single use, so the new pair is written before anything else happens. Gen3 and newer
rings need an active Oura Membership for the API to return data.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import secrets
from datetime import date, datetime, timedelta
from typing import Any

import httpx

from ..config_loader import DashboardConfig
from ..db import Database
from ..logsetup import redact_text
from ..settings import Settings
from ..util import iso, local_tz, parse_iso, today_local, utcnow
from .base import BaseIntegration, Degraded, TokenRejected, bearer_headers, describe_error, load_fixture, make_client, request, shift_date

log = logging.getLogger("frankenstein.oura")

API = "https://api.ouraring.com"
AUTHORIZE_URL = "https://cloud.ouraring.com/oauth/authorize"
TOKEN_URL = "https://api.ouraring.com/oauth/token"  # noqa: S105 - an endpoint, not a credential
SCOPES = "daily heartrate workout spo2 heart_health stress"  # stress covers daily_stress and daily_resilience
TOKENS_KEY = "oura_tokens"
PENDING_KEY = "oura_oauth_pending"
HISTORY_DAYS = 14
CORE = frozenset({"daily_sleep", "daily_readiness", "daily_activity", "sleep"})
REFRESH_MARGIN = timedelta(minutes=5)
FIXTURE_ANCHOR = date(2026, 11, 30)


class NotConnected(Exception):
    """No token pair is stored: Oura has not been connected (or was disconnected) in Settings."""


class ScopeMissing(Exception):
    """A collection answered 403: its scope was not granted when Oura asked for consent."""


class AccessRejected(Exception):
    """A collection answered 401: the access token is not accepted. One refresh is tried before giving up."""


# ------------------------------------------------------------------------- OAuth
def pkce_pair() -> tuple[str, str]:
    """(code_verifier, code_challenge) per RFC 7636 with S256."""
    verifier = secrets.token_urlsafe(64)[:96]
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    return verifier, challenge


class OuraAuth:
    """Token storage and refresh. Lives on the integration so the routes and the fetch share one view of the pair."""

    def __init__(self, settings: Settings, db: Database) -> None:
        self.settings = settings
        self.db = db

    def tokens(self) -> dict[str, Any] | None:
        try:
            data = json.loads(self.db.get_setting(TOKENS_KEY) or "null")
        except ValueError:
            return None
        return data if isinstance(data, dict) and data.get("access_token") and data.get("refresh_token") else None

    def save_tokens(self, body: dict[str, Any]) -> dict[str, Any]:
        expires_in = int(body.get("expires_in") or 0)
        pair = {
            "access_token": str(body["access_token"]),
            "refresh_token": str(body["refresh_token"]),
            "expires_at": iso(utcnow() + timedelta(seconds=expires_in)) if expires_in else None,
            "connected_at": iso(utcnow()),
        }
        self.db.set_setting(TOKENS_KEY, json.dumps(pair))
        return pair

    def clear(self) -> None:
        self.db.execute("DELETE FROM settings WHERE key IN (?, ?)", (TOKENS_KEY, PENDING_KEY))

    def connected(self) -> bool:
        return self.tokens() is not None

    def status(self) -> dict[str, Any]:
        pair = self.tokens()
        return {
            "configured": bool(self.settings.oura_client_id and self.settings.oura_client_secret),
            "connected": pair is not None,
            "connected_at": pair.get("connected_at") if pair else None,
            "expires_at": pair.get("expires_at") if pair else None,
        }

    def begin(self, redirect_uri: str) -> str:
        """Store state and PKCE verifier for one authorization and return the URL to send the browser to."""
        state = secrets.token_urlsafe(24)
        verifier, challenge = pkce_pair()
        self.db.set_setting(PENDING_KEY, json.dumps({"state": state, "verifier": verifier, "redirect_uri": redirect_uri, "at": iso(utcnow())}))
        params = {
            "response_type": "code",
            "client_id": self.settings.oura_client_id,
            "redirect_uri": redirect_uri,
            "scope": SCOPES,
            "state": state,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        }
        return str(httpx.URL(AUTHORIZE_URL, params=params))

    def pending(self) -> dict[str, Any] | None:
        try:
            data = json.loads(self.db.get_setting(PENDING_KEY) or "null")
        except ValueError:
            return None
        if not isinstance(data, dict):
            return None
        started = parse_iso(data.get("at"))
        if started is None or utcnow() - started > timedelta(minutes=15):
            return None
        return data

    async def exchange(self, code: str, state: str) -> dict[str, Any]:
        """Finish the authorization: the state must match the pending one; the code becomes the first token pair."""
        pend = self.pending()
        if pend is None or not secrets.compare_digest(str(pend.get("state")), state):
            raise PermissionError("Oura sign-in did not match the one this dashboard started; try Connect again")
        form = {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": pend["redirect_uri"],
            "client_id": self.settings.oura_client_id,
            "client_secret": self.settings.oura_client_secret,
            "code_verifier": pend["verifier"],
        }
        body = await self._token_request(form)
        self.db.execute("DELETE FROM settings WHERE key = ?", (PENDING_KEY,))
        return self.save_tokens(body)

    async def access_token(self) -> str:
        """A valid access token, refreshed when it is within five minutes of expiring."""
        pair = self.tokens()
        if pair is None:
            raise NotConnected
        expires = parse_iso(pair.get("expires_at"))
        if expires is None or expires - utcnow() > REFRESH_MARGIN:
            return str(pair["access_token"])
        return await self.refresh(pair)

    async def refresh(self, pair: dict[str, Any]) -> str:
        form = {
            "grant_type": "refresh_token",
            "refresh_token": pair["refresh_token"],
            "client_id": self.settings.oura_client_id,
            "client_secret": self.settings.oura_client_secret,
        }
        try:
            body = await self._token_request(form)
        except TokenRejected:
            # the refresh token was used or revoked: the pair is dead and Anthony must connect again
            self.clear()
            raise
        return str(self.save_tokens(body)["access_token"])

    async def _token_request(self, form: dict[str, str]) -> dict[str, Any]:
        async with make_client(timeout=20.0) as client:
            resp = await client.post(TOKEN_URL, data=form, headers={"Accept": "application/json"})
        if resp.status_code in (400, 401, 403):
            raise TokenRejected("Oura rejected the sign-in; reconnect Oura in Settings")
        if resp.status_code >= 400:
            raise httpx.HTTPStatusError(f"{resp.status_code}", request=resp.request, response=resp)
        body: dict[str, Any] = resp.json()
        if not body.get("access_token") or not body.get("refresh_token"):
            raise ValueError("Oura's token reply had no tokens")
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


class OuraIntegration(BaseIntegration):
    name = "oura"
    interval_seconds = 10 * 60
    required_env = ["OURA_CLIENT_ID", "OURA_CLIENT_SECRET"]

    def __init__(self, settings: Settings, config: DashboardConfig, db: Database) -> None:
        super().__init__(settings, config)
        self.auth = OuraAuth(settings, db)

    def is_configured(self) -> bool:
        return super().is_configured() and self.auth.connected()

    def setup_hint(self) -> list[str]:
        if not super().is_configured():
            return list(self.required_env)
        return ["Connect Oura in Settings"]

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

    async def fetch(self) -> dict[str, Any]:
        token = await self.auth.access_token()
        try:
            return await self._fetch_with(token)
        except AccessRejected as first:
            # the access token was refused: refresh once (Oura's refresh tokens are single use, the new pair is
            # stored by refresh()); a refused refresh clears the pair and asks for Connect again
            pair = self.auth.tokens()
            if pair is None:
                raise TokenRejected("Oura no longer accepts the sign-in; press Connect Oura in Settings") from first
            log.warning("Oura refused the access token (%s); refreshing once", redact_text(str(first)))
            try:
                token = await self.auth.refresh(pair)
            except TokenRejected as exc:
                raise TokenRejected(f"Oura no longer accepts the sign-in ({redact_text(str(first))[:100]}); press Connect Oura in Settings") from exc
            try:
                return await self._fetch_with(token)
            except AccessRejected as second:
                self.auth.clear()
                raise TokenRejected(f"Oura refuses a freshly refreshed token ({redact_text(str(second))[:100]}); press Connect Oura in Settings") from second

    async def _fetch_with(self, token: str) -> dict[str, Any]:
        today = today_local()
        now = utcnow()
        start = (today - timedelta(days=HISTORY_DAYS)).isoformat()
        end = (today + timedelta(days=1)).isoformat()
        raw: dict[str, list[dict[str, Any]]] = {}
        errors: list[str] = []
        async with make_client(timeout=20.0, headers=bearer_headers(token)) as client:
            for path in (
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
            ):
                try:
                    raw[path] = await self._get(client, path, start_date=start, end_date=end)
                except TokenRejected:
                    raise
                except AccessRejected as exc:
                    # Oura answers 401, not 403, for a collection the token is not allowed (resilience on some
                    # accounts); only the core collections speak for the token itself
                    if path in CORE:
                        raise
                    raw[path] = []
                    errors.append(f"{path}: not available to this account ({redact_text(str(exc))[:60]})")
                except ScopeMissing as exc:
                    raw[path] = []
                    errors.append(str(exc))
                except Exception as exc:
                    raw[path] = []
                    errors.append(f"{path}: {describe_error(exc, 'Oura')}")
            try:
                raw["ring_battery_level"] = await self._get(client, "ring_battery_level", latest="true")
            except TokenRejected:
                raise
            except Exception as exc:
                raw["ring_battery_level"] = []
                errors.append(f"ring_battery_level: {describe_error(exc, 'Oura')}")
        failed = {e.split(":")[0] for e in errors}
        if failed >= CORE:
            raise RuntimeError("; ".join(errors))
        data = build_oura(raw, today, now)
        if errors:
            raise Degraded(data, "; ".join(errors))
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
