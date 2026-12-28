import { QueryClient } from "@tanstack/react-query";
import { fireEvent, screen } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BenefitsData,
  BriefData,
  BucketData,
  CalendarData,
  ContainersData,
  FinanceSummary,
  PlexData,
  SubwayData,
  TrainingData,
  TransitData,
  VaultData,
  WeatherData,
} from "../api/types";
import { Header } from "../components/Header";
import {
  benefitSummary,
  briefGlance,
  homeGlance,
  moneyGlance,
  readViewMode,
  routeColor,
  subwayGlance,
  trainingGlance,
  transitGlance,
  upcomingEvents,
  weatherGlance,
  writeViewMode,
} from "../lib/glance";
import { GlancePage } from "../pages/Glance";
import { KioskFrame } from "../pages/Kiosk";
import { renderWithProviders, testClient, envelope as env } from "./helpers";

const NOW = new Date("2026-11-12T14:00:00Z"); // 9:00 AM New York

const calendar: CalendarData = {
  now: NOW.toISOString(),
  next_event: null,
  month_density: {},
  feeds: [],
  days: [
    {
      date: "2026-11-12",
      label: "Thu",
      events: [
        {
          id: "past",
          title: "Morning run",
          start: "2026-11-12T12:30:00Z",
          end: "2026-11-12T13:00:00Z",
          all_day: false,
          multi_day: false,
          calendar: "p",
          color: "#0f0",
          location: null,
          description: null,
          join_url: null,
          tentative: false,
          in_progress: false,
        },
        {
          id: "now",
          title: "Standup",
          start: "2026-11-12T13:45:00Z",
          end: "2026-11-12T14:15:00Z",
          all_day: false,
          multi_day: false,
          calendar: "p",
          color: "#0f0",
          location: null,
          description: null,
          join_url: null,
          tentative: false,
          in_progress: true,
        },
        {
          id: "allday",
          title: "Trash day",
          start: "2026-11-12",
          end: "2026-11-13",
          all_day: true,
          multi_day: false,
          calendar: "p",
          color: "#0f0",
          location: null,
          description: null,
          join_url: null,
          tentative: false,
          in_progress: false,
        },
      ],
    },
    {
      date: "2026-11-13",
      label: "Fri",
      events: [
        {
          id: "tmrw",
          title: "Dentist",
          start: "2026-11-13T15:00:00Z",
          end: "2026-11-13T16:00:00Z",
          all_day: false,
          multi_day: false,
          calendar: "p",
          color: "#0f0",
          location: null,
          description: null,
          join_url: null,
          tentative: false,
          in_progress: false,
        },
      ],
    },
    { date: "2026-11-14", label: "Sat", events: [] },
  ],
};

const weather: WeatherData = {
  location: "Toms River",
  current: {
    temp: 52.4,
    feels_like: 50,
    humidity: 60,
    code: 1,
    label: "Mostly clear",
    icon: "cloud-sun",
    is_day: true,
    wind_mph: 8,
    gust_mph: null,
    precip_in: 0,
  },
  next_12h: Array.from({ length: 12 }, (_, i) => ({
    time: `2026-11-12T${String(15 + i).padStart(2, "0")}:00:00Z`,
    temp: 50 + i,
    pop: i * 5,
    code: 1,
    icon: "sun",
    wind_mph: 5,
  })),
  daily: [
    { date: "2026-11-12", hi: 58, lo: 41, pop: 10, precip: 0, code: 1, label: "Today", icon: "sun", sunrise: null, sunset: null, uv: 3, wind_max: 10 },
    { date: "2026-11-13", hi: 61, lo: 44, pop: 40, precip: 0.1, code: 61, label: "Fri", icon: "cloud-rain", sunrise: null, sunset: null, uv: 2, wind_max: 12 },
  ],
  alerts: [
    {
      id: "a",
      event: "Wind Advisory",
      severity: "Moderate",
      urgency: null,
      headline: null,
      description: null,
      instruction: null,
      effective: null,
      expires: null,
      area: null,
    },
  ],
  badges: ["Windy"],
  aqi: null,
  available: ["Toms River"],
  units: "imperial",
};

