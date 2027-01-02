"""Loads and validates config/dashboard.yaml and config/benefits.yaml."""

from __future__ import annotations

import re
from datetime import date
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any, Literal

import yaml
from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field, ValidationError, field_validator, model_validator

from .util import compile_pattern, money


class ConfigError(RuntimeError):
    """Raised when a YAML config file is missing or invalid."""


# --------------------------------------------------------------------------
# dashboard.yaml
# --------------------------------------------------------------------------
class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Location(StrictModel):
    name: str
    lat: float
    lon: float
    default: bool = False


class WeatherConfig(StrictModel):
    locations: list[Location] = Field(min_length=1)
    units: Literal["imperial", "metric"] = "imperial"

    @model_validator(mode="after")
    def _one_default(self) -> WeatherConfig:
        if not any(loc.default for loc in self.locations):
            self.locations[0].default = True
        return self

    @property
    def default_location(self) -> Location:
        return next(loc for loc in self.locations if loc.default)


class Feed(StrictModel):
    name: str
    env: str
    color: str = "#4ade80"


class CalendarConfig(StrictModel):
    lookahead_days: int = 30
    feeds: list[Feed] = []


class FinanceConfig(StrictModel):
    currency: str = "USD"
    hide_amounts_by_default: bool = False
    kiosk_hide_amounts: bool = True
    stale_after_hours: int = 48
    net_worth_include_types: list[str] = ["asset", "liabilities"]
    checking_match: str | None = None  # regex on the Firefly account name; the account that pays the cards (default: the first defaultAsset)
    savings_match: str | None = None  # the account never used for the cards unless a purchase is marked as from it (default: the first savingAsset)
    # an asset account whose name matches is a card even when Firefly holds it as a plain asset (SimpleFIN imports do that)
    card_match: str = r"(?i)amex|american express|discover|platinum|gold card|credit card|\bcard\b|visa|mastercard|capital one|sapphire|freedom"
    # a card payment booked only on the card's side is taken off checking too, from this day on (older ones were settled by hand)
    card_payments_since: date = date(2026, 12, 25)


PlanGroup = Literal["fixed", "envelope", "sinking"]
PayEvery = Literal["weekly", "biweekly", "semimonthly", "monthly"]


class PlanLine(StrictModel):
    """One line of the paycheck plan: a monthly amount and what counts against it (a regex on the Firefly category
    name, then the description). fixed: a bill, tracked by whether it posted this cycle. envelope: spend money
    for the cycle. sinking: set aside each check for something that comes once or twice a year."""

    name: str
    group: PlanGroup = "envelope"
    monthly: Decimal = Field(ge=0)
    match: str = ""
    note: str = ""
    # set-asides only: the pot grows by `monthly` every month from `since` (the first pay date when unset), starting
    # with `opening` (money already put aside), and a charge matched to the line draws from the pot
    since: date | None = None
    opening: Decimal = Field(default=Decimal("0"), ge=0)


class PlanTransfer(StrictModel):
    """Where savings go: a name and an amount (monthly for `savings`, per lump for `quarterly`). `account` is the
    Firefly account the money goes to, so the year's card counts real transfers; without one it says "not tracked"."""

    name: str
    amount: Decimal = Field(ge=0)
    note: str = ""
    account: str = Field(default="", max_length=120)


class PaycheckConfig(StrictModel):
    """The month's plan, funded by the paychecks (services/paycheck.py): lines are monthly amounts judged month to
    date, the checks expected in a month follow `every` from the first pay date `anchor` (none before it), and
    the paycheck itself is the deposit into checking that matches `match`."""

    every: PayEvery = "biweekly"
    anchor: date | None = None  # the first pay date; no check is expected before it, and the cadence counts from it
    check: Decimal | None = Field(default=None, ge=0)  # the expected take-home of one check, used for checks not landed yet
    match: str = r"(?i)payroll|direct dep|salary|paycheck"
    lines: list[PlanLine] = []
    savings: list[PlanTransfer] = []  # monthly, in priority order; the rest of the month's income goes to the last one
    quarterly: list[PlanTransfer] = []  # what each quarterly lump is assigned to the day it lands
    quarterly_note: str = ""
    quarterly_match: str = Field(default="", max_length=300)  # what the quarterly deposit looks like; the paycheck `match` does not cover it


