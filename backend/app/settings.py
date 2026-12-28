"""Application settings read from the environment and the repository .env file."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# backend/app/settings.py -> app -> backend -> repository root
ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = Path(os.environ.get("FC_ENV_FILE") or ROOT / ".env")  # the tests point it away from a real one

# Load .env into os.environ so YAML config can reference arbitrary env var names
# (for example calendar feeds). Existing process environment always wins.
load_dotenv(ENV_FILE, override=False)


def _no_comment(value: str) -> str:
    """Docker Compose hands `KEY=   # note` over as the value "# note". No setting starts with a "#", so that is empty."""
    return "" if value.lstrip().startswith("#") else value


def _first_existing(*candidates: Path) -> Path:
    for c in candidates:
        if c.exists():
            return c
    return candidates[0]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=str(ENV_FILE), extra="ignore", case_sensitive=False)

    # Core
    app_port: int = 8000
    tz: str = "America/New_York"
    mock_mode: bool = True
    secret_key: str = "change-me-to-a-long-random-string"  # noqa: S105 - placeholder; auth.signing_key replaces it
    dashboard_password_hash: str = ""
    kiosk_token: str = ""
    session_days: int = 30

    # Per integration mock overrides (None means follow mock_mode)
    mock_weather: bool | None = None
    mock_calendar: bool | None = None
    mock_firefly: bool | None = None
    mock_plex: bool | None = None
    mock_vault: bool | None = None
    mock_docker: bool | None = None
    mock_lockin: bool | None = None
    mock_transit: bool | None = None
    mock_oura: bool | None = None
    mock_subway: bool | None = None
    mock_llm: bool | None = None
    mock_trips: bool | None = None
    mock_withings: bool | None = None
    mock_smarthome: bool | None = None

    # Weather
    nws_user_agent: str = "(FrankensteinCentral, your-email@example.com)"

    # Calendar (feeds can reference any env var; these two are the defaults)
    gcal_ics_primary: str = ""
    gcal_ics_second: str = ""

    # Firefly III
    firefly_url: str = ""
    firefly_vanity_url: str = ""
    firefly_token: str = ""
    firefly_writeback_tags: bool = False
    firefly_importer_url: str = ""
    firefly_importer_secret: str = ""
    firefly_importer_dir: str = "/import"
    # One importer configuration JSON to upload instead (the data importer's /autoupload): the path as seen inside
    # this container, for example /app/config/firefly-import.json with the file dropped in config/. Set, it wins.
    firefly_import_config: str = ""
    # Daily automatic import, local time "HH:MM"; empty disables. The importer is asked once a day and Firefly is
    # re-read 90 seconds later, the same as pressing Sync now.
    firefly_sync_at: str = "06:10"
    # Monthly savings interest, posted the day before the last day of each month at INTEREST_POST_AT local time.
    # The APY is looked up with INTEREST_SEARCH on DuckDuckGo then Bing; INTEREST_APY (percent) is the fallback
    # when search fails and no rate has worked before. Empty INTEREST_ACCOUNT turns it off.
    interest_account: str = "Marcus"
    interest_revenue: str = "Marcus Interest"
    interest_search: str = "Marcus by Goldman Sachs online savings account APY"
    interest_apy: str = ""
    interest_post_at: str = "09:00"

    # Plex
    plex_url: str = ""
    plex_token: str = ""
    plex_public_url: str = "https://app.plex.tv/desktop"
    plex_server_name: str = ""  # pick a specific server from plex.tv discovery; empty picks owned first, then first shared
    plex_client: str = "web"  # "web" links to Plex Web at PLEX_PUBLIC_URL; "plezy" opens the Plezy app through plezy:// links

    # Vaultwarden
    vaultwarden_url: str = ""
    vaultwarden_public_url: str = ""
    vaultwarden_backup_dir: str = ""
    # Vaultwarden often serves its own TLS with a self signed certificate on the LAN. False accepts any
    # certificate for VAULTWARDEN_URL only; the health check sends no credentials, so nothing is exposed.
    vaultwarden_verify_tls: bool = True

    # Lock-In (training tracker)
    lockin_url: str = ""
    lockin_token: str = ""
    lockin_public_url: str = ""

    # NJ Transit rail (developer account at developer.njtransit.com; stations by name as njtransit.com spells them, or two letter code)
    njt_username: str = ""
    njt_password: str = ""
    njt_from: str = "Union"
    njt_to: str = "New York Penn Station"
    njt_via: str = "Newark Penn Station"  # transfer station shown as "via" when a train does not run through; empty disables

    # New York City subway (MTA GTFS-RT, no key). GTFS stop ids of the stations to watch, comma separated; the
    # default is 34 St-Penn Station (1 2 3 and A C E). Find ids with GET /api/subway/stations?q=<name>.
    mta_stops: str = "128,A28"

    # The daily brief: a few sentences joining sleep, calendar, trains, weather and money, on the glance view and,
    # when NTFY_TOPIC is set, pushed to the phone at BRIEF_AT local time through ntfy (ntfy.sh or your own server).
    brief_at: str = "07:00"
    brief_commute_min: int = 60  # door to desk, used to pick the train for the first event of the day
    ntfy_url: str = "https://ntfy.sh"
    ntfy_topic: str = ""
    ntfy_token: str = ""  # optional access token for a protected topic

    # Oura ring (OAuth2 app from cloud.ouraring.com, "My Applications"; the redirect URI registered there must be
    # <dashboard url>/api/oura/callback, or OURA_REDIRECT_URI when the dashboard sits behind another address)
    oura_client_id: str = ""
    oura_client_secret: str = ""
    oura_redirect_uri: str = ""

    # Withings scale (OAuth2 app from developer.withings.com; the callback URL registered there must be
    # <dashboard url>/api/withings/callback, or WITHINGS_REDIRECT_URI when the dashboard sits behind another address)
    withings_client_id: str = ""
    withings_client_secret: str = ""
    withings_redirect_uri: str = ""

    # Home Assistant (lights, vacuum, cameras, thermostat). The token is a long-lived access token from the profile
    # page of an administrator; HOMEASSISTANT_PUBLIC_URL is the address the "Open Home Assistant" links use.
    homeassistant_url: str = ""
    homeassistant_token: str = ""
    homeassistant_public_url: str = ""

    # Local LLM chat (Ollama). The URL must be reachable from inside this container: the ollama container's name on
    # the shared "llm" Docker network. Empty turns the Chat page off (it says how to set it up).
    ollama_url: str = ""
    ollama_model: str = "huihui_ai/llama3.2-abliterate:3b"

    # Docker
    docker_host: str = "tcp://socket-proxy:2375"
    docker_allow_restart: bool = False
    portainer_url: str = ""

    # Paths
    config_dir: Path = Field(default_factory=lambda: _first_existing(ROOT / "config", Path("config")))
    data_dir: Path = Field(default_factory=lambda: ROOT / "data")
    static_dir: Path = Field(default_factory=lambda: _first_existing(ROOT / "static", ROOT / "frontend" / "dist"))

    @model_validator(mode="before")
    @classmethod
    def _empty_means_default(cls, values: Any) -> Any:
        """An empty value in .env (MOCK_PLEX=) means "use the default", not an empty string."""
        if not isinstance(values, dict):
            return values
        string_fields = {name for name, field in cls.model_fields.items() if field.annotation is str}
        cleaned = {}
        for key, value in values.items():
            if isinstance(value, str):
                value = _no_comment(value)
            if isinstance(value, str) and value.strip() == "" and key.lower() not in string_fields:
                continue
            cleaned[key] = value
        return cleaned

    # ------------------------------------------------------------------
    def is_mocked(self, integration: str) -> bool:
        override = getattr(self, f"mock_{integration}", None)
        if override is None:
            return self.mock_mode
        return bool(override)

    @property
    def db_path(self) -> Path:
        return self.data_dir / "frankenstein.db"

    @property
    def camera_socket(self) -> Path:
        """Where go2rtc (deploy/home-assistant) leaves the webcam's live video."""
        return self.data_dir / "camera" / "go2rtc.sock"

    def env_value(self, name: str) -> str:
        """Read an arbitrary env var (used for calendar feeds, link tiles, probes)."""
        return _no_comment(os.environ.get(name, ""))

    def lookup(self, name: str) -> str:
        """Value of an env var named in dashboard.yaml, falling back to the matching Settings field."""
        return self.env_value(name) or str(getattr(self, name.lower(), "") or "")

    def url_from_env(self, name: str) -> str:
        """lookup() for values that reach the browser or the envelope: only *_URL names qualify, so a
        config typo such as env_url: FIREFLY_TOKEN can never leak a secret."""
        return self.lookup(name) if name.upper().endswith("_URL") else ""

    def secret_values(self) -> list[str]:
        """Every secret value that must never appear in logs."""
        values = [
            self.secret_key,
            self.dashboard_password_hash,
            self.kiosk_token,
            self.firefly_token,
            self.firefly_importer_secret,
            self.plex_token,
            self.lockin_token,
            self.njt_password,
            self.oura_client_secret,
            self.withings_client_secret,
            self.ntfy_token,
            self.ntfy_topic,  # whoever knows an open topic can read what is pushed to it
            self.homeassistant_token,
            self.gcal_ics_primary,
            self.gcal_ics_second,
        ]
        values.extend(value for key, value in os.environ.items() if key.startswith("GCAL_ICS_") and value)
        return [v for v in values if v and len(v) >= 8]


@lru_cache
def get_settings() -> Settings:
    return Settings()
