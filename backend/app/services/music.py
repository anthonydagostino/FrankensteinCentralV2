"""Music at set times, through Home Assistant's Spotify player.

Home Assistant holds the Spotify login; this decides when to press play. Spotify can only start on a device that is
awake, so an alarm picks its speaker first, waits until Spotify has moved there, sets the volume, then plays.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta
from typing import Any

import httpx

from ..config_loader import MusicConfig
from ..db import Database
from ..integrations.base import TokenRejected, describe_error
from ..integrations.home_assistant import HomeAssistantIntegration
from ..util import iso, parse_iso, utcnow
from .smarthome import build_player

log = logging.getLogger("frankenstein.music")

LINK = re.compile(r"^(?:https://open\.spotify\.com/(?:intl-[a-z]+/)?|spotify:)(playlist|album|artist|track|show|episode)[/:]([A-Za-z0-9]{22})(?:\?.*)?$")
LIKED = "liked"
CLOCK = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
PLAYING_KEY = "music_playing"
SAMPLE_KEY = "music_sample"
SAMPLE: tuple[dict[str, Any], ...] = (
    {"label": "Morning", "link": "spotify:playlist:37i9dQZF1DX0UrRvztWcAU", "at": "07:00", "days": [0, 1, 2, 3, 4], "volume": 25, "minutes": 60, "fade": True},
    {
        "label": "Wind down",
        "link": "spotify:playlist:37i9dQZF1DWTwnEm1IYyoj",
        "at": "22:15",
        "days": [0, 1, 2, 3, 6],
        "volume": 15,
        "minutes": 45,
        "shuffle": True,
    },
)
LOOP_SECONDS = 15
RETRY = timedelta(minutes=5)  # a speaker that is not there yet gets this long to turn up
LATE = timedelta(minutes=10)  # after this, music that was missed (a restart) stays missed
FADE = timedelta(minutes=5)
FADE_STEP = timedelta(seconds=55)  # about once a minute, so Home Assistant has seen the last step before the next
FADE_FROM = 5
SETTLE_SECONDS = 2.0
SETTLE_TRIES = 10
SCREEN_SECONDS = 6.0  # a monitor's speaker is silent until its screen is up
MAX_ALARMS = 30
CONTROLS = {"play": "media_play", "pause": "media_pause", "next": "media_next_track", "previous": "media_previous_track"}
HA_ERRORS = (httpx.HTTPError, ConnectionError, TokenRejected)


class NotNow(Exception):
    """Nothing went wrong, but the music should stay off."""


class NoSpeaker(Exception):
    """The music could not start. Trying again in a moment may help."""


def read_link(text: str) -> tuple[str, str]:
    """(media type, Spotify uri) from a pasted link, or ValueError."""
    text = text.strip()
    if text == LIKED:
        return "user_saved_tracks", "spotify:user_saved_tracks"
    found = LINK.match(text)
    if not found:
        raise ValueError("Paste a Spotify link to a playlist, album, artist, song or podcast (Share, then Copy link)")
    return found[1], f"spotify:{found[1]}:{found[2]}"


def clean_alarm(body: dict[str, Any]) -> dict[str, Any]:
    label = str(body.get("label") or "").strip()[:80]
    if not label:
        raise ValueError("Give it a name")
    link = str(body.get("link") or "").strip()
    read_link(link)
    if not CLOCK.match(str(body.get("at") or "")):
        raise ValueError("Pick a time")
    days = sorted({int(d) for d in body.get("days") or []})
    if not days or days[0] < 0 or days[-1] > 6:
        raise ValueError("Pick at least one day")
    volume = int(body.get("volume") or 0)
    if not 1 <= volume <= 100:
        raise ValueError("Volume must be 1 to 100")
    minutes = body.get("minutes")
    if minutes is not None and not 1 <= int(minutes) <= 720:
        raise ValueError("It can play for up to 12 hours")
    return {
        "label": label,
        "link": link,
        "at": body["at"],
        "days": days,
        "volume": volume,
        "speaker": str(body.get("speaker") or "").strip()[:80] or None,
        "minutes": int(minutes) if minutes is not None else None,
        "shuffle": bool(body.get("shuffle")),
        "fade": bool(body.get("fade")),
        "enabled": bool(body.get("enabled", True)),
    }


def next_at(alarm: dict[str, Any], now: datetime) -> datetime | None:
    if not alarm["enabled"]:
        return None
    hour, minute = map(int, alarm["at"].split(":"))
    for ahead in range(8):
        at = (now + timedelta(days=ahead)).replace(hour=hour, minute=minute, second=0, microsecond=0)
        if at.weekday() in alarm["days"] and at > now:
            return at
    return None


class Music:
    def __init__(
        self,
        db: Database,
        ha: HomeAssistantIntegration,
        config: MusicConfig,
        clock: Callable[[], datetime],
        away: Callable[[], str | None],
        screen: Callable[[str], None],
        notify: Callable[[str, str], Awaitable[None]],
        refresh: Callable[[], None] = lambda: None,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self.db, self.ha, self.config, self.clock, self.away = db, ha, config, clock, away
        self.screen, self.notify, self.refresh, self.sleep = screen, notify, refresh, sleep
        self._busy = asyncio.Lock()
        if ha.is_mocked() and db.get_setting(SAMPLE_KEY) is None:  # sample data: something to look at and press
            db.set_setting(SAMPLE_KEY, "1")
            for alarm in SAMPLE:
                self.save(alarm)

    # ---- the schedule
    def alarms(self) -> list[dict[str, Any]]:
        out = []
        for r in self.db.fetchall("SELECT * FROM music_alarms ORDER BY at, id"):
            row = dict(r)
            out.append(row | {"days": json.loads(row["days"]), **{k: bool(row[k]) for k in ("shuffle", "fade", "enabled")}})
        return out

    def _find(self, ident: int) -> dict[str, Any]:
        row = next((a for a in self.alarms() if a["id"] == ident), None)
        if row is None:
            raise KeyError(ident)
        return row

    def save(self, body: dict[str, Any], ident: int | None = None) -> None:
        alarm = clean_alarm(body)
        now = self.clock()
        # one saved after its time today waits for its next day instead of going off at once
        done = now.date().isoformat() if alarm["at"] <= now.strftime("%H:%M") else None
        values = [json.dumps(v) if k == "days" else v for k, v in alarm.items()] + [done]
        if ident is None:
            if len(self.alarms()) >= MAX_ALARMS:
                raise ValueError("That is plenty of music: delete one first")
            names = ", ".join([*alarm, "last_day", "created_at"])
            self.db.execute(f"INSERT INTO music_alarms({names}) VALUES({','.join('?' * (len(values) + 1))})", (*values, iso(utcnow())))
        else:
            self._find(ident)
            sets = ", ".join(f"{k} = ?" for k in [*alarm, "last_day"])
            self.db.execute(f"UPDATE music_alarms SET {sets} WHERE id = ?", (*values, ident))  # noqa: S608 - our own column names

    def delete(self, ident: int) -> None:
        self._find(ident)
        self.db.execute("DELETE FROM music_alarms WHERE id = ?", (ident,))

    def view(self, player: dict[str, Any] | None) -> dict[str, Any]:
        now = self.clock()
        rows = []
        for a in self.alarms():
            coming = next_at(a, now)
            rows.append({k: v for k, v in a.items() if k not in ("last_day", "created_at")} | {"next": iso(coming) if coming else None})
        playing = self._playing()
        return {
            "player": player,
            "speaker": self.config.speaker,
            "alarms": rows,
            "stops_at": playing.get("stop_at") if player and player["state"] == "playing" else None,
        }

    # ---- the player
    async def _state(self, sample: bool) -> dict[str, Any]:
        player = build_player(await self.ha.states(sample), self.config.player)
        if player is None or not player["available"]:
            raise NoSpeaker("Spotify is not connected in Home Assistant")
        return player

    async def _call(self, player: dict[str, Any], service: str, sample: bool, **body: Any) -> None:
        await self.ha.service("media_player", service, {"entity_id": player["id"], **body}, sample)

    async def press(self, action: str, value: str | float | None, sample: bool) -> None:
        player = await self._state(sample)
        if action in CONTROLS:
            if action != "pause" and player["source"] is None:
                raise ValueError("Pick a speaker first")
            await self._call(player, CONTROLS[action], sample)
        elif action == "volume":
            level = float(value) if isinstance(value, int | float) else -1
            if not 0 <= level <= 100:
                raise ValueError("Volume must be 0 to 100")
            self._keep(self._playing() | {"fade_until": None})  # a hand on the volume ends the fade
            await self._call(player, "volume_set", sample, volume_level=round(level / 100, 2))
        elif action == "speaker":
            if value not in player["sources"]:
                raise ValueError("Spotify does not see that speaker right now")
            await self._call(player, "select_source", sample, source=value)
        else:
            raise ValueError(f"Unknown action {action}")

    async def playlists(self, sample: bool) -> list[dict[str, str]]:
        """His playlists by name. Home Assistant only lists them while Spotify is active on some device."""
        player = await self._state(sample)
        if player["source"] is None:
            raise ValueError("Play anything on Spotify first, then try again. Or paste a link.")
        found = await self.ha.playlists(player["id"], sample)
        return [p for p in found if LINK.match(p["link"])]

    # ---- playing one
    def _playing(self) -> dict[str, Any]:
        return self.db.get_json(PLAYING_KEY, dict) or {}

    def _keep(self, playing: dict[str, Any]) -> None:
        self.db.set_setting(PLAYING_KEY, json.dumps(playing))

    def _night(self, now: datetime) -> bool:
        start, end = self.config.night
        clock = now.strftime("%H:%M")
        return start <= clock or clock < end if start > end else start <= clock < end

    async def start(self, ident: int, sample: bool, asked: bool = True) -> None:
        """Play an alarm. `asked` is a person pressing play, who may interrupt what is on; the clock may not."""
        async with self._busy:
            await self._start(self._find(ident), sample, asked)

    async def _start(self, alarm: dict[str, Any], sample: bool, asked: bool) -> None:
        speaker, now = alarm["speaker"] or self.config.speaker, self.clock()
        kind, uri = read_link(alarm["link"])
        player = await self._state(sample)
        if player["state"] == "playing" and not asked:
            raise NotNow(f"Skipped: music was already playing on {player['source'] or 'another device'}")
        if speaker not in player["sources"]:
            raise NoSpeaker(f"Spotify does not see the speaker {speaker}")
        monitor = self.config.wakes_screen and speaker == self.config.speaker
        night = monitor and self._night(now)
        if monitor and not sample:
            self.screen("on")
            if night:
                await self.sleep(SCREEN_SECONDS)
        if player["source"] != speaker:
            await self._call(player, "select_source", sample, source=speaker)
            for _ in range(SETTLE_TRIES):
                player = await self._state(sample)
                if player["source"] == speaker:
                    break
                await self.sleep(SETTLE_SECONDS)
                await self.ha.service("homeassistant", "update_entity", {"entity_id": player["id"]}, sample)
            else:
                raise NoSpeaker(f"Spotify did not move to {speaker}")
        first = min(FADE_FROM, alarm["volume"]) if alarm["fade"] else alarm["volume"]
        await self._call(player, "volume_set", sample, volume_level=first / 100)
        await self._call(player, "shuffle_set", sample, shuffle=alarm["shuffle"])
        # written down before play is pressed: if the answer gets lost, the music that did start still stops on time
        self._keep(
            {
                "speaker": speaker,
                "stop_at": iso(now + timedelta(minutes=alarm["minutes"])) if alarm["minutes"] else None,
                "fade_until": iso(now + FADE) if alarm["fade"] else None,
                "from": first,
                "to": alarm["volume"],
                "set": first,
                "set_at": iso(now),
                "monitor": monitor,
                "night": night,
            }
        )
        await self._call(player, "play_media", sample, media_content_type=kind, media_content_id=uri)

    async def _follow(self, now: datetime, sample: bool) -> None:
        """Turn the volume up bit by bit, and stop on time."""
        p = self._playing()
        stop, fade = parse_iso(p.get("stop_at")), parse_iso(p.get("fade_until"))
        if stop is None and fade is None:
            return
        player = await self._state(sample)
        here = player["state"] == "playing" and player["source"] == p["speaker"]
        if stop is not None and now >= stop:
            if here:
                await self._call(player, "media_pause", sample)
            if p.get("night") and self._night(now) and not sample:
                self.screen("off")
            self._keep({})
            return
        if here and p.get("monitor") and not p["night"] and self._night(now - timedelta(minutes=1)) and not sample:
            self.screen("on")  # the monitor just went dark for the night, and its speaker with it
            p["night"] = True
            self._keep(p)
        since = parse_iso(p.get("set_at"))
        if fade is not None and here and since is not None and now - since >= FADE_STEP:
            if player["volume"] is not None and abs(player["volume"] - p["set"]) > 2:
                self._keep(p | {"fade_until": None})  # changed in the Spotify app: that wins
                return
            share = min(1.0, 1 - (fade - now) / FADE)
            level = round(p["from"] + (p["to"] - p["from"]) * share)
            if level != p["set"]:
                await self._call(player, "volume_set", sample, volume_level=level / 100)
            self._keep(p | {"set": level, "set_at": iso(now), "fade_until": None if share >= 1 else p["fade_until"]})

    # ---- the clock
    def _done(self, alarm: dict[str, Any], day: str, words: str) -> None:
        self.db.execute("UPDATE music_alarms SET last_day = ?, last_at = ?, last_result = ? WHERE id = ?", (day, iso(utcnow()), words, alarm["id"]))

    async def tick(self) -> None:
        now, sample = self.clock(), self.ha.is_mocked()
        today = now.date().isoformat()
        async with self._busy:
            try:
                await self._follow(now, sample)
            except (*HA_ERRORS, NoSpeaker) as exc:
                log.warning("music: could not adjust what is playing: %s", exc.__class__.__name__)
            for alarm in self.alarms():
                hour, minute = map(int, alarm["at"].split(":"))
                late = now - now.replace(hour=hour, minute=minute, second=0, microsecond=0)
                if not alarm["enabled"] or alarm["last_day"] == today or now.weekday() not in alarm["days"] or not timedelta() <= late < LATE:
                    continue
                if why := self.away():
                    self._done(alarm, today, f"Skipped: {why}")
                    continue
                try:
                    await self._start(alarm, sample, asked=False)
                except NotNow as exc:
                    self._done(alarm, today, str(exc))
                except (*HA_ERRORS, NoSpeaker) as exc:
                    words = str(exc) if isinstance(exc, NoSpeaker) else describe_error(exc, "Home Assistant")
                    if late >= RETRY:
                        self._done(alarm, today, f"Did not play. {words}")
                        await self.notify(f"Music did not start: {alarm['label']}", words)
                else:
                    self._done(alarm, today, "Played")
                    self.refresh()

    async def loop(self) -> None:
        while True:
            await asyncio.sleep(LOOP_SECONDS)
            if self.ha.is_configured() or self.ha.is_mocked():
                try:
                    await self.tick()
                except Exception as exc:  # the schedule must outlive any one bad night
                    log.exception("music schedule: %s", exc.__class__.__name__)
