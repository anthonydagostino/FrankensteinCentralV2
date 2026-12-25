"""The daily brief: a world model over the cache, inference rules on top, and a short list of things to do.

`world.py` turns every module's payload into typed facts. `rules.py` joins those facts into actions ("Wear the heavy
coat, hat and gloves", "Charge the portable battery and pack tonight", "Move $585 to checking") and notes ("Slept 7h25,
readiness 82"). This module runs the rules, keeps the brief short (at most three actions, a few notes, nothing said
twice) and renders the push text. The headline is the top action, never a row of fragments.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from ...cache import Cache
from .rules import RULES, TONE_RANK, rule_critical, rule_uncovered_warnings
from .world import World, build_world

MAX_ACTIONS = 3
MAX_NOTES = 5
QUIET = "Nothing needs you right now."

__all__ = ["World", "brief_as_text", "build_brief", "build_world"]


def build_brief(
    cache: Cache,
    finance: dict[str, Any] | None,
    benefits: dict[str, Any] | None,
    attention: list[dict[str, Any]],
    now: datetime,
    location: str | None = None,
    commute_min: int = 60,
    reactions: dict[str, Any] | None = None,
    cashback: dict[str, Any] | None = None,
    trip: dict[str, Any] | None = None,
    tasks: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """`reactions` is the current life mode's row (services/modes/reactions.py): sections to lead with, sections
    to drop (never the critical ones) and the workout hint the training rule adds."""
    reactions = reactions or {}
    world = build_world(
        cache,
        finance,
        benefits,
        attention,
        now,
        location,
        commute_min,
        workout_hint=str(reactions.get("workout_hint") or "normal"),
        mode=str(reactions.get("mode") or "HOME"),
        cashback=cashback,
        trip=trip,
        tasks=tasks,
    )
    drop = set(reactions.get("brief_drop") or [])
    items: list[dict[str, Any]] = []
    for rule in RULES:
        result = rule(world)
        if result and result["key"] not in drop:
            items.append(result)
    # what the strip knows that no rule spoke to: something down is an action, a warning a note. A rule that
    # already covered the source (the weather alert, a stale bank) said it once; the strip's wording is not added.
    covered = {src for it in items for src in it["sources"]}
    items = rule_critical(world, covered) + items
    items.extend(rule_uncovered_warnings(world, covered))

    first = list(reactions.get("brief_first") or [])
    lead = {k: i for i, k in enumerate(first)}
    actions = sorted((it for it in items if it["kind"] == "action"), key=lambda it: (TONE_RANK.get(it["tone"], 9), lead.get(it["key"], len(lead))))
    notes = [it for it in items if it["kind"] == "note"]
    overflow = [{**it, "kind": "note"} for it in actions[MAX_ACTIONS:]]
    actions = actions[:MAX_ACTIONS]
    notes = sorted(overflow + notes, key=lambda it: TONE_RANK.get(it["tone"], 9))[:MAX_NOTES]

    used = sorted({s for it in actions + notes for s in it["sources"]})
    return {
        "date": world.today,
        "day_part": world.day_part,
        "headline": actions[0]["title"] if actions else QUIET,
        "leave": leave_payload(world),
        "actions": actions,
        "notes": notes,
        "sources": used,
        "generated_at": now.isoformat(),
    }


def brief_as_text(brief: dict[str, Any]) -> str:
    """The push body: each action with its reason indented under it, then the notes on one line."""
    lines: list[str] = []
    for it in brief["actions"]:
        lines.append(f"• {it['title']}")
        if it.get("detail"):
            lines.append(f"  {it['detail']}")
    if not lines:
        lines.append(brief["headline"])
    if brief["notes"]:
        lines.append("")
        lines.append("Also: " + " · ".join(it["title"] for it in brief["notes"]))
    return "\n".join(lines)


def leave_payload(world: World) -> dict[str, Any] | None:
    """The leave-by moment as data (the commute rule says it in words): when to be out the door for the first
    in-person event still ahead, and the train that makes it when the board has one. None when nothing is ahead."""
    leave = world.leave_time()
    if leave is None or world.evening:
        return None
    must_leave, ev = leave
    if must_leave <= world.now:
        return None
    train = world.transit.latest_before(world.now, must_leave) if world.transit else None
    return {
        "at": (train.departs if train else must_leave).isoformat(),
        "event": ev.title,
        "event_at": ev.start.isoformat(),
        "location": ev.location or None,
        "train": None
        if train is None or world.transit is None
        else {"departs": train.departs.isoformat(), "origin": world.transit.origin, "via": train.via, "delay_min": train.delay_min},
    }
