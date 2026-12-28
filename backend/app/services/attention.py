"""Builds the attention strip from every cached module."""

from __future__ import annotations

import hashlib
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any

from ..cache import Cache
from ..util import local_tz as _local_tz
from ..util import parse_iso
from .body import health_signals, training_verdict
from .cashback import DEADLINE_WARN_DAYS, and_list, needs_activation
from .fitness.settings import FitnessSettings
from .plans import PACK_WINDOW_DAYS
from .renewals import chips as renewal_chips
from .restock import chip_words, due_items
from .scale import scale_insights
from .tasks import reminder

SEVERITY_RANK = {"critical": 0, "warning": 1, "info": 2}
MAX_ITEMS = 6
CADENCE_NOUN = {
    "weekly": "week",
    "biweekly": "two weeks",
    "monthly": "month",
    "bimonthly": "two months",
    "quarterly": "quarter",
    "semiannual": "six months",
    "annual": "year",
}


def item_id(source: str, title: str, occasion: str = "") -> str:
    """A stable name for one chip: the same source, title and occasion mean the same thing, however often it is rebuilt."""
    return hashlib.sha256(f"{source}|{occasion}|{title}".encode()).hexdigest()[:12]


def _item(severity: str, icon: str, title: str, detail: str | None, link: str | None, source: str, ts: str | None = None, occasion: str = "") -> dict[str, Any]:
    """One chip. `occasion` is the day, week or deadline it is about, for a title that comes round again word for word:
    a "got it" to today's umbrella must not hide next month's."""
    # a critical item is something broken; it cannot be waved away, only fixed
    return {
        "id": item_id(source, title, occasion),
        "severity": severity,
        "icon": icon,
        "title": title,
        "detail": detail,
        "link": link,
        "source": source,
        "time": ts,
        "dismissable": severity != "critical",
    }


def without_dismissed(items: list[dict[str, Any]], dismissed: dict[str, Any]) -> list[dict[str, Any]]:
    """The items the user has not said "got it" to. A critical item is never hidden, whatever was stored."""
    return [i for i in items if i["id"] not in dismissed or i["severity"] == "critical"]


