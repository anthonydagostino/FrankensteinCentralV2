import { describe, expect, it } from "vitest";
import type {
  AttentionItem,
  BenefitsData,
  BriefItem,
  CalendarData,
  ContainersData,
  Envelope,
  FinanceSummary,
  PlannedTrip,
  TransitData,
  VaultData,
} from "../api/types";
import { DAY_MINUTES, hourTicks, minuteOfBand, nextUpSentence, skyGradient } from "../ui/lib/dayline";
import { comingUp, eventKind, firstSentence, moneyGlance, nextTrip, trainsAhead, trainsGlance } from "../ui/lib/home";
import { creditsLine, pickNeeds, plainDetail, plainTitle } from "../ui/lib/needs";
import { readUiChoice, readTheme, writeTheme, writeUiChoice } from "../ui/lib/prefs";
import { systemsSummary } from "../ui/lib/systems";
import { readEnvelope } from "../ui/lib/tile";
import { agoWords, clock, daysWords, dollars, inWords, sentence } from "../ui/lib/words";

const NOW = new Date("2026-12-22T13:45:00-05:00");
const at = (iso: string) => new Date(iso);

describe("words", () => {
  it("says how far ahead a moment is in plain words", () => {
    expect(inWords(at("2026-12-22T14:03:00-05:00"), NOW)).toBe("in 18 minutes");
    expect(inWords(at("2026-12-22T14:46:00-05:00"), NOW)).toBe("in 1 hour");
    expect(inWords(at("2026-12-22T16:05:00-05:00"), NOW)).toBe("in 2 h 20 min");
    expect(inWords(at("2026-12-23T09:00:00-05:00"), NOW)).toBe("in 19 hours");
    expect(inWords(at("2026-12-23T15:00:00-05:00"), NOW)).toBe("tomorrow");
    expect(inWords(at("2026-12-25T09:00:00-05:00"), NOW)).toBe("in 3 days");
    expect(inWords(at("2026-12-22T13:00:00-05:00"), NOW)).toBe("now");
  });
  it("says how long ago, by days and the day counts", () => {
    expect(agoWords("2026-12-22T13:05:00-05:00", NOW)).toBe("40 minutes ago");
    expect(agoWords("2026-12-22T01:45:00-05:00", NOW)).toBe("12 hours ago");
    expect(agoWords("2026-12-20T13:45:00-05:00", NOW)).toBe("2 days ago");
    expect(daysWords(0)).toBe("today");
    expect(daysWords(1)).toBe("tomorrow");
    expect(daysWords(9)).toBe("in 9 days");
    expect(daysWords(-2)).toBe("2 days late");
  });
  it("keeps unknown money unknown and never zero", () => {
    expect(dollars("1850.00")).toBe("$1,850");
    expect(dollars(null)).toBe("unknown");
    expect(dollars("")).toBe("unknown");
    expect(dollars(-12.4)).toBe("-$12");
  });
  it("turns shouted names into sentence case and formats New York clocks", () => {
    expect(sentence("RENT PAYMENT")).toBe("Rent payment");
    expect(sentence("Verizon Wireless")).toBe("Verizon Wireless");
    expect(clock("2026-12-22T13:48:00Z")).toBe("8:48 AM");
  });
});

