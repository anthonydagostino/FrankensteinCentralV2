import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BossFight, CharacterData, GearItem, Letter, LettersData, Oath, StatKey, YearPage, WeeklyData } from "../api/types";
import { STATS, fightWords, sinceSeen } from "../lib/progress";
import { CharacterPage } from "../pages/Character";
import { WeeklyPage } from "../pages/Weekly";
import { WeeklyWidget } from "../widgets/Weekly";
import { envelope, renderWithProviders, testClient } from "./helpers";

const boss: BossFight = {
  month: "2027-02",
  month_name: "February",
  name: "Lord Frostbite",
  line: "Says it is too cold to go.",
  hp: 120,
  hp_max: 250,
  hits: [{ kind: "session", words: "workouts", one: "workout", count: 13, each: 10, damage: 130, weak: true }],
  shield: { planned: "1380.00", left: "640.00", pct: 46 },
  trail: [250, 200, 120],
  last_blow: null,
  weak_to: "days of 8,000 steps",
  status: "fighting",
  days_left: 9,
};
const thing = (key: string, slot: GearItem["slot"], name: string, have: number): GearItem => ({
  key,
  slot,
  name,
  line: "",
  have,
  need: 10,
  words: "workouts",
  owned: have >= 10,
});
const HOME = { tier: 2, name: "The laboratory tower", next: "The castle", next_level: 20 };
const BUILD = { fat_pct: 18.5, ffmi: 20.4, size: 34, lean: 57 };
const trial = (key: string, name: string, pct: number, over = {}) => ({
  key,
  name,
  goal: "Goal",
  have: "Now",
  pct,
  done: pct === 100,
  missing: null,
  around: null,
  ...over,
});
const season = {
  key: "2027-01-01",
  season: "Winter",
  name: "Winter 2027",
  theme: "The Long Dark",
  start: "2027-01-01",
  end: "2027-03-31",
  xp: 3400,
  cup: 1,
  cup_name: "Bronze",
  deeds: [],
};
const box: LettersData = { letters: [], level: 12, form: 2, last_level: 150, last_form: 10 };
const letter: Letter = { id: 1, kind: "date", target: "2032-02-19", written: "2027-02-19", state: "sealed", opened: null, text: null, then: null };
const oath: Oath = {
  year: 2027,
  kind: "night",
  size: "steady",
  name: "Rest",
  words: "180 nights of 7 hours",
  have: 20,
  need: 180,
  xp: 400,
  status: "behind",
  day: null,
  a_week: 3.6,
};
const page: YearPage = {
  year: 2027,
  going: true,
  title: "The Year of Iron",
  stat: "strength",
  xp: 3400,
  level_from: 9,
  level_to: 12,
  months: [2000, 1400, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  active_days: 40,
  best_day: { day: "2027-01-09", xp: 240 },
  streak: null,
  rows: [
    { kind: "session", count: 24, words: "workouts", before: 20 },
    { kind: "night", count: 30, words: "nights of 7 hours", before: null },
  ],
};
const sheet: CharacterData = {
  oaths: {
    open_year: null,
    max: 3,
    now: [oath],
    past: [],
    choices: [
      {
        kind: "session",
        name: "Iron",
        words: "workouts",
        last_year: 131,
        sizes: [
          { size: "steady", need: 120, xp: 400 },
          { size: "brave", need: 160, xp: 800 },
          { size: "heroic", need: 200, xp: 1500 },
        ],
      },
    ],
  },
  yearbook: [page, { ...page, year: 2026, going: false, title: "The Year of Deep Sleep", stat: "recovery" }],
  campaign: {
    total: 24,
    book: 1,
    books: ["The Village", "The Road North", "3", "4", "5", "6"],
    a_book: 4,
    xp: 300,
    now: {
      number: 2,
      title: "The Pitchfork Accord",
      opening: "They will not stop.",
      relic: "A Bent Pitchfork",
      since: "2027-02-01",
      goals: [{ kind: "steps", words: "8 days of 8,000 steps", have: 3, need: 8, done: false }],
    },
    past: [{ number: 1, title: "It Lives", opening: "A storm.", ending: "The village stopped screaming.", relic: "The First Bolt", day: "2027-01-31" }],
  },
  seasons: {
    now: {
      ...season,
      days_left: 40,
      next: "Silver",
      next_xp: 6000,
      pace: "Silver",
      cups: [
        { name: "Bronze", xp: 3000, won: true },
        { name: "Silver", xp: 6000, won: false },
      ],
    },
    past: [],
    gold: 0,
  },
  climb: {
    pct: 14.3,
    form: 2,
    forms: ["Spare Parts", "The Spark", "The Awakened", "4", "5", "6", "7", "8", "9", "The Final Form"],
    trials: [
      trial("level", "The long grind", 8, { around: 2044 }),
      trial("fortune", "The ten million vault", 27, { have: "Step 3 of 12" }),
      trial("size", "Titan's frame", 0, { have: null, missing: "Weigh in" }),
    ],
    homes: [
      { name: "A tent in the woods", need: 1, owned: true },
      { name: "The palace of the gods", need: 150, owned: false },
    ],
    outfits: [
      { name: "Old gym clothes", need: null, owned: true },
      { name: "Golden armor", need: "10000000", owned: false },
    ],
    rides: [
      { name: "A skateboard", need: null, owned: true },
      { name: "A rocket", need: "10000000", owned: false },
    ],
  },
  bestiary: [],
  calendar: [{ day: "2027-02-15", xp: 40 }],
  forecast: [{ kind: "gear", name: "Crown", day: "2027-04-02" }],
  quests: [
    { key: "rest", words: "Rest day: let the muscle grow", have: 0, need: 0, done: false, xp: 10 },
    { key: "steps", words: "Walk 8,000 steps", have: 1, need: 1, done: true, xp: 10 },
  ],
  bounties: [{ key: "tasks", words: "Finish 5 tasks", have: 2, need: 5, done: false, xp: 60 }],
  effects: [{ key: "hex", good: false, name: "The overdue hex", why: "1 task is past due", tip: "Finish it" }],
  streaks: [{ key: "steps", words: "days of 8,000 steps", now: 4, best: 4 }],
  duel: { rounds: [{ stat: "strength", you: 100, shadow: 50 }], you: 1, shadow: 0 },
  records: [{ name: "Biggest day", value: "225 XP", day: "2027-02-10" }],
  road: null,
  gear: {
    items: [thing("cape", "back", "Cape", 10), thing("headband", "head", "Sweatband", 10), thing("crown", "head", "Crown", 4)],
    worn: { title: null, head: null, face: null, neck: null, hand: null, back: "cape", pet: null, aura: null },
    next: ["crown"],
  },
  arsenal: [],
  home: HOME,
  skills: [],
  chronicle: [{ day: "2027-02-10", kind: "level", title: "Level 12", line: "The stitches held." }],
  then: [],
  look: {
    body: (["shoulders", "chest", "back", "arms", "core", "legs"] as const).map((key) => ({ key, score: 40, sets: 200, gain_pct: 12 })),
    build: BUILD,
    outfit: { tier: 3, name: "Blazer", part: 0.3, next: "Tailored suit", to_next: "42000.00" },
    ride: { tier: 1, name: "A bicycle", part: 0.5, next: "A scooter", to_next: "9000.00" },
    tired: false,
  },
  level: { level: 12, xp: 6900, into: 300, needs: 1200 },
  rank: "Seasoned",
  class: { name: "Barbarian", motto: "Lifts first", stat: "strength" },
  last_level_up: { level: 12, day: "2027-02-10" },
  stats: (Object.keys(STATS) as StatKey[]).map((key) => ({ key, level: 3, xp: 200, into: 50, needs: 150, week: 0 })),
  week_xp: 410,
  weeks: [
    { week_start: "2027-02-08", xp: 500 },
    { week_start: "2027-02-15", xp: 410 },
  ],
  badges: [{ key: "session", name: "Iron", words: "workouts", count: 52, tier: "Silver", next: 100, next_tier: "Gold" }],
  recent: [{ day: "2027-02-18", kind: "session", stat: "strength", xp: 50, label: "Workout done" }],
  boss,
  past: [],
  today: "2027-02-19",
};
const week: WeeklyData = {
  week: "2027-02-08",
  week_end: "2027-02-14",
  next_week: "2027-02-15",
  rows: [
    { key: "workouts", label: "Workouts", value: "5 of 6", detail: "4 the week before", tone: "neutral" },
    { key: "spend", label: "Spent", value: null, money: "412.00", detail: "about your usual week", tone: "neutral" },
  ],
  wins: ["Beat an old best on 2 days"],
  slips: [],
  xp: 610,
  xp_before: 500,
  ahead: [],
  last: { week: "2027-02-08", kind: "custom", target: null, text: "Call home", done: null, status: "ask" },
  decision: null,
  options: [
    { kind: "sleep", target: "5", why: "3 of 7 last week" },
    { kind: "spend", target: "350.00", why: "10% under" },
  ],
  due: true,
  today: "2027-02-14",
};

let sent: { url: string; method: string; body: unknown }[] = [];
let served: WeeklyData = week;
let post: LettersData = box;
let fail = false;
beforeEach(() => {
  sent = [];
  served = week;
  post = box;
  fail = false;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (url.endsWith("/api/character")) return json(envelope("character", sheet));
    if (url.endsWith("/letters") && !init?.method) return json(envelope("letters", post));
    if (!init?.method || init.method === "GET") return json(envelope("weekly", served));
    sent.push({ url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : null });
    if (init.method === "PUT" && !fail)
      served = { ...served, decision: { week: served.next_week, done: null, status: "upcoming", text: "", ...JSON.parse(String(init.body)) } };
    return fail ? json({ detail: "that week is over" }, 400) : json({ ok: true });
  });
});
afterEach(() => vi.unstubAllGlobals());