const finance = {
  currency: "USD",
  firefly_version: "6",
  net_worth: "25310.55",
  mtd_spend: "1840.00",
  last_month_same_day: "1600.00",
  pace: "ahead",
  pace_pct: 15.4,
  left_to_spend: null,
  earned_mtd: null,
  bills_unpaid: null,
  daily_spend: [],
  categories: [],
  budgets: [],
  bills: [
    { id: "1", name: "Rent", amount: "1500.00", due: "2026-11-15", days: 3, paid: false },
    { id: "2", name: "Gym", amount: "40.00", due: "2026-11-30", days: 18, paid: false },
    { id: "3", name: "Paid one", amount: "99.00", due: "2026-11-13", days: 1, paid: true },
  ],
  accounts: { assets: [], credit_cards: [], liabilities: [] },
  cash: {
    checking: { id: "1", name: "Santander Checking", balance: "4000.00" },
    savings: { id: "2", name: "Marcus Savings", balance: "18000.00" },
    cards: [
      { id: "3", name: "Amex Gold", owed: "2100.00" },
      { id: "4", name: "Amex Platinum", owed: "2400.00" },
      { id: "5", name: "Discover", owed: "500.00" },
    ],
    cards_owed: "5000.00",
    from_savings: "0.00",
    cards_on_checking: "5000.00",
    checking_after_cards: "-1000.00",
    checking_left: "0.00",
    cards_after_checking: "1000.00",
    savings_after: "18000.00",
    marks: [],
    open_marks: 0,
    words: "Santander Checking goes to $0.00 against the cards; $1,000.00 stays on the cards until the next paycheck, savings stays put.",
    as_of: "2026-12-22",
  },
  freshness: { newest_transaction: "2026-11-11", hours_since: 20, stale: false, stale_after_hours: 48, per_account: [] },
  links: {},
  privacy_default: false,
} as FinanceSummary;

const training = {
  version: "0.2.1",
  today: "2026-11-12",
  phase: { key: "x", name: "Ramp", week: 1, deload: false },
  days_until_goal: 200,
  goal_date: "2027-06-01",
  sessions_this_week: 3,
  sessions_planned: 6,
  streak_weeks: 4,
  day_streak: null,
  top_lifts: [],
  streak_min_sessions: 5,
  streak_risk: "at_risk",
  sessions_needed_for_streak: 2,
  days_left_in_week: 4,
  last_session: null,
  next_session: { template_key: "legsA", name: "Legs A" },
  trained_today: false,
  weighed_today: false,
  weight: { latest: null, avg7: null, avg7_prev: null, weekly_change: null, target_weekly_change: 0.5, on_track: null },
  week: ["M", "T", "W", "T", "F", "S", "S"].map((label, i) => ({ date: `2026-11-${9 + i}`, label, done: i < 3, today: i === 3, future: i > 3 })),
  weight_series: null,
  public_url: null,
  generated_at: NOW.toISOString(),
} as TrainingData;

function period(status: string, expiring = false, days_left = 10): BenefitsData["cards"][number]["benefits"][number]["current"] {
  return {
    period_key: "2026-M11",
    label: "November 2026",
    start: "2026-11-01",
    end: "2026-11-30",
    days_left,
    ended: false,
    cap: "10.00",
    used: status === "used" ? "10.00" : "0.00",
    pending: "0.00",
    remaining: status === "used" ? "0.00" : "10.00",
    status: status as never,
    expiring_soon: expiring,
    missing_credit: null,
    missing_credit_age_days: null,
    manual_entry: null,
  };
}
const benefits = {
  year: 2026,
  today: "2026-11-12",
  catalog_last_verified: "2026-10-01",
  expiring_soon: [],
  missing_credits: [],
  cards: [
    {
      card: "amex_gold",
      label: "Gold",
      annual_fee: "325.00",
      account: null,
      captured_ytd: "0",
      fee_offset: 0,
      left_on_table_ytd: "0",
      still_available: "0",
      benefits: [
        {
          id: "a",
          name: "Dining credit",
          tracking: "matched",
          period: "monthly",
          cap: "10",
          enrollment_required: false,
          active_from: null,
          active_until: null,
          notes: "",
          current: period("used"),
          history: [],
          evidence: [],
        },
        {
          id: "b",
          name: "Dunkin",
          tracking: "matched",
          period: "monthly",
          cap: "7",
          enrollment_required: false,
          active_from: null,
          active_until: null,
          notes: "",
          current: period("unused", true, 5),
          history: [],
          evidence: [],
        },
        {
          id: "c",
          name: "Resy",
          tracking: "matched",
          period: "monthly",
          cap: "10",
          enrollment_required: false,
          active_from: null,
          active_until: null,
          notes: "",
          current: period("pending"),
          history: [],
          evidence: [],
        },
        {
          id: "d",
          name: "Retired",
          tracking: "matched",
          period: "monthly",
          cap: "10",
          enrollment_required: false,
          active_from: null,
          active_until: "2025-01-01",
          notes: "",
          current: null,
          history: [],
          evidence: [],
        },
      ],
    },
  ],
} as unknown as BenefitsData;

