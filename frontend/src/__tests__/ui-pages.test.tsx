import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NewShell } from "../ui/Shell";
import { PreviewPage } from "../ui/pages/Preview";
import { renderWithProviders, testClient, envelope as env } from "./helpers";

const NOW = "2026-12-22T13:45:00-05:00";
/** The handful of endpoints the new Home reads, in a busy state: a stopped container, a leave-by time, bills and credits. */
const ROUTES: Record<string, unknown> = {
  "/api/calendar?days=14": env("calendar", {
    now: NOW,
    next_event: {
      title: "Team standup",
      start: "2026-12-22T14:30:00-05:00",
      end: "2026-12-22T14:45:00-05:00",
      minutes_until: 45,
      in_progress: false,
      calendar: "work",
      color: "#fff",
      join_url: null,
      location: "Office",
    },
    days: [
      {
        date: "2026-12-22",
        label: "Today",
        events: [
          {
            id: "e1",
            title: "Team standup",
            start: "2026-12-22T14:30:00-05:00",
            end: "2026-12-22T14:45:00-05:00",
            all_day: false,
            multi_day: false,
            calendar: "work",
            color: "#fff",
            location: "Office",
            description: null,
            join_url: null,
            tentative: false,
            in_progress: false,
          },
        ],
      },
    ],
    month_density: {},
    feeds: [],
  }),
  "/api/weather": env("weather", {
    location: "NYC",
    alerts: [],
    aqi: null,
    available: [],
    units: "imperial",
    current: { temp: 58, feels_like: 55, humidity: 70, code: 3, label: "Overcast", icon: "cloud", is_day: true, wind_mph: 9, gust_mph: null, precip_in: 0 },
    next_12h: [{ time: "2026-12-22T14:00:00-05:00", temp: 58, pop: 10, code: 3, icon: "cloud", wind_mph: 9 }],
    daily: [
      {
        date: "2026-12-22",
        hi: 64,
        lo: 49,
        pop: 10,
        precip: 0,
        code: 3,
        label: "Overcast",
        icon: "cloud",
        sunrise: "2026-12-22T07:17:00-05:00",
        sunset: "2026-12-22T16:32:00-05:00",
        uv: 2,
        wind_max: 20,
      },
    ],
    badges: [],
  }),
  "/api/brief": env("brief", {
    date: "2026-12-22",
    day_part: "afternoon",
    headline: "Take the 2:03 from Union",
    leave: {
      at: "2026-12-22T14:03:00-05:00",
      event: "Team standup",
      event_at: "2026-12-22T14:30:00-05:00",
      location: "Office",
      train: { departs: "2026-12-22T14:03:00-05:00", origin: "Union", via: null, delay_min: 0 },
    },
    actions: [
      { key: "commute", kind: "action", icon: "train", tone: "info", title: "Take the 2:03 from Union", detail: null, sources: ["calendar", "transit"] },
    ],
    notes: [],
    sources: [],
    generated_at: NOW,
    push: { configured: false, at: null, last: null },
  }),
  "/api/attention": env("attention", {
    items: [
      {
        severity: "critical",
        icon: "box",
        title: "pihole is exited",
        detail: "Exited (1) 40 minutes ago",
        link: null,
        source: "containers",
        time: null,
        id: "i1",
        dismissable: false,
      },
    ],
  }),
  "/api/cashback": env("cashback", {
    configured: true,
    card: { id: "5", name: "Discover It" },
    rate: "5",
    quarter: {
      key: "2026Q4",
      label: "Q4 2026",
      start: "2026-10-01",
      end: "2026-12-31",
      days_left: 9,
      known: true,
      categories: [
        { name: "Entertainment", on_card: "0.00", elsewhere: "0.00" },
        { name: "Restaurants", on_card: "40.00", elsewhere: "210.00" },
        { name: "Utilities", on_card: "0.00", elsewhere: "180.00" },
      ],
      activation: { opens: "2026-09-01", deadline: "2026-12-14", open: false, days_to_deadline: -8, activated: true, activated_at: "2026-09-02T12:00:00Z" },
      spent: "40.00",
      cap: "1500.00",
      cap_left: "1460.00",
      cashback: "2.00",
      elsewhere: "390.00",
      elsewhere_missed: "15.60",
      tip: "Use Discover for entertainment, restaurants and utilities",
    },
    next: {
      key: "2027Q1",
      label: "Q1 2027",
      start: "2027-01-01",
      end: "2027-03-31",
      days_left: 99,
      known: true,
      categories: [
        { name: "Grocery stores", on_card: "0.00", elsewhere: "0.00" },
        { name: "Home improvement stores", on_card: "0.00", elsewhere: "0.00" },
        { name: "Department stores", on_card: "0.00", elsewhere: "0.00" },
      ],
      activation: { opens: "2026-12-01", deadline: "2027-03-14", open: true, days_to_deadline: 82, activated: false, activated_at: null },
      spent: "0.00",
      cap: "1500.00",
      cap_left: "1500.00",
      cashback: "0.00",
      elsewhere: "0.00",
      elsewhere_missed: "0.00",
      tip: "Use Discover for grocery stores, home improvement stores and department stores",
    },
  }),
  "/api/milestones": env("milestones", {
    reached: [],
    next: [
      {
        kind: "net_worth",
        id: "nw:60000",
        title: "$60k net worth",
        detail: "$9,700 to go, about March 2027 at the last 90 days' pace.",
        date: null,
        value: "60000.00",
      },
    ],
    streaks: [],
    new_count: 0,
    today: "2026-12-28",
  }),
  "/api/finance/networth": env("networth", {
    days: 90,
    series: [
      { date: "2026-12-20", net_worth: "5000.00", assets: "20000.00", liabilities: "15000.00" },
      { date: "2026-12-21", net_worth: "5200.00", assets: "20200.00", liabilities: "15000.00" },
      { date: "2026-12-22", net_worth: "5375.00", assets: "20375.00", liabilities: "15000.00" },
    ],
    change_7d: "375.00",
    change_30d: "1100.00",
    change_mtd: "420.00",
    snapshot_days: 3,
  }),
  "/api/finance/summary": env("finance", {
    currency: "USD",
    firefly_version: null,
    net_worth: "5375.00",
    mtd_spend: "434.00",
    last_month_same_day: "400.00",
    pace: null,
    pace_pct: null,
    left_to_spend: "566.00",
    earned_mtd: null,
    bills_unpaid: null,
    daily_spend: [],
    categories: [],
    budgets: [
      { id: "1", name: "Housing", limit: "1400.00", spent: "1300.00", pct: 92.9, level: "warn" },
      { id: "2", name: "Groceries", limit: "700.00", spent: "620.00", pct: 88.6, level: "warn" },
      { id: "3", name: "Transport", limit: "350.00", spent: "280.00", pct: 80.0, level: "ok" },
      { id: "4", name: "Other", limit: "550.00", spent: "600.00", pct: 109.1, level: "over" },
    ],
    bills: [{ id: "1", name: "Rent", amount: "1850.00", due: "2027-01-03", days: 12, paid: false }],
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
    freshness: { newest_transaction: null, hours_since: null, stale: false, stale_after_hours: 24, per_account: [] },
    links: {},
    privacy_default: false,
  }),
  "/api/finance/transactions": env("finance", {
    transactions: [
      {
        journal_id: 501,
        group_id: "501",
        date: "2026-12-20",
        description: "APPLE STORE R123",
        amount: "1499.00",
        sign: -1,
        type: "withdrawal",
        account: "Amex Platinum",
        counterparty: "Apple",
        category: "Shopping",
        url: null,
        paid_from: null,
      },
      {
        journal_id: 502,
        group_id: "502",
        date: "2026-12-19",
        description: "GRUBHUB REFUND",
        amount: "18.20",
        sign: 1,
        type: "deposit",
        account: "Amex Gold",
        counterparty: "Grubhub",
        category: "Dining",
        url: null,
        paid_from: null,
      },
    ],
  }),
  "/api/finance/paycheck": env("finance", {
    saved: false,
    plan: {
      every: "biweekly",
      anchor: "2026-12-04",
      match: "(?i)payroll",
      lines: [
        { name: "Rent", group: "fixed", monthly: "4000", match: "(?i)rent", note: "" },
        { name: "Groceries", group: "envelope", monthly: "250", match: "(?i)grocer", note: "" },
      ],
      savings: [{ name: "HYSA", amount: "835", note: "" }],
      quarterly: [{ name: "Roth IRA", amount: "1875", note: "" }],
      quarterly_note: "",
    },
    configured: true,
    every: "biweekly",
    month: { start: "2026-12-01", end: "2026-12-31", days_left: 9, name: "December", key: "2026-12" },
    checks: {
      rows: [
        { n: 1, expected: "2026-12-04", landed: true, date: "2026-12-04", amount: "4040.00", assumed: false, job: "rent and the bills", job_amount: "4070.00" },
        {
          n: 2,
          expected: "2026-12-18",
          landed: true,
          date: "2026-12-18",
          amount: "4040.00",
          assumed: false,
          job: "pay the cards, then savings",
          job_amount: null,
        },
      ],
      expected: 2,
      landed: 2,
      income: "8080.00",
      projected_income: "8080.00",
      first_pay: "2026-12-04",
      before_start: false,
      next_pay: "2027-01-01",
    },
    lines: [
      { name: "Rent", group: "fixed", monthly: "4000.00", spent: "4000.00", left: "0.00", pct: 100, count: 1, status: "paid", note: "" },
      { name: "Internet", group: "fixed", monthly: "70.00", spent: "0.00", left: "70.00", pct: 0, count: 0, status: "due", note: "" },
      { name: "Groceries", group: "envelope", monthly: "250.00", spent: "120.00", left: "130.00", pct: 48, count: 2, status: "ok", note: "" },
      { name: "Dining", group: "envelope", monthly: "300.00", spent: "312.00", left: "-12.00", pct: 104, count: 4, status: "over", note: "" },
      {
        name: "Trips",
        group: "sinking",
        monthly: "600.00",
        spent: "0.00",
        left: "600.00",
        pct: 0,
        count: 0,
        status: "ok",
        note: "Oktoberfest",
        since: "2026-10-01",
        funded: "1800.00",
        months_moved: 3,
        moved_this_month: false,
        drawn: "700.00",
        balance: "1100.00",
        paid: [{ date: "2026-10-03", description: "AIRBNB LISBON", amount: "700.00" }],
        moves: [
          { month: "2026-12", amount: "600.00" },
          { month: "2026-11", amount: "600.00" },
          { month: "2026-10", amount: "600.00" },
        ],
      },
    ],
    totals: {
      bills: "4070.00",
      set_aside: "600.00",
      set_aside_moved: "0.00",
      planned: "550.00",
      spent: "432.00",
      left: "118.00",
      unplanned: "33.00",
      unplanned_count: 1,
      to_savings: "2860.00",
      projected: false,
    },
    savings: [
      { name: "HYSA", amount: "835.00", note: "" },
      { name: "Brokerage", amount: "2025.00", note: "", rest: true },
    ],
    quarterly: { lines: [{ name: "Roth IRA", amount: "1875.00", note: "" }], total: "1875.00", quarter_ends: "2026-12-31", note: "" },
    words: "All 2 checks in for December. $718.00 of the spend money left, 9 days left in the month, $2,860.00 to savings. $33.00 spent outside the plan.",
    as_of: "2026-12-22",
  }),
  "/api/finance/goals": env("finance", {
    goals: [
      {
        id: "1",
        name: "Emergency fund",
        account_id: "2",
        account_name: "Marcus Savings",
        target: "6000.00",
        saved: "4200.00",
        left: "1800.00",
        pct: 70.0,
        this_month: "720.00",
        start_date: "2026-01-01",
        target_date: null,
        notes: "",
        order: 1,
      },
      {
        id: "2",
        name: "Travel fund",
        account_id: "2",
        account_name: "Marcus Savings",
        target: "3000.00",
        saved: "1800.00",
        left: "1200.00",
        pct: 60.0,
        this_month: "0.00",
        start_date: "2026-01-01",
        target_date: "2027-06-01",
        notes: "",
        order: 2,
      },
    ],
    total_saved: "6000.00",
    accounts: [
      { id: "2", name: "Marcus Savings", role: "savingAsset" },
      { id: "1", name: "Santander Checking", role: "defaultAsset" },
    ],
  }),
  "/api/finance/recurrences": env("finance", {
    recurrences: [
      {
        id: "1",
        title: "DoD paycheck",
        description: "DFAS PAYROLL",
        type: "deposit",
        active: true,
        amount: "2310.44",
        source_name: "US Treasury",
        destination_name: "Santander Checking",
        frequency: "weekly",
        first_date: "2025-06-13",
        latest_date: "2026-12-11",
        repeat_until: null,
        next_date: "2026-12-26",
        notes: "",
      },
      {
        id: "2",
        title: "Fidelity investment",
        description: "Fidelity investment",
        type: "transfer",
        active: false,
        amount: "400.00",
        source_name: "Santander Checking",
        destination_name: "Fidelity",
        frequency: "monthly",
        first_date: "2025-07-16",
        latest_date: "2026-11-16",
        repeat_until: null,
        next_date: null,
        notes: "",
      },
    ],
  }),
  "/api/containers": env("containers", {
    summary: { total: 2, running: 1, stopped: 1, paused: 0, restarting: 0, unhealthy: 0, server_version: null, engine_total: null },
    groups: [
      {
        project: "net",
        containers: [
          {
            id: "a",
            short_id: "a",
            name: "pihole",
            display_name: "pihole",
            image: null,
            state: "exited",
            status: "Exited (1) 40 minutes ago",
            health: "none",
            uptime_seconds: null,
            started_at: null,
            restart_count: 0,
            restart_increased: false,
            exit_code: 1,
            url: null,
          },
        ],
      },
    ],
    restart_allowed: true,
    portainer_url: null,
    generated_at: NOW,
  }),
  "/api/mode": env("mode", {
    mode: "OFFICE",
    reason: "calendar",
    source: "calendar",
    expires_at: null,
    next_change_at: null,
    details: {},
    since: null,
    evaluated_at: NOW,
    trigger: "x",
    override: null,
    suggestions: [],
    location: { configured: false, last: null },
    reactions: { mode: "OFFICE", tiles: [], hidden: [], missing: [], notification_level: "normal", brief_first: [], brief_drop: [], workout_hint: "none" },
    modes: ["HOME", "OFFICE"],
  }),
};

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method) return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
      const url = String(input);
      const path = url.replace(/^https?:\/\/[^/]+/, "");
      const key = Object.keys(ROUTES).find((k) => path === k || path.startsWith(`${k}?`) || path.startsWith(`${k}&`));
      const body = key ? ROUTES[key] : env(path, null, { status: "disabled", configured: false });
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
}

