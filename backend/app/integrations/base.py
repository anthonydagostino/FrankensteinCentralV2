"""Integration contract and shared HTTP helpers."""

from __future__ import annotations

import asyncio
import json
import logging
import random
import ssl
from collections.abc import Awaitable, Coroutine, Iterable
from datetime import date, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Any

import httpx

from ..config_loader import DashboardConfig
from ..settings import Settings

log = logging.getLogger("frankenstein.integrations")

FIXTURES = Path(__file__).resolve().parent.parent / "fixtures"


class Degraded(Exception):
    """Raised by fetch() when only part of the data could be loaded."""

    def __init__(self, data: dict[str, Any], message: str) -> None:
        super().__init__(message)
        self.data = data
        self.message = message


class TokenRejected(Exception):
    """401 or 403 from a service: do not retry, tell the user to fix the token."""


class BaseIntegration:
    """Contract every integration follows. The scheduler calls fetch() (live) or mock() (fixtures) on interval_seconds."""

    name: str = "base"
    interval_seconds: int = 300
    required_env: list[str] = []  # env vars that must be non-empty for is_configured()

    def __init__(self, settings: Settings, config: DashboardConfig):
        self.settings = settings
        self.config = config

    def is_configured(self) -> bool:
        return all(bool(getattr(self.settings, var.lower(), "") or self.settings.env_value(var)) for var in self.required_env)

    def is_mocked(self) -> bool:
        return self.settings.is_mocked(self.name)

    def setup_hint(self) -> list[str]:
        return list(self.required_env)

    async def fetch(self) -> dict[str, Any]:  # pragma: no cover - overridden
        raise NotImplementedError

    def mock(self) -> dict[str, Any]:  # pragma: no cover - overridden
        raise NotImplementedError


def load_fixture(name: str) -> Any:
    """A fixture file under app/fixtures: parsed when .json, otherwise its text."""
    path = FIXTURES / name
    if path.suffix == ".json":
        return json.loads(path.read_text(encoding="utf-8"))
    return path.read_text(encoding="utf-8")


# --------------------------------------------------------------------------
# HTTP helpers
# --------------------------------------------------------------------------
DEFAULT_TIMEOUT = 10.0
CREDENTIAL_HEADERS = ("authorization", "x-plex-token")


@lru_cache
def tls_context(verify: bool = True) -> ssl.SSLContext:
    """One TLS context for the whole process: reading the certificate bundle takes longer than the rest of a client."""
    return httpx.create_ssl_context(verify=verify)


def make_client(timeout: float = DEFAULT_TIMEOUT, verify: bool = True, **kwargs: Any) -> httpx.AsyncClient:
    """httpx client with the project defaults (timeout, redirects followed, shared TLS context)."""
    return httpx.AsyncClient(timeout=timeout, follow_redirects=True, verify=tls_context(verify), **kwargs)


def bearer_headers(token: str, accept: str = "application/json") -> dict[str, str]:
    """Authorization and Accept headers for a bearer token API."""
    return {"Authorization": f"Bearer {token}", "Accept": accept}


def fresh(stamp: datetime, now: datetime, ttl_seconds: float) -> bool:
    """True while a cached value taken at `stamp` is younger than the TTL."""
    return (now - stamp).total_seconds() < ttl_seconds


def shift_date(value: str | None, delta: timedelta) -> str | None:
    """Re-base the date part of an ISO date or datetime string from a fixture by `delta`; unparsable input is returned as is."""
    if not value:
        return value
    try:
        d = date.fromisoformat(value[:10])
    except ValueError:
        return value
    return (d + delta).isoformat() + value[10:]


async def request(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    *,
    retries: int = 2,
    service: str = "service",
    raise_on_auth: bool = True,
    **kwargs: Any,
) -> httpx.Response:
    """Request with retries on 5xx and network errors.

    A 401/403 raises TokenRejected immediately, but only when the call carried credentials: an
    anonymous call (NWS, a locked down docker-socket-proxy endpoint) gets the response back so the
    caller can report the real status code. `raise_on_auth=False` hands a 401/403 back as well, for a
    caller that tells an expired token (401) from a scope it was not granted (403).
    """
    sent = {k.lower() for k in client.headers} | {k.lower() for k in (kwargs.get("headers") or {})}
    authed = any(h in sent for h in CREDENTIAL_HEADERS)
    last_exc: Exception | None = None
    for attempt in range(retries + 1):
        try:
            resp = await client.request(method, url, **kwargs)
        except httpx.TransportError as exc:
            last_exc = exc
            if attempt < retries:
                await asyncio.sleep(0.5 * (2**attempt) + random.random() * 0.3)
                continue
            raise ConnectionError(f"{service} unreachable: {exc.__class__.__name__}") from exc
        if authed and raise_on_auth and resp.status_code in (401, 403):
            raise TokenRejected(f"{service}: token rejected, regenerate it and update .env")
        if resp.status_code >= 500 and attempt < retries:
            last_exc = httpx.HTTPStatusError(f"{resp.status_code}", request=resp.request, response=resp)
            await asyncio.sleep(0.5 * (2**attempt) + random.random() * 0.3)
            continue
        return resp
    raise last_exc or RuntimeError(f"{service}: request failed")


def describe_error(exc: Exception, service: str = "service") -> str:
    """Short, secret free message for the envelope."""
    if isinstance(exc, TokenRejected):
        return str(exc)
    if isinstance(exc, Degraded):
        return exc.message
    if isinstance(exc, httpx.HTTPStatusError):
        return f"{service} returned HTTP {exc.response.status_code}"
    if isinstance(exc, httpx.TimeoutException):
        return f"{service} timed out"
    if isinstance(exc, httpx.TransportError):
        return f"{service} unreachable"
    if isinstance(exc, ConnectionError):
        return str(exc)
    text = f"{exc.__class__.__name__}: {exc}"
    return text[:200]


async def together(calls: Iterable[Coroutine[Any, Any, Any]], limit: int = 4) -> list[Any]:
    """The results of independent calls in order, at most `limit` running at once. If one raises, the others are
    canceled and finished before the error goes on, so nothing keeps using a client that is about to close."""
    coros = list(calls)
    gate = asyncio.Semaphore(limit)

    async def run(coro: Coroutine[Any, Any, Any]) -> Any:
        async with gate:
            return await coro

    tasks = [asyncio.create_task(run(c)) for c in coros]
    try:
        return list(await asyncio.gather(*tasks))
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        for coro in coros:
            coro.close()  # one that never got its turn; a finished one ignores this


async def attempt[T](label: str, call: Awaitable[T], errors: dict[str, str], default: T, service: str) -> T:
    """The call's result, or `default` with the reason noted under `label` when this part of a refresh fails."""
    try:
        return await call
    except Exception as exc:
        errors[label] = describe_error(exc, service)
        return default


def error_text(errors: dict[str, str], order: Iterable[str]) -> str:
    """The noted failures as one line, always in the same order however the calls finished."""
    return "; ".join(f"{label}: {errors[label]}" for label in order if label in errors)