const plex = {
  server: { online: true, version: "1", machine_id: "m", name: "Absolute Cinema" },
  sessions: [
    {
      session_key: "1",
      rating_key: "r",
      type: "movie",
      title: "Heat",
      subtitle: null,
      thumb: null,
      user: "anthony",
      player: "TV",
      state: "playing",
      progress: 40,
      transcoding: false,
    },
  ],
  recently_added: [],
  on_deck: [],
  libraries: [],
  links: { server: "", item_template: "" },
} as PlexData;
const vault = {
  online: true,
  latency_ms: 10,
  version: "1.33",
  error: null,
  checked_at: NOW.toISOString(),
  backup: null,
  public_url: null,
  admin_url: null,
} as VaultData;
const transit: TransitData = {
  from: { code: "UV", name: "Union" },
  to: { code: "NY", name: "New York Penn Station" },
  via: { code: "NP", name: "Newark Penn Station" },
  outbound: [
    {
      train_id: "5418",
      line: "RVL",
      destination: "New York Penn Station",
      scheduled: "2026-11-12T14:09:00Z",
      departs: "2026-11-12T14:09:00Z",
      delay_min: 0,
      status: "ON TIME",
      state: "on_time",
      track: "2",
      direct: true,
      via: null,
    },
    {
      train_id: "5420",
      line: "RVL",
      destination: "Newark Penn Station",
      scheduled: "2026-11-12T14:31:00Z",
      departs: "2026-11-12T14:37:00Z",
      delay_min: 6,
      status: "ON TIME",
      state: "delayed",
      track: "2",
      direct: false,
      via: "Newark Penn Station",
    },
    {
      train_id: "5400",
      line: "RVL",
      destination: "New York Penn Station",
      scheduled: "2026-11-12T13:50:00Z",
      departs: "2026-11-12T13:50:00Z",
      delay_min: 0,
      status: "DEPARTED",
      state: "departed",
      track: null,
      direct: true,
      via: null,
    },
  ],
  inbound: [
    {
      train_id: "3845",
      line: "NEC",
      destination: "Trenton",
      scheduled: "2026-11-12T14:04:00Z",
      departs: "2026-11-12T14:04:00Z",
      delay_min: 0,
      status: "BOARDING",
      state: "boarding",
      track: "9",
      direct: false,
      via: "Newark Penn Station",
    },
    {
      train_id: "3857",
      line: "NEC",
      destination: "Trenton",
      scheduled: "2026-11-12T15:50:00Z",
      departs: "2026-11-12T15:50:00Z",
      delay_min: 0,
      status: "CANCELLED",
      state: "cancelled",
      track: null,
      direct: false,
      via: "Newark Penn Station",
    },
  ],
  messages: [],
  generated_at: NOW.toISOString(),
};

const bucketData: BucketData = {
  items: [
    { id: 1, title: "Snowboard", done: false, done_at: null, created_at: NOW.toISOString(), position: 0 },
    { id: 2, title: "Go to Bryant Park", done: true, done_at: NOW.toISOString(), created_at: NOW.toISOString(), position: 1 },
  ],
  total: 2,
  done: 1,
};

