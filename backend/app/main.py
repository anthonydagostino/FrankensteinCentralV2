"""FastAPI application: API routes plus static SPA hosting."""

from __future__ import annotations

import logging
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request, Response
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.datastructures import MutableHeaders
from starlette.middleware.gzip import GZipMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from . import auth as authlib
from .cache import Cache
from .config_loader import ConfigError, get_benefits_catalog, get_dashboard_config
from .db import Database
from .integrations.calendar_ics import CalendarIntegration
from .integrations.docker_proxy import DockerIntegration
from .integrations.firefly import FireflyIntegration
from .integrations.home_assistant import HomeAssistantIntegration
from .integrations.lockin import LockInIntegration
from .integrations.mta import MTAIntegration
from .integrations.njtransit import NJTransitIntegration
from .integrations.oura import OuraIntegration
from .integrations.plex import PlexIntegration
from .integrations.probes import ProbesIntegration
from .integrations.vaultwarden import VaultwardenIntegration
from .integrations.weather import WeatherIntegration
from .integrations.withings import WithingsIntegration
from .logsetup import configure_logging, install_redaction
from .routes import auth as auth_routes
from .routes import benefits as benefits_routes
from .routes import brief as brief_routes
from .routes import bucket as bucket_routes
from .routes import city as city_routes
from .routes import finance as finance_routes
from .routes import fitness as fitness_routes
from .routes import health as health_routes
from .routes import homelab as homelab_routes
from .routes import llm as llm_routes
from .routes import location as location_routes
from .routes import milestones as milestones_routes
from .routes import modes as mode_routes
from .routes import modules as module_routes
from .routes import music as music_routes
from .routes import oura as oura_routes
from .routes import plans as plans_routes
from .routes import progress as progress_routes
from .routes import renewals as renewals_routes
from .routes import salary as salary_routes
from .routes import smarthome as smarthome_routes
from .routes import tasks as tasks_routes
from .routes import trips as trips_routes
from .routes import withings as withings_routes
from .settings import Settings, get_settings
from .state import AppState

log = logging.getLogger("frankenstein")

# Pages a KIOSK_TOKEN may open directly: the kiosk page and the glance view (both read only under the kiosk cookie).
KIOSK_PAGES = ("kiosk", "glance")


def build_state(settings: Settings | None = None, db_path: str | None = None) -> AppState:
    """Load config, open the database, and register every integration with the scheduler (not started yet)."""
    settings = settings or get_settings()
    try:
        config = get_dashboard_config()
        catalog = get_benefits_catalog()
    except ConfigError as exc:
        log.error("%s", exc)
        raise
    db = Database(db_path or settings.db_path)
    cache = Cache(db)
    state = AppState(settings, config, catalog, db, cache)
    ha = HomeAssistantIntegration(settings, config)
    state.add_music(ha)
    integrations = [
        WeatherIntegration(settings, config),
        CalendarIntegration(settings, config),
        FireflyIntegration(settings, config),
        PlexIntegration(settings, config, client_id_provider=state.plex_client_id),
        VaultwardenIntegration(settings, config),
        DockerIntegration(settings, config),
        LockInIntegration(settings, config),
        NJTransitIntegration(settings, config),
        MTAIntegration(settings, config),
        OuraIntegration(settings, config, db),
        WithingsIntegration(settings, config, db),
        ha,
        ProbesIntegration(settings, config),
    ]
    for integration in integrations:
        state.integrations[integration.name] = integration
        state.scheduler.register(integration)
    state.scheduler.on_success("firefly", state.invalidate_benefits)
    state.scheduler.on_success("firefly", state.record_balances)
    state.scheduler.on_success("smarthome", state.record_energy)
    for source in ("oura", "lockin", "firefly"):
        state.scheduler.on_success(source, state.progress.record)
    state.scheduler.on_success("calendar", state.modes.on_calendar_sync)
    # planned trips read the destination forecast through the weather integration and refresh it with it
    state.plans.weather = state.integrations.get("weather")
    state.scheduler.on_success("weather", state.warm_trip_weather)
    return state


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    configure_logging()
    settings = get_settings()
    install_redaction(settings.secret_values())
    try:
        state = build_state(settings)
    except ConfigError:
        sys.exit(1)
    app.state.fc = state
    if not authlib.password_configured(settings):
        log.warning("DASHBOARD_PASSWORD_HASH is empty: any password is accepted. Generate one with python -m app.hash_password")
    if settings.secret_key.startswith("change-me"):
        log.warning("SECRET_KEY is the default value. Set a long random string in .env")
    log.info(
        "FrankensteinCentral starting (mock_mode=%s, tz=%s, integrations=%s)",
        settings.mock_mode,
        state.config.timezone,
        ",".join(f"{n}:{'mock' if i.is_mocked() else ('live' if i.is_configured() else 'off')}" for n, i in state.integrations.items()),
    )
    await state.scheduler.start()
    state.modes.evaluate("startup")
    state.spawn(state.modes.loop())
    state.spawn(state.music.loop())
    if state.sync_configured():
        state.spawn(state.sync_loop())
        log.info("daily bank import scheduled at %s local time", settings.firefly_sync_at)
    if state.brief_push_configured():
        state.spawn(state.brief_loop())
        log.info("daily brief push scheduled at %s local time", settings.brief_at)
    if state.weekly_push_configured():
        state.spawn(state.weekly_loop())
        log.info("Sunday reset push scheduled at %s local time", settings.weekly_at)
    if state.interest_configured():
        state.spawn(state.interest_loop())
        log.info("monthly %s interest scheduled for the day before month end at %s", settings.interest_account, settings.interest_post_at)
    try:
        yield
    finally:
        await state.scheduler.stop()
        state.db.close()


