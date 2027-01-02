"""The cash position: what the cards owe, which account pays them, and what is left once they are paid.

The rule Anthony works by: every card (Amex Gold, Amex Platinum, Discover) is paid from checking, never from
savings, and when checking cannot cover the cards he waits for the next paycheck rather than dipping into
savings. So "checking after cards" is allowed to go negative, and that negative number is the one to look at.
A purchase he explicitly marks as paid from savings is taken out of the checking column and off savings
instead, until the matching transfer out of savings shows up in Firefly (or he unmarks it).

Card balances come straight from Firefly, which nets refunds and statement credits against purchases: a
$10 charge followed by a $10 credit leaves the card at $0 owed.
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from ..config_loader import FinanceConfig
from ..util import compile_pattern, money, money_str
from .finance import is_card_account, is_card_payment, owed_amount

ZERO = Decimal("0.00")
CHECKING_ROLES = ("defaultAsset",)
SAVINGS_ROLES = ("savingAsset",)
PAYMENT_MATCH_DAYS = 7  # a payment can leave checking a few days before or after the card shows it


def dollars(amount: Decimal) -> str:
    """$1,234.56 for a sentence (every other amount in the block stays a plain two decimal string)."""
    return f"${amount:,.2f}"


def _pick(accounts: list[dict[str, Any]], pattern: str | None, roles: tuple[str, ...], card_match: str) -> dict[str, Any] | None:
    """The configured regex wins; without one (or without a match) the first asset account in one of `roles`.
    Cards never qualify, whether Firefly marks them or only the name says so."""
    rx_card = compile_pattern(card_match) if card_match else None
    assets = [a for a in accounts if a.get("type") == "asset" and not is_card_account(a) and not (rx_card and rx_card.search(a.get("name") or ""))]
    if pattern:
        rx = compile_pattern(pattern)
        for a in assets:
            if rx.search(a.get("name") or ""):
                return a
    for a in assets:
        if str(a.get("role") or "") in roles:
            return a
    return None


def resolve_cash_accounts(config: FinanceConfig, accounts: list[dict[str, Any]]) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """(checking, savings): the account that pays the cards and the one that is never touched for them."""
    checking = _pick(accounts, config.checking_match, CHECKING_ROLES, config.card_match)
    savings = _pick(accounts, config.savings_match, SAVINGS_ROLES, config.card_match)
    if savings is not None and checking is not None and savings["id"] == checking["id"]:
        savings = None
    return checking, savings


def card_ids(accounts: list[dict[str, Any]], config: FinanceConfig | None = None) -> set[str]:
    """Which accounts are cards. Firefly's own marking (ccAsset, a credit card liability) always counts. With a config,
    so does an asset account whose name matches `card_match`, and any other asset account that is below zero and is
    not the checking or savings account: a bank fed card that Firefly holds as a plain asset is still money owed."""
    ids = {a["id"] for a in accounts if is_card_account(a)}
    if config is None:
        return ids
    checking, savings = resolve_cash_accounts(config, accounts)
    keep = {x["id"] for x in (checking, savings) if x is not None}
    rx = compile_pattern(config.card_match) if config.card_match else None
    for a in accounts:
        if a["id"] in ids or a["id"] in keep or a.get("type") != "asset" or a.get("role") == "savingAsset":
            continue
        if (rx is not None and rx.search(a.get("name") or "")) or money(a.get("balance")) < 0:
            ids.add(a["id"])
    return ids


def is_card_refund(t: dict[str, Any], cards: set[str]) -> bool:
    """Money coming back onto a card: a deposit whose destination is a card account (a merchant refund or a
    statement credit). A card payment never counts, whether it arrives as a transfer or as a deposit."""
    return t.get("type") == "deposit" and str(t.get("destination_id")) in cards and not is_card_payment(t, cards)


def is_card_purchase(t: dict[str, Any], cards: set[str]) -> bool:
    return t.get("type") == "withdrawal" and str(t.get("source_id")) in cards


def payments_not_off_checking(
    config: FinanceConfig, transactions: list[dict[str, Any]], checking: dict[str, Any] | None, cards: set[str]
) -> list[dict[str, Any]]:
    """Card payments that lowered a card in Firefly and never lowered checking.

    Checking is not bank fed, so a payment arrives from the card's side only, as a deposit. Until a Firefly rule turns it
    into a transfer, the card owes less and checking still holds the money, so "after the cards" would rise by the
    payment. Every card is paid from checking, so the payment is taken off it here. Not counted: a payment with its own
    withdrawal from checking (same amount, within a week), and one from before checking was last reconciled."""
    if checking is None:
        return []
    cid = checking["id"]
    since = config.card_payments_since.isoformat()
    reconciled = max(
        (t["date"] for t in transactions if t.get("type") == "reconciliation" and cid in (str(t.get("source_id")), str(t.get("destination_id")))), default=""
    )
    withdrawals = [t for t in transactions if t.get("type") == "withdrawal" and str(t.get("source_id")) == cid]
    used: set[int] = set()
    out = []
    for t in transactions:
        if t["date"] < since or t["date"] <= reconciled or not is_card_payment(t, cards):
            continue
        day, amount = date.fromisoformat(t["date"]), money(t["amount"])
        near = (w for w in withdrawals if w["journal_id"] not in used and abs(date.fromisoformat(w["date"]) - day) <= timedelta(days=PAYMENT_MATCH_DAYS))
        match = next((w for w in near if money(w["amount"]) == amount), None)
        if match is not None:
            used.add(match["journal_id"])
            continue
        out.append(t)
    return out


def marks_view(
    marks: dict[int, dict[str, Any]],
    transactions: list[dict[str, Any]],
    savings: dict[str, Any] | None,
    accounts_by_id: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """Every purchase marked as paid from savings, with whether the money has actually moved yet.

    A mark is settled once a transfer out of savings, dated on or after the purchase, matches its amount to the
    cent. Until then it is open: it still sits on the card, but checking is not expected to cover it."""
    by_journal = {int(t["journal_id"]): t for t in transactions}
    transfers_out = sorted(
        (t for t in transactions if t.get("type") == "transfer" and savings is not None and str(t.get("source_id")) == savings["id"]),
        key=lambda t: (t["date"], t["journal_id"]),
    )
    used: set[int] = set()
    out = []
    for journal_id, mark in sorted(marks.items(), key=lambda kv: kv[0]):
        t = by_journal.get(journal_id)
        if t is None:
            # the purchase has left the transaction window (or was deleted in Firefly): keep the mark visible, but it cannot count
            out.append(
                {
                    "journal_id": journal_id,
                    "known": False,
                    "description": mark.get("description") or "",
                    "amount": mark.get("amount"),
                    "date": mark.get("date"),
                    "account": None,
                    "settled": None,
                }
            )
            continue
        amount = money(t["amount"])
        settled_by = None
        for tr in transfers_out:
            if tr["journal_id"] in used or tr["date"] < t["date"]:
                continue
            if money(tr["amount"]) == amount:
                settled_by = tr
                used.add(tr["journal_id"])
                break
        acct = accounts_by_id.get(str(t.get("source_id")))
        out.append(
            {
                "journal_id": journal_id,
                "known": True,
                "description": t["description"],
                "amount": money_str(amount),
                "date": t["date"],
                "account": acct["name"] if acct else t.get("source_name"),
                "settled": settled_by is not None,
                "settled_on": settled_by["date"] if settled_by else None,
            }
        )
    return out


def position(
    config: FinanceConfig,
    accounts: list[dict[str, Any]],
    transactions: list[dict[str, Any]],
    marks: dict[int, dict[str, Any]],
    today: date,
) -> dict[str, Any]:
    """The cash position block of the finance summary (every amount a two decimal string, nulls when unknown)."""
    checking, savings = resolve_cash_accounts(config, accounts)
    by_id = {a["id"]: a for a in accounts}
    ids = card_ids(accounts, config)
    cards = [a for a in accounts if a["id"] in ids]
    card_rows = [{"id": a["id"], "name": a["name"], "owed": money_str(owed_amount(a))} for a in cards]
    cards_owed = sum((owed_amount(a) for a in cards), ZERO)
    mark_rows = marks_view(marks, transactions, savings, by_id)
    open_marks = [m for m in mark_rows if m["known"] and m["settled"] is False]
    from_savings = sum((money(m["amount"]) for m in open_marks), ZERO)
    # a mark can only shift what the cards still owe; never more than that
    from_savings = min(from_savings, cards_owed)
    cards_on_checking = cards_owed - from_savings

    checking_balance = money(checking["balance"]) if checking else None
    savings_balance = money(savings["balance"]) if savings else None
    payments = payments_not_off_checking(config, transactions, checking, ids)
    payments_due = sum((money(t["amount"]) for t in payments), ZERO)
    after_cards = checking_balance - payments_due - cards_on_checking if checking_balance is not None else None
    savings_after = savings_balance - from_savings if savings_balance is not None else None
    # Anthony's rule: checking goes into the cards as far as it reaches, never below zero; what it cannot cover
    # stays on the cards until the next paycheck. after_cards keeps the signed figure (the one "left to spend" shows).
    checking_left = max(ZERO, after_cards) if after_cards is not None else None
    cards_after_checking = max(ZERO, -after_cards) if after_cards is not None else None

    if checking is None:
        words = "No checking account found. Set finance.checking_match in dashboard.yaml."
    elif after_cards is not None and after_cards < 0:
        words = f"{checking['name']} goes to $0.00 against the cards; {dollars(-after_cards)} stays on the cards until the next paycheck, savings stays put."
    elif after_cards is not None:
        words = f"{checking['name']} covers the cards with {dollars(after_cards)} to spare."
    else:
        words = ""
    return {
        "checking": {"id": checking["id"], "name": checking["name"], "balance": money_str(checking_balance)}
        if checking and checking_balance is not None
        else None,
        "savings": {"id": savings["id"], "name": savings["name"], "balance": money_str(savings_balance)} if savings and savings_balance is not None else None,
        "cards": card_rows,
        "cards_owed": money_str(cards_owed),
        "from_savings": money_str(from_savings),
        "cards_on_checking": money_str(cards_on_checking),
        # paid to a card, and not yet taken off checking in Firefly
        "payments_due": money_str(payments_due),
        "payments": [
            {"journal_id": t["journal_id"], "date": t["date"], "amount": money_str(money(t["amount"])), "card": by_id[str(t["destination_id"])]["name"]}
            for t in payments
        ],
        "checking_after_cards": money_str(after_cards) if after_cards is not None else None,
        "checking_left": money_str(checking_left) if checking_left is not None else None,
        "cards_after_checking": money_str(cards_after_checking) if cards_after_checking is not None else None,
        "savings_after": money_str(savings_after) if savings_after is not None else None,
        "marks": mark_rows,
        "open_marks": len(open_marks),
        "words": words,
        "as_of": today.isoformat(),
    }
