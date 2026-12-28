"""OAuth2 sign-in shared by the integrations that need one (Oura, Withings).

The dashboard sends Anthony to the service once (routes/oauth.py), stores the token pair in the settings table, and
refreshes it itself. A refresh hands back a new pair and may kill the old one, so the new pair is written before
anything else happens. Each service adds its addresses, its extra form fields and the shape of its token reply.
"""

from __future__ import annotations

import json
import logging
import secrets
from datetime import timedelta
from typing import Any

import httpx

from ..config_loader import DashboardConfig
from ..db import Database
from ..logsetup import redact_text
from ..settings import Settings
from ..util import iso, parse_iso, utcnow
from .base import BaseIntegration, TokenRejected, make_client

log = logging.getLogger("frankenstein.oauth")

REFRESH_MARGIN = timedelta(minutes=5)
PENDING_TTL = timedelta(minutes=15)


class NotConnected(Exception):
    """No token pair is stored: the service has not been connected (or was disconnected) in Settings."""


class AccessRejected(Exception):
    """The service does not accept the access token. One refresh is tried before giving up."""


class OAuthClient:
    """Token storage and refresh. Lives on the integration so the routes and the fetch share one view of the pair."""

    name: str  # prefix of the settings (oura_client_id) and of the stored keys (oura_tokens)
    label: str  # as shown to the user
    authorize_url: str
    scopes: str
    form_extra: dict[str, str] = {}  # sent with every token request

    def __init__(self, settings: Settings, db: Database) -> None:
        self.settings = settings
        self.db = db
        self.tokens_key = f"{self.name}_tokens"
        self.pending_key = f"{self.name}_oauth_pending"

    # ---- what a service adds
    def authorize_extra(self) -> tuple[dict[str, str], dict[str, str]]:
        """(query parameters for the consent page, values to remember until the browser comes back)."""
        return {}, {}

    def exchange_extra(self, pending: dict[str, Any]) -> dict[str, str]:  # noqa: ARG002 - for the services that use it
        """Form fields for turning the code into tokens, from the remembered values."""
        return {}

    async def token_request(self, form: dict[str, str]) -> dict[str, Any]:
        """Post the form and return the reply's token fields. Raises TokenRejected when the service refuses."""
        raise NotImplementedError

    # ---- storage
    def _credentials(self) -> tuple[str, str]:
        return getattr(self.settings, f"{self.name}_client_id"), getattr(self.settings, f"{self.name}_client_secret")

    def configured(self) -> bool:
        return all(self._credentials())

    def tokens(self) -> dict[str, Any] | None:
        pair = self.db.get_json(self.tokens_key, dict)
        return pair if pair and pair.get("access_token") and pair.get("refresh_token") else None

    def save_tokens(self, body: dict[str, Any], connected_at: str | None = None) -> dict[str, Any]:
        """Store a pair. A refresh passes the date of the sign-in it renews, so "connected since" stays true."""
        expires_in = int(body.get("expires_in") or 0)
        pair = {
            "access_token": str(body["access_token"]),
            "refresh_token": str(body["refresh_token"]),
            "expires_at": iso(utcnow() + timedelta(seconds=expires_in)) if expires_in else None,
            "connected_at": connected_at or iso(utcnow()),
        }
        if body.get("userid") is not None:
            pair["user_id"] = str(body["userid"])
        self.db.set_setting(self.tokens_key, json.dumps(pair))
        return pair

    def clear(self) -> None:
        self.db.execute("DELETE FROM settings WHERE key IN (?, ?)", (self.tokens_key, self.pending_key))

    def connected(self) -> bool:
        return self.tokens() is not None

    def status(self) -> dict[str, Any]:
        pair = self.tokens() or {}
        return {
            "configured": self.configured(),
            "connected": bool(pair),
            "connected_at": pair.get("connected_at"),
            "expires_at": pair.get("expires_at"),
        }

    # ---- the sign-in
    def begin(self, redirect_uri: str) -> str:
        """Remember one authorization and return the URL to send the browser to."""
        state = secrets.token_urlsafe(24)
        query, remember = self.authorize_extra()
        self.db.set_setting(self.pending_key, json.dumps({"state": state, "redirect_uri": redirect_uri, "at": iso(utcnow()), **remember}))
        params = {
            "response_type": "code",
            "client_id": self._credentials()[0],
            "redirect_uri": redirect_uri,
            "scope": self.scopes,
            "state": state,
            **query,
        }
        return str(httpx.URL(self.authorize_url, params=params))

    def pending(self) -> dict[str, Any] | None:
        data = self.db.get_json(self.pending_key, dict)
        started = parse_iso(data.get("at")) if data else None
        return data if started is not None and utcnow() - started <= PENDING_TTL else None

    async def exchange(self, code: str, state: str) -> dict[str, Any]:
        """Finish the authorization: the state must match the pending one; the code becomes the first token pair.
        Codes can die after thirty seconds (Withings), so this runs the moment the browser comes back."""
        pend = self.pending()
        if pend is None or not secrets.compare_digest(str(pend.get("state")), state):
            raise PermissionError(f"{self.label} sign-in did not match the one this dashboard started; try Connect again")
        body = await self._grant("authorization_code", code=code, redirect_uri=pend["redirect_uri"], **self.exchange_extra(pend))
        self.db.execute("DELETE FROM settings WHERE key = ?", (self.pending_key,))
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
        try:
            body = await self._grant("refresh_token", refresh_token=pair["refresh_token"])
        except TokenRejected:
            # the refresh token was used or revoked: the pair is dead and Anthony must connect again
            if self._is_stored(pair):
                self.clear()
            raise
        if not self._is_stored(pair):
            # Settings disconnected or reconnected while this refresh was on its way: that choice stands
            newer = self.tokens()
            if newer is None:
                raise NotConnected
            return str(newer["access_token"])
        return str(self.save_tokens(body, connected_at=pair.get("connected_at"))["access_token"])

    def _is_stored(self, pair: dict[str, Any]) -> bool:
        return bool((self.tokens() or {}).get("refresh_token") == pair["refresh_token"])

    async def _grant(self, grant_type: str, **fields: str) -> dict[str, Any]:
        client_id, client_secret = self._credentials()
        body = await self.token_request({**self.form_extra, "grant_type": grant_type, "client_id": client_id, "client_secret": client_secret, **fields})
        if not body.get("access_token") or not body.get("refresh_token"):
            raise ValueError(f"{self.label}'s token reply had no tokens")
        return body


