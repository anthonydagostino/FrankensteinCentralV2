"""The subscription audit: what each recurring charge costs a year, how far its price has crept, and what Anthony
decided about it.

Built on the recurring detector's items (services/recurring.py), so a subscription is whatever repeats on a cadence
and was not ignored. Creep is the current amount against the first amount seen, times the charges in a year, with the
day the current price began. A decision is "keep" or "cancel" (with a day to do it by) and lives in the settings
table; "cancel by" within a week is a warning in the attention strip, and a charge that lands after the cancel day
says the cancellation did not take. There is no usage signal here: the dashboard does not know what was watched or
used, only what was paid.
"""

from __future__ import annotations

import re
from datetime import date
from decimal import Decimal
from typing import Any

from ..util import money, money_str
from .recurring import PER_YEAR

ZERO = Decimal("0.00")
DECISIONS = ("keep", "cancel")
CANCEL_SOON_DAYS = 7
MAX_NOTE = 200


def clean_decision(body: dict[str, Any]) -> dict[str, Any] | None:
    """The stored shape, or None to clear. Raises ValueError with words for the form."""
    decision = body.get("decision")
    if decision in (None, "", "undecided"):
        return None
    if decision not in DECISIONS:
        raise ValueError("decision must be keep or cancel")
    out: dict[str, Any] = {"decision": decision}
    by = body.get("by")
    if by:
        try:
            out["by"] = date.fromisoformat(str(by)[:10]).isoformat()
        except ValueError as exc:
            raise ValueError("by must be a date, YYYY-MM-DD") from exc
    note = str(body.get("note") or "").strip()
    if len(note) > MAX_NOTE:
        raise ValueError(f"note must be {MAX_NOTE} characters or fewer")
    if note:
        out["note"] = note
    return out


def is_bill(r: dict[str, Any], exclude: re.Pattern[str] | None) -> bool:
    """A recurring charge that is a bill rather than a subscription: the rent, the utilities, the phone. A charge
    whose amount varies is a bill too (a utility), whatever its name."""
    if r.get("variable"):
        return True
    if exclude is None:
        return False
    return any(exclude.search(str(r.get(k) or "")) for k in ("name", "merchant", "category"))


def audit(recurring: dict[str, Any] | None, decisions: dict[str, dict[str, Any]], today: date, exclude: re.Pattern[str] | None = None) -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    for r in (recurring or {}).get("items") or []:
        if r.get("ignored") or r.get("status") != "active" or is_bill(r, exclude):
            continue
        per_year = Decimal(PER_YEAR.get(r["cadence"], 12))
        history = r.get("price_history") or [{"date": r["first_seen"], "amount": r["amount"]}]
        first, now = money(history[0]["amount"]), money(r["amount"])
        creep = (now - first) * per_year if now > first and not r.get("variable") else ZERO
        d = decisions.get(r["key"]) or {}
        by = d.get("by")
        days_to = (date.fromisoformat(by) - today).days if by else None
        charged_after = bool(by and d.get("decision") == "cancel" and r["last_seen"] > by)
        items.append(
            {
                "key": r["key"],
                "name": r["name"],
                "merchant": r.get("merchant"),
                "category": r.get("category"),
                "cadence": r["cadence"],
                "amount": r["amount"],
                "annual_cost": r["annual_cost"],
                "monthly_cost": r["monthly_cost"],
                "total_paid": r.get("total_paid"),
                "first_seen": r["first_seen"],
                "last_seen": r["last_seen"],
                "next_expected": r["next_expected"],
                "occurrences": r["occurrences"],
                "variable": bool(r.get("variable")),
                "first_amount": money_str(first),
                "creep_year": money_str(creep),
                "creep_since": history[-1]["date"] if creep > 0 else None,
                "price_history": history,
                "decision": d.get("decision"),
                "by": by,
                "days_to": days_to,
                "note": d.get("note"),
                "charged_after": charged_after,
                "url": r.get("url"),
            }
        )
    items.sort(key=lambda i: (i["decision"] == "keep", -Decimal(i["annual_cost"])))
    cancel = [i for i in items if i["decision"] == "cancel"]
    totals = {
        "count": len(items),
        "annual_total": money_str(sum((Decimal(i["annual_cost"]) for i in items), ZERO)),
        "creep_total": money_str(sum((Decimal(i["creep_year"]) for i in items), ZERO)),
        "creep_count": sum(1 for i in items if Decimal(i["creep_year"]) > 0),
        "undecided": sum(1 for i in items if not i["decision"]),
        "keep": sum(1 for i in items if i["decision"] == "keep"),
        "cancel": len(cancel),
        "cancel_saves": money_str(sum((Decimal(i["annual_cost"]) for i in cancel), ZERO)),
    }
    return {"items": items, "totals": totals, "today": today.isoformat()}


def chips(data: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Cancel days within a week, and cancellations that did not take. At most three, soonest first."""
    out: list[dict[str, Any]] = []
    for i in (data or {}).get("items") or []:
        if i["decision"] != "cancel":
            continue
        yearly = f"${int(Decimal(i['annual_cost']))} a year"
        if i["charged_after"]:
            out.append(
                {
                    "severity": "warning",
                    "title": f"{i['name']} charged after its cancel day",
                    "detail": f"Charged {date.fromisoformat(i['last_seen']).strftime('%b %-d')}, the cancel day was {date.fromisoformat(i['by']).strftime('%b %-d')}. {yearly}.",
                    "order": -999,
                }
            )
        elif i["days_to"] is not None and i["days_to"] <= CANCEL_SOON_DAYS:
            when = (
                "today"
                if i["days_to"] == 0
                else f"{-i['days_to']} days ago"
                if i["days_to"] < 0
                else f"in {i['days_to']} day{'s' if i['days_to'] != 1 else ''}"
            )
            out.append(
                {
                    "severity": "warning",
                    "title": f"Cancel {i['name']} by {date.fromisoformat(i['by']).strftime('%b %-d')}",
                    "detail": f"{when.capitalize()}, {yearly}. Next charge expected {date.fromisoformat(i['next_expected']).strftime('%b %-d')}.",
                    "order": i["days_to"],
                }
            )
    out.sort(key=lambda c: c["order"])
    return out[:3]
