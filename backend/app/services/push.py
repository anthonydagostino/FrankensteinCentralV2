"""Phone notifications through ntfy (ntfy.sh or a self hosted server): one POST per message, nothing stored."""

from __future__ import annotations

import logging

from ..integrations.base import make_client, request
from ..settings import Settings

log = logging.getLogger("frankenstein.push")


async def send_ntfy(settings: Settings, title: str, body: str, tags: list[str] | None = None, priority: int = 3) -> None:
    """Publish `body` to NTFY_TOPIC on NTFY_URL. Raises on any failure so the caller can record it."""
    if not settings.ntfy_topic:
        raise RuntimeError("NTFY_TOPIC is empty")
    base = settings.ntfy_url.rstrip("/")
    if not base.startswith(("http://", "https://")):
        base = "https://" + base
    headers = {"Title": title.encode("ascii", "ignore").decode(), "Priority": str(priority)}
    if tags:
        headers["Tags"] = ",".join(tags)
    if settings.ntfy_token:
        headers["Authorization"] = f"Bearer {settings.ntfy_token}"
    async with make_client(timeout=15.0) as client:
        resp = await request(client, "POST", f"{base}/{settings.ntfy_topic}", content=body.encode("utf-8"), headers=headers, retries=1, service="ntfy")
    if resp.status_code >= 400:
        raise RuntimeError(f"ntfy answered HTTP {resp.status_code}")
