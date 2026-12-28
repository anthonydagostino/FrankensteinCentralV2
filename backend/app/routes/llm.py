"""Chat with the local LLM (Ollama). The browser never talks to Ollama: it posts the conversation here and the reply
streams back as newline delimited JSON events, one per line:

    {"type": "delta", "text": "..."}            a piece of the reply
    {"type": "done", "stats": {...}}            the reply is complete
    {"type": "error", "error": "..."}           the reply stopped (whatever streamed before it stays)

The conversation lives in the browser; nothing is stored here. Chatting needs the full session: the kiosk is read only.
Closing the request (the Stop button) closes the stream to Ollama, which stops generating, so a CPU only box is not
left busy on a reply nobody reads."""

from __future__ import annotations

import asyncio
import json
import logging
import re
from collections.abc import AsyncIterator
from typing import Any, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from ..auth import require_write
from ..cache import make_envelope
from ..integrations.base import tls_context
from ..settings import Settings, get_settings
from ..util import iso, utcnow

log = logging.getLogger("frankenstein.llm")

router = APIRouter(prefix="/api/llm", tags=["llm"], dependencies=[Depends(require_write)])

MAX_MESSAGES = 100
MAX_CHARS = 20_000  # per message; a page of text is a minute of prompt reading on the CPU already
MODEL_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$")
# A CPU only box reads a long prompt for minutes before the first token, so only connecting is short.
CHAT_TIMEOUT = httpx.Timeout(connect=5.0, read=600.0, write=30.0, pool=5.0)
STATUS_TIMEOUT = httpx.Timeout(4.0)

MOCK_MODELS = ["huihui_ai/llama3.2-abliterate:3b", "dolphin-phi:latest"]
MOCK_REPLY = "This is mock mode, so no model is running. Set OLLAMA_URL and MOCK_LLM=false in .env to chat with the local model. You asked: "


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=MAX_CHARS)


class ChatBody(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=MAX_MESSAGES)
    model: str | None = None


def base_url(settings: Settings) -> str:
    url = settings.ollama_url.strip().rstrip("/")
    if url and "://" not in url:
        url = f"http://{url}"  # a bare host:port, as FIREFLY_IMPORTER_URL accepts
    return url


def envelope(status: str, configured: bool, data: dict[str, Any] | None, error: str | None = None) -> dict[str, Any]:
    hint = None if configured else ["OLLAMA_URL", "OLLAMA_MODEL"]
    return make_envelope("llm", data, status=status, configured=configured, fetched_at=iso(utcnow()), error=error, setup_hint=hint)


def describe(exc: Exception) -> str:
    if isinstance(exc, httpx.ConnectError):
        return "Ollama is not reachable. Is the ollama container running and on the llm network?"
    if isinstance(exc, httpx.TimeoutException):
        return "Ollama took too long to answer"
    if isinstance(exc, httpx.HTTPStatusError):
        return f"Ollama returned HTTP {exc.response.status_code}"
    return f"Ollama request failed ({exc.__class__.__name__})"


async def installed_models(settings: Settings) -> list[str]:
    async with httpx.AsyncClient(timeout=STATUS_TIMEOUT, verify=tls_context()) as client:
        resp = await client.get(f"{base_url(settings)}/api/tags")
        resp.raise_for_status()
        payload = resp.json()
    return sorted(str(m.get("name")) for m in payload.get("models", []) if m.get("name"))


@router.get("")
async def status(settings: Settings = Depends(get_settings)) -> dict[str, Any]:
    """Which model replies by default and which ones are installed, so the page can offer a choice."""
    if settings.is_mocked("llm"):
        return envelope("ok", True, {"model": settings.ollama_model, "models": MOCK_MODELS, "mocked": True})
    if not base_url(settings):
        return envelope("disabled", False, None)
    data: dict[str, Any] = {"model": settings.ollama_model, "models": [], "mocked": False}
    try:
        data["models"] = await installed_models(settings)
    except (httpx.HTTPError, ValueError) as exc:
        return envelope("error", True, data, describe(exc) if isinstance(exc, httpx.HTTPError) else "Ollama sent an unreadable model list")
    wanted = settings.ollama_model if ":" in settings.ollama_model else f"{settings.ollama_model}:latest"  # as Ollama reads it
    if data["models"] and wanted not in data["models"]:
        return envelope("degraded", True, data, f"{settings.ollama_model} is not installed in Ollama; pick another model")
    return envelope("ok", True, data)