class CardConfig(StrictModel):
    id: str
    label: str
    firefly_account_match: str = ""
    firefly_account_id: int | None = None
    annual_fee: Decimal = Decimal("0")


class CashbackConfig(StrictModel):
    """Discover 5% calendar tracking (services/cashback.py). `calendar` adds or overrides quarters, e.g. {"2027Q2": [...]}."""

    firefly_account_match: str = "(?i)discover"
    cap: Decimal = Decimal("1500")
    calendar: dict[str, list[str]] = {}


class SubscriptionsConfig(StrictModel):
    """The subscription audit (services/subscriptions.py): which recurring charges are not subscriptions."""

    exclude_match: str = (
        r"(?i)rent|mortgage|lease|electric|\bgas\b|water|utilit|wireless|internet|cable|insurance|loan|tuition|parking|garage|storage|daycare|tax"
    )


class RestockConfig(StrictModel):
    """The restock predictor (services/restock.py): purchases that come around again that are not subscriptions."""

    exclude_match: str = r"(?i)dining|restaurant|grocer|gas\b|fuel|transport|transit|coffee|\bbar\b|uber|lyft|rent|utilit|subscription|statement|travel|hotel|airline|parking|toll|shopping|clothing|apparel"
    min_days: int = Field(default=10, ge=2)
    max_days: int = Field(default=150, ge=7)
    labels: dict[str, str] = {}  # a pattern on the merchant (case-insensitive) to the name you call the thing


class LinkTile(StrictModel):
    name: str
    env_url: str
    icon: str = "link"


class Probe(StrictModel):
    name: str
    url_env: str
    path: str = "/"
    auth: str | None = None
    expect: int = 200


class UiConfig(StrictModel):
    theme: str = "dark"
    accent: str = "#4ade80"
    kiosk_rotate_seconds: int = 0


class PlannedTripConfig(StrictModel):
    """A trip added once on startup (services/plans.py); after that it is edited on the dashboard, not here."""

    key: str  # unique; the dashboard remembers which keys it has already added
    place: str
    lat: float
    lon: float
    starts: date
    ends: date
    kind: Literal["work", "weekend", "vacation"] = "vacation"
    name: str = ""
    region: str | None = None
    country: str | None = None
    country_code: str | None = None
    depart: str = ""
    back: str = ""
    notes: str = ""
    items: list[str] = []  # packing items on top of the template for the kind


class RenewalConfig(StrictModel):
    """A document or renewal seeded once from the yaml (services/renewals.py); the card keeps it after that."""

    key: str  # unique; the dashboard remembers which keys it has already added
    name: str
    due: date
    every_months: int = Field(default=12, ge=0, le=240)  # 0 means once
    note: str = ""
    url: str = ""
    unsure: bool = False  # a placeholder date: the card says so and the attention strip stays quiet until it is set


class DashboardConfig(StrictModel):
    owner_name: str = "Anthony"
    timezone: str = "America/New_York"
    weather: WeatherConfig
    calendar: CalendarConfig = CalendarConfig()
    finance: FinanceConfig = FinanceConfig()
    cards: list[CardConfig] = []
    cashback: CashbackConfig = CashbackConfig()
    restock: RestockConfig = RestockConfig()
    subscriptions: SubscriptionsConfig = SubscriptionsConfig()
    links: list[LinkTile] = []
    probes: list[Probe] = []
    ui: UiConfig = UiConfig()
    trips: list[PlannedTripConfig] = []
    renewals: list[RenewalConfig] = []
    paycheck: PaycheckConfig = PaycheckConfig()

    @model_validator(mode="after")
    def _trip_keys_unique(self) -> DashboardConfig:
        keys = [t.key for t in self.trips]
        if len(keys) != len(set(keys)):
            raise ValueError("trips: every key must be unique")
        rkeys = [r.key for r in self.renewals]
        if len(rkeys) != len(set(rkeys)):
            raise ValueError("renewals: every key must be unique")
        return self