describe("day line", () => {
  it("covers the whole day and places a moment by New York minutes", () => {
    expect(DAY_MINUTES).toBe(24 * 60);
    expect(minuteOfBand(at("2026-12-22T08:30:00-05:00"), NOW)).toBe(8 * 60 + 30);
    expect(minuteOfBand(at("2026-12-21T23:00:00-05:00"), NOW)).toBe(0);
    expect(hourTicks()).toHaveLength(25);
    expect(hourTicks()[12]).toMatchObject({ hour: 12, label: "12p" });
  });
  it("keeps the clock's place on the days the clocks change", () => {
    const spring = at("2027-03-14T12:00:00-04:00");
    expect(minuteOfBand(at("2027-03-14T09:00:00-04:00"), spring)).toBe(9 * 60);
    const fall = at("2026-11-01T12:00:00-05:00");
    expect(minuteOfBand(at("2026-11-01T09:00:00-05:00"), fall)).toBe(9 * 60);
  });
  it("names the day when the next event is not today", () => {
    const say = (start: string) => nextUpSentence(NOW, null, { title: "X", start: at(start), inProgress: false }, { inWords, clock });
    expect(say("2026-12-23T09:00:00-05:00")).toBe("Nothing until tomorrow, 9:00 AM");
    expect(say("2026-12-25T09:00:00-05:00")).toBe("Nothing until Friday, 9:00 AM");
    expect(say("2027-01-05T09:00:00-05:00")).toBe("Nothing until Jan 5, 9:00 AM");
  });
  it("builds a sky from the real sunrise and sunset, and a flat day without them", () => {
    const sky = { sunrise: at("2026-12-22T07:17:00-05:00"), sunset: at("2026-12-22T16:32:00-05:00") };
    const g = skyGradient(sky, NOW);
    expect(g).toContain("--sky-night");
    expect(g).toContain("--sky-dawn)) 30.3%");
    expect(g).toContain("--sky-dusk)) 68.9%");
    expect(skyGradient(null, NOW)).toContain("40%");
  });
  it("writes the one sentence: leave-by first, then the next event, then quiet", () => {
    const words = { inWords, clock };
    expect(nextUpSentence(NOW, { at: at("2026-12-22T14:03:00-05:00"), event: "the 9:30 standup" }, null, words)).toBe(
      "Leave in 18 minutes for the 9:30 standup",
    );
    expect(nextUpSentence(NOW, { at: at("2026-12-22T16:00:00-05:00"), event: "dinner" }, null, words)).toBe("Leave at 4:00 PM for dinner");
    expect(nextUpSentence(NOW, null, { title: "Gym", start: at("2026-12-22T14:30:00-05:00"), inProgress: false }, words)).toBe("Gym in 45 minutes");
    expect(nextUpSentence(NOW, null, { title: "Dinner", start: at("2026-12-22T19:00:00-05:00"), inProgress: false }, words)).toBe("Nothing until 7:00 PM");
    expect(nextUpSentence(NOW, null, { title: "Standup", start: at("2026-12-22T13:30:00-05:00"), inProgress: true }, words)).toBe("Standup is on now");
    expect(nextUpSentence(NOW, null, { title: "Old", start: at("2026-12-22T09:00:00-05:00"), inProgress: false }, words)).toBe("Nothing else today");
    expect(nextUpSentence(NOW, { at: at("2026-12-22T09:00:00-05:00"), event: "past" }, null, words)).toBe("Nothing else today");
  });
});

describe("needs you", () => {
  const item = (over: Partial<AttentionItem>): AttentionItem => ({
    severity: "info",
    icon: "x",
    title: "t",
    detail: null,
    link: null,
    source: "finance",
    time: null,
    id: "i1",
    dismissable: true,
    ...over,
  });
  const action = (over: Partial<BriefItem>): BriefItem => ({
    key: "k",
    kind: "action",
    icon: "x",
    tone: "info",
    title: "t",
    detail: null,
    sources: ["weather"],
    ...over,
  });
  it("keeps three, worst first, drops the commute (the sentence has it) and the duplicates", () => {
    const needs = pickNeeds(
      [
        item({ title: "a note" }),
        item({ severity: "critical", title: "pihole is exited", detail: "Exited (1) 40 minutes ago", source: "containers" }),
        item({ severity: "warning", title: "tautulli is unhealthy", detail: "Up 2 hours (unhealthy)", source: "containers" }),
      ],
      [
        action({ key: "commute", title: "Take the 8:48 from Union" }),
        action({ key: "x", title: "A note" }),
        action({ key: "y", tone: "warn", title: "Wear a warm jacket" }),
      ],
    );
    expect(needs.map((n) => n.title)).toEqual(["Pi-hole stopped", "Tautulli is failing its health check", "Wear a warm jacket"]);
    expect(needs[0].detail).toBe("40 minutes ago, exit code 1");
    expect(needs[1].detail).toBe("Up 2 hours");
    expect(needs[0].action).toEqual({ label: "Open systems", to: "/systems" });
  });
  it("counts a card's expiring credits instead of listing them in the title", () => {
    expect(creditsLine("Platinum: 3 credits expire in 9 days, $340.01 left")).toBe("3 Platinum credits expire in 9 days");
    expect(creditsLine("Gold: 1 credit expires tomorrow, $10.00 left")).toBe("1 Gold credit expires tomorrow");
    expect(creditsLine("something else")).toBeNull();
    expect(plainTitle("NETFLIX.COM went up to $17.99")).toBe("Netflix went up to $17.99");
    expect(plainDetail(null)).toBeNull();
  });
  it("collapses to nothing when nothing needs you", () => {
    expect(pickNeeds([], [])).toEqual([]);
    expect(pickNeeds(undefined, undefined)).toEqual([]);
  });
});