const containers = {
  summary: { total: 10, running: 9, stopped: 1, paused: 0, restarting: 0, unhealthy: 0, server_version: "29", engine_total: 10 },
  groups: [],
  restart_allowed: false,
  portainer_url: null,
  generated_at: NOW.toISOString(),
} as ContainersData;

describe("glance helpers", () => {
  it("lists what is still ahead, skipping events that already ended, with the day they fall on", () => {
    const events = upcomingEvents(calendar, NOW);
    expect(events.map((e) => e.id)).toEqual(["now", "allday", "tmrw"]);
    expect(events.map((e) => e.day)).toEqual(["today", "today", "tomorrow"]);
    expect(upcomingEvents(calendar, NOW, 1)).toHaveLength(1);
    expect(upcomingEvents(null, NOW)).toEqual([]);
  });
  it("summarizes benefits per card from the current periods only", () => {
    const [gold] = benefitSummary(benefits);
    expect(gold).toMatchObject({ label: "Gold", used: 1, pending: 1, open: 1, total: 3 });
    expect(gold.expiring).toEqual([{ name: "Dunkin", days_left: 5, remaining: "10.00" }]);
    expect(benefitSummary(undefined)).toEqual([]);
  });
  it("reads net worth, pace and the bills due within a week", () => {
    const m = moneyGlance(finance)!;
    expect(m.net_worth).toBe("25310.55");
    expect(m.pace).toBe("15% above last month");
    expect(m.pace_tone).toBe("warn");
    expect(m.bills_count).toBe(1); // Rent; Gym is 18 days out and the paid one does not count
    expect(m.bills_total).toBe(1500);
    expect(m.left_to_spend).toBeNull();
    expect(m.daily).toEqual([]);
    expect(moneyGlance({ ...finance, pace: null, pace_pct: null })!.pace).toBeNull();
    // checking after every card, the number that says whether the next paycheck is spoken for
    expect(m.after_cards).toEqual({ name: "Santander", amount: "-1000.00" });
    expect(moneyGlance({ ...finance, cash: { ...finance.cash, checking: null, checking_after_cards: null } })!.after_cards).toBeNull();
  });
  it("picks every other hour and tomorrow for the weather", () => {
    const w = weatherGlance(weather)!;
    expect(w.hours).toHaveLength(5);
    expect(w.hours.map((h) => h.time.slice(11, 13))).toEqual(["15", "17", "19", "21", "23"]);
    expect(w.days).toHaveLength(1);
    expect(w.days[0]).toMatchObject({ date: "2026-11-13", hi: 61, lo: 44, pop: 40 });
    expect(w).toMatchObject({ feels_like: 50, wind_mph: 8, humidity: 60 });
    expect(w.alerts).toBe(1);
  });
  it("compresses training and the home line", () => {
    expect(trainingGlance(training)).toMatchObject({
      sessions: "3 / 6",
      next: "Legs A",
      risk: "at_risk",
      phase: "Ramp wk 1",
      weight: { avg7: null, target: 0.5 },
    });
    expect(homeGlance(plex, vault, containers)).toEqual({
      plex: "Heat for anthony",
      plex_ok: true,
      vault: "online",
      containers: { running: 9, stopped: 1, unhealthy: 0 },
    });
    expect(homeGlance({ ...plex, sessions: [] }, undefined, undefined).plex).toBe("Nothing playing");
    expect(homeGlance({ ...plex, server: { ...plex.server, online: false } }, { ...vault, online: false }, undefined)).toMatchObject({
      plex: "Plex offline",
      vault: "down",
    });
  });
  it("turns the train board into minutes away with a short status", () => {
    const t = transitGlance(transit, NOW)!;
    expect(t).toMatchObject({ from: "Union", to: "New York", via: "Newark" });
    expect(t.outbound.map((r) => [r.train_id, r.minutes, r.label, r.tone])).toEqual([
      ["5418", 9, "on time", "neutral"],
      ["5420", 37, "6 min late", "warn"],
    ]);
    expect(t.inbound.map((r) => [r.minutes, r.label, r.tone])).toEqual([
      [4, "boarding", "good"],
      [110, "canceled", "bad"],
    ]);
    expect(transitGlance(transit, NOW, 1)!.outbound).toHaveLength(1);
    expect(transitGlance(undefined, NOW)).toBeNull();
  });
  it("remembers the chosen view in this browser", () => {
    writeViewMode("glance");
    expect(readViewMode()).toBe("glance");
    writeViewMode("full");
    expect(readViewMode()).toBe("full");
  });
});