const openWeek = (data = week, readOnly = false) => {
  served = data;
  const qc = testClient({ staleTime: Infinity });
  qc.setQueryData(["weekly"], envelope("weekly", data));
  return renderWithProviders(<WeeklyPage readOnly={readOnly} />, qc, { blurred: true });
};

describe("the saga", () => {
  const openStory = (readOnly = false) => {
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["character"], envelope("character", sheet));
    renderWithProviders(<CharacterPage readOnly={readOnly} />, qc);
    fireEvent.click(screen.getByRole("button", { name: "Story" }));
  };
  it("opens a finished chapter in place and keeps later books to itself", () => {
    openStory();
    expect(screen.queryByText("The village stopped screaming.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /It Lives/ }));
    expect(screen.getByText("The village stopped screaming.")).toBeTruthy();
    expect(screen.getByText("The Pitchfork Accord, being written")).toBeTruthy();
    expect(screen.queryByText(/The Road North/)).toBeNull();
  });
  it("seals a letter five years out", async () => {
    openStory();
    fireEvent.click(await screen.findByRole("button", { name: "Write a letter" }));
    expect((screen.getByRole("button", { name: "Seal it" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Dear future me"), { target: { value: "Hi" } });
    fireEvent.click(screen.getByRole("button", { name: "5 years" }));
    post = { ...box, letters: [letter] };
    fireEvent.click(screen.getByRole("button", { name: "Seal it" }));
    expect(await screen.findByText("Opens February 19, 2032")).toBeTruthy();
    expect(sent[0]).toMatchObject({ url: "/api/character/letters", body: { text: "Hi", kind: "date", target: "2032-02-19" } });
  });
  it("breaks a seal, shows who wrote it, and asks before burning", async () => {
    post = { ...box, letters: [{ ...letter, state: "ready" }] };
    openStory();
    fireEvent.click(await screen.findByRole("button", { name: "Break the seal" }));
    await waitFor(() => expect(sent[0]?.url).toBe("/api/character/letters/1/open"));
    post = {
      ...box,
      letters: [
        {
          ...letter,
          state: "open",
          opened: "2032-02-19",
          text: "Hello from 2027",
          then: { level: 3, form: 1, form_name: "Spare Parts", look: sheet.look, worn: sheet.gear.worn },
        },
      ],
    };
    fireEvent.click(await screen.findByRole("button", { name: "Break the seal" }));
    expect(await screen.findByText("Hello from 2027")).toBeTruthy();
    expect(screen.getByText("From level 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Burn this letter" }));
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Burn it for good" }));
    await waitFor(() => expect(sent.some((s) => s.method === "DELETE")).toBe(true));
  });
  it("keeps the letter box off the wall", () => {
    openStory(true);
    expect(screen.queryByText("Letters to your future self")).toBeNull();
  });
});

describe("the year", () => {
  const openYear = (data = sheet, readOnly = false) => {
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["character"], envelope("character", data));
    renderWithProviders(<CharacterPage readOnly={readOnly} />, qc);
    fireEvent.click(screen.getByRole("button", { name: "Year" }));
  };
  it("compares only what was tracked and turns to another year", () => {
    openYear();
    expect(screen.getByText("4 more than 2026")).toBeTruthy();
    expect(screen.queryByText(/more than 2025|30 more/)).toBeNull();
    expect(screen.getByText("Behind, not lost. 3.6 a week from here")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Take back/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "2026" }));
    expect(screen.getByText("The Year of Deep Sleep")).toBeTruthy();
  });
  it("swears an oath for the coming year in two presses", async () => {
    openYear({ ...sheet, today: "2027-12-20", oaths: { ...sheet.oaths, open_year: 2028 } });
    expect(screen.getByText(/The stones for 2028 are blank/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Iron/ }));
    fireEvent.click(screen.getByRole("button", { name: /Brave/ }));
    await waitFor(() => expect(sent[0]).toMatchObject({ url: "/api/character/oath", body: { year: 2028, kind: "session", size: "brave" } }));
  });
  it("only shows the stones on the wall", () => {
    openYear({ ...sheet, oaths: { ...sheet.oaths, open_year: 2028 } }, true);
    expect(screen.queryByRole("button", { name: /Iron/ })).toBeNull();
    expect(screen.queryByText(/are blank/)).toBeNull();
  });
});