describe("home glances", () => {
  const fin = (over: Partial<FinanceSummary>): FinanceSummary =>
    ({
      currency: "USD",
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
      budgets: [],
      bills: [
        { id: "1", name: "RENT", amount: "1850.00", due: "2027-01-03", days: 12, paid: false },
        { id: "2", name: "Verizon", amount: "85.00", due: "2026-12-30", days: 8, paid: false },
        { id: "3", name: "Paid one", amount: "10.00", due: "2026-12-23", days: 1, paid: true },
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
      freshness: { newest_transaction: null, hours_since: null, stale: false, stale_after_hours: 24, per_account: [] },
      links: {},
      privacy_default: false,
      firefly_version: null,
      ...over,
    }) as FinanceSummary;
  it("says the safe amount, the daily amount until the month ends, and the next bill", () => {
    const g = moneyGlance(fin({}), NOW)!;
    expect(g.afterCards).toEqual({ name: "Santander", amount: "-1000.00" });
    expect(g.left).toBe("566.00");
    expect(g.daysLeft).toBe(10);
    expect(g.perDay).toBe("56");
    expect(g.nextBill).toEqual({ name: "Verizon", amount: "85.00", days: 8 });
    expect(g.budget).toBe(1000);
  });
  it("keeps an unknown safe amount unknown rather than zero", () => {
    const g = moneyGlance(fin({ left_to_spend: null }), NOW)!;
    expect(g.left).toBeNull();
    expect(g.perDay).toBeNull();
    expect(g.budget).toBe(0);
    expect(moneyGlance(null, NOW)).toBeNull();
    // no checking account known: the tile falls back to the plan's headroom rather than inventing a balance
    const base = fin({});
    expect(moneyGlance({ ...base, cash: { ...base.cash, checking: null, checking_after_cards: null } }, NOW)!.afterCards).toBeNull();
  });
  it("sorts bills, credits and the trip by date and folds one card's credits into a row", () => {
    const benefits = {
      expiring_soon: [
        { card: "platinum", card_label: "Amex Platinum", id: "a", name: "Uber Cash", remaining: "35.00", days_left: 9 },
        { card: "platinum", card_label: "Amex Platinum", id: "b", name: "Hotel credit", remaining: "300.00", days_left: 9 },
        { card: "gold", card_label: "Amex Gold", id: "c", name: "Dunkin'", remaining: "2.15", days_left: 3 },
      ],
    } as unknown as BenefitsData;
    const rows = comingUp(fin({}), benefits, { title: "Flight to Lisbon", start: NOW, location: "EWR", days: 5 });
    expect(rows.map((r) => r.text)).toEqual([
      "$2 Dunkin' credit expires",
      "Flight to Lisbon",
      "Verizon, $85",
      "2 Amex Platinum credits expire, $335 left",
      "Rent, $1,850",
    ]);
    expect(rows[1].detail).toBe("in 5 days, EWR");
  });
  it("counts a trip under way as today, not late, and does not call an empty list packed", () => {
    const flight = { id: "f", title: "Trip to Boston", start: "2026-12-20T09:00:00-05:00", end: "2026-12-24T09:00:00-05:00", all_day: false, location: null };
    const cal = { days: [{ date: "2026-12-22", label: "Today", events: [flight] }] } as unknown as CalendarData;
    expect(nextTrip(cal, NOW)?.days).toBe(0);
    const planned = {
      status: "away",
      days_until: -2,
      name: "Lisbon",
      place: "Lisbon",
      starts: "2026-12-20",
      packing: { total: 0, packed: 0 },
    } as unknown as PlannedTrip;
    const trip = nextTrip(cal, NOW, 14, planned);
    expect(trip).toMatchObject({ away: true, packTotal: 0 });
    expect(comingUp(null, null, trip)[0].detail).toBe("on now");
  });
  it("drops the trains that left since the board was read", () => {
    const train = (departs: string) => ({ train_id: departs, departs, state: "scheduled", delay_min: 0 });
    const rows = [train("2026-12-22T13:20:00-05:00"), train("2026-12-22T14:20:00-05:00")] as unknown as TransitData["outbound"];
    expect(trainsAhead(rows, NOW)).toHaveLength(1);
    const board = { outbound: rows, inbound: [], from: { name: "Union" }, to: { name: "New York" } } as unknown as TransitData;
    expect(trainsGlance(board, 1, ["2", "3"], NOW)).toMatchObject({ answer: "2:20 PM on time", context: "Union to New York. 2/3 subway delayed" });
  });
  it("sorts events into travel, workouts and plain events and keeps only the first sentence of a reason", () => {
    expect(eventKind({ title: "Flight to Lisbon", location: null, description: null })).toBe("travel");
    expect(eventKind({ title: "Gym", location: "Retro Fitness", description: null })).toBe("workout");
    expect(eventKind({ title: "Team standup", location: null, description: null })).toBe("event");
    expect(firstSentence("Half recovered: train, but shorter. Readiness 61, HRV 44.")).toBe("Half recovered: train, but shorter");
  });
});

describe("tile states", () => {
  const env = <T>(over: Partial<Envelope<T>>): Envelope<T> => ({
    module: "m",
    status: "ok",
    configured: true,
    fetched_at: NOW.toISOString(),
    stale: false,
    error: null,
    data: {} as T,
    ...over,
  });
  const q = (data?: Envelope<unknown>, extra: Partial<{ isLoading: boolean; isError: boolean; error: unknown }> = {}) => ({
    isLoading: false,
    isError: false,
    error: null,
    data,
    ...extra,
  });
  it("maps every envelope shape to one of the eight states", () => {
    expect(readEnvelope(q(undefined, { isLoading: true }), { now: NOW }).state).toBe("loading");
    expect(readEnvelope(q(undefined, { isError: true, error: new Error("Failed to fetch") }), { now: NOW }).state).toBe("offline");
    expect(readEnvelope(q(undefined, { isError: true, error: new Error("500") }), { now: NOW })).toMatchObject({ state: "error", problem: "500" });
    expect(readEnvelope(q(env({ status: "disabled", configured: false, data: null })), { now: NOW }).state).toBe("empty");
    expect(readEnvelope(q(env({ status: "error", fetched_at: null, data: null })), { now: NOW }).state).toBe("loading");
    expect(readEnvelope(q(env({ status: "error", data: null, error: "Firefly did not answer" })), { now: NOW })).toMatchObject({
      state: "error",
      problem: "Firefly did not answer",
    });
    expect(readEnvelope(q(env({ status: "error", error: "timeout" })), { now: NOW }).state).toBe("stale");
    expect(readEnvelope(q(env({ stale: true })), { now: NOW }).state).toBe("stale");
    expect(readEnvelope(q(env({ fetched_at: "2026-12-22T01:00:00-05:00" })), { now: NOW }).state).toBe("stale");
    expect(readEnvelope(q(env({})), { now: NOW }).state).toBe("normal");
    expect(readEnvelope(q(env({})), { now: NOW, empty: true }).state).toBe("empty");
  });
});

describe("systems line", () => {
  it("is one quiet line when all is well and names each failure with its fix when not", () => {
    const containers = {
      summary: { total: 3, running: 2, stopped: 1, paused: 0, restarting: 0, unhealthy: 0, server_version: null, engine_total: null },
      groups: [
        {
          project: "net",
          containers: [
            { id: "a", display_name: "pihole", state: "exited", health: "none", exit_code: 1 },
            { id: "b", display_name: "plex", state: "running", health: "healthy", exit_code: null },
            { id: "c", display_name: "tautulli", state: "running", health: "unhealthy", exit_code: null },
          ],
        },
      ],
      restart_allowed: true,
      portainer_url: null,
      generated_at: "",
    } as unknown as ContainersData;
    const vault = { online: true, backup: { available: true, age_hours: 6 } } as VaultData;
    const bad = systemsSummary(containers, vault, {
      probes: [{ name: "Lock-In", url: null, ok: true, status_code: 200, latency_ms: 30, error: null }],
      checked_at: "",
    });
    expect(bad.line).toBe("2 of 5 services need a look");
    expect(bad.problems.map((p) => p.text)).toEqual(["pihole stopped with code 1", "tautulli is failing its health check"]);
    expect(bad.problems[0].fix).toBe("Restart it");
    const good = systemsSummary({ ...containers, groups: [{ project: "net", containers: [containers.groups[0].containers[1]] }] }, vault, null);
    expect(good.line).toBe("All 4 services running");
    expect(systemsSummary(null, { online: false, error: null } as VaultData, null).problems[0].text).toBe("Vaultwarden is offline");
    expect(systemsSummary(null, { online: true, backup: { available: true, age_hours: 80 } } as VaultData, null).problems[0].text).toBe(
      "Vault backup is 3 days old",
    );
  });
});

describe("preferences", () => {
  it("remembers the interface choice from the query string and the theme", () => {
    expect(readUiChoice("")).toBe("classic");
    expect(readUiChoice("?ui=new")).toBe("new");
    expect(readUiChoice("")).toBe("new");
    writeUiChoice("classic");
    expect(readUiChoice("?ui=nonsense")).toBe("classic");
    expect(readTheme()).toBe("auto");
    writeTheme("light");
    expect(readTheme()).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    writeTheme("auto");
  });
});
