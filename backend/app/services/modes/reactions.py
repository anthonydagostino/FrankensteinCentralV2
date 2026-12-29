"""Phase 4: what each mode changes, in one editable table that the features read.

A mode maps to the tiles to show first, the tiles to hide, the notification level, the brief sections to lead
with or drop, and the workout hint. Features ask `resolve()` for the current mode's row and act on it; none of
them carries a mode check of its own. Tiles the spec wants but the dashboard does not have yet are kept in the
table and reported under `missing`, so the layout skips them safely and the list says what is still to build.
"""

from __future__ import annotations

import json
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .engine import MODES, Mode

REACTIONS_KEY = "modes_reactions"

# every tile the dashboard renders today, in its default order (Today, Money, Body, Life, Home)
KNOWN_TILES: tuple[str, ...] = (
    "attention",
    "weekly",
    "brief",
    "tasks",
    "calendar",
    "weather",
    "subway",
    "milestones",
    "finance",
    "recurring",
    "restock",
    "subscriptions",
    "cards",
    "benefits",
    "salary",
    "training",
    "fitness",
    "oura",
    "withings",
    "trip",
    "globe",
    "plex",
    "bucket",
    "renewals",
    "character",
    "containers",
    "vault",
    "health",
    "homelab",
    "smarthome",
    "energy",
)
# what the spec calls a tile and what it is here
ALIASES: dict[str, str] = {
    "commute": "subway",
    "budget": "finance",
    "urgent alerts": "attention",
    "evening workout": "training",
    "midday workout": "training",
    # the trip tile carries the packing list, the return leg and the weather there
    "packing": "trip",
    "bag list": "trip",
    "return travel": "trip",
    "weather there": "trip",
}

NotificationLevel = Literal["all", "important", "urgent"]
WorkoutHint = Literal["normal", "evening", "midday", "hotel", "paused"]
# brief rule keys (services/brief/rules.py)
BRIEF_KEYS = (
    "weather-alert",
    "health",
    "trip",
    "tasks",
    "commute",
    "clothing",
    "outdoor",
    "air",
    "bedtime",
    "shortfall",
    "training",
    "credit",
    "sleep",
    "tomorrow",
    "tasks-tomorrow",
    "subway",
    "trip_home",
    "bills",
    "finance-stale",
    "missing-credit",
    "cashback",
    "weigh",
)


class Reaction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tiles: list[str] = Field(default_factory=list)  # shown first, in this order; the rest follow in default order
    hidden: list[str] = Field(default_factory=list)
    notification_level: NotificationLevel = "all"
    brief_first: list[str] = Field(default_factory=list)
    brief_drop: list[str] = Field(default_factory=list)
    workout_hint: WorkoutHint = "normal"


DEFAULTS: dict[Mode, Reaction] = {
    "HOME": Reaction(),
    "OFFICE": Reaction(tiles=["commute", "calendar", "training"], brief_first=["commute", "trip_home", "subway", "training"], workout_hint="evening"),
    "WFH": Reaction(
        tiles=["calendar", "lunch", "training"],
        hidden=["commute"],
        brief_first=["training", "outdoor"],
        brief_drop=["commute", "trip_home", "subway", "clothing"],
        workout_hint="midday",
    ),
    "WORK_TRAVEL": Reaction(
        tiles=["trip", "packing", "expenses", "cards", "calendar", "weather"],
        hidden=["commute", "containers", "vault", "health"],
        notification_level="important",
        brief_first=["trip", "bedtime", "tomorrow"],
        brief_drop=["commute", "trip_home", "subway", "clothing", "weigh"],
        workout_hint="hotel",
    ),
    "WEEKEND_AWAY": Reaction(
        tiles=["bag list", "return travel", "weather there", "weather", "calendar"],
        hidden=["commute", "containers", "vault", "health", "recurring", "restock", "subscriptions"],
        notification_level="important",
        brief_first=["trip", "weather-alert", "outdoor"],
        brief_drop=["commute", "trip_home", "subway", "bedtime", "weigh"],
    ),
    "VACATION": Reaction(
        tiles=["trip", "budget", "weather there", "weather", "finance"],
        hidden=["commute", "containers", "vault", "health", "recurring", "restock", "subscriptions", "training", "fitness", "weekly"],
        notification_level="urgent",
        brief_first=["trip", "shortfall", "bills"],
        brief_drop=["commute", "trip_home", "subway", "clothing", "training", "bedtime", "tomorrow", "weigh", "credit", "missing-credit", "cashback"],
    ),
    "SICK": Reaction(
        tiles=["attention", "brief", "calendar"],
        hidden=[
            "commute",
            "weather",
            "finance",
            "recurring",
            "restock",
            "subscriptions",
            "cards",
            "benefits",
            "salary",
            "training",
            "fitness",
            "oura",
            "withings",
            "trip",
            "globe",
            "plex",
            "bucket",
            "renewals",
            "character",
            "weekly",
            "tasks",
            "containers",
            "vault",
            "health",
            "homelab",
            "smarthome",
            "energy",
            "milestones",
        ],
        notification_level="urgent",
        brief_first=["health", "sleep"],
        brief_drop=[
            "commute",
            "subway",
            "clothing",
            "outdoor",
            "credit",
            "missing-credit",
            "weigh",
            "bedtime",
        ],  # training stays: it says the workout is paused
        workout_hint="paused",
    ),
}

