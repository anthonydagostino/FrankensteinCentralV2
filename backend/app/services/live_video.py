"""Live video from the webcam: go2rtc's MJPEG stream, read over a socket file and handed on frame by frame.

go2rtc answers this machine only and has no login, so it is not on any network: it leaves a socket in the data folder
that both containers can see. A frame goes out as four bytes of length and then the JPEG, so the page knows exactly when
each one arrived. A slow viewer skips frames rather than falling behind.
"""

from __future__ import annotations

import asyncio
import re
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import aclosing, suppress
from pathlib import Path

import httpx

STREAM = "room"  # the name in deploy/home-assistant/go2rtc/go2rtc.yaml
MAX_FRAME = 8_000_000
_LENGTH = re.compile(rb"content-length:\s*(\d+)", re.IGNORECASE)


async def split_frames(chunks: AsyncIterator[bytes]) -> AsyncIterator[bytes]:
    """The JPEGs inside a multipart stream whose parts say how long they are."""
    buffer = bytearray()
    size: int | None = None
    async for chunk in chunks:
        buffer += chunk
        while True:
            if size is None:
                end = buffer.find(b"\r\n\r\n")
                if end < 0:
                    if len(buffer) > MAX_FRAME:
                        raise ConnectionError("The camera sent something that is not video")
                    break
                found = _LENGTH.search(buffer[:end])
                if found is None or int(found[1]) > MAX_FRAME:
                    raise ConnectionError("The camera sent something that is not video")
                size = int(found[1])
                del buffer[: end + 4]
            if len(buffer) < size:
                break
            yield bytes(buffer[:size])
            del buffer[:size]
            size = None


async def newest(frames: AsyncIterator[bytes]) -> AsyncGenerator[bytes]:
    """Every frame for a fast viewer, only the latest one for a slow viewer. Ends when the source ends."""
    latest: asyncio.Queue[bytes | None] = asyncio.Queue(maxsize=1)

    def put(item: bytes | None) -> None:
        if latest.full():
            latest.get_nowait()
        latest.put_nowait(item)

    async def read() -> None:
        try:
            with suppress(httpx.HTTPError, ConnectionError):
                async for frame in frames:
                    put(frame)
        finally:
            put(None)  # whatever ended it, the viewer must not wait for a frame that will not come

    reader = asyncio.create_task(read())
    try:
        while (frame := await latest.get()) is not None:
            yield frame
    finally:
        reader.cancel()
        with suppress(asyncio.CancelledError):
            await reader


async def webcam(socket: Path) -> AsyncGenerator[bytes]:
    """Frames ready to send. go2rtc turns the webcam off again once nobody reads."""
    timeout = httpx.Timeout(10.0)
    async with (
        httpx.AsyncClient(transport=httpx.AsyncHTTPTransport(uds=str(socket)), base_url="http://go2rtc", timeout=timeout) as client,
        client.stream("GET", "/api/stream.mjpeg", params={"src": STREAM}) as resp,
    ):
        resp.raise_for_status()
        async with aclosing(newest(split_frames(resp.aiter_bytes()))) as frames:
            async for frame in frames:
                yield len(frame).to_bytes(4, "big") + frame
