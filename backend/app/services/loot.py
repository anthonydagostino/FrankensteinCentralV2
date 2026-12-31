"""What the character owns: things to wear, weapons forged from the lifts, a home, and learned skills.

Nothing here is random. Every item says what unlocks it, and the weapons get better only when the lift does.
"""

from __future__ import annotations

import math
from collections import Counter
from datetime import date, timedelta
from typing import Any

from .fitness.calc import SetRow, session_e1rms
from .fitness.muscle_map import MuscleMap
from .xp import STATS, Event

SLOTS = ("title", "head", "face", "neck", "hand", "back", "pet", "aura")
AUTO_SLOTS = ("title", "neck", "hand", "back", "pet")  # these wear the newest find until something is picked by hand

# key, slot, name, line, what unlocks it (a kind of event, "level", "stat:<name>" or "streak:<name>"), how much
ITEMS: tuple[tuple[str, str, str, str, str, int], ...] = (
    ("t_stitched", "title", "the Stitched", "Held together by habit", "level", 2),
    ("t_early", "title", "the Unbroken", "Four weeks in a row", "streak:training", 4),
    ("t_tireless", "title", "the Tireless", "Does not know what an elevator is", "steps", 50),
    ("t_rested", "title", "the Well Slept", "Suspiciously good skin", "night", 60),
    ("t_frugal", "title", "the Untempted", "Walked past the bakery", "no_spend", 60),
    ("t_finisher", "title", "the Finisher", "The list fears him", "task", 60),
    ("t_wanderer", "title", "the Far Traveled", "Ask about the ferry", "place", 10),
    ("t_slayer", "title", "Bane of Bosses", "Six of them, so far", "boss", 6),
    ("t_legend", "title", "the Living Legend", "Level 50. Really.", "level", 50),
    ("t_iron", "title", "of a Thousand Workouts", "The gym named a rack after you", "session", 1000),
    ("t_centurion", "title", "the Centurion", "Level 100. The hard part starts now.", "level", 100),
    ("t_oath", "title", "Whose Word Is Stone", "Five yearly oaths kept", "oath", 5),
    ("t_author", "title", "Author of the Saga", "All 24 chapters, no skipping", "chapter", 24),
    ("t_eternal", "title", "the Eternal", "There is nothing above this", "level", 150),
    ("headband", "head", "Sweatband", "Ten workouts soaked in", "session", 10),
    ("nightcap", "head", "Nightcap", "For serious sleepers", "night", 10),
    ("tophat", "head", "Top hat", "Paid for by not buying things", "no_spend", 40),
    ("horned", "head", "Horned helm", "Heavy. Good.", "stat:strength", 10),
    ("wizard", "head", "Wizard hat", "Comes with opinions", "level", 15),
    ("crown", "head", "Crown", "The vault has a king", "stat:gold", 18),
    ("laurel", "head", "Golden laurel", "A thousand workouts, one wreath", "session", 1000),
    ("halo", "head", "Halo", "Earned it the slow way", "level", 100),
    ("shades", "face", "Shades", "Five days of steps in a row", "streak:steps", 5),
    ("monocle", "face", "Monocle", "To inspect receipts", "stat:gold", 8),
    ("glasses", "face", "Reading glasses", "Read the whole list", "task", 25),
    ("eyepatch", "face", "Eye patch", "Three places, one story", "place", 3),
    ("visor", "face", "Lightning visor", "Sees the list before it is written", "stat:discipline", 30),
    ("scarf", "neck", "Red scarf", "For windy walks", "steps", 15),
    ("chain", "neck", "Gold chain", "Ten trips to the vault", "saved", 10),
    ("medal", "neck", "Boss medal", "Won, not bought", "boss", 1),
    ("amulet", "neck", "Amulet of Two Years", "Twenty-four bosses in one stone", "boss", 24),
    ("coffee", "hand", "Coffee", "Ten tasks per cup", "task", 10),
    ("dumbbell", "hand", "Dumbbell", "Never leaves home without it", "session", 25),
    ("lantern", "hand", "Lantern", "Lights the way to bed", "night", 25),
    ("sword", "hand", "Sword of Records", "Reforged with every best", "pr", 15),
    ("staff", "hand", "Lightning staff", "It is alive", "level", 20),
    ("tome", "hand", "The Saga, bound", "Two books of it, so far", "chapter", 8),
    ("trident", "hand", "Trident", "Walked the sea floor for it", "steps", 1500),
    ("hammer", "hand", "Thunder hammer", "Only one lifter can pick it up", "stat:strength", 40),
    ("backpack", "back", "Traveler's pack", "Ready to go", "stat:adventure", 4),
    ("cape", "back", "Cape", "Level 10 and dramatic about it", "level", 10),
    ("wings", "back", "Dream wings", "Slept hard enough to fly", "stat:recovery", 12),
    ("jetpack", "back", "Jet pack", "After 100 days of walking, enough", "steps", 100),
    ("banner", "back", "Banner of Four Seasons", "Gold or better, four times", "season", 4),
    ("phoenix", "back", "Phoenix wings", "Burned down, got up, level 60", "level", 60),
    ("rat", "pet", "Lab rat", "Your first friend", "level", 3),
    ("cat", "pet", "Black cat", "Approves of quests", "quest", 15),
    ("bat", "pet", "Bat", "Sleeps when you sleep", "night", 30),
    ("raven", "pet", "Raven", "Brings you tasks", "task", 40),
    ("ghost", "pet", "Friendly ghost", "Haunts your bucket list", "bucket", 1),
    ("dragon", "pet", "Dragon hatchling", "Three bosses' worth of eggs", "boss", 3),
    ("wolf", "pet", "Dire wolf", "Five hundred workouts, one pack", "session", 500),
    ("golem", "pet", "Pocket golem", "Made from 48 bosses", "boss", 48),
    ("sparks", "aura", "Static", "Five records of charge", "pr", 5),
    ("embers", "aura", "Embers", "Trained hot", "stat:strength", 12),
    ("coins", "aura", "Coin shower", "It just follows you", "stat:gold", 14),
    ("moons", "aura", "Moonlight", "A hundred good nights", "night", 100),
    ("storm", "aura", "Thunderstorm", "Born in one", "level", 25),
    ("galaxy", "aura", "Galaxy", "You have your own orbit now", "level", 125),
    ("sun", "aura", "Second sun", "Ten years of good nights", "night", 3650),
)
BY_KEY = {i[0]: i for i in ITEMS}
UNLOCK_WORDS = {
    "session": "workouts",
    "pr": "days with a new best",
    "night": "nights of 7 hours",
    "steps": "days of 8,000 steps",
    "no_spend": "days with nothing spent",
    "saved": "days money moved to savings",
    "task": "tasks finished",
    "place": "places visited",
    "bucket": "bucket list wins",
    "quest": "quests done",
    "boss": "bosses beaten",
    "chapter": "chapters finished",
    "oath": "yearly oaths kept",
    "season": "seasons at Gold or better",
    "level": "levels",
    "streak:training": "training weeks in a row",
    "streak:steps": "days of steps in a row",
}