function renderGlance(seed: (qc: QueryClient) => void, path = "/glance") {
  const qc = testClient();
  seed(qc);
  return renderWithProviders(
    <Routes>
      <Route path="/glance" element={<GlancePage />} />
      <Route path="/" element={<div>FULL DASHBOARD</div>} />
    </Routes>,
    qc,
    { url: path },
  );
}

const seedAll = (qc: QueryClient) => {
  qc.setQueryData(
    ["attention", undefined],
    env("attention", {
      items: [
        {
          severity: "warning",
          icon: "receipt",
          title: "Netflix went up",
          detail: null,
          link: null,
          source: "recurring",
          time: null,
          id: "i1",
          dismissable: true,
        },
      ],
    }),
  );
  qc.setQueryData(["calendar", 7], env("calendar", calendar));
  qc.setQueryData(["weather", undefined], env("weather", weather));
  qc.setQueryData(["finance"], env("finance", finance));
  qc.setQueryData(["lockin"], env("lockin", training));
  qc.setQueryData(["benefits", "summary"], env("benefits", benefits));
  qc.setQueryData(["plex"], env("plex", plex));
  qc.setQueryData(["vault"], env("vault", vault));
  qc.setQueryData(["containers"], env("containers", containers));
  qc.setQueryData(["transit"], env("transit", transit));
  qc.setQueryData(["bucket"], env("bucket", bucketData));
  qc.setQueryData(
    ["oura"],
    env("oura", {
      today: "2026-11-12",
      latest_day: "2026-11-12",
      synced_today: true,
      nights_in_window: 14,
      has_data: true,
      verdict: {
        verdict: "light",
        title: "Go light: Legs A",
        reason: "Half recovered.",
        factors: ["readiness 66", "slept 7h 12m"],
        session: "Legs A",
        trained_today: false,
      },
      health: {
        status: "watch",
        signals: [{ key: "temperature", label: "Body temperature +0.6°", detail: "over your baseline" }],
        advice: "One sign of strain: nothing to act on yet, keep an eye on it tomorrow.",
      },
      sleep: {
        score: 82,
        contributors: {},
        night: {
          day: "2026-11-12",
          type: "long_sleep",
          bedtime_start: null,
          bedtime_end: null,
          total_sleep_min: 432,
          time_in_bed_min: 460,
          deep_min: 80,
          rem_min: 95,
          light_min: 257,
          awake_min: 28,
          latency_min: 10,
          efficiency: 90,
          average_hrv: 48,
          average_heart_rate: 56,
          lowest_heart_rate: 51,
          average_breath: 14,
          restless_periods: 30,
        },
      },
      readiness: { score: 88, contributors: {}, temperature_deviation: 0, temperature_trend_deviation: 0 },
      activity: null,
      stress: null,
      spo2: null,
      resilience: null,
      vo2_max: null,
      cardio_age: null,
      battery: null,
      workouts: [],
      series: [],
      generated_at: NOW.toISOString(),
    }),
  );
  qc.setQueryData(["subway"], env("subway", subway));
  qc.setQueryData(["brief", undefined], env("brief", brief));
};

const subway: SubwayData = {
  stations: [
    {
      id: "128",
      name: "34 St-Penn Station",
      routes: ["1", "2", "3"],
      borough: "M",
      directions: [
        {
          label: "Uptown",
          arrivals: [
            { route: "1", minutes: 2, time: null, trip: null },
            { route: "3", minutes: 6, time: null, trip: null },
          ],
        },
        { label: "Downtown", arrivals: [{ route: "2", minutes: 0, time: null, trip: null }] },
      ],
    },
  ],
  alerts: [{ routes: ["2", "3"], kind: "Delays", header: "Downtown [2] and [3] trains are running with delays.", disruption: true, updated_at: null }],
  disruptions: 1,
  feed_errors: [],
  generated_at: NOW.toISOString(),
};

