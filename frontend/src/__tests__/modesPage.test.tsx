import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Envelope, ModeData, ModeHistory, ModeSettings, SimulateResult } from "../api/types";
import { ModesPage } from "../pages/Modes";
import { durations, localToIso, minutesText, nyOffset, triggerText } from "../lib/modeHistory";
import { renderWithProviders, testClient } from "./helpers";

const settings: ModeSettings = {
  timezone: "America/New_York",
  travel_timezone: null,
  work_start_date: "2027-01-26",
  holidays: ["2027-07-05"],
  workdays: [0, 1, 2, 3, 4],
  office_start: "07:00",
  office_end: "18:00",
  wfh_check: "10:30",
  leave_office_until: "20:00",
  weekend_from_weekday: 4,
  weekend_from: "15:00",
  weekend_until_weekday: 0,
  weekend_until: "06:00",
  location_expiry_hours: 18,
  location_min_gap_minutes: 5,
  override_hours: 4,
  location_retention_days: 30,
  zones: { home: "home", office: "office", weekend: "union" },
  tags: { worktrip: "#worktrip", vacation: "#vacation", away: "#away", office: "#office", wfh: "#wfh" },
};

const history: ModeHistory = {
  days: 30,
  items: [
    {
      id: 3,
      mode: "OFFICE",
      reason: "workday, 7 AM to 6 PM",
      source: "schedule",
      started_at: "2027-02-03T12:00:00+00:00",
      expires_at: null,
      trigger: "override",
      details: {},
    },
    {
      id: 2,
      mode: "SICK",
      reason: "set by hand at 9:00 AM, until midnight",
      source: "manual",
      started_at: "2027-02-02T14:00:00+00:00",
      expires_at: null,
      trigger: "override",
      details: {},
    },
    {
      id: 1,
      mode: "HOME",
      reason: "nothing says otherwise",
      source: "default",
      started_at: "2027-02-01T14:00:00+00:00",
      expires_at: null,
      trigger: "startup",
      details: {},
    },
  ],
};

const sim: SimulateResult = {
  at: "2027-02-03T14:00:00+00:00",
  inputs: { override: null, calendar: [], calendar_stale: false, locations: [] },
  mode: "WFH",
  reason: "still home at 10:30 AM",
  source: "location",
  expires_at: null,
  next_change_at: "2027-02-03T23:00:00+00:00",
  details: {},
  trace: [
    { step: "override", mode: null, reason: null, won: false },
    { step: "calendar", mode: null, reason: null, won: false },
    { step: "location", mode: "WFH", reason: "still home at 10:30 AM", won: true },
    { step: "schedule", mode: "OFFICE", reason: "workday, 7 AM to 6 PM", won: false },
    { step: "default", mode: "HOME", reason: "nothing says otherwise", won: false },
  ],
};

function modeEnv(): Envelope<ModeData> {
  const data = {
    mode: "OFFICE",
    reason: "workday, 7 AM to 6 PM",
    source: "schedule",
    expires_at: null,
    next_change_at: "2027-02-03T23:00:00Z",
    details: {},
    since: "2027-02-03T12:00:00Z",
    evaluated_at: null,
    trigger: "override",
    override: null,
    suggestions: [],
    location: { token_set: false, token_since: null, last_event: null, retention_days: 30, zones: ["home", "office", "union"] },
    reactions: { mode: "OFFICE", tiles: [], hidden: [], missing: [], notification_level: "all", brief_first: [], brief_drop: [], workout_hint: "evening" },
    modes: [],
    manual_only: ["SICK"],
    settings,
  } as unknown as ModeData;
  return { module: "mode", status: "ok", configured: true, fetched_at: "2027-02-03T14:00:00Z", stale: false, error: null, data, setup_hint: null };
}

describe("history helpers", () => {
  it("measure each row to the next newer one and the newest to now", () => {
    const d = durations(history.items, new Date("2027-02-03T13:30:00Z"));
    expect(d.get(3)).toBe(90);
    expect(d.get(2)).toBe(22 * 60);
    expect(d.get(1)).toBe(24 * 60);
    expect(minutesText(12)).toBe("12 min");
    expect(minutesText(200)).toBe("3 h 20 min");
    expect(minutesText(52 * 60)).toBe("2 d 4 h");
    expect(triggerText("override")).toBe("by hand");
    expect(triggerText("whatever")).toBe("whatever");
  });
  it("turn a New York wall clock into an instant across the DST change", () => {
    expect(nyOffset("2027-02-03T09:00")).toBe("-05:00");
    expect(nyOffset("2027-07-03T09:00")).toBe("-04:00");
    expect(nyOffset("2027-03-14T01:00")).toBe("-05:00");
    expect(nyOffset("2027-03-14T03:00")).toBe("-04:00");
    expect(localToIso("2027-02-03T09:00")).toBe("2027-02-03T09:00:00-05:00");
    expect(localToIso("garbage")).toBeNull();
  });
});