def wardrobe(counts: Counter[str], level: int, stats: dict[str, int], best_streaks: dict[str, int], chosen: dict[str, str | None]) -> dict[str, Any]:
    """Every item with how close it is, and what is being worn. An item once shown as won can be lost only when the
    deeds behind it are taken back."""

    def have(rule: str) -> int:
        kind, _, name = rule.partition(":")
        if kind == "level":
            return level
        return stats.get(name, 1) if kind == "stat" else best_streaks.get(name, 0) if kind == "streak" else counts[rule]

    items: list[dict[str, Any]] = []
    for key, slot, name, line, rule, need in ITEMS:
        n = have(rule)
        words = UNLOCK_WORDS.get(rule) or f"{rule.partition(':')[2].capitalize()} levels"
        items.append({"key": key, "slot": slot, "name": name, "line": line, "have": min(n, need), "need": need, "words": words, "owned": n >= need})
    owned = {i["key"] for i in items if i["owned"]}
    worn: dict[str, str | None] = {}
    for slot in SLOTS:
        pick = chosen.get(slot)
        if slot in chosen and (pick is None or pick in owned):
            worn[slot] = pick
        else:
            mine = [i["key"] for i in items if i["slot"] == slot and i["owned"]]
            worn[slot] = mine[-1] if mine and slot in AUTO_SLOTS else None
    closest = sorted((i for i in items if not i["owned"]), key=lambda i: -i["have"] / i["need"])[:3]
    return {"items": items, "worn": worn, "next": [i["key"] for i in closest]}


# ---- weapons
RARITIES = ((0.0, "Rusty"), (0.05, "Steel"), (0.15, "Enchanted"), (0.30, "Epic"), (0.50, "Legendary"), (0.80, "Mythic"), (1.20, "Divine"), (1.50, "Godforged"))
FORGE = {
    "chest": "Warhammer",
    "back": "Greatsword",
    "shoulders": "Battle axe",
    "biceps": "Twin daggers",
    "triceps": "Spear",
    "quads": "Siege ram",
    "hamstrings": "Chain whip",
    "glutes": "Catapult",
    "calves": "Winged boots",
    "abs": "Tower shield",
}
MIN_SESSIONS = 2
ARSENAL = 12


