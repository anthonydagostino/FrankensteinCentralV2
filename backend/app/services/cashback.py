"""Discover 5% cashback calendar: the quarter's categories, the activation window, and what has gone on the card.

Discover pays 5% on up to $1,500 of combined purchases a quarter in categories it names a month ahead, but only
once the cardholder activates them (from the first of the month before the quarter until the 14th of the
quarter's last month). The calendar below is Discover's published one; `cashback.calendar` in dashboard.yaml
adds or overrides quarters when a new year is announced. Whether a quarter is activated is something only the
cardholder knows, so it is a button here, stored in settings.

Purchases are matched to a category by the Firefly category or budget name first, then by merchant text; it is
a heuristic, meant to show roughly how much of the cap is used and how much went on other cards, never a
statement of what Discover will pay.
"""

from __future__ import annotations

import re
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from ..config_loader import CashbackConfig
from ..util import compile_pattern, money, money_str

ZERO = Decimal("0")
RATE = Decimal("0.05")
ACTIVATION_DEADLINE_DAY = 14  # of the quarter's last month
DEADLINE_WARN_DAYS = 14

# Discover's published 5% calendar, keyed "YYYYQn". Category names are the keys of MATCHERS.
CALENDAR: dict[str, list[str]] = {
    "2025Q1": ["Restaurants", "Home improvement stores", "Select streaming services"],
    "2025Q2": ["Grocery stores", "Wholesale clubs"],
    "2025Q3": ["Gas stations and EV charging", "Public transit"],
    "2025Q4": ["Amazon", "Target"],
    "2026Q1": ["Grocery stores", "Wholesale clubs", "Select streaming services"],
    "2026Q2": ["Restaurants", "Home improvement stores"],
    "2026Q3": ["Gas stations and EV charging", "Public transit", "Flights", "Drugstores"],
    "2026Q4": ["Entertainment", "Restaurants", "Utilities"],
    "2027Q1": ["Grocery stores", "Home improvement stores", "Department stores"],
}

# category -> (Firefly category or budget names, merchant text regex)
MATCHERS: dict[str, tuple[tuple[str, ...], str]] = {
    "Grocery stores": (("Groceries", "Grocery"), r"WEGMANS|SHOPRITE|SHOP RITE|TRADER JOE|WHOLE FOODS|ACME|STOP & SHOP|KROGER|ALDI|LIDL|INSTACART|FOODTOWN"),
    "Wholesale clubs": ((), r"COSTCO|SAM'?S CLUB|BJ'?S"),
    "Select streaming services": (("Streaming",), r"NETFLIX|HULU|DISNEY ?PLUS|SPOTIFY|PEACOCK|PARAMOUNT|APPLE TV|YOUTUBE PREMIUM|SLING|HBO|MAX\.COM"),
    "Restaurants": (("Dining", "Restaurants"), r"GRUBHUB|DOORDASH|UBER EATS|RESTAURANT|PIZZA|TACO|BURRITO|STARBUCKS|DUNKIN|CHIPOTLE|DINER|GRILL|CAFE"),
    "Home improvement stores": (("Home improvement",), r"HOME DEPOT|LOWE'?S|ACE HARDWARE|MENARDS"),
    "Gas stations and EV charging": (("Gas", "Fuel"), r"WAWA|SHELL|EXXON|\bMOBIL\b|SUNOCO|\bBP\b|QUIKCHEK|QUICKCHEK|CITGO|GULF|SUPERCHARGER|CHARGEPOINT|EVGO"),
    "Public transit": (("Transit", "Transport", "Transportation"), r"NJ ?TRANSIT|NJT|\bMTA\b|OMNY|AMTRAK|\bPATH\b|SEPTA"),
    "Flights": (("Flights", "Airfare"), r"UNITED|DELTA|AMERICAN AIR|JETBLUE|SOUTHWEST|SPIRIT AIR|ALASKA AIR|FRONTIER"),
    "Drugstores": (("Pharmacy", "Drugstore"), r"\bCVS\b|WALGREENS|RITE AID|DUANE READE"),
    "Entertainment": (("Entertainment",), r"\bAMC\b|REGAL|TICKETMASTER|STUBHUB|LIVE NATION|FANDANGO|CINEMARK|SEATGEEK"),
    "Utilities": (("Utilities",), r"JCP&L|PSE&G|PSEG|VERIZON|OPTIMUM|XFINITY|COMCAST|NATIONAL GRID|CON ED|T-MOBILE|AT&T"),
    "Department stores": (("Department stores",), r"MACY'?S|NORDSTROM|KOHL'?S|JCPENNEY|BLOOMINGDALE|DILLARD"),
    "Amazon": ((), r"AMAZON|AMZN"),
    "Target": ((), r"\bTARGET\b"),
}


def quarter_key(day: date) -> str:
    return f"{day.year}Q{(day.month - 1) // 3 + 1}"


def quarter_bounds(key: str) -> tuple[date, date]:
    year, q = int(key[:4]), int(key[-1])
    start = date(year, 3 * (q - 1) + 1, 1)
    end = (date(year + 1, 1, 1) if q == 4 else date(year, 3 * q + 1, 1)) - timedelta(days=1)
    return start, end