URGENT_WORDS = ("bill", "due", "backup", "security", "down", "breach", "locked")
URGENT_SOURCES = ("vault",)


def canonical(tile: str) -> str:
    return ALIASES.get(tile.strip().lower(), tile.strip().lower())


def load_reactions(raw: str | None) -> dict[Mode, Reaction]:
    """The defaults with whatever the settings row overrides, mode by mode. A bad row falls back to the defaults."""
    table = {mode: r.model_copy() for mode, r in DEFAULTS.items()}
    if not raw:
        return table
    try:
        data = json.loads(raw)
    except ValueError:
        return table
    if not isinstance(data, dict):
        return table
    for mode, body in data.items():
        if mode in MODES and isinstance(body, dict):
            try:
                table[mode] = Reaction.model_validate({**table[mode].model_dump(), **body})
            except ValidationError:
                continue
    return table


def validate_table(data: dict[str, Any]) -> dict[str, Reaction]:
    """Validate a partial table from the API; unknown modes or fields raise ValueError."""
    out: dict[str, Reaction] = {}
    for mode, body in data.items():
        if mode not in MODES:
            raise ValueError(f"unknown mode {mode!r}")
        if not isinstance(body, dict):
            raise ValueError(f"{mode}: expected an object")
        try:
            out[mode] = Reaction.model_validate({**DEFAULTS[mode].model_dump(), **body})
        except ValidationError as exc:
            raise ValueError(f"{mode}: {exc.errors()[0].get('msg', 'invalid')}") from exc
    return out


def resolve(mode: Mode, table: dict[Mode, Reaction]) -> dict[str, Any]:
    """The row a feature acts on: the visible tiles in order, the hidden ones, and the tiles not built yet."""
    r = table.get(mode) or Reaction()
    wanted = [canonical(t) for t in r.tiles]
    hidden = {canonical(t) for t in r.hidden}
    missing = sorted({t for t in wanted if t not in KNOWN_TILES})
    first = list(dict.fromkeys(t for t in wanted if t in KNOWN_TILES and t not in hidden))
    rest = [t for t in KNOWN_TILES if t not in first and t not in hidden]
    return {
        "mode": mode,
        "tiles": first + rest,
        "hidden": sorted(hidden & set(KNOWN_TILES)),
        "missing": missing,
        "notification_level": r.notification_level,
        "brief_first": [k for k in r.brief_first if k in BRIEF_KEYS],
        "brief_drop": [k for k in r.brief_drop if k in BRIEF_KEYS],
        "workout_hint": r.workout_hint,
    }


def is_urgent(item: dict[str, Any]) -> bool:
    """Bills due, security alerts and failed backups always count as urgent, as does anything critical."""
    if item.get("severity") == "critical":
        return True
    if item.get("source") in URGENT_SOURCES:
        return True
    title = str(item.get("title") or "").lower()
    return any(w in title for w in URGENT_WORDS)


def filter_attention(items: list[dict[str, Any]], level: str) -> list[dict[str, Any]]:
    """What the strip and the push may say at this notification level."""
    if level == "urgent":
        return [i for i in items if is_urgent(i)]
    if level == "important":
        return [i for i in items if is_urgent(i) or i.get("severity") in ("critical", "warning")]
    return list(items)
