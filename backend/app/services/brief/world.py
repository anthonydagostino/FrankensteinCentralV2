"""The world model behind the brief: typed facts read from every cache, with nothing said yet.

The rules in `rules.py` never touch raw module payloads. They read these facts, so a join such as "the coat you need at
the time you leave for the first in-person meeting" is one line there, and a payload change is fixed in one place here.
Every fact is None (or empty) when its source is missing, so a rule can tell "no data" from "nothing to report".
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any

from ...cache import Cache
from ...util import local_tz, money_or_none, parse_iso
from ..body import health_signals, training_verdict
from ..cashback import needs_activation

TRAVEL_WORDS = re.compile(
    r"\b(flight|fly|flying|airport|jfk|lga|ewr|amtrak|acela|trip|travel|vacation|hotel|airbnb|resort|cruise|road trip|boarding|check-in|checkin)\b",
    re.IGNORECASE,
)
FLIGHT_WORDS = re.compile(r"\b(flight|fly|flying|airport|jfk|lga|ewr|boarding)\b", re.IGNORECASE)
OUTDOOR_WORDS = re.compile(
    r"\b(run|running|hike|hiking|park|walk|bike|biking|cycling|golf|picnic|outdoor|outdoors|soccer|tennis|beach|bbq|barbecue|rooftop|football|softball|kayak)\b",
    re.IGNORECASE,
)
RAIN_POP = 40  # percent chance in an hour that counts as a rain window
SNOW_CODES = {71, 73, 75, 77, 85, 86}
ICE_CODES = {56, 57, 66, 67}
STORM_CODES = {95, 96, 99}
EVENING_START_HOUR = 18
MORNING_END_HOUR = 10


def _num(value: Any) -> float | None:
    try:
        return None if value is None else float(value)
    except (TypeError, ValueError):
        return None


def wind_chill(temp_f: float, wind_mph: float | None) -> float:
    """The National Weather Service wind chill, which is what "feels like" means below 50°F; the temperature otherwise."""
    if wind_mph is None or wind_mph <= 3 or temp_f > 50:
        return temp_f
    v = float(wind_mph**0.16)
    return float(35.74 + 0.6215 * temp_f - 35.75 * v + 0.4275 * temp_f * v)


# ------------------------------------------------------------------------- weather
@dataclass
class Hour:
    time: datetime
    temp: float | None
    feels: float | None
    pop: int
    code: int | None
    wind: float | None


@dataclass
class RainWindow:
    start: datetime
    end: datetime
    peak: int
    kind: str  # rain | snow | ice | storm


@dataclass
class WeatherFacts:
    feels_now: float | None
    gust_now: float | None
    hours: list[Hour]
    rain: list[RainWindow]
    aqi: int | None
    alerts: list[dict[str, Any]]
    tomorrow: dict[str, Any] | None

    def coldest(self, start: datetime, end: datetime, now: datetime | None = None) -> float | None:
        """The lowest feels-like between two instants; the current reading counts when `now` falls in the window."""
        values = [h.feels for h in self.hours if h.feels is not None and start <= h.time <= end]
        if now is not None and self.feels_now is not None and start <= now <= end:
            values.append(self.feels_now)
        return min(values) if values else None

    def warmest(self, start: datetime, end: datetime) -> float | None:
        values = [h.feels for h in self.hours if h.feels is not None and start <= h.time <= end]
        return max(values) if values else None

    def rain_between(self, start: datetime, end: datetime) -> RainWindow | None:
        for w in self.rain:
            if w.start <= end and w.end >= start:
                return w
        return None

    def max_wind(self, start: datetime, end: datetime) -> float | None:
        values = [h.wind for h in self.hours if h.wind is not None and start <= h.time <= end]
        if self.gust_now is not None:
            values.append(self.gust_now)
        return max(values) if values else None


def _kind(code: int | None) -> str:
    if code in SNOW_CODES:
        return "snow"
    if code in ICE_CODES:
        return "ice"
    if code in STORM_CODES:
        return "storm"
    return "rain"


def weather_facts(loc: dict[str, Any] | None, tomorrow: str) -> WeatherFacts | None:
    if not loc:
        return None
    current = loc.get("current") or {}
    hours: list[Hour] = []
    for raw in loc.get("next_12h") or []:
        t = parse_iso(raw.get("time"))
        if t is None:
            continue
        temp = _num(raw.get("temp"))
        wind = _num(raw.get("wind_mph"))
        feels = _num(raw.get("feels_like"))
        if feels is None and temp is not None:
            feels = wind_chill(temp, wind)
        hours.append(Hour(t, temp, feels, int(_num(raw.get("pop")) or 0), raw.get("code"), wind))
    windows: list[RainWindow] = []
    for h in hours:
        wet = h.pop >= RAIN_POP or h.code in SNOW_CODES or h.code in ICE_CODES or h.code in STORM_CODES
        if not wet:
            continue
        kind = _kind(h.code)
        if windows and windows[-1].end + timedelta(hours=1) >= h.time and windows[-1].kind == kind:
            windows[-1].end = h.time
            windows[-1].peak = max(windows[-1].peak, h.pop)
        else:
            windows.append(RainWindow(h.time, h.time, h.pop, kind))
    tomorrow_row = next((d for d in loc.get("daily") or [] if d.get("date") == tomorrow), None)
    aqi = loc.get("aqi")
    return WeatherFacts(
        feels_now=_num(current.get("feels_like")),
        gust_now=_num(current.get("gust_mph")),
        hours=hours,
        rain=windows,
        aqi=int(aqi) if isinstance(aqi, int | float) else None,
        alerts=list(loc.get("alerts") or []),
        tomorrow=tomorrow_row,
    )


# ------------------------------------------------------------------------- the day
@dataclass
class Event:
    title: str
    start: datetime
    end: datetime
    location: str
    remote: bool
    all_day: bool
    travel: bool
    flight: bool
    outdoor: bool

    @property
    def in_person(self) -> bool:
        return not self.remote and not self.all_day


@dataclass
class DayFacts:
    date: str
    events: list[Event] = field(default_factory=list)

    @property
    def timed(self) -> list[Event]:
        return [e for e in self.events if not e.all_day]

    def upcoming(self, now: datetime) -> list[Event]:
        return sorted((e for e in self.timed if e.end > now), key=lambda e: e.start)

    def first_in_person(self, now: datetime) -> Event | None:
        return next((e for e in self.upcoming(now) if e.in_person and e.start > now), None)

    def went_out(self, now: datetime) -> bool:
        """An in-person event has already started today, so you are probably out."""
        return any(e.in_person and e.start <= now for e in self.timed)

    @property
    def travel(self) -> list[Event]:
        return [e for e in self.events if e.travel]

    @property
    def outdoor(self) -> list[Event]:
        return [e for e in self.timed if e.outdoor]


def _event(raw: dict[str, Any]) -> Event | None:
    start = parse_iso(raw.get("start"))
    end = parse_iso(raw.get("end")) or start
    if start is None or end is None:
        return None
    title = str(raw.get("title") or "Untitled")
    location = str(raw.get("location") or "").strip()
    haystack = " ".join([title, location, str(raw.get("description") or "")])
    all_day = bool(raw.get("all_day"))
    travel = bool(TRAVEL_WORDS.search(haystack)) or (bool(raw.get("multi_day")) and bool(location))
    return Event(
        title=title,
        start=start,
        end=end,
        location=location,
        remote=bool(raw.get("join_url")) and not location,
        all_day=all_day,
        travel=travel,
        flight=bool(FLIGHT_WORDS.search(haystack)),
        outdoor=bool(OUTDOOR_WORDS.search(haystack)),
    )


def day_facts(calendar: dict[str, Any] | None, date: str) -> DayFacts:
    for d in (calendar or {}).get("days") or []:
        if d.get("date") == date:
            events = [ev for raw in d.get("events") or [] if (ev := _event(raw)) is not None]
            return DayFacts(date, events)
    return DayFacts(date)


# ------------------------------------------------------------------------- body and training
@dataclass
class BodyFacts:
    synced: bool
    slept_min: int | None
    readiness: int | None
    status: str  # unknown | stale | clear | watch | alert
    signals: list[str]
    advice: str | None


def body_facts(oura: dict[str, Any] | None) -> BodyFacts | None:
    if not oura or not oura.get("has_data"):
        return None
    health = health_signals(oura)
    night = (oura.get("sleep") or {}).get("night") or {}
    slept = night.get("total_sleep_min")
    readiness = (oura.get("readiness") or {}).get("score")
    return BodyFacts(
        synced=bool(oura.get("synced_today")),
        slept_min=int(slept) if slept is not None else None,
        readiness=int(readiness) if readiness is not None else None,
        status=str(health["status"]),
        signals=[str(s["label"]) for s in health["signals"]],
        advice=health.get("advice"),
    )


@dataclass
class TrainingFacts:
    verdict: str  # go | light | rest | unknown
    session: str | None
    factors: list[str]
    reason: str
    trained_today: bool
    last_session: str | None
    streak_days: int
    streak_at_risk: bool
    weighed_today: bool


def training_facts(oura: dict[str, Any] | None, lockin: dict[str, Any] | None, withings: dict[str, Any] | None = None) -> TrainingFacts | None:
    if not lockin and not oura:
        return None
    v = training_verdict(oura, lockin)
    streak = (lockin or {}).get("day_streak") or {}
    last = (lockin or {}).get("last_session") or {}
    return TrainingFacts(
        verdict=str(v["verdict"]),
        session=v.get("session"),
        factors=[str(f) for f in v.get("factors") or []],
        reason=str(v.get("reason") or ""),
        trained_today=bool(v["trained_today"]),
        last_session=last.get("name"),
        streak_days=int(streak.get("days") or 0),
        streak_at_risk=bool(streak.get("at_risk")),
        # stepping on either scale counts: Lock-In's or the Withings one
        weighed_today=bool((lockin or {}).get("weighed_today", True)) or bool((withings or {}).get("weighed_today")),
    )


# ------------------------------------------------------------------------- getting around
@dataclass
class Departure:
    departs: datetime
    via: str | None
    delay_min: int
    cancelled: bool
    track: str | None = None


@dataclass
class TransitFacts:
    origin: str
    outbound: list[Departure]
    destination: str = "the city"
    inbound: list[Departure] = field(default_factory=list)

    def reaches(self, deadline: datetime) -> bool:
        """The board lists only the next few trains. Asked in the morning about an evening event, its last train is not
        the last one that makes it, so nothing is said about trains until the board comes within an hour of the deadline."""
        return any(d.departs >= deadline - timedelta(hours=1) for d in self.outbound)

    def latest_before(self, now: datetime, deadline: datetime) -> Departure | None:
        if not self.reaches(deadline):
            return None
        options = [d for d in self.outbound if not d.cancelled and now <= d.departs <= deadline]
        return max(options, key=lambda d: d.departs) if options else None

    def cancelled_before(self, now: datetime, deadline: datetime) -> list[Departure]:
        """Trains that would have made it but are canceled: the ones worth a warning."""
        if not self.reaches(deadline):
            return []
        return [d for d in self.outbound if d.cancelled and now <= d.departs <= deadline]

    def next_home(self, now: datetime, count: int = 2) -> list[Departure]:
        return [d for d in self.inbound if not d.cancelled and d.departs >= now][:count]

    def cancelled_home(self, now: datetime, within: timedelta = timedelta(hours=2)) -> list[Departure]:
        return [d for d in self.inbound if d.cancelled and now <= d.departs <= now + within]


def _departures(rows: list[dict[str, Any]]) -> list[Departure]:
    out = []
    for raw in rows:
        departs = parse_iso(raw.get("departs"))
        if departs is not None:
            out.append(Departure(departs, raw.get("via") or None, int(raw.get("delay_min") or 0), raw.get("state") == "cancelled", raw.get("track") or None))
    return out


def station_short(name: str | None, fallback: str) -> str:
    """ "New York Penn Station" reads as "New York Penn" in a sentence."""
    text = re.sub(r"\s+station$", "", str(name or "").strip(), flags=re.IGNORECASE)
    return text or fallback


def transit_facts(transit: dict[str, Any] | None) -> TransitFacts | None:
    if not transit:
        return None
    return TransitFacts(
        station_short((transit.get("from") or {}).get("name"), "home"),
        _departures(transit.get("outbound") or []),
        station_short((transit.get("to") or {}).get("name"), "the city"),
        _departures(transit.get("inbound") or []),
    )


@dataclass
class SubwayFacts:
    disruptions: list[dict[str, Any]]

    @property
    def routes(self) -> list[str]:
        return sorted({str(r) for a in self.disruptions for r in a.get("routes") or []})


def subway_facts(subway: dict[str, Any] | None) -> SubwayFacts | None:
    if not subway:
        return None
    return SubwayFacts([a for a in subway.get("alerts") or [] if a.get("disruption")])


# ------------------------------------------------------------------------- money
@dataclass
class Bill:
    name: str
    amount: Decimal
    days: int


@dataclass
class Credit:
    card: str
    name: str
    remaining: str
    days_left: int


@dataclass
class MoneyFacts:
    bills_due: list[Bill]  # unpaid, due within the week, soonest first
    left_to_spend: Decimal | None
    pace: str | None
    checking: Decimal | None  # the balance of the checking account, if Firefly has one
    stale_hours: float | None
    expiring: list[Credit]  # soonest first
    missing: list[dict[str, Any]]

    @property
    def bills_total(self) -> Decimal:
        return sum((b.amount for b in self.bills_due), Decimal(0))


@dataclass
class CashbackFacts:
    """Discover 5%: the quarter to activate (if any) and this quarter's categories and cap progress."""

    activate_label: str | None  # "Q1 2027" when a window is open and the button is unpressed
    activate_categories: list[str]
    activate_deadline: str | None
    activate_days: int | None
    label: str
    categories: list[str]  # empty when the calendar does not have this quarter yet
    day_of_quarter: int
    spent: Decimal
    cap: Decimal
    elsewhere: Decimal
    activated: bool