def next_quarter_key(key: str) -> str:
    year, q = int(key[:4]), int(key[-1])
    return f"{year + 1}Q1" if q == 4 else f"{year}Q{q + 1}"


def quarter_label(key: str) -> str:
    return f"Q{key[-1]} {key[:4]}"


def activation_window(key: str) -> tuple[date, date]:
    """Discover opens activation on the first of the month before the quarter and closes it on the 14th of the
    quarter's last month (activating late still pays from the quarter's first day)."""
    start, end = quarter_bounds(key)
    opens = (start - timedelta(days=1)).replace(day=1)
    return opens, date(end.year, end.month, ACTIVATION_DEADLINE_DAY)


def calendar_for(config: CashbackConfig) -> dict[str, list[str]]:
    return {**CALENDAR, **{k.upper(): list(v) for k, v in (config.calendar or {}).items()}}


def category_of(transaction: dict[str, Any], categories: list[str]) -> str | None:
    names = {str(transaction.get(k) or "").lower() for k in ("category", "category_name", "budget", "budget_name")}
    text = str(transaction.get("description") or "").upper()
    for cat in categories:
        labels, rx = MATCHERS.get(cat, ((), re.escape(cat)))
        if any(label.lower() in names for label in labels) or re.search(rx, text):
            return cat
    return None


def and_list(items: list[str]) -> str:
    low = [i[0].lower() + i[1:] if i not in ("Amazon", "Target") else i for i in items]
    if len(low) <= 1:
        return "".join(low)
    return ", ".join(low[:-1]) + " and " + low[-1]


def resolve_account(config: CashbackConfig, accounts: list[dict[str, Any]]) -> dict[str, Any] | None:
    rx = compile_pattern(config.firefly_account_match)
    return next((a for a in accounts if rx.search(str(a.get("name") or ""))), None)


def quarter_view(
    key: str,
    categories: list[str] | None,
    account_id: str,
    transactions: list[dict[str, Any]],
    today: date,
    cap: Decimal,
    activated: dict[str, Any],
) -> dict[str, Any]:
    start, end = quarter_bounds(key)
    opens, deadline = activation_window(key)
    view: dict[str, Any] = {
        "key": key,
        "label": quarter_label(key),
        "start": start.isoformat(),
        "end": end.isoformat(),
        "days_left": max(0, (end - today).days),
        "known": categories is not None,
        "categories": [],
        "activation": {
            "opens": opens.isoformat(),
            "deadline": deadline.isoformat(),
            "open": opens <= today <= deadline,
            "days_to_deadline": (deadline - today).days,
            "activated": key in activated,
            "activated_at": activated.get(key),
        },
    }
    if categories is None:
        return view
    on_card = dict.fromkeys(categories, ZERO)
    elsewhere = dict.fromkeys(categories, ZERO)
    for t in transactions:
        if t.get("type") != "withdrawal":
            continue
        try:
            when = date.fromisoformat(str(t.get("date"))[:10])
        except ValueError:
            continue
        if not start <= when <= end or when > today:
            continue
        cat = category_of(t, categories)
        if cat is None:
            continue
        bucket = on_card if str(t.get("source_id")) == account_id else elsewhere
        bucket[cat] += money(t.get("amount"))
    spent = sum(on_card.values(), ZERO)
    missed = sum(elsewhere.values(), ZERO)
    counted = min(spent, cap)
    view.update(
        {
            "categories": [{"name": c, "on_card": money_str(on_card[c]), "elsewhere": money_str(elsewhere[c])} for c in categories],
            "spent": money_str(spent),
            "cap": money_str(cap),
            "cap_left": money_str(max(ZERO, cap - spent)),
            "cashback": money_str((counted * RATE).quantize(Decimal("0.01"))),
            "elsewhere": money_str(missed),
            "elsewhere_missed": money_str((min(missed, max(ZERO, cap - spent)) * (RATE - Decimal("0.01"))).quantize(Decimal("0.01"))),
            "tip": f"Use Discover for {and_list(categories)}",
        }
    )
    return view


def build(config: CashbackConfig, accounts: list[dict[str, Any]], transactions: list[dict[str, Any]], today: date, activated: dict[str, Any]) -> dict[str, Any]:
    """The current quarter and the next one, each with its categories, cap progress and activation state."""
    account = resolve_account(config, accounts)
    if account is None:
        return {"configured": False, "message": f"No Firefly account matches {config.firefly_account_match!r}.", "card": None}
    calendar = calendar_for(config)
    this_key = quarter_key(today)
    next_key = next_quarter_key(this_key)
    cap = Decimal(config.cap)
    aid = str(account["id"])
    return {
        "configured": True,
        "card": {"id": aid, "name": account.get("name")},
        "rate": "5",
        "quarter": quarter_view(this_key, calendar.get(this_key), aid, transactions, today, cap, activated),
        "next": quarter_view(next_key, calendar.get(next_key), aid, transactions, today, cap, activated),
    }


def needs_activation(data: dict[str, Any] | None) -> dict[str, Any] | None:
    """The first quarter (this one, then the next) whose activation window is open, categories are known, and
    the button has not been pressed."""
    if not data or not data.get("configured"):
        return None
    for q in (data.get("quarter"), data.get("next")):
        if q and q["known"] and q["activation"]["open"] and not q["activation"]["activated"]:
            view: dict[str, Any] = q
            return view
    return None