const brief: BriefData = {
  date: "2026-11-12",
  day_part: "morning",
  headline: "Wear the heavy coat, hat and gloves",
  actions: [
    {
      key: "clothing",
      kind: "action",
      icon: "freeze",
      tone: "warn",
      title: "Wear the heavy coat, hat and gloves",
      detail: "Feels like 15° when you leave at 8:30 AM, up to 38° later.",
      sources: ["calendar", "weather"],
    },
    {
      key: "commute",
      kind: "action",
      icon: "train-front",
      tone: "info",
      title: "Take the 8:12 AM from Union",
      detail: "Standup at 9:30 AM. 67 min from now.",
      sources: ["calendar", "transit"],
    },
  ],
  notes: [
    { key: "sleep", kind: "note", icon: "moon", tone: "info", title: "Slept 7h12, readiness 82", detail: null, sources: ["oura"] },
    {
      key: "bills",
      kind: "note",
      icon: "receipt",
      tone: "info",
      title: "$2,485 in bills this week",
      detail: "Verizon $85, Rent $2,400. $566 left to spend after bills and budgets.",
      sources: ["finance"],
    },
  ],
  sources: ["calendar", "finance", "oura", "transit", "weather"],
  generated_at: NOW.toISOString(),
  push: { configured: false, at: "07:00", last: null },
};

describe("GlancePage", () => {
  beforeEach(() => {
    writeViewMode("full");
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  });
  afterEach(() => vi.useRealTimers());

  it("shows every section with the headline numbers", () => {
    renderGlance(seedAll);
    for (const name of [
      "Calendar",
      "Weather",
      "Money",
      "Trains",
      "Lock-In",
      "Amex benefits",
      "Bucket list",
      "Health (Oura)",
      "Home",
      "Attention",
      "Brief",
      "Subway",
    ]) {
      expect(screen.getByLabelText(name)).toBeTruthy();
    }
    // the brief: the top action is the headline, the other action and the notes are the chips in the row below
    expect(screen.getByText("Wear the heavy coat, hat and gloves")).toBeTruthy();
    expect(screen.getByText("Take the 8:12 AM from Union")).toBeTruthy();
    expect(screen.getByText("Slept 7h12, readiness 82")).toBeTruthy();
    // the subway rows under the NJ Transit boards: both direction labels and the one alert
    expect(screen.getByText("Uptown")).toBeTruthy();
    expect(screen.getByText("Downtown")).toBeTruthy();
    expect(screen.getByText("Downtown [2] and [3] trains are running with delays.")).toBeTruthy();
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(screen.getByText("Dentist")).toBeTruthy();
    expect(screen.queryByText("Morning run")).toBeNull();
    expect(screen.getByText("$25,311")).toBeTruthy();
    expect(screen.getByText("15% above last month")).toBeTruthy();
    expect(screen.getByText("3 / 6")).toBeTruthy();
    expect(screen.getByLabelText("Health (Oura)")).toBeTruthy(); // the kiosk panel
    expect(screen.getByLabelText("Oura summary")).toBeTruthy(); // the row inside Lock-In for three-column screens
    expect(screen.getAllByText("7h 12m").length).toBeGreaterThan(0);
    expect(screen.getAllByText("48 ms").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Sleep stages")).toBeTruthy();
    expect(screen.getByText("Go light")).toBeTruthy();
    expect(screen.getByText("readiness 66, slept 7h 12m")).toBeTruthy();
    expect(screen.getByLabelText("Health (Oura)")).toBeTruthy();
    expect(screen.getByText("One sign of strain")).toBeTruthy();
    expect(screen.getByText("Body temperature +0.6°")).toBeTruthy();
    expect(screen.getByText("Heat for anthony")).toBeTruthy();
    expect(screen.getByText("Dunkin")).toBeTruthy();
    expect(screen.getByText(/of 3 used/)).toBeTruthy();
    expect(screen.getByText("Union to New York")).toBeTruthy();
    expect(screen.getByText("New York to Union")).toBeTruthy();
    expect(screen.getByText("6 min late")).toBeTruthy();
    expect(screen.getAllByText(/via Newark/).length).toBeGreaterThan(0);
    expect(screen.getByText("canceled")).toBeTruthy();
  });

  it("handles missing data per section without taking the page down", () => {
    renderGlance((qc) => qc.setQueryData(["finance"], env("finance", null as unknown as FinanceSummary, { status: "error", error: "down" })));
    expect(screen.getByText("No finance data")).toBeTruthy();
    expect(screen.getByText("No calendar data")).toBeTruthy();
    expect(screen.getByText("No training data")).toBeTruthy();
    expect(screen.getByText("No train data")).toBeTruthy();
    expect(screen.queryByText("All clear")).toBeNull(); // nothing has been checked, so nothing is known to be clear
    expect(screen.getByText("Plex unknown")).toBeTruthy();
  });

  it("keeps the page up when the forecast failed and the location has alerts only", () => {
    const alertsOnly: WeatherData = { ...weather, current: undefined, next_12h: undefined, daily: undefined, badges: undefined };
    renderGlance((qc) => {
      seedAll(qc);
      qc.setQueryData(["weather", undefined], env("weather", alertsOnly, { status: "degraded", error: "NYC: Open-Meteo returned HTTP 503" }));
    });
    expect(screen.getByText("No weather data")).toBeTruthy();
    expect(screen.getByText("Standup")).toBeTruthy();
  });
  it("empties one panel when its payload cannot be read", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    renderGlance((qc) => {
      seedAll(qc);
      qc.setQueryData(["finance"], env("finance", {}));
    });
    expect(screen.getByText("No finance data")).toBeTruthy();
    expect(screen.getByText("Standup")).toBeTruthy();
    log.mockRestore();
  });
  it("the full dashboard button clears the saved choice and leaves the view", () => {
    writeViewMode("glance");
    renderGlance(seedAll);
    fireEvent.click(screen.getByTitle("Switch to the full dashboard"));
    expect(readViewMode()).toBe("full");
    expect(screen.getByText("FULL DASHBOARD")).toBeTruthy();
  });
});