describe("ModesPage", () => {
  afterEach(() => vi.unstubAllGlobals());
  function mount(readOnly = false) {
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          calls.push({ url, body: JSON.parse(String(init.body)) });
          return new Response(JSON.stringify(sim), { status: 200 });
        }
        if (init?.method === "PUT") {
          calls.push({ url, body: JSON.parse(String(init.body)) });
          return new Response(JSON.stringify({ ...settings, ...(JSON.parse(String(init.body)) as object) }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["mode"], modeEnv());
    qc.setQueryData(["mode-history", 30], history);
    qc.setQueryData(["mode-settings"], settings);
    renderWithProviders(<ModesPage readOnly={readOnly} />, qc);
    return calls;
  }
  it("lists the history newest first with how long each mode lasted and why it changed", () => {
    mount();
    const rows = screen.getAllByRole("listitem").filter((li) => li.closest('[aria-label="Mode history"]'));
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain("Office");
    expect(rows[1].textContent).toContain("Sick");
    expect(rows[1].textContent).toContain("set by hand at 9:00 AM, until midnight, by hand");
    expect(rows[1].textContent).toContain("22 h");
    expect(rows[2].textContent).toContain("at startup");
  });
  it("runs the simulator without an override and shows every step with the winner", async () => {
    const calls = mount();
    fireEvent.change(screen.getByLabelText("Simulated override"), { target: { value: "none" } });
    fireEvent.change(screen.getByLabelText("Simulate at"), { target: { value: "2027-02-03T09:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() => expect(screen.getByLabelText("Simulation result")).toBeTruthy());
    expect(calls[0].url).toBe("/api/mode/simulate");
    expect(calls[0].body).toEqual({ at: "2027-02-03T09:00:00-05:00", no_override: true });
    const steps = screen.getByLabelText("Decision steps").textContent ?? "";
    expect(steps).toContain("3. Phone locationWorking from homestill home at 10:30 AM(wins)");
    expect(steps).toContain("1. Manual overrideno opinion");
    expect(screen.getByLabelText("Simulation result").textContent).toContain("still home at 10:30 AM");
  });
  it("sends custom location events and saves edited rules, and hides the rules from a read only session", async () => {
    const calls = mount();
    fireEvent.click(screen.getByLabelText("Use the live events"));
    fireEvent.click(screen.getByRole("button", { name: "Add location event" }));
    fireEvent.change(screen.getByLabelText("Zone"), { target: { value: "office" } });
    fireEvent.change(screen.getByLabelText("Event time"), { target: { value: "2027-02-03T08:52" } });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() => expect(calls.length).toBe(1));
    expect((calls[0].body as { locations: unknown[] }).locations).toEqual([{ zone: "office", event: "arrive", at: "2027-02-03T08:52:00-05:00" }]);
    expect(screen.getByRole("button", { name: "Save rules" }).hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("Office from"), { target: { value: "08:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Fri" }));
    fireEvent.click(screen.getByRole("button", { name: "Save rules" }));
    await waitFor(() => expect(calls.length).toBe(2));
    expect(calls[1].url).toBe("/api/mode/settings");
    expect(calls[1].body).toMatchObject({ office_start: "08:00", workdays: [0, 1, 2, 3] });
    await waitFor(() => expect(screen.getByText("Saved. The mode was re-evaluated.")).toBeTruthy());
    document.body.innerHTML = "";
    mount(true);
    expect(screen.queryByText("Rules")).toBeNull();
    expect(screen.getByText("Simulator")).toBeTruthy();
  });
});

describe("typing in the rules", () => {
  it("takes several holidays, one per line, and does not read an empty number as zero", async () => {
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["mode-settings"], settings);
    qc.setQueryData(["mode-history", 30], history);
    renderWithProviders(<ModesPage readOnly={false} />, qc);
    const holidays = screen.getByLabelText<HTMLTextAreaElement>(/Holidays/);
    fireEvent.change(holidays, { target: { value: "2027-07-05\n" } });
    expect(holidays.value).toBe("2027-07-05\n");
    fireEvent.change(holidays, { target: { value: "2027-07-05\n2027-12-24" } });
    const hours = screen.getByLabelText<HTMLInputElement>(/Short override/);
    fireEvent.change(hours, { target: { value: "" } });
    expect(hours.value).toBe("");
    const save = screen.getByRole<HTMLButtonElement>("button", { name: /Save rules/ });
    expect(save.disabled).toBe(true);
    fireEvent.change(hours, { target: { value: "6" } });
    const put = vi.fn(async (_url: string, init?: RequestInit) => new Response(String(init?.body)));
    vi.stubGlobal("fetch", put);
    fireEvent.click(save);
    await waitFor(() => expect(put.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true));
    const body = JSON.parse(String(put.mock.calls.find(([, init]) => init?.method === "PUT")![1]!.body));
    expect(body).toMatchObject({ holidays: ["2027-07-05", "2027-12-24"], override_hours: 6 });
  });
  it("says when the history could not be read", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
    renderWithProviders(<ModesPage readOnly />, testClient());
    await waitFor(() => expect(screen.queryByText(/No mode changes yet/)).toBeNull());
    expect((await screen.findAllByRole("button", { name: /Retry/ })).length).toBeGreaterThan(0);
  });
});
