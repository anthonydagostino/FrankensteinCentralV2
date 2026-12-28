"""Restock predictor: the things bought again and again that are not subscriptions (creatine, contacts, razors,
toiletries), how often each comes around, and when it is next due.

Every withdrawal is clustered by merchant the same way the recurring detector does it. A cluster is a restock when
it has been bought at least MIN_PURCHASES times, its purchases come at a steady enough interval (the median absolute
deviation of the gaps within MAX_SPREAD of the median gap) and that gap is between `min_days` and `max_days`. A
subscription (a cluster the recurring detector already claims) is never a restock, and neither is anything in an
excluded category such as dining or gas. A "bought it" tick from the card counts as a purchase on the day it was
pressed until Firefly shows the real one.
"""

from __future__ import annotations

import statistics
from collections import Counter, defaultdict
from datetime import date, timedelta
from itertools import pairwise
from typing import Any

from ..util import compile_pattern, money, money_str
from .recurring import normalize_key

MIN_PURCHASES = 3
MAX_SPREAD = 0.5  # median absolute deviation of the gaps, as a share of the median gap
STEADY_SPREAD = 0.25
DUE_WITHIN_DAYS = 7
FADED_AFTER = 2.0  # overdue by this many intervals: it stopped being bought, drop it
DEFAULT_EXCLUDE = r"(?i)dining|restaurant|grocer|\bgas\b|fuel|transport|transit|coffee|\bbar\b|\buber|\blyft|\brent(al)?\b|utilit|subscription|statement|travel|hotel|airline|parking|\btolls?\b|shopping|clothing|apparel"


def interval_words(days: int) -> str:
    """How often a thing comes around, in the words a person would use."""
    if days < 14:
        return f"every {days} days"
    if days < 50:
        weeks = round(days / 7)
        return f"about every {weeks} weeks"
    months = round(days / 30.4)
    return "about monthly" if months <= 1 else f"about every {months} months"


def detect(
    transactions: list[dict[str, Any]],
    today: date,
    *,
    subscriptions: set[str] | None = None,
    bought: dict[str, str] | None = None,
    ignored: set[str] | None = None,
    labels: dict[str, str] | None = None,  # pattern (matched on the merchant key or the description) to a name
    exclude_match: str = DEFAULT_EXCLUDE,
    min_days: int = 10,
    max_days: int = 150,
    links: dict[str, Any] | None = None,
) -> dict[str, Any]:
    subscriptions = subscriptions or set()
    bought = bought or {}
    ignored = ignored or set()
    names = [(compile_pattern(pat), name) for pat, name in (labels or {}).items() if pat]
    exclude = compile_pattern(exclude_match) if exclude_match else None
    tmpl = (links or {}).get("transaction_template")
    clusters: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for t in transactions:
        if t.get("type") != "withdrawal":
            continue
        desc = t.get("description") or ""
        if exclude and (exclude.search(t.get("category_name") or "") or exclude.search(desc)):
            continue
        clusters[normalize_key(desc, t.get("destination_name"))].append(t)

    items: list[dict[str, Any]] = []
    for key, rows in clusters.items():
        if key in subscriptions:
            continue
        by_day: dict[str, dict[str, Any]] = {}
        for r in sorted(rows, key=lambda r: (r["date"], r.get("journal_id") or 0)):
            by_day.setdefault(str(r["date"])[:10], r)
        rows = list(by_day.values())
        if len(rows) < MIN_PURCHASES:
            continue
        dates = [date.fromisoformat(str(r["date"])[:10]) for r in rows]
        gaps = [(b - a).days for a, b in pairwise(dates)]
        median = statistics.median(gaps)
        if median <= 0 or not (min_days <= median <= max_days):
            continue
        spread = statistics.median(abs(g - median) for g in gaps) / median
        if spread > MAX_SPREAD:
            continue
        interval = round(median)
        last_bought = dates[-1]
        tick = bought.get(key)
        ticked = False
        if tick:
            try:
                tick_day = date.fromisoformat(tick)
            except ValueError:
                tick_day = None
            if tick_day and tick_day > last_bought:
                last_bought = tick_day
                ticked = True
        next_due = last_bought + timedelta(days=interval)
        days_until = (next_due - today).days
        if days_until < -interval * FADED_AFTER:
            continue  # it stopped being bought; nothing to predict
        amounts = [money(r["amount"]) for r in rows]
        common = Counter(str(r.get("description") or "").strip() for r in rows).most_common(1)[0][0]
        status = "overdue" if days_until < 0 else "due" if days_until <= DUE_WITHIN_DAYS else "ok"
        # a tick whose purchase never shows in Firefly (cash, another shop) covers one round: due again, it can be ticked again
        ticked = ticked and (status == "ok" or last_bought == today)
        items.append(
            {
                "key": key,
                "name": next((name for rx, name in names if rx.search(key) or rx.search(common)), common),
                "merchant": rows[-1].get("destination_name") or None,
                "category": rows[-1].get("category_name") or None,
                "interval_days": interval,
                "interval_words": interval_words(interval),
                "steady": spread <= STEADY_SPREAD,
                "occurrences": len(rows),
                "last_bought": last_bought.isoformat(),
                "ticked": ticked,
                "next_due": next_due.isoformat(),
                "days_until": days_until,
                "amount": money_str(amounts[-1]),
                "amount_avg": money_str(sum(amounts) / len(amounts)),
                "status": status,
                "ignored": key in ignored,
                "url": tmpl.format(group_id=rows[-1]["group_id"]) if tmpl and rows[-1].get("group_id") else None,
            }
        )
    items.sort(key=lambda i: (i["ignored"], i["days_until"], i["name"]))
    live = [i for i in items if not i["ignored"]]
    return {
        "items": items,
        "totals": {
            "count": len(live),
            "due_count": sum(1 for i in live if i["status"] == "due"),
            "overdue_count": sum(1 for i in live if i["status"] == "overdue"),
            "ignored_count": len(items) - len(live),
        },
        "today": today.isoformat(),
    }


def due_items(restock: dict[str, Any] | None) -> list[dict[str, Any]]:
    """The restocks worth a chip: due within the week or overdue, not ignored, not already ticked."""
    return [i for i in (restock or {}).get("items") or [] if i["status"] in ("due", "overdue") and not i["ignored"] and not i["ticked"]]


def chip_words(item: dict[str, Any]) -> tuple[str, str]:
    """Title and detail for the attention strip."""
    when = date.fromisoformat(item["next_due"]).strftime("%b %-d")
    if item["status"] == "overdue":
        ago = -int(item["days_until"])
        return f"Out of {item['name']}?", f"Was due {when}, {ago} day{'s' if ago != 1 else ''} ago, {item['interval_words']}. Tick it on the card when bought."
    days = int(item["days_until"])
    soon = "today" if days == 0 else "tomorrow" if days == 1 else f"in {days} days"
    return f"Running low: {item['name']}", f"Due about {when} ({soon}), {item['interval_words']}. Tick it on the card when bought."
