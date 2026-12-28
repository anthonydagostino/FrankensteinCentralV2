from __future__ import annotations

import asyncio
import os
from datetime import date
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

os.environ["FC_ENV_FILE"] = os.devnull  # a real .env in the checkout must not turn a mock into the live service
os.environ.setdefault("MOCK_MODE", "true")
os.environ.setdefault("SECRET_KEY", "test-secret-key-that-is-long-enough")
os.environ.setdefault("KIOSK_TOKEN", "kiosk-token-for-tests-1234567890")

from app import auth as authlib
from app.config_loader import get_benefits_catalog, get_dashboard_config
from app.main import app, build_state
from app.services.benefits.engine import BenefitsEngine
from app.settings import Settings, get_settings

PLAT = {"id": "3", "name": "Amex Platinum"}
GOLD = {"id": "4", "name": "Amex Gold"}
CARD_ACCOUNTS = {"amex_platinum": PLAT, "amex_gold": GOLD}

_jid = [100]


def tx(d: str, kind: str, amount: str, description: str, account: str = "3", jid: int | None = None, notes: str = "") -> dict:
    """kind: purchase | deposit | payment | withdrawal(other outflow)."""
    _jid[0] += 1
    jid = jid or _jid[0]
    acct_name = "Amex Platinum" if account == "3" else "Amex Gold"
    base = {
        "journal_id": jid,
        "group_id": str(9000 + jid),
        "date": d,
        "amount": amount,
        "description": description,
        "category_name": "",
        "budget_name": "",
        "tags": [],
        "notes": notes,
        "external_id": None,
        "currency_code": "USD",
    }
    if kind in ("purchase", "withdrawal"):
        base.update(type="withdrawal", source_id=account, source_name=acct_name, destination_id="500", destination_name="Merchant")
    elif kind == "deposit":
        base.update(type="deposit", source_id="600", source_name="American Express", destination_id=account, destination_name=acct_name)
    elif kind == "payment":
        base.update(type="transfer", source_id="1", source_name="Checking", destination_id=account, destination_name=acct_name)
    else:
        raise ValueError(kind)
    return base


@pytest.fixture(scope="session")
def engine() -> BenefitsEngine:
    return BenefitsEngine(get_benefits_catalog(), get_dashboard_config().cards)


@pytest.fixture
def run(engine):
    def _run(rows, today: date, year: int | None = None, overrides: dict | None = None, manual: dict | None = None):
        return engine.compute(rows, CARD_ACCOUNTS, overrides or {}, manual or {}, today, year or today.year)

    return _run


def benefit(result: dict, benefit_id: str) -> dict:
    for card in result["cards"]:
        for b in card["benefits"]:
            if b["id"] == benefit_id:
                return b
    raise KeyError(benefit_id)


def D(value) -> Decimal:
    return Decimal(str(value))


@pytest.fixture(autouse=True)
def no_retry_pause(monkeypatch):
    """Retries still happen, without the real wait between them. Only integrations.base sees this asyncio."""

    async def instant(_seconds: float) -> None:
        return None

    monkeypatch.setattr("app.integrations.base.asyncio", SimpleNamespace(**{**vars(asyncio), "sleep": instant}))


FIXTURES = Path(__file__).resolve().parent.parent / "app" / "fixtures"


def api_client(tmp_path_factory, load: tuple[str, ...] | None = None, login: bool = False) -> TestClient:
    """The app on a new database in mock mode. `load` names the integrations to refresh first (all by default).

    No context manager: the lifespan must not run, so a test never touches the real data/ database.
    """
    state = build_state(get_settings(), db_path=str(tmp_path_factory.mktemp("db") / "test.db"))
    app.state.fc = state
    authlib._attempts.clear()  # other modules' logins count against the 5 per minute limiter

    async def refresh() -> None:
        for name in state.integrations if load is None else load:
            await state.scheduler.refresh_once(state.integrations[name])

    asyncio.run(refresh())
    client = TestClient(app)
    if login:
        assert client.post("/api/auth/login", json={"password": "x"}).status_code == 200
    return client


@pytest.fixture(scope="module")
def client(tmp_path_factory) -> TestClient:
    """Every integration loaded, not logged in. A module that needs less defines its own `client` over `api_client`."""
    return api_client(tmp_path_factory)


def live_settings(**defaults):
    """A `settings(**overrides)` for a test module: live mode, no .env file, and the module's own defaults."""

    def settings(**overrides) -> Settings:
        return Settings(_env_file=None, **{"mock_mode": False, **defaults, **overrides})

    return settings