def cashback_facts(cashback: dict[str, Any] | None, today: str) -> CashbackFacts | None:
    if not cashback or not cashback.get("configured"):
        return None
    pending = needs_activation(cashback)
    q = cashback.get("quarter") or {}
    if not q.get("known") and pending is None:
        return None
    start = date.fromisoformat(q["start"])
    return CashbackFacts(
        activate_label=pending["label"] if pending else None,
        activate_categories=[c["name"] for c in pending["categories"]] if pending else [],
        activate_deadline=pending["activation"]["deadline"] if pending else None,
        activate_days=int(pending["activation"]["days_to_deadline"]) if pending else None,
        label=q["label"],
        categories=[c["name"] for c in q["categories"]],
        day_of_quarter=(date.fromisoformat(today) - start).days + 1,
        spent=money_or_none(q.get("spent")) or Decimal(0),
        cap=money_or_none(q.get("cap")) or Decimal(0),
        elsewhere=money_or_none(q.get("elsewhere")) or Decimal(0),
        activated=bool(q["activation"]["activated"]),
    )


@dataclass
class TripFacts:
    """A planned trip: the one you are on, or the next one coming."""

    name: str
    place: str
    status: str  # upcoming or away
    days_until: int
    day_of: int | None
    days_left: int | None
    nights: int
    starts: str
    ends: str
    depart: str
    back: str
    unpacked: int
    total: int
    weather_days: list[dict[str, Any]]  # daily rows at the destination inside the forecast window

    def weather_line(self, today: str) -> str | None:
        """ "62° to 71°, light rain" for the trip's first day (or today while away), from the destination forecast."""
        target = today if self.status == "away" else self.starts
        row = next((d for d in self.weather_days if d.get("date") == target), None) or (self.weather_days[0] if self.weather_days else None)
        if not row or row.get("hi") is None:
            return None
        when = "today" if row.get("date") == today else f"on {datetime.fromisoformat(row['date']).strftime('%a')}"
        rain = ", rain likely" if (row.get("pop") or 0) >= RAIN_POP else ""
        return f"{self.place} {when}: {round(row['lo'])}° to {round(row['hi'])}°, {str(row.get('label') or '').lower()}{rain}"