describe("the character sheet", () => {
  it("shows the climb, and keeps the fortune to itself while amounts are hidden", () => {
    for (const blurred of [true, false]) {
      const qc = testClient({ staleTime: Infinity });
      qc.setQueryData(["character"], envelope("character", sheet));
      const page = renderWithProviders(<CharacterPage />, qc, { blurred });
      fireEvent.click(screen.getByRole("button", { name: "Climb" }));
      expect(screen.getByText(/Around 2044/)).toBeTruthy();
      expect(screen.queryAllByText(/Step 3 of 12|14.3%|27%/).length > 0).toBe(!blurred);
      expect(screen.queryAllByText("You are here")).toHaveLength(blurred ? 1 : 3);
      fireEvent.change(screen.getByRole("slider", { name: "Form to look at" }), { target: { value: "10" } });
      expect(screen.getByText("Form 10: The Final Form")).toBeTruthy();
      expect(screen.getByText("Golden armor. The palace of the gods. A rocket.")).toBeTruthy();
      page.unmount();
    }
  });
  it("shows the level, the fight and blurs the money", () => {
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["character"], envelope("character", sheet));
    renderWithProviders(<CharacterPage />, qc, { blurred: true });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Level 12 Seasoned Barbarian");
    expect(screen.getByText(/900 XP to level 13/)).toBeTruthy();
    expect(screen.getByText("9 days left to bring it down.")).toBeTruthy();
    expect(screen.getByText("$640").className).toContain("privacy-blur");
    // the clothes would give the balance away, so they are hidden with it
    expect(screen.queryByText(/Blazer/)).toBeNull();
    expect(screen.getByRole("img", { name: /^Your character/ }).getAttribute("aria-label")).not.toContain("Blazer");
    expect(screen.getByText("130 damage")).toBeTruthy();
  });
  it("dresses for the net worth and shows the last level on request", () => {
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["character"], envelope("character", sheet));
    renderWithProviders(<CharacterPage />, qc);
    expect(screen.getByRole("img", { name: /^Your character/ }).getAttribute("aria-label")).toContain("Blazer");
    fireEvent.click(screen.getByRole("button", { name: "Gear" }));
    expect(screen.getByText("$42,000")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    fireEvent.click(screen.getByRole("button", { name: "See the final form" }));
    expect(screen.getByRole("img", { name: /^Your character/ }).getAttribute("aria-label")).toContain("Golden armor");
  });
  it("wears what is owned at once and only tries on what is not", async () => {
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["character"], envelope("character", sheet));
    renderWithProviders(<CharacterPage />, qc);
    fireEvent.click(screen.getByRole("button", { name: "Gear" }));
    fireEvent.click(screen.getByRole("button", { name: /^Crown/ }));
    expect(screen.getByText("Trying on: Crown. Not yours yet.")).toBeTruthy();
    expect(sent.filter((s) => s.method === "PUT")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: /^Sweatband/ }));
    await waitFor(() => expect(sent.find((s) => s.method === "PUT")).toMatchObject({ url: "/api/character/gear", body: { slot: "head", item: "headband" } }));
    // the fresh sheet that follows is drawn too
    await waitFor(() => expect(qc.isFetching() + qc.isMutating()).toBe(0));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Level 12");
  });
  it("tells what is new since the last visit, and nothing the first time", () => {
    expect(sinceSeen(null, sheet)).toBeNull();
    expect(sinceSeen({ xp: 6900, level: 12, owned: [] }, sheet)).toBeNull();
    expect(sinceSeen({ xp: 6400, level: 11, owned: ["cape"] }, sheet)).toBe("+500 XP, now level 12, found Sweatband");
  });
  it("says how a fight stands", () => {
    expect(fightWords({ ...boss, status: "lost", hp: 0 })).toBe("The boss fell, but the budget fell first.");
    expect(fightWords({ ...boss, status: "lost" })).toBe("Got away with 120 health left.");
    expect(fightWords({ ...boss, status: "boss_down", days_left: 1 })).toBe("Boss down. Keep the budget standing for 1 day more.");
    expect(fightWords({ ...boss, status: "boss_down", shield: null })).toContain("when the month ends");
  });
});