describe("glance with old or partial data", () => {
  it("drops trains that have gone and counts the subway from each train's time", () => {
    const later = new Date(NOW.getTime() + 3 * 60 * 60_000);
    const board = transitGlance(transit, later)!;
    expect([...board.outbound, ...board.inbound]).toEqual([]);
    const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString();
    const [station] = subway.stations;
    const timed = {
      ...subway,
      stations: [
        {
          ...station,
          directions: [
            {
              label: "Uptown",
              arrivals: [
                { route: "1", minutes: 2, time: at(2), trip: null },
                { route: "3", minutes: 12, time: at(12), trip: null },
              ],
            },
          ],
        },
      ],
    };
    const view = subwayGlance(timed, new Date(NOW.getTime() + 5 * 60_000))!;
    expect(view.stations[0].directions[0].arrivals).toEqual([{ route: "3", minutes: 7 }]);
  });
  it("lists an event that lasts a week once", () => {
    const trip = { ...calendar.days[0].events[0], id: "trip", title: "Trip", all_day: true };
    const days = ["2026-11-12", "2026-11-13", "2026-11-14"].map((date) => ({ ...calendar.days[0], date, events: [trip] }));
    expect(upcomingEvents({ ...calendar, days }, NOW)).toHaveLength(1);
  });
  it("does not call Plex offline or idle when it cannot know", () => {
    expect(homeGlance(null, null, null)).toMatchObject({ plex: "Plex unknown", plex_ok: null });
    expect(homeGlance({ ...plex, sessions: [], sessions_available: false }, null, null).plex).toBe("Plex online");
  });
});