def trip_facts(trip: dict[str, Any] | None) -> TripFacts | None:
    if not trip or trip.get("status") not in ("upcoming", "away"):
        return None
    packing = trip.get("packing") or {}
    weather = trip.get("weather") or {}
    return TripFacts(
        name=str(trip.get("name") or trip.get("place") or "trip"),
        place=str(trip.get("place") or trip.get("name") or "there"),
        status=str(trip["status"]),
        days_until=int(trip.get("days_until") or 0),
        day_of=trip.get("day_of"),
        days_left=trip.get("days_left"),
        nights=int(trip.get("nights") or 0),
        starts=str(trip.get("starts")),
        ends=str(trip.get("ends")),
        depart=str(trip.get("depart") or ""),
        back=str(trip.get("back") or ""),
        unpacked=int(packing.get("total") or 0) - int(packing.get("packed") or 0),
        total=int(packing.get("total") or 0),
        weather_days=list(weather.get("daily") or []),
    )


BILL_WINDOW_DAYS = 7
BENEFIT_WINDOW_DAYS = 14  # the same window the attention strip warns in, so the brief always speaks for it


def money_facts(finance: dict[str, Any] | None, benefits: dict[str, Any] | None) -> MoneyFacts | None:
    if not finance and not benefits:
        return None
    finance = finance or {}
    bills = [
        Bill(str(b.get("name") or "Bill"), money_or_none(b.get("amount")) or Decimal(0), int(b["days"]))
        for b in finance.get("bills") or []
        if not b.get("paid") and b.get("days") is not None and 0 <= int(b["days"]) <= BILL_WINDOW_DAYS
    ]
    bills.sort(key=lambda b: b.days)
    # the account the cash position settled on (finance.checking_match), so the brief and the Money page agree
    checking = money_or_none(((finance.get("cash") or {}).get("checking") or {}).get("balance"))
    fresh = finance.get("freshness") or {}
    expiring = [
        Credit(str(e.get("card_label") or "").replace("Amex ", ""), str(e.get("name") or "credit"), str(e.get("remaining") or "0"), int(e["days_left"]))
        for e in (benefits or {}).get("expiring_soon") or []
        if e.get("days_left") is not None and int(e["days_left"]) <= BENEFIT_WINDOW_DAYS
    ]
    expiring.sort(key=lambda c: c.days_left)
    return MoneyFacts(
        bills_due=bills,
        left_to_spend=money_or_none(finance.get("left_to_spend")),
        pace=finance.get("pace"),
        checking=checking,
        stale_hours=_num(fresh.get("hours_since")) if fresh.get("stale") else None,
        expiring=expiring,
        missing=list((benefits or {}).get("missing_credits") or []),
    )


