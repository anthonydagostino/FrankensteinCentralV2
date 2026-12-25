"""The webcam's live video: frames cut out of go2rtc's stream over a socket file, for a full session only."""

from __future__ import annotations

import asyncio
import tempfile
from pathlib import Path

import httpx
import pytest

from app.services.live_video import newest, split_frames, webcam


def part(jpeg: bytes) -> bytes:
    return b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: %d\r\n\r\n%s\r\n" % (len(jpeg), jpeg)


async def pieces(data: bytes, size: int):
    for i in range(0, len(data), size):
        yield data[i : i + size]


@pytest.mark.parametrize("size", [1, 7, 10_000])
async def test_frames_come_out_whole_however_they_arrive(size):
    jpegs = [b"\xff\xd8one", b"\xff\xd8\r\n\r\n--frame two", b"\xff\xd83"]
    got = [f async for f in split_frames(pieces(b"".join(map(part, jpegs)), size))]
    assert got == jpegs


async def test_something_else_than_video_is_refused():
    with pytest.raises(ConnectionError):
        [f async for f in split_frames(pieces(b"HTTP nonsense\r\n\r\n", 5))]


async def test_a_slow_viewer_skips_to_the_newest_frame():
    async def source():
        for i in range(50):
            yield b"%d" % i
            await asyncio.sleep(0)
        await asyncio.sleep(0.2)

    seen = []
    async for frame in newest(source()):
        seen.append(frame)
        await asyncio.sleep(0.05)
    assert seen[-1] == b"49" and len(seen) < 10


async def test_the_webcam_is_let_go_when_the_viewer_leaves():
    gone = asyncio.Event()

    async def serve(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        asked = await reader.readuntil(b"\r\n\r\n")
        assert asked.startswith(b"GET /api/stream.mjpeg?src=room ")
        writer.write(b"HTTP/1.1 200 OK\r\nContent-Type: multipart/x-mixed-replace; boundary=frame\r\n\r\n")
        try:
            while True:
                writer.write(part(b"\xff\xd8x"))
                await writer.drain()
                await asyncio.sleep(0.01)
        except ConnectionError:
            gone.set()

    # a socket's path must be short, which pytest's own folder is not everywhere
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "s"
        server = await asyncio.start_unix_server(serve, path)
        frames = webcam(path)
        assert await anext(frames) == b"\x00\x00\x00\x03\xff\xd8x"
        await frames.aclose()
        await asyncio.wait_for(gone.wait(), 2)
        server.close()
        with pytest.raises(httpx.HTTPError):
            await anext(webcam(Path(folder) / "missing"))