describe("bucket list on the glance view", () => {
  it("shows the count and the rows, done ones struck through, and flips a row on the click", async () => {
    renderGlance(seedAll);
    expect(screen.getByLabelText("Bucket list")).toBeTruthy();
    expect(screen.getByText(/of 2 done/)).toBeTruthy();
    expect(screen.getByText("Go to Bryant Park").className).toContain("line-through");
    const row = screen.getByLabelText("Check off Snowboard");
    expect(row.getAttribute("aria-pressed")).toBe("false");
    let fail = () => {};
    vi.stubGlobal("fetch", () => new Promise((_, reject) => (fail = () => reject(new Error("offline")))));
    fireEvent.click(row);
    // the row flips from the optimistic cache patch, before the server answers
    const flipped = await screen.findByLabelText("Uncheck Snowboard");
    expect(flipped.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Snowboard").className).toContain("line-through");
    // a change that did not reach the server is taken back, and says so
    fail();
    expect(await screen.findByLabelText("Check off Snowboard")).toBeTruthy();
    expect(screen.getByText("Not saved: offline")).toBeTruthy();
    vi.unstubAllGlobals();
  });
});

describe("kiosk screen off", () => {
  it("offers the moon only under the kiosk frame, blacks the screen on press, and wakes on a click or key", () => {
    writeViewMode("full");
    const qc = testClient();
    seedAll(qc);
    renderWithProviders(
      <KioskFrame>
        <GlancePage />
      </KioskFrame>,
      qc,
      { url: "/kiosk", blurred: true },
    );
    expect(screen.queryByLabelText("Screen off, click to wake")).toBeNull();
    fireEvent.click(screen.getByLabelText("Screen off"));
    const cover = screen.getByLabelText("Screen off, click to wake");
    expect(cover.className).toContain("bg-black");
    fireEvent.click(cover);
    expect(screen.queryByLabelText("Screen off, click to wake")).toBeNull();
    fireEvent.click(screen.getByLabelText("Screen off"));
    fireEvent.keyDown(window, { key: "a" });
    expect(screen.queryByLabelText("Screen off, click to wake")).toBeNull();
  });
  it("keeps the kiosk on the dashboard: links to other sites and new windows are swallowed, in-page links work", () => {
    const qc = testClient();
    renderWithProviders(
      <KioskFrame>
        <a href="https://lockin.example.ts.net" target="_blank" rel="noreferrer">
          Open Lock-In
        </a>
        <a href="/benefits" target="_blank">
          Benefits in a new window
        </a>
        <a href="/glance">Glance</a>
      </KioskFrame>,
      qc,
      { url: "/kiosk" },
    );
    const away = screen.getByText("Open Lock-In");
    expect(fireEvent.click(away)).toBe(false); // default prevented
    expect(away.className).toContain("confirm-pulse");
    expect(fireEvent.click(screen.getByText("Benefits in a new window"))).toBe(false);
    expect(fireEvent.click(screen.getByText("Glance"))).toBe(true);
  });
  it("has no moon on the plain glance route", () => {
    renderGlance(seedAll);
    expect(screen.queryByLabelText("Screen off")).toBeNull();
  });
});

describe("Header glance toggle", () => {
  it("saves the choice and navigates to the glance route", () => {
    writeViewMode("full");
    const qc = testClient();
    renderWithProviders(
      <Routes>
        <Route path="/" element={<Header readOnly={false} />} />
        <Route path="/glance" element={<div>GLANCE</div>} />
      </Routes>,
      qc,
    );
    fireEvent.click(screen.getByLabelText("Glance view"));
    expect(readViewMode()).toBe("glance");
    expect(screen.getByText("GLANCE")).toBeTruthy();
  });
});

describe("brief and subway helpers", () => {
  it("shape the brief and the subway board, and reject bad payloads", () => {
    expect(briefGlance(brief, 1)).toEqual({ headline: brief.headline, actions: [brief.actions[0]], notes: [brief.notes[0]] });
    expect(briefGlance({} as BriefData)).toBeNull();
    expect(briefGlance(null)).toBeNull();
    const board = subwayGlance(subway, NOW, 1);
    expect(board?.stations[0].directions[0].arrivals).toEqual([{ route: "1", minutes: 2 }]);
    expect(board?.disruptions).toBe(1);
    expect(subwayGlance(null, NOW)).toBeNull();
    expect(routeColor("1")).toContain("ee352e");
    expect(routeColor("e")).toContain("0039a6");
    expect(routeColor("?")).toContain("bg-ink-500");
  });
});