def line(event: dict[str, Any]) -> bytes:
    return (json.dumps(event) + "\n").encode("utf-8")


def stats_from(final: dict[str, Any]) -> dict[str, Any]:
    """Token counts and speed from Ollama's last chunk (durations are nanoseconds)."""
    tokens = int(final.get("eval_count") or 0)
    seconds = (final.get("eval_duration") or 0) / 1e9
    return {
        "tokens": tokens,
        "prompt_tokens": int(final.get("prompt_eval_count") or 0),
        "seconds": round((final.get("total_duration") or 0) / 1e9, 1),
        "tokens_per_second": round(tokens / seconds, 1) if seconds > 0 else None,
    }


async def mock_stream(body: ChatBody) -> AsyncIterator[bytes]:
    words = (MOCK_REPLY + body.messages[-1].content[:200]).split(" ")
    for i, word in enumerate(words):
        yield line({"type": "delta", "text": word if i == 0 else f" {word}"})
        await asyncio.sleep(0.02)
    yield line({"type": "done", "stats": {"tokens": len(words), "prompt_tokens": 0, "seconds": 0.0, "tokens_per_second": None}})


async def ollama_stream(settings: Settings, model: str, body: ChatBody) -> AsyncIterator[bytes]:
    request = {"model": model, "messages": [m.model_dump() for m in body.messages], "stream": True}
    try:
        async with (
            httpx.AsyncClient(timeout=CHAT_TIMEOUT, verify=tls_context()) as client,
            client.stream("POST", f"{base_url(settings)}/api/chat", json=request) as resp,
        ):
            if resp.status_code >= 400:
                raw = await resp.aread()
                try:
                    detail = str(json.loads(raw).get("error") or "")
                except ValueError:
                    detail = ""
                yield line({"type": "error", "error": f"Ollama: {detail}" if detail else f"Ollama returned HTTP {resp.status_code}"})
                return
            async for raw_line in resp.aiter_lines():
                if not raw_line.strip():
                    continue
                try:
                    chunk = json.loads(raw_line)
                except ValueError:
                    continue
                if chunk.get("error"):
                    yield line({"type": "error", "error": f"Ollama: {chunk['error']}"})
                    return
                text = (chunk.get("message") or {}).get("content") or ""
                if text:
                    yield line({"type": "delta", "text": text})
                if chunk.get("done"):
                    yield line({"type": "done", "stats": stats_from(chunk)})
                    return
            yield line({"type": "error", "error": "Ollama closed the stream before the reply finished"})
    except httpx.HTTPError as exc:
        log.warning("llm chat failed: %s", exc.__class__.__name__)
        yield line({"type": "error", "error": describe(exc)})


@router.post("/chat")
async def chat(body: ChatBody, settings: Settings = Depends(get_settings)) -> StreamingResponse:
    if body.messages[-1].role != "user":
        raise HTTPException(status_code=400, detail="The last message must be from you")
    model = (body.model or settings.ollama_model).strip()
    if not MODEL_NAME.match(model):
        raise HTTPException(status_code=400, detail="That is not a model name")
    if settings.is_mocked("llm"):
        stream = mock_stream(body)
    elif not base_url(settings):
        raise HTTPException(status_code=503, detail="The local LLM is not configured: set OLLAMA_URL in .env")
    else:
        stream = ollama_stream(settings, model, body)
    # X-Accel-Buffering keeps a reverse proxy from holding the reply back until it is complete
    return StreamingResponse(stream, media_type="application/x-ndjson", headers={"X-Accel-Buffering": "no"})