def arsenal(rows: list[SetRow], muscle_map: MuscleMap) -> list[dict[str, Any]]:
    """One weapon a lift: it is forged from how much stronger the lift is than on its first day."""
    out = []
    for exercise, points in session_e1rms(rows).items():
        entry = muscle_map.get(exercise)
        if entry is None or len(points) < MIN_SESSIONS or not entry.get("primary"):
            continue
        first = points[0][1]
        best_day, best = max(points, key=lambda p: p[1])
        gain = best / first - 1
        tier = max(i for i, (at, _) in enumerate(RARITIES) if gain >= at)
        following = RARITIES[tier + 1] if tier + 1 < len(RARITIES) else None
        out.append(
            {
                "key": exercise,
                "lift": entry["name"],
                "weapon": FORGE.get(entry["primary"][0], "Club"),
                "tier": tier,
                "rarity": RARITIES[tier][1],
                "best_lb": round(best),
                "best_day": best_day.isoformat(),
                "gain_pct": round(gain * 100),
                "next": following[1] if following else None,
                "next_lb": math.ceil(first * (1 + following[0])) if following else None,
                "sessions": len(points),
            }
        )
    return sorted(out, key=lambda w: (-w["tier"], -w["gain_pct"], w["lift"]))[:ARSENAL]


# ---- home and skills
HOMES = (
    (1, "A tent in the woods"),
    (3, "The covered wagon"),
    (5, "The old cabin"),
    (10, "The laboratory tower"),
    (15, "The windmill"),
    (20, "The castle"),
    (28, "The ice fortress"),
    (36, "The volcano lair"),
    (45, "The airship"),
    (55, "The city under the sea"),
    (65, "The golden pyramid"),
    (75, "The castle in the clouds"),
    (90, "The floating island"),
    (105, "The moon base"),
    (125, "The ring station"),
    (150, "The palace of the gods"),
)
SKILL_LEVELS = (3, 6, 10, 15, 22, 30, 40)
SKILLS = {
    "strength": ("Firm grip", "Iron frame", "Titan's back", "Unmovable", "World lifter", "Mountain mover", "Strength of a god"),
    "recovery": ("Light sleeper", "Deep sleeper", "Dream walker", "Night healer", "Eternal rest", "Time healer", "Reborn each dawn"),
    "stamina": ("Good shoes", "Long stride", "Trail legs", "Wind runner", "Never sits", "Horizon chaser", "Outruns lightning"),
    "gold": ("Coin counter", "Haggler", "Vault builder", "Golden touch", "Dragon's hoard", "Kingmaker", "Owns the mint"),
    "discipline": ("Early start", "Finisher", "Iron will", "Oath keeper", "Unshakable", "Law unto itself", "Bends time"),
    "adventure": ("Map reader", "Path finder", "World walker", "Legend hunter", "Off the map", "Draws the map", "Knows every star"),
}


def home(level: int) -> dict[str, Any]:
    tier = max(i for i, (at, _) in enumerate(HOMES) if level >= at)
    following = HOMES[tier + 1] if tier + 1 < len(HOMES) else None
    return {"tier": tier, "name": HOMES[tier][1], "next": following[1] if following else None, "next_level": following[0] if following else None}


def skills(stats: dict[str, int]) -> list[dict[str, Any]]:
    return [
        {"stat": s, "skills": [{"name": n, "level": at, "learned": stats.get(s, 1) >= at} for n, at in zip(SKILLS[s], SKILL_LEVELS, strict=True)]}
        for s in STATS
    ]


PACE_DAYS = 28
FAR = 365


def forecast(events: list[Event], today: date, level: int, items: list[dict[str, Any]], level_step: int, stat_step: int) -> list[dict[str, Any]]:
    """What comes next and about when, at the pace of the last four weeks. Streaks are left out: they are a choice."""
    since = (today - timedelta(days=PACE_DAYS - 1)).isoformat()
    total: Counter[str] = Counter()
    pace: Counter[str] = Counter()
    for e in events:
        for key, n in ((e.kind, 1), (f"stat:{e.stat}", e.xp), ("level", e.xp)):
            total[key] += n
            if e.day >= since:
                pace[key] += n

    def days_to(rule: str, need: int) -> int | None:
        step = level_step if rule == "level" else stat_step if rule.startswith("stat:") else None
        goal = need if step is None else step * need * (need - 1) // 2
        if pace[rule] == 0:
            return None
        return math.ceil(max(0, goal - total[rule]) * PACE_DAYS / pace[rule])

    owned = {i["key"] for i in items if i["owned"]}
    ahead = [("level", f"Level {level + 1}", days_to("level", level + 1))]
    ahead += [("home", name, days_to("level", at)) for at, name in HOMES if at > level]
    ahead += [("gear", f"Title: {name}" if slot == "title" else name, days_to(rule, need)) for key, slot, name, _, rule, need in ITEMS if key not in owned]
    near = sorted((n, kind, name) for kind, name, n in ahead if n is not None and n <= FAR)
    return [{"kind": kind, "name": name, "day": (today + timedelta(days=max(1, n))).isoformat()} for n, kind, name in near[:7]]


def month_ends(first: date, today: date, most: int = 12) -> list[date]:
    """The stops of the time machine: every year's end, the last day of each recent month, then today."""
    from .paycheck import month_bounds

    out = []
    d = first
    while (end := month_bounds(d)[1]) < today:
        out.append(end)
        d = date.fromordinal(end.toordinal() + 1)
    recent = out[-(most - 1) :]
    return [*(end for end in out[: -(most - 1)] if end.month == 12), *recent, today]