# ------------------------------------------------------------------------- the world
@dataclass
class World:
    now: datetime
    now_local: datetime
    tz: Any
    today: str
    commute_min: int
    weather: WeatherFacts | None
    day: DayFacts
    tomorrow: DayFacts
    body: BodyFacts | None
    training: TrainingFacts | None
    transit: TransitFacts | None
    subway: SubwayFacts | None
    money: MoneyFacts | None
    cashback: CashbackFacts | None
    trip: TripFacts | None
    tasks: list[dict[str, Any]]  # open tasks as services/tasks.py lists them, soonest first
    attention: list[dict[str, Any]]
    workout_hint: str = "normal"  # from the life mode's reactions row
    mode: str = "HOME"  # the life mode itself, for rules that depend on where you are

    @property
    def evening(self) -> bool:
        return self.now_local.hour >= EVENING_START_HOUR

    @property
    def day_part(self) -> str:
        hour = self.now_local.hour
        if hour < 5:
            return "night"
        if hour < 12:
            return "morning"
        if hour < EVENING_START_HOUR:
            return "afternoon"
        return "evening"

    def local(self, hour: int, minute: int = 0, days: int = 0) -> datetime:
        return (self.now_local + timedelta(days=days)).replace(hour=hour, minute=minute, second=0, microsecond=0)

    def leave_time(self) -> tuple[datetime, Event] | None:
        """When to be out the door for the first in-person event still ahead today."""
        first = self.day.first_in_person(self.now)
        if first is None:
            return None
        return first.start - timedelta(minutes=self.commute_min), first