function mount(path: string, { blurred = false, readOnly = false } = {}) {
  const qc = testClient();
  return renderWithProviders(<NewShell readOnly={readOnly} />, qc, { url: path, blurred });
}

describe("new interface", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(NOW) });
    stubFetch();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("answers the three questions on Home: leave by, what needs you, money", async () => {
    mount("/");
    expect(await screen.findByText("Leave in 18 minutes for Team standup")).toBeTruthy();
    expect(screen.getByText("Take the 2:03 PM from Union")).toBeTruthy();
    const needs = screen.getByRole("region", { name: /needs you/i });
    expect(within(needs).getByText("Pi-hole stopped")).toBeTruthy();
    expect(within(needs).getByText("40 minutes ago, exit code 1")).toBeTruthy();
    // the headline is checking after every card (negative here), the budget plan's headroom sits under it
    expect(await screen.findByText("-$1,000")).toBeTruthy();
    const safe = screen.getByText(/Santander goes to \$0 against the cards/).parentElement as HTMLElement;
    expect(safe.textContent).toContain("$1,000 stays on them until the next paycheck");
    expect(safe.textContent).toContain("$566 of the budget plan unused, $56 a day for 10 days");
    expect(screen.getByText("1 of 2 services need a look")).toBeTruthy();
    expect(screen.getByText("Rent, $1,850")).toBeTruthy();
    // the life mode sits with the sentence, as a link to the modes page
    expect(screen.getByRole("link", { name: "Life mode Office, open modes" })).toBeTruthy();
    // the day line has a text equivalent
    expect(screen.getByRole("list", { name: "Today on the day line" }).textContent).toContain("event: Team standup at 2:30 PM");
  });

  it("shows the Discover 5% quarter on the Money page and records activation with one tap", async () => {
    mount("/money");
    await screen.findByText("Discover 5%, Q4 2026");
    expect(screen.getByText(/Use Discover for entertainment, restaurants and utilities until Dec 31/).textContent).toContain(
      "$40 of $1,500 at 5% so far ($2 back); $390 in those categories went on other cards.",
    );
    expect(screen.getByText(/Q1 2027: grocery stores, home improvement stores and department stores/)).toBeTruthy();
    const button = screen.getByRole("button", { name: "I activated Q1 2027" });
    fireEvent.click(button);
    expect(screen.getByRole("button", { name: "Activated" })).toBeTruthy();
    const calls = (fetch as unknown as { mock: { calls: [RequestInfo | URL, RequestInit | undefined][] } }).mock.calls;
    await waitFor(() => expect(calls.some(([, init]) => init?.method === "POST")).toBe(true));
    const post = calls.find(([, init]) => init?.method === "POST");
    expect(String(post?.[0])).toContain("/api/cashback/activate");
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ quarter: "2027Q1" });
  });

  it("shows the month's plan: the checks in, each line month to date, the bills apart, where the rest goes and the quarterly lump", async () => {
    mount("/money");
    const card = await screen.findByRole("region", { name: "December's plan" });
    expect(card.textContent).toContain("9 days left, paid every two weeks");
    expect(card.textContent).toContain("2 checks in, $8,080");
    expect(within(card).getByText("79% used")).toBeTruthy();
    // a bill is its monthly amount, posted or due, never a bar; an envelope has a bar and what is left for the month; over is red
    expect(within(card).getByText("Rent").parentElement?.textContent).toContain("paid $4,000");
    expect(within(card).getByText("Internet").parentElement?.textContent).toContain("$70 due");
    expect(within(card).getByRole("img", { name: "Groceries: $120 of $250" })).toBeTruthy();
    expect(within(card).getByText("Dining").closest("li")?.textContent).toContain("$12 over");
    // a set-aside is a pot: what is in it, what goes in each month, what it has paid for
    const trips = within(card).getByText("Trips").closest("li") as HTMLElement;
    expect(trips.textContent).toContain("$1,100 in the pot");
    expect(trips.textContent).toContain("$600 to move this month · 3 months in");
    expect(trips.textContent).toContain("$700 used so far");
    expect(within(trips).getByRole("img", { name: "Trips: $1,100 in the pot of $1,800 put in" })).toBeTruthy();
    // the plus opens the amount in place, prefilled with the line's amount; a different figure is what gets posted
    const plus = within(trips).getByRole("button", { name: "Trips: add this month's contribution" });
    expect(within(trips).queryByRole("form")).toBeNull();
    fireEvent.click(plus);
    const amount = within(trips).getByLabelText("Trips amount moved this month") as HTMLInputElement;
    expect(amount.value).toBe("600");
    fireEvent.change(amount, { target: { value: "250" } });
    fireEvent.click(within(trips).getByRole("button", { name: "Add to the pot" }));
    await waitFor(() => {
      const post = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.find(
        ([url, init]) => String(url).includes("/api/finance/paycheck/pot") && (init as RequestInit | undefined)?.method === "POST",
      );
      expect(post).toBeTruthy();
      expect(JSON.parse(String((post![1] as RequestInit).body))).toEqual({ name: "Trips", month: "2026-12", moved: true, amount: "250" });
    });
    // the pot row opens in place: the months put in and what it paid for
    fireEvent.click(within(trips).getByRole("button", { name: "Trips: open" }));
    expect(trips.textContent).toContain("Put in");
    expect(trips.textContent).toContain("Dec 2026$600");
    expect(trips.textContent).toContain("Paid for");
    expect(trips.textContent).toContain("Oct 3 AIRBNB LISBON$700");
    // any line opens to change its amount, saved as the whole plan with that one figure replaced
    const groceries = within(card).getByText("Groceries").closest("li") as HTMLElement;
    fireEvent.click(within(groceries).getByRole("button", { name: "Groceries: open" }));
    const amountBox = within(groceries).getByLabelText("Groceries monthly amount") as HTMLInputElement;
    expect(amountBox.value).toBe("250");
    fireEvent.change(amountBox, { target: { value: "300" } });
    fireEvent.click(within(groceries).getByRole("button", { name: "Save amount" }));
    await waitFor(() => {
      const put = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.find(
        ([url, init]) => String(url).includes("/api/finance/paycheck") && (init as RequestInit | undefined)?.method === "PUT",
      );
      expect(put).toBeTruthy();
      const body = JSON.parse(String((put![1] as RequestInit).body));
      expect(body.lines.find((l: { name: string }) => l.name === "Groceries").monthly).toBe("300");
      expect(body.lines.find((l: { name: string }) => l.name === "Rent").monthly).toBe("4000");
    });
    // the bottom of the card is one subtraction: checks in, minus bills, spend money and set-asides, is what is left for savings
    const ledger = within(card).getByText("The month").parentElement as HTMLElement;
    const row = (label: string) => within(ledger).getByText(label).closest("li") as HTMLElement;
    expect(row("Checks in").textContent).toBe("Checks in$8,080landed Dec 4 and Dec 18");
    expect(row("Bills").textContent).toBe("Bills- $4,070");
    expect(row("Spend money").textContent).toBe("Spend money- $550$432 used, $118 left");
    expect(row("Set aside").textContent).toBe("Set aside- $600$0 moved so far");
    expect(row("Left for savings").textContent).toBe("Left for savings$2,860");
    // and where it goes, always listed: the fixed transfers, then the last one takes the rest
    expect(within(ledger).getByText("To savings each month")).toBeTruthy();
    expect(within(ledger).getByText("HYSA").closest("li")?.textContent).toBe("HYSA$835");
    expect(within(ledger).getByText("Brokerage").closest("li")?.textContent).toBe("Brokerage$2,025what the plan leaves");
    expect(card.textContent).toContain("$33 on the cards matched no line (1 charge).");
    // the quarterly lump is one row that opens in place
    const quarter = within(card).getByRole("button", { name: /Each quarterly lump/ });
    expect(quarter.textContent).toContain("after Dec 31");
    expect(quarter.textContent).toContain("$1,875");
    expect(within(card).queryByText("Roth IRA")).toBeNull();
    fireEvent.click(quarter);
    expect(within(card).getByText("Roth IRA").parentElement?.textContent).toContain("$1,875");
    expect(card.textContent).toContain("Assigned the day it lands.");
    expect(quarter.getAttribute("aria-expanded")).toBe("true");
  });

  it("edits the paycheck plan in place and saves it with a PUT", async () => {
    mount("/money");
    const card = await screen.findByRole("region", { name: "December's plan" });
    fireEvent.click(within(card).getByRole("button", { name: "Edit the plan" }));
    const form = within(card).getByRole("form", { name: "Edit the paycheck plan" });
    expect((within(form).getByLabelText("Line 1 name") as HTMLInputElement).value).toBe("Rent");
    fireEvent.change(within(form).getByLabelText("Line 2 monthly amount"), { target: { value: "300" } });
    fireEvent.click(within(form).getByRole("button", { name: "Add a line" }));
    fireEvent.change(within(form).getByLabelText("Line 3 name"), { target: { value: "Haircuts" } });
    fireEvent.change(within(form).getByLabelText("Line 3 monthly amount"), { target: { value: "50" } });
    fireEvent.click(within(form).getByRole("button", { name: "Remove HYSA" }));
    fireEvent.click(within(form).getByRole("button", { name: "Save plan" }));
    await waitFor(() => {
      const put = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === "PUT");
      expect(put).toBeTruthy();
      expect(String(put![0])).toContain("/api/finance/paycheck");
      const body = JSON.parse(String((put![1] as RequestInit).body));
      expect(body.lines.map((l: { name: string; monthly: string }) => [l.name, l.monthly])).toEqual([
        ["Rent", "4000"],
        ["Groceries", "300"],
        ["Haircuts", "50"],
      ]);
      expect(body.savings).toEqual([]);
      expect(body.anchor).toBe("2026-12-04");
    });
  });

  it("names a savings line's account and the quarterly deposit, so the year can count them", async () => {
    mount("/money");
    const card = await screen.findByRole("region", { name: "December's plan" });
    fireEvent.click(within(card).getByRole("button", { name: "Edit the plan" }));
    const form = within(card).getByRole("form", { name: "Edit the paycheck plan" });
    fireEvent.change(within(form).getByLabelText("savings 1 account"), { target: { value: "Fidelity" } });
    fireEvent.change(within(form).getByLabelText("The quarterly deposit looks like"), { target: { value: "award" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save plan" }));
    await waitFor(() => {
      const put = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === "PUT");
      const body = JSON.parse(String((put![1] as RequestInit).body));
      expect(body.savings[0].account).toBe("Fidelity");
      expect(body.quarterly_match).toBe("award");
    });
  });

  it("lists savings goals with an add form that posts a piggy bank, and no longer draws Firefly's budgets as a second plan", async () => {
    mount("/money");
    await screen.findByRole("region", { name: "December's plan" });
    expect(screen.queryByRole("region", { name: "Spending plan" })).toBeNull();
    const goals = screen.getByRole("region", { name: "Savings goals" });
    expect(within(goals).getByText("70%")).toBeTruthy();
    expect(within(goals).getByText("Emergency fund").closest("li")?.textContent).toContain("+$720 this month");
    expect(within(goals).getByText("Nothing in yet this month")).toBeTruthy();
    expect(within(goals).getByText("Goal reserve").parentElement?.textContent).toContain("$6,000");
    // the plus opens the form in place; the submit posts the goal on the chosen account
    fireEvent.click(within(goals).getByRole("button", { name: "Add a savings goal" }));
    fireEvent.change(within(goals).getByLabelText("Goal"), { target: { value: "Bike" } });
    fireEvent.change(within(goals).getByLabelText("Target"), { target: { value: "900" } });
    expect((within(goals).getByLabelText("Account") as HTMLSelectElement).value).toBe("2");
    fireEvent.click(within(goals).getByRole("button", { name: "Add goal" }));
    const calls = (fetch as unknown as { mock: { calls: [RequestInfo | URL, RequestInit | undefined][] } }).mock.calls;
    await waitFor(() => expect(calls.some(([url, init]) => init?.method === "POST" && String(url).includes("/api/finance/goals"))).toBe(true));
    const post = calls.find(([url, init]) => init?.method === "POST" && String(url).includes("/api/finance/goals"));
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ name: "Bike", target: "900.00", account_id: "2", target_date: null });
  });

  it("shows the cash position, marks a purchase as paid from savings, and switches a Firefly recurrence off", async () => {
    mount("/money");
    const cash = await screen.findByRole("region", { name: "Cash position" });
    // checking minus every card, allowed to go negative; savings untouched
    // checking is emptied into the cards, never below zero; the rest stays on the cards
    expect(within(cash).getByText("Santander Checking after the cards").parentElement?.textContent).toContain("$0.00");
    expect(within(cash).getByText("Still on the cards").parentElement?.textContent).toContain("$1,000.00");
    expect(within(cash).getByText(/goes to \$0.00 against the cards; \$1,000.00 stays on the cards until the next paycheck/)).toBeTruthy();
    expect(within(cash).getByText("Marcus Savings").parentElement?.textContent).toContain("$18,000.00");
    // the glance line under net worth is not on this page, but the mark button is: only purchases get one
    const txs = screen.getByRole("heading", { name: "Latest transactions" }).parentElement as HTMLElement;
    expect(within(txs).getAllByRole("button", { name: "Mark as paid from Marcus Savings" })).toHaveLength(1);
    // theme colors, not the classic dark-only grays, so it reads on the light surface too
    expect(within(txs).getByRole("button", { name: "Mark as paid from Marcus Savings" }).className).not.toMatch(/ink-|accent/);
    fireEvent.click(within(txs).getByRole("button", { name: "Mark as paid from Marcus Savings" }));
    const calls = (fetch as unknown as { mock: { calls: [RequestInfo | URL, RequestInit | undefined][] } }).mock.calls;
    await waitFor(() => expect(calls.some(([url, init]) => init?.method === "POST" && String(url).includes("/api/finance/paid-from"))).toBe(true));
    const post = calls.find(([url, init]) => init?.method === "POST" && String(url).includes("/api/finance/paid-from"));
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ journal_id: 501, account_id: "2" });
    // the picker opens in place and searches card purchases only
    fireEvent.click(within(cash).getByRole("button", { name: /Mark a purchase as paid from Marcus/ }));
    const search = within(cash).getByRole("textbox", { name: "Search card purchases" });
    fireEvent.change(search, { target: { value: "apple" } });
    await waitFor(() => expect(calls.some(([url]) => String(url).includes("/api/finance/transactions?limit=12&q=apple&cards_only=true"))).toBe(true));
    // Firefly's recurring transactions: the paycheck is on, the Fidelity transfer already off; one tap switches
    const recs = screen.getByRole("region", { name: "Automatic transactions in Firefly" });
    expect(within(recs).getByRole("switch", { name: "DoD paycheck: on" }).getAttribute("aria-checked")).toBe("true");
    expect(within(recs).getByRole("switch", { name: "Fidelity investment: off" }).getAttribute("aria-checked")).toBe("false");
    expect(within(recs).getByText("into Santander Checking every week, next Dec 26")).toBeTruthy();
    fireEvent.click(within(recs).getByRole("switch", { name: "DoD paycheck: on" }));
    await waitFor(() => expect(calls.some(([url, init]) => init?.method === "POST" && String(url).includes("/api/finance/recurrences/1"))).toBe(true));
    const flip = calls.find(([url, init]) => init?.method === "POST" && String(url).includes("/api/finance/recurrences/1"));
    expect(JSON.parse(String(flip?.[1]?.body))).toEqual({ active: false });
  });

  it.each(["/", "/money", "/wall"])("shows no readable amount on %s while amounts are hidden, except a card's terms", async (path) => {
    const { container } = mount(path, { blurred: true });
    await screen.findAllByText(/Safe to spend/);
    await waitFor(() => expect(container.querySelectorAll(".privacy-blur").length).toBeGreaterThan(1));
    const walk = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const readable: string[] = [];
    while (walk.nextNode()) {
      const text = walk.currentNode.textContent ?? "";
      if (/\$[\d,]+/.test(text) && !walk.currentNode.parentElement!.closest(".privacy-blur")) readable.push(text);
    }
    // a card's fee, a credit's size and the 5% cap are printed on the card; "$0" says no balance
    expect(readable.filter((t) => !/^\$0$|goes to \$0 against|credits? expires?|at 5%|^\$(325|895|1,500|0)$/.test(t))).toEqual([]);
  });

  it("gives a purchase its minus and money in its plus", async () => {
    const was = ROUTES["/api/finance/transactions"];
    const row = { date: "2026-12-20", type: "withdrawal", account: "A", category: null, url: null, paid_from: null };
    ROUTES["/api/finance/transactions"] = env("transactions", {
      transactions: [
        { ...row, journal_id: 901, description: "Coffee", amount: "4.50", sign: -1 },
        { ...row, journal_id: 902, description: "Payroll", amount: "2000.00", sign: 1, type: "deposit" },
        { ...row, journal_id: 903, description: "To savings", amount: "300.00", sign: 0, type: "transfer" },
      ],
    });
    mount("/money");
    const amount = async (name: string) => (await screen.findByText(name)).closest("li")!.querySelector(".money")!.textContent;
    expect(await amount("Coffee")).toBe("-$4.50");
    expect(await amount("Payroll")).toBe("+$2,000.00");
    expect(await amount("To savings")).toBe("$300.00");
    ROUTES["/api/finance/transactions"] = was;
  });

  it("does not say activated when the server said no, and does not offer it to a read only session", async () => {
    const page = mount("/money");
    const press = await screen.findByRole("button", { name: "I activated Q1 2027" });
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ detail: "no" }), { status: 500 }));
    fireEvent.click(press);
    expect(await screen.findByText("Not saved: no")).toBeTruthy();
    expect(screen.getByRole("button", { name: "I activated Q1 2027" })).toBeTruthy();
    page.unmount();
    stubFetch();
    mount("/money", { readOnly: true });
    await screen.findByText("Discover 5%, Q4 2026");
    expect(screen.queryByRole("button", { name: /I activated/ })).toBeNull();
  });

  it("says it could not check rather than that nothing needs you", async () => {
    const was = ROUTES["/api/attention"];
    ROUTES["/api/attention"] = env("attention", null, { status: "error", error: "down" });
    mount("/");
    expect(await screen.findByText("Could not check what needs you.")).toBeTruthy();
    ROUTES["/api/attention"] = was;
  });

  it.each(["/health", "/life", "/systems", "/more"])("draws %s with nothing connected", async (path) => {
    vi.stubGlobal("fetch", async (url: string) => new Response(JSON.stringify(env(String(url), null, { status: "disabled", configured: false }))));
    mount(path);
    expect((await screen.findAllByRole("heading")).length).toBeGreaterThan(0);
    expect(screen.queryByText(/NaN|undefined|Invalid Date/)).toBeNull();
  });

  it("restarts a container only on the second press", async () => {
    mount("/systems");
    const first = (await screen.findAllByRole("button", { name: /^Restart / }))[0];
    fireEvent.click(first);
    const calls = (fetch as unknown as { mock: { calls: [string, RequestInit | undefined][] } }).mock.calls;
    expect(calls.some(([, init]) => init?.method === "POST")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /for sure$/ }));
    await waitFor(() => expect(calls.some(([, init]) => init?.method === "POST")).toBe(true));
  });

  it("shows a setup state, not a zero, for a tile with no data", async () => {
    mount("/");
    await screen.findByText("-$1,000");
    const sleep = screen.getByRole("link", { name: "Sleep, open details" });
    expect(within(sleep).getByText("Not set up yet.")).toBeTruthy();
    expect(within(sleep).queryByText("0")).toBeNull();
  });

  it("has five fixed destinations on the phone bar and the desktop bar", async () => {
    mount("/money");
    await screen.findByRole("heading", { name: "Money" });
    const bars = screen.getAllByRole("navigation", { name: "Pages" });
    expect(bars).toHaveLength(2);
    for (const bar of bars)
      expect(
        within(bar)
          .getAllByRole("link")
          .map((l) => l.textContent),
      ).toEqual(["Home", "Money", "Health", "Life", "Systems"]);
  });

  it("renders every tile state and both themes on the preview page", () => {
    render(
      <MemoryRouter>
        <PreviewPage />
      </MemoryRouter>,
    );
    for (const state of ["loading", "empty", "normal", "warning", "urgent", "stale", "offline", "error"]) {
      expect(document.querySelector(`[data-state="${state}"]`)).toBeTruthy();
    }
    expect(screen.getByRole("radiogroup", { name: "Theme" })).toBeTruthy();
    expect(screen.getByText("Nothing needs you right now.")).toBeTruthy();
  });
});