describe("the Sunday reset", () => {
  it("shows a choice at once and sends it", async () => {
    openWeek();
    expect(screen.getByText("$412").className).toContain("privacy-blur");
    fireEvent.click(screen.getByRole("button", { name: /Sleep 7 hours on 5 nights/ }));
    expect(await screen.findByRole("button", { name: "Change" })).toBeTruthy();
    await waitFor(() => expect(sent).toEqual([{ url: "/api/weekly/2027-02-15/decision", method: "PUT", body: { kind: "sleep", target: "5" } }]));
  });
  it("sends a decision in his own words", async () => {
    openWeek();
    fireEvent.change(screen.getByLabelText("Your own decision"), { target: { value: " Read a book " } });
    fireEvent.click(screen.getByRole("button", { name: "Decide" }));
    await waitFor(() => expect(sent[0]?.body).toEqual({ kind: "custom", target: null, text: "Read a book" }));
  });
  it("asks about last week's, and says when nothing was saved", async () => {
    fail = true;
    openWeek();
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Not saved: that week is over");
    expect(sent[0]).toEqual({ url: "/api/weekly/2027-02-08/answer", method: "POST", body: { kept: true } });
  });
  it("offers nothing to press on a kiosk", () => {
    openWeek(week, true);
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("leaves the dashboard once it is decided", () => {
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["weekly"], envelope("weekly", week));
    const { unmount } = renderWithProviders(<WeeklyWidget />, qc);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/week");
    unmount();
    qc.setQueryData(["weekly"], envelope("weekly", { ...week, due: false }));
    renderWithProviders(<WeeklyWidget />, qc);
    expect(screen.queryByRole("link")).toBeNull();
  });
});