def build_world(
    cache: Cache,
    finance: dict[str, Any] | None,
    benefits: dict[str, Any] | None,
    attention: list[dict[str, Any]],
    now: datetime,
    location: str | None,
    commute_min: int,
    workout_hint: str = "normal",
    mode: str = "HOME",
    cashback: dict[str, Any] | None = None,
    trip: dict[str, Any] | None = None,
    tasks: list[dict[str, Any]] | None = None,
) -> World:
    tz = local_tz()
    now_local = now.astimezone(tz)
    today = now_local.date().isoformat()
    tomorrow = (now_local + timedelta(days=1)).date().isoformat()
    oura_entry = cache.get("oura")
    oura = cache.data("oura") if (oura_entry and oura_entry.status != "disabled") else None
    weather = cache.data("weather") or {}
    locs = weather.get("locations") or {}
    loc = locs.get(location or weather.get("default") or "") or (next(iter(locs.values())) if locs else None)
    calendar = cache.data("calendar") or None
    return World(
        now=now,
        now_local=now_local,
        tz=tz,
        today=today,
        commute_min=commute_min,
        weather=weather_facts(loc, tomorrow),
        day=day_facts(calendar, today),
        tomorrow=day_facts(calendar, tomorrow),
        body=body_facts(oura),
        training=training_facts(oura, cache.data("lockin") or None, cache.data("withings") or None),
        transit=transit_facts(cache.data("transit") or None),
        subway=subway_facts(cache.data("subway") or None),
        money=money_facts(finance, benefits),
        cashback=cashback_facts(cashback, today),
        trip=trip_facts(trip),
        tasks=list(tasks or []),
        attention=list(attention),
        workout_hint=workout_hint,
        mode=mode,
    )