# --------------------------------------------------------------------------
# homelab.yaml: the hardware map drawn on the Systems page
# --------------------------------------------------------------------------
NodeKind = Literal["internet", "router", "patch", "switch", "server", "pc", "laptop", "phone", "monitor", "adapter", "audio", "input", "console", "service"]
LinkKind = Literal["ethernet", "display", "usb", "audio", "wifi", "tailscale", "power"]
GRID_COLS, GRID_ROWS = 14, 9


class HomelabGroup(StrictModel):
    id: str
    name: str
    detail: str = ""
    cells: tuple[int, int, int, int]  # column, row, width, height


class Plug(StrictModel):
    """What is on one port of a switch or a patch panel; `to` is a node id, so the port lights up and traces to it."""

    port: str
    to: str | None = None
    label: str = ""


Clock = Annotated[str, Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")]


class HomelabNode(StrictModel):
    id: str
    kind: NodeKind
    name: str
    model: str = ""
    group: str | None = None
    pos: tuple[int, int]
    ip: str | None = None
    hostname: str | None = None
    port: int | None = None
    probe: str | None = None  # a probe name from dashboard.yaml, so the box lights up with the live check
    container: str | None = None  # a Docker container name, so the box shows its state, image and uptime
    sleep: Clock | None = None  # a monitor that goes dark on a schedule (the kiosk), in America/New_York
    wake: Clock | None = None
    notes: str = ""
    ports: list[str] = []
    plugs: list[Plug] = []
    specs: dict[str, str] = {}


class PhotoHotspot(StrictModel):
    node: str
    box: tuple[float, float, float, float]  # left, top, width, height as fractions of the photo

    @model_validator(mode="after")
    def _inside(self) -> PhotoHotspot:
        x, y, w, h = self.box
        if not (0 <= x <= 1 and 0 <= y <= 1 and 0 < w <= 1 - x + 1e-9 and 0 < h <= 1 - y + 1e-9):
            raise ValueError(f"hotspot {self.node}: box must be fractions inside the photo")
        return self


class HomelabPhoto(StrictModel):
    src: str  # served from the built frontend, e.g. /homelab/rack.jpg
    title: str
    caption: str = ""
    hotspots: list[PhotoHotspot] = []


class HomelabLink(StrictModel):
    from_: str = Field(alias="from")
    to: str
    kind: LinkKind = "ethernet"
    label: str = ""
    from_port: str = ""
    to_port: str = ""


class HomelabConfig(StrictModel):
    groups: list[HomelabGroup] = []
    nodes: list[HomelabNode] = []
    links: list[HomelabLink] = []
    photos: list[HomelabPhoto] = []

    @model_validator(mode="after")
    def _consistent(self) -> HomelabConfig:
        ids = [n.id for n in self.nodes]
        if len(ids) != len(set(ids)):
            raise ValueError("nodes: every id must be unique")
        groups = {g.id for g in self.groups}
        for n in self.nodes:
            if n.group is not None and n.group not in groups:
                raise ValueError(f"node {n.id}: unknown group {n.group}")
            if not (0 <= n.pos[0] < GRID_COLS and 0 <= n.pos[1] < GRID_ROWS):
                raise ValueError(f"node {n.id}: pos must be within {GRID_COLS} columns and {GRID_ROWS} rows")
        for link in self.links:
            for end in (link.from_, link.to):
                if end not in ids:
                    raise ValueError(f"link {link.from_} to {link.to}: unknown node {end}")
        for n in self.nodes:
            for plug in n.plugs:
                if plug.to is not None and plug.to not in ids:
                    raise ValueError(f"node {n.id} port {plug.port}: unknown node {plug.to}")
            if (n.sleep is None) != (n.wake is None):
                raise ValueError(f"node {n.id}: sleep and wake go together")
        for photo in self.photos:
            for spot in photo.hotspots:
                if spot.node not in ids:
                    raise ValueError(f"photo {photo.title}: unknown node {spot.node}")
        return self


# --------------------------------------------------------------------------
# smarthome.yaml: what the Smart home page cannot learn from Home Assistant
# --------------------------------------------------------------------------
class PlannedDevice(StrictModel):
    kind: Literal["light", "switch", "vacuum", "camera", "climate", "sensor", "lock"]
    name: str
    owned: bool = False
    how: str = ""


class CameraView(StrictModel):
    """A close-up cut out of a camera's picture. One size for both sides, so the cut keeps the picture's shape."""

    name: str
    zoom: tuple[float, float, float]  # left, top, size as fractions of the picture
    camera: str | None = None

    @model_validator(mode="after")
    def _inside(self) -> CameraView:
        x, y, size = self.zoom
        if not (x >= 0 and y >= 0 and 0.05 <= size <= 1 and x + size <= 1 + 1e-9 and y + size <= 1 + 1e-9):
            raise ValueError(f"view {self.name}: zoom must be left, top, size as fractions inside the picture")
        return self


class EnergyConfig(StrictModel):
    """The energy tile: which power sensor is the whole apartment, and what a kWh costs."""

    main: str | None = None  # the power sensor that measures the whole home; without it the plugs are summed
    rate_per_kwh: float | None = Field(default=None, ge=0)  # dollars; leave it out to show kWh only


class MusicConfig(StrictModel):
    speaker: str = "OptiPlex"  # the name of the Spotify player on this machine
    player: str | None = None  # the Home Assistant entity; without it the first Spotify player
    wakes_screen: bool = True  # the speaker is in the monitor, which is silent while its screen sleeps
    night: tuple[str, str] = ("23:00", "07:00")  # when the kiosk turns the monitor off

    @field_validator("night")
    @classmethod
    def _clocks(cls, value: tuple[str, str]) -> tuple[str, str]:
        if not all(re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", v) for v in value):
            raise ValueError("night must be two times like 23:00 and 07:00")
        return value


class SmartHomeConfig(StrictModel):
    planned: list[PlannedDevice] = []
    energy: EnergyConfig = EnergyConfig()
    music: MusicConfig = MusicConfig()
    views: list[CameraView] = []
    hide: list[str] = []
    show_switches: list[str] = []
    webcam: str | None = None  # the camera whose video go2rtc on this machine has


# --------------------------------------------------------------------------
# benefits.yaml
# --------------------------------------------------------------------------
Period = Literal["monthly", "quarterly", "semiannual", "annual", "multi_year"]
Tracking = Literal["matched", "credits_only", "manual", "inferred"]


Amount = Annotated[Decimal, AfterValidator(money)]


def _pattern(value: Any) -> re.Pattern[str]:
    if not isinstance(value, str):
        raise ValueError("Input should be a valid string")
    return compile_pattern(value)


Patterns = list[Annotated[re.Pattern[str], BeforeValidator(_pattern)]]  # an invalid regex matches literally


class Benefit(StrictModel):
    id: str
    card: str
    name: str
    cap: Amount
    period: Period
    period_caps: dict[str, Amount] = {}
    period_years: float = 4.0  # multi_year only
    tracking: Tracking = "matched"
    enrollment_required: bool = True
    active_from: date | None = None
    active_until: date | None = None
    purchase_patterns: Patterns = []
    purchase_exclude_patterns: Patterns = []
    credit_patterns: Patterns = []
    # inferred benefits: a charge at the merchant on any account during the period counts the benefit as used
    usage_patterns: Patterns = []
    usage_exclude_patterns: Patterns = []
    notes: str = ""

    @field_validator("period_caps", mode="before")
    @classmethod
    def _string_keys(cls, value: Any) -> Any:
        if isinstance(value, dict):
            return {str(k): v for k, v in value.items()}
        return value

    def is_active_on(self, d: date) -> bool:
        if self.active_from and d < self.active_from:
            return False
        return not (self.active_until and d > self.active_until)

    def matches_merchant(self, text: str) -> bool:
        return any(p.search(text) for p in self.purchase_patterns)

    def matches_exclude(self, text: str) -> bool:
        return any(p.search(text) for p in self.purchase_exclude_patterns)

    def matches_credit(self, text: str) -> bool:
        return any(p.search(text) for p in self.credit_patterns)

    def matches_usage(self, text: str) -> bool:
        """A charge that shows the benefit was spent in the merchant's app (Uber Cash on a ride), on any account."""
        return any(p.search(text) for p in self.usage_patterns) and not any(p.search(text) for p in self.usage_exclude_patterns)


class BenefitsCatalog(StrictModel):
    last_verified: date
    benefits: list[Benefit]

    @model_validator(mode="after")
    def _unique_ids(self) -> BenefitsCatalog:
        seen: set[str] = set()
        for b in self.benefits:
            if b.id in seen:
                raise ValueError(f"duplicate benefit id: {b.id}")
            seen.add(b.id)
        return self


# --------------------------------------------------------------------------
def _format_validation_error(path: Path, exc: ValidationError) -> str:
    lines = [f"Invalid config file {path}:"]
    for err in exc.errors():
        loc = ".".join(str(p) for p in err["loc"]) or "(root)"
        lines.append(f"  key '{loc}': {err['msg']}")
    return "\n".join(lines)


def _load_yaml(path: Path) -> dict[str, Any]:
    if not path.exists():
        raise ConfigError(f"Config file not found: {path}")
    with path.open("r", encoding="utf-8") as fh:
        try:
            data = yaml.safe_load(fh)
        except yaml.YAMLError as exc:
            raise ConfigError(f"Could not parse {path}: {exc}") from exc
    if not isinstance(data, dict):
        raise ConfigError(f"{path} must contain a mapping at the top level")
    return data


def load_dashboard_config(path: Path) -> DashboardConfig:
    """Parse and validate dashboard.yaml; raises ConfigError with a readable message."""
    data = _load_yaml(path)
    try:
        return DashboardConfig.model_validate(data)
    except ValidationError as exc:
        raise ConfigError(_format_validation_error(path, exc)) from exc


def load_benefits_catalog(path: Path) -> BenefitsCatalog:
    """Parse and validate benefits.yaml; raises ConfigError with a readable message."""
    data = _load_yaml(path)
    try:
        return BenefitsCatalog.model_validate(data)
    except ValidationError as exc:
        raise ConfigError(_format_validation_error(path, exc)) from exc


@lru_cache
def get_dashboard_config() -> DashboardConfig:
    """dashboard.yaml from the configured config directory."""
    from .settings import get_settings

    return load_dashboard_config(get_settings().config_dir / "dashboard.yaml")


def load_homelab_config(path: Path) -> HomelabConfig:
    """Parse and validate homelab.yaml; a missing file is an empty map, not an error."""
    if not path.exists():
        return HomelabConfig()
    data = _load_yaml(path)
    try:
        return HomelabConfig.model_validate(data)
    except ValidationError as exc:
        raise ConfigError(_format_validation_error(path, exc)) from exc


@lru_cache
def get_homelab_config() -> HomelabConfig:
    from .settings import get_settings

    return load_homelab_config(get_settings().config_dir / "homelab.yaml")


def load_smarthome_config(path: Path) -> SmartHomeConfig:
    """Parse and validate smarthome.yaml; a missing file is an empty one, not an error."""
    if not path.exists():
        return SmartHomeConfig()
    try:
        return SmartHomeConfig.model_validate(_load_yaml(path))
    except ValidationError as exc:
        raise ConfigError(_format_validation_error(path, exc)) from exc


@lru_cache
def get_smarthome_config() -> SmartHomeConfig:
    from .settings import get_settings

    return load_smarthome_config(get_settings().config_dir / "smarthome.yaml")


@lru_cache
def get_benefits_catalog() -> BenefitsCatalog:
    """benefits.yaml from the configured config directory."""
    from .settings import get_settings

    return load_benefits_catalog(get_settings().config_dir / "benefits.yaml")