app = FastAPI(title="FrankensteinCentral", docs_url=None, redoc_url=None, lifespan=lifespan)
for _routes in (
    health_routes,
    auth_routes,
    module_routes,
    finance_routes,
    benefits_routes,
    bucket_routes,
    tasks_routes,
    trips_routes,
    plans_routes,
    renewals_routes,
    homelab_routes,
    salary_routes,
    milestones_routes,
    brief_routes,
    oura_routes,
    withings_routes,
    fitness_routes,
    llm_routes,
    mode_routes,
    location_routes,
    city_routes,
    smarthome_routes,
    progress_routes,
    music_routes,
):
    app.include_router(_routes.router)


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception) -> JSONResponse:
    log.exception("unhandled error on %s", request.url.path)
    return JSONResponse({"detail": f"Internal error: {exc.__class__.__name__}"}, status_code=500)


class SecurityHeaders:
    """Conservative headers for a same-origin app: no framing, no MIME sniffing, API responses never cached.
    Plain ASGI rather than `@app.middleware`, which would wrap every response, the chat stream included, in a task."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        async def with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers.setdefault("X-Content-Type-Options", "nosniff")
                headers.setdefault("X-Frame-Options", "DENY")
                headers.setdefault("Referrer-Policy", "same-origin")
                if scope["path"].startswith("/api/"):
                    headers.setdefault("Cache-Control", "no-store")
            await send(message)

        await self.app(scope, receive, with_headers if scope["type"] == "http" else send)


app.add_middleware(SecurityHeaders)


# The chat streams word by word and compression would hold words back; images, fonts and the street map are compressed already.
UNCOMPRESSED = ("/api/llm/chat", "/api/plex/image", "/api/smart-home/camera/", "/api/city/map", "/api/city/places", "/globe/")


class Compress(GZipMiddleware):
    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and (scope["path"].startswith(UNCOMPRESSED) or scope["path"].endswith(".woff2")):
            await self.app(scope, receive, send)
        else:
            await super().__call__(scope, receive, send)


app.add_middleware(Compress, minimum_size=1000, compresslevel=5)


class CachedFiles(StaticFiles):
    """Static files the browser may keep. Only files that exist get the header, never a 404."""

    def __init__(self, directory: Path, cache_control: str) -> None:
        super().__init__(directory=directory)
        self.cache_control = cache_control

    def file_response(self, *args: Any, **kwargs: Any) -> Response:
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = self.cache_control
        return response


def mount_static(application: FastAPI) -> None:
    settings = get_settings()
    static_dir: Path = settings.static_dir.resolve()
    index = static_dir / "index.html"
    if (static_dir / "assets").exists():
        # the names carry a hash of the content, so a file never changes under its name
        application.mount("/assets", CachedFiles(static_dir / "assets", "public, max-age=31536000, immutable"), name="assets")
    if (static_dir / "globe").exists():
        application.mount("/globe", CachedFiles(static_dir / "globe", "public, max-age=604800"), name="globe")

    @application.get("/{full_path:path}", include_in_schema=False)
    async def spa(full_path: str, request: Request) -> Response:
        if full_path.startswith("api/"):
            return JSONResponse({"detail": "Not found"}, status_code=404)
        candidate = (static_dir / full_path).resolve()
        if full_path and candidate.is_relative_to(static_dir) and candidate.is_file():
            return FileResponse(candidate)
        page = full_path.rstrip("/")
        if page == "add" and (static_dir / "add.html").is_file():
            # the phone app is a small page of its own (frontend/add.html), kept offline by its service worker
            return FileResponse(static_dir / "add.html", headers={"Cache-Control": "no-cache"})
        if page in KIOSK_PAGES and "token" in request.query_params:
            # /kiosk?token=... or /glance?token=... sets the read-only kiosk cookie and drops the token from
            # the URL, so an always-on monitor needs one URL and no keyboard. This does not need the built
            # frontend, so it runs before the index check.
            token = request.query_params.get("token")
            if authlib.kiosk_token_valid(token):
                response = RedirectResponse(f"/{page}", status_code=303)
                authlib.set_kiosk_cookie(request, response)
                return response
        if not index.exists():
            return JSONResponse({"detail": "Frontend not built. Run npm run build in frontend/."}, status_code=503)
        # index.html must revalidate so a new build reaches the kiosk; the mounts above set their own caching
        return FileResponse(index, headers={"Cache-Control": "no-cache"})


mount_static(app)