async def post_form(url: str, form: dict[str, str]) -> httpx.Response:
    async with make_client(timeout=20.0) as client:
        return await client.post(url, data=form, headers={"Accept": "application/json"})


class OAuthIntegration(BaseIntegration):
    """An integration behind an OAuthClient: connected in Settings, and one refresh when its token is refused."""

    auth_class: type[OAuthClient]

    def __init__(self, settings: Settings, config: DashboardConfig, db: Database) -> None:
        super().__init__(settings, config)
        self.auth = self.auth_class(settings, db)

    def is_configured(self) -> bool:
        return super().is_configured() and self.auth.connected()

    def setup_hint(self) -> list[str]:
        if not super().is_configured():
            return list(self.required_env)
        return [f"Connect {self.auth.label} in Settings"]

    async def fetch_with(self, token: str) -> dict[str, Any]:
        """The refresh itself. Raises AccessRejected when the service refuses the token."""
        raise NotImplementedError

    async def fetch(self) -> dict[str, Any]:
        label = self.auth.label
        again = f"press Connect {label} in Settings"
        token = await self.auth.access_token()
        try:
            return await self.fetch_with(token)
        except AccessRejected as first:
            # refresh once: refresh() stores the new pair, and a refused refresh clears the old one
            pair = self.auth.tokens()
            if pair is None:
                raise TokenRejected(f"{label} no longer accepts the sign-in; {again}") from first
            log.warning("%s refused the access token (%s); refreshing once", label, redact_text(str(first)))
            try:
                token = await self.auth.refresh(pair)
            except TokenRejected as exc:
                raise TokenRejected(f"{label} no longer accepts the sign-in ({redact_text(str(first))[:100]}); {again}") from exc
            try:
                return await self.fetch_with(token)
            except AccessRejected as second:
                self.auth.clear()
                raise TokenRejected(f"{label} refuses a freshly refreshed token ({redact_text(str(second))[:100]}); {again}") from second