def build_attention(
    cache: Cache,
    benefits: dict[str, Any] | None,
    finance_summary: dict[str, Any] | None,
    now: datetime,
    location: str | None = None,
    recurring: dict[str, Any] | None = None,
    fitness_settings: FitnessSettings | None = None,
    cashback: dict[str, Any] | None = None,
    trip: dict[str, Any] | None = None,
    tasks: list[dict[str, Any]] | None = None,
    restock: dict[str, Any] | None = None,
    renewals: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Every item, critical first. Each rule reads only cached data so the strip never calls out. The strip shows
    MAX_ITEMS of them, cut by the caller once the hidden ones are out."""
    items: list[dict[str, Any]] = []
    local = now.astimezone(_local_tz())
    today = local.date().isoformat()
    week = "{}-W{:02d}".format(*local.isocalendar()[:2])

    # Tasks that are late or due today, as one chip. A "got it" lasts for the day and for these tasks: the next day, or
    # one more task coming due, brings the reminder back.
    due = reminder(tasks or [])
    if due:
        chip = _item("warning", "list-todo", due["title"], due["detail"], "/tasks", "tasks", None)
        chip["id"] = item_id("tasks", f"{today}|{due['ids']}")
        items.append(chip)

    # A planned trip leaving within two days with things still to pack
    if trip and trip.get("status") == "upcoming" and trip.get("days_until") is not None and int(trip["days_until"]) <= PACK_WINDOW_DAYS:
        packing = trip.get("packing") or {}
        left = int(packing.get("total") or 0) - int(packing.get("packed") or 0)
        if left > 0:
            when = {0: "today", 1: "tomorrow"}.get(int(trip["days_until"]), f"in {trip['days_until']} days")
            items.append(_item("info", "luggage", f"Pack for {trip.get('place')}: {left} left", f"{trip.get('name')} leaves {when}.", None, "plans"))

    # Discover 5%: a quarter whose activation window is open and whose button has not been pressed
    quarter = needs_activation(cashback)
    if quarter:
        days = int(quarter["activation"]["days_to_deadline"])
        cats = and_list([c["name"] for c in quarter["categories"]])
        items.append(
            _item(
                "warning" if days <= DEADLINE_WARN_DAYS else "info",
                "percent",
                f"Activate Discover 5% for {quarter['label']}",
                f"{cats[0].upper() + cats[1:]}. Takes a minute at discover.com; last day {quarter['activation']['deadline']}.",
                "https://www.discover.com/credit-cards/cash-back/",
                "cashback",
            )
        )

    # Weather alerts and badges
    weather = cache.data("weather") or {}
    locs = weather.get("locations") or {}
    loc = locs.get(location or weather.get("default") or "", None) or (next(iter(locs.values())) if locs else None)
    if loc:
        for alert in loc.get("alerts") or []:
            sev = alert.get("severity")
            if sev in ("Extreme", "Severe"):
                items.append(
                    _item("critical", "triangle-alert", alert.get("event") or "Weather alert", alert.get("headline"), None, "weather", alert.get("effective"))
                )
            elif sev == "Moderate":
                items.append(
                    _item(
                        "warning", "cloud-alert", alert.get("event") or "Weather alert", alert.get("headline"), None, "weather", alert.get("effective"), today
                    )
                )
        if "umbrella" in (loc.get("badges") or []):
            items.append(_item("info", "umbrella", "Umbrella today", "Rain likely in the next 12 hours", None, "weather", occasion=today))

    # Vaultwarden
    vault_entry = cache.get("vault")
    vault = cache.data("vault") or {}
    if vault_entry and vault_entry.status not in ("disabled",):
        if vault_entry.status == "error" or vault.get("online") is False:
            items.append(_item("critical", "shield-off", "Vaultwarden is down", vault.get("error") or vault_entry.error, vault.get("public_url"), "vault"))
        backup = vault.get("backup") or {}
        if backup.get("available") and backup.get("age_hours") is not None and backup["age_hours"] > 48:
            items.append(
                _item(
                    "warning",
                    "database-backup",
                    "Vaultwarden backup is old",
                    f"Newest backup is {backup['age_hours']:.0f} hours old",
                    None,
                    "vault",
                    occasion=week,
                )
            )

    # Containers
    docker = cache.data("docker") or {}
    for group in docker.get("groups") or []:
        for c in group.get("containers") or []:
            if c.get("critical") and c.get("state") != "running":
                items.append(
                    _item(
                        "critical",
                        "container",
                        f"{c['display_name']} is {c['state']}",
                        c.get("status"),
                        c.get("url") or docker.get("portainer_url"),
                        "containers",
                    )
                )
            elif c.get("health") == "unhealthy":
                items.append(
                    _item(
                        "warning",
                        "heart-pulse",
                        f"{c['display_name']} is unhealthy",
                        c.get("status"),
                        c.get("url") or docker.get("portainer_url"),
                        "containers",
                        occasion=week,
                    )
                )

    # Benefits
    if benefits:
        per_card: dict[str, list[dict[str, Any]]] = {}
        for e in benefits.get("expiring_soon") or []:
            per_card.setdefault(e["card_label"], []).append(e)
        for label, entries in per_card.items():
            # one short line per card; the credits themselves are the detail, so a busy month end is not a wall of text
            parts = [f"${e['remaining']} {e['name']}" for e in entries]
            days = min(e["days_left"] for e in entries)
            when = "today" if days <= 0 else "tomorrow" if days == 1 else f"in {days} days"
            total = sum((Decimal(str(e["remaining"])) for e in entries), Decimal("0"))
            n = len(entries)
            short = label.replace("Amex ", "")
            title = f"{short}: {n} credit{'s' if n > 1 else ''} expire{'' if n > 1 else 's'} {when}, ${total:.2f} left"
            items.append(
                _item(
                    "warning", "badge-dollar-sign", title, ", ".join(parts), "/benefits", "benefits", occasion=(local.date() + timedelta(days=days)).isoformat()
                )
            )
        items.extend(
            _item(
                "warning",
                "circle-help",
                f"{m['card_label'].replace('Amex ', '')}: missing {m['name']} credit",
                m["message"],
                "/benefits",
                "benefits",
                occasion=m["message"],
            )
            for m in benefits.get("missing_credits") or []
        )

    # Finance freshness
    if finance_summary:
        fresh = finance_summary.get("freshness") or {}
        if fresh.get("stale"):
            items.append(
                _item(
                    "warning",
                    "database-zap",
                    "Finance data looks stale",
                    f"Newest bank transaction is {fresh.get('hours_since', 0):.0f} hours old, check the SimpleFIN import",
                    finance_summary.get("links", {}).get("home"),
                    "finance",
                    occasion=week,
                )
            )

    # Lock-In training
    lockin_entry = cache.get("lockin")
    lockin = cache.data("lockin") or {}
    if lockin_entry and lockin_entry.status not in ("disabled",) and lockin:
        link = lockin.get("public_url")
        risk = lockin.get("streak_risk")
        needed = lockin.get("sessions_needed_for_streak") or 0
        if risk == "at_risk" and needed > 0:
            items.append(
                _item(
                    "warning",
                    "dumbbell",
                    f"Streak at risk: {needed} session{'s' if needed > 1 else ''} in {lockin.get('days_left_in_week')} day{'s' if lockin.get('days_left_in_week', 0) > 1 else ''}",
                    f"Next up: {(lockin.get('next_session') or {}).get('name', '')}",
                    link,
                    "lockin",
                    occasion=week,
                )
            )
        elif risk == "lost" and (lockin.get("streak_weeks") or 0) > 0:
            items.append(
                _item(
                    "warning",
                    "dumbbell",
                    f"{lockin.get('streak_weeks')} week streak ends this week",
                    f"{lockin.get('sessions_this_week')} of {lockin.get('streak_min_sessions')} sessions, {lockin.get('days_left_in_week')} days left",
                    link,
                    "lockin",
                    occasion=week,
                )
            )
        day_streak = lockin.get("day_streak") or {}
        if day_streak.get("at_risk") and day_streak.get("days") and not lockin.get("trained_today"):
            items.append(
                _item(
                    "warning",
                    "flame",
                    f"Train today to keep your {day_streak['days']} day streak",
                    f"Yesterday was a rest day. Next up: {(lockin.get('next_session') or {}).get('name', '')}",
                    link,
                    "lockin",
                    occasion=today,
                )
            )
        weighed = lockin.get("weighed_today") or (cache.data("withings") or {}).get("weighed_today")
        if not weighed and 10 <= local.hour < 22:
            items.append(_item("info", "scale", "Log your weight", "No weigh-in yet today", link, "lockin", occasion=today))
        if (lockin.get("phase") or {}).get("deload"):
            items.append(_item("info", "dumbbell", "Deload week", "Half the sets, stop 4 reps short of failure", link, "lockin", occasion=week))

    # Documents and renewals: the passport, the lease, the insurance. Sixty days out is a note, thirty a warning.
    items.extend(_item(c["severity"], "calendar-clock", c["title"], c["detail"], "/life", "renewals", occasion=c["occasion"]) for c in renewal_chips(renewals))

    # Restock: something bought on a rhythm is about due, or past it. The chip names the thing and when; the tick is on
    # the card. At most two, the most overdue first, so a shelf of toiletries does not crowd the strip.
    for item in sorted(due_items(restock), key=lambda i: i["days_until"])[:2]:
        title, detail = chip_words(item)
        items.append(_item("info", "shopping-basket", title, detail, "/money", "restock", occasion=item["next_due"]))

    # Recurring charges: a price increase is the one thing worth interrupting for
    if recurring:
        bumps = [r for r in recurring.get("items") or [] if r.get("price_increase") and not r.get("ignored") and r.get("status") == "active"]
        items.extend(
            _item(
                "warning",
                "receipt",
                f"{r['name']} went up to ${r['amount']}",
                f"Was ${r['previous_amount']} per {CADENCE_NOUN.get(r['cadence'], r['cadence'])}",
                r.get("url") or "/",
                "recurring",
            )
            for r in bumps[:2]
        )

    # Subway: live trouble on the lines of the watched stations (planned work stays in the panel)
    subway = cache.data("subway") or {}
    trouble = [a for a in subway.get("alerts") or [] if a.get("disruption")]
    if trouble:
        routes = sorted({r for a in trouble for r in a.get("routes") or []})
        items.append(
            _item(
                "warning",
                "train-track",
                f"Subway delays on the {', '.join(routes)}",
                trouble[0].get("header"),
                None,
                "subway",
                trouble[0].get("updated_at"),
                occasion=today,
            )
        )

    # Calendar
    cal = cache.data("calendar") or {}
    nxt = cal.get("next_event")
    # the calendar is read every few minutes; the countdown is worked out here, so it is never those minutes behind
    starts, ends = parse_iso((nxt or {}).get("start")), parse_iso((nxt or {}).get("end"))
    minutes_until = max(0, int((starts - now).total_seconds() // 60)) if starts else 999
    in_progress = bool(starts and ends and starts <= now < ends)
    over = bool(ends and ends <= now)
    if nxt and not over and not in_progress and minutes_until <= 30:
        items.append(
            _item(
                "info",
                "calendar-clock",
                f"{nxt['title']} in {minutes_until} min",
                nxt.get("location"),
                nxt.get("join_url"),
                "calendar",
                nxt.get("start"),
                occasion=str(nxt.get("start")),
            )
        )
    elif nxt and in_progress:
        items.append(
            _item(
                "info",
                "calendar-check",
                f"Now: {nxt['title']}",
                nxt.get("location"),
                nxt.get("join_url"),
                "calendar",
                nxt.get("start"),
                occasion=str(nxt.get("start")),
            )
        )

    # Oura: a low readiness is worth knowing before the day starts; a ring that did not sync or is nearly flat too
    oura_entry = cache.get("oura")
    oura = cache.data("oura") or {}
    if oura_entry and oura_entry.status not in ("disabled",) and oura:
        verdict = training_verdict(oura, cache.data("lockin"))
        if verdict["verdict"] == "rest" and not verdict["trained_today"]:
            items.append(_item("info", "moon", "Rest day: " + ", ".join(verdict["factors"][:3]), "Oura says under-recovered", None, "oura", occasion=today))
        if verdict.get("deload_due"):
            trend = verdict.get("hrv_trend") or {}
            items.append(
                _item(
                    "info",
                    "dumbbell",
                    "Take a deload week",
                    f"Three weeks of rising load and HRV down to {trend.get('week')} from {trend.get('last_week')}. Half the sets, stop 4 reps short.",
                    None,
                    "lockin",
                    occasion=week,
                )
            )
        health = health_signals(oura)
        if health["status"] == "alert":
            items.append(
                _item(
                    "warning",
                    "thermometer",
                    "Body under strain: " + ", ".join(s["label"] for s in health["signals"][:2]),
                    health["advice"],
                    None,
                    "oura",
                    occasion=today,
                )
            )
        battery = oura.get("battery") or {}
        if battery.get("level") is not None and int(battery["level"]) <= 20 and not battery.get("charging"):
            items.append(_item("warning", "battery-low", f"Ring battery {battery['level']}%", "Charge the Oura ring", None, "oura", occasion=today))
        if not oura.get("synced_today") and local.hour >= 10:
            items.append(
                _item("info", "refresh-cw", "Oura has no sleep for last night yet", "Open the Oura app to sync the ring", None, "oura", occasion=today)
            )

    # Withings scale: the warnings its readings raise (a missed week of weigh-ins, a pace off the plan, a water or
    # visceral fat flag); the info-grade ones stay on the card
    scale_entry = cache.get("withings")
    scale = cache.data("withings") or {}
    if scale_entry and scale_entry.status not in ("disabled",) and scale.get("has_data"):
        readings = scale_insights(scale, cache.data("lockin"), fitness_settings or FitnessSettings(), local.date())
        for sig in readings["signals"]:
            if sig["severity"] == "bad":
                items.append(_item("critical", "scale", sig["title"], sig["detail"], None, "withings", None))
            elif sig["severity"] == "warn":
                items.append(_item("warning", "scale", sig["title"], sig["detail"], None, "withings", occasion=week))

    # The apartment: water, smoke or gas is the one thing that cannot wait, and a stuck vacuum wants a hand
    home = cache.data("smarthome") or {}
    items.extend(
        _item("critical", "triangle-alert", f"{h['label']}: {h['name']}", h.get("room"), "/smart-home", "smarthome", h.get("changed"))
        for h in home.get("hazards") or []
        if h.get("on")
    )
    items.extend(
        _item(
            "warning", "triangle-alert", f"{v['name']} is stuck", v.get("error"), "/smart-home", "smarthome", v.get("changed"), occasion=str(v.get("changed"))
        )
        for v in home.get("vacuums") or []
        if v.get("state") == "error"
    )

    items.sort(key=lambda i: (SEVERITY_RANK.get(i["severity"], 9), i.get("time") or ""))
    return items
