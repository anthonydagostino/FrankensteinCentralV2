import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Envelope, ModeData, ModeSettings } from "../api/types";
import { ModeBadge } from "../components/ModeBadge";
import { EXPIRY_OPTIONS, MODE_LABEL, badgeText, defaultExpiry, modeTone, suggestionText } from "../lib/modes";

const settings: ModeSettings = {
  timezone: "America/New_York",
  travel_timezone: null,
  work_start_date: "2027-01-26",
  holidays: [],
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

function mode(extra: Partial<ModeData> = {}): Envelope<ModeData> {
  const data: ModeData = {
    mode: "OFFICE",
    reason: "arrived at 8:52 AM",
    source: "location",
    expires_at: "2027-02-02T02:52:00Z",
    next_change_at: "2027-02-01T23:00:00Z",
    details: {},
    since: "2027-02-01T13:52:00Z",
    evaluated_at: "2027-02-01T14:00:00Z",
    trigger: "location",
    override: null,
    suggestions: [],
    location: { token_set: false, token_since: null, last_event: null, retention_days: 30, zones: ["home", "office", "union"] },
    reactions: {
      mode: "OFFICE",
      tiles: ["subway", "calendar", "training"],
      hidden: [],
      missing: [],
      notification_level: "all",
      brief_first: [],
      brief_drop: [],
      workout_hint: "evening",
    },
    modes: ["HOME", "OFFICE", "WFH", "WORK_TRAVEL", "WEEKEND_AWAY", "VACATION", "SICK"],
    manual_only: ["SICK"],
    settings,
    ...extra,
  };
  return { module: "mode", status: "ok", configured: true, fetched_at: "2027-02-01T14:00:00Z", stale: false, error: null, data, setup_hint: null };
}

function mount(env: Envelope<ModeData>, readOnly = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(["mode"], env);
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ModeBadge readOnly={readOnly} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return qc;
}

describe("mode helpers", () => {
  it("labels, tones and default expiries", () => {
    expect(badgeText({ mode: "OFFICE", reason: "arrived at 8:52 AM" })).toBe("Office: arrived at 8:52 AM");
    expect(MODE_LABEL.WFH).toBe("Working from home");
    expect(modeTone({ mode: "SICK", source: "manual" })).toBe("warn");
    expect(modeTone({ mode: "VACATION", source: "manual" })).toBe("good");
    expect(modeTone({ mode: "OFFICE", source: "location" })).toBe("info");
    expect(modeTone({ mode: "HOME", source: "default" })).toBe("neutral");
    expect(defaultExpiry("SICK")).toBe("end_of_day");
    expect(defaultExpiry("WFH")).toBe("4h");
    expect(EXPIRY_OPTIONS.map((o) => o.key)).toEqual(["4h", "end_of_day", "date", "until_cleared"]);
  });
});

describe("mode times", () => {
  it("are in New York time whatever the browser's zone is", () => {
    // 9 PM in New York is already the next day in UTC, the zone CI runs in
    const trip = { id: "t", title: "Train to Boston", start: "2027-01-15T21:00:00-05:00", end: "2027-01-15T22:00:00-05:00", all_day: false };
    expect(suggestionText({ ...trip, mode: "WORK_TRAVEL", through: "2027-01-15" })).toBe("Train to Boston, Jan 15");
    mount(mode({ source: "schedule", next_change_at: "2027-02-01T22:00:00Z" }));
    fireEvent.click(screen.getByLabelText(/Life mode/));
    expect(screen.getByText(/Next check: Mon 5:00 PM/)).toBeTruthy();
  });
});

describe("ModeBadge", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows the mode with its plain reason", () => {
    mount(mode());
    const badge = screen.getByLabelText("Life mode: Office: arrived at 8:52 AM");
    expect(badge.tagName).toBe("BUTTON");
    expect(screen.getByText("Office")).toBeTruthy();
    expect(screen.getByText("arrived at 8:52 AM")).toBeTruthy();
  });

  it("is not a button for a read-only session", () => {
    mount(mode(), true);
    expect(screen.getByLabelText("Life mode: Office: arrived at 8:52 AM").tagName).toBe("SPAN");
  });

  it("one tap sets a mode with the chosen expiry, sick defaulting to the end of the day", async () => {
    const calls: { url: string; method?: string; body?: string }[] = [];
    let current = mode();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (!init?.method) return new Response(JSON.stringify(current), { status: 200 });
        calls.push({ url, method: init.method, body: init.body as string | undefined });
        current = mode({ mode: "SICK", reason: "set by hand at 9:00 AM, until 12:00 AM", source: "manual" });
        return new Response(JSON.stringify(current), { status: 200 });
      }),
    );
    mount(mode());
    fireEvent.click(screen.getByLabelText("Life mode: Office: arrived at 8:52 AM"));
    expect(screen.getByRole("dialog", { name: "Life mode" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "4 hours" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Sick" }));
    await waitFor(() => expect(calls.length).toBe(1));
    expect(calls[0].url).toBe("/api/mode/override");
    expect(calls[0].method).toBe("POST");
    expect(JSON.parse(calls[0].body!)).toEqual({ mode: "SICK", until: "end_of_day" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.getByText("Sick")).toBeTruthy());
  });

  it("an explicit expiry wins, and a date is required before Until a date applies", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (!init?.method) return new Response(JSON.stringify(mode()), { status: 200 });
        calls.push(init.body as string);
        return new Response(JSON.stringify(mode({ mode: "VACATION", source: "manual" })), { status: 200 });
      }),
    );
    mount(mode());
    fireEvent.click(screen.getByLabelText(/Life mode/));
    fireEvent.click(screen.getByRole("radio", { name: "Until a date" }));
    const vacation = screen.getByRole("button", { name: "Vacation" }) as HTMLButtonElement;
    expect(vacation.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Override end date"), { target: { value: "2027-02-05" } });
    expect(vacation.disabled).toBe(false);
    fireEvent.click(vacation);
    await waitFor(() => expect(calls.length).toBe(1));
    expect(JSON.parse(calls[0])).toEqual({ mode: "VACATION", until: "date", date: "2027-02-05" });
  });

  it("offers Back to automatic only while an override is active, and it deletes the override", async () => {
    const calls: { url: string; method?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method) calls.push({ url, method: init.method });
        return new Response(JSON.stringify(mode()), { status: 200 });
      }),
    );
    mount(mode());
    fireEvent.click(screen.getByLabelText(/Life mode/));
    expect(screen.queryByText("Back to automatic")).toBeNull();
    fireEvent.click(screen.getByLabelText("Close"));
    mount(
      mode({
        mode: "SICK",
        reason: "set by hand at 9:00 AM, until 12:00 AM",
        source: "manual",
        override: { mode: "SICK", set_at: "2027-02-01T14:00:00Z", expires_at: "2027-02-02T05:00:00Z", until: "end_of_day" },
      }),
    );
    fireEvent.click(screen.getByLabelText("Life mode: Sick: set by hand at 9:00 AM, until 12:00 AM"));
    fireEvent.click(screen.getByText("Back to automatic"));
    await waitFor(() => expect(calls.length).toBe(1));
    expect(calls[0]).toEqual({ url: "/api/mode/override", method: "DELETE" });
  });

  it("a trip the calendar hints at is offered, and one tap sets the mode through its last day", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (!init?.method) return new Response(JSON.stringify(mode()), { status: 200 });
        calls.push(init.body as string);
        return new Response(JSON.stringify(mode({ mode: "VACATION", source: "manual" })), { status: 200 });
      }),
    );
    const lisbon = {
      id: "lisbon",
      title: "Flight to Lisbon",
      start: "2027-01-15T00:00:00-05:00",
      end: "2027-01-19T00:00:00-05:00",
      all_day: true,
      mode: "VACATION" as const,
      through: "2027-01-18",
    };
    expect(suggestionText(lisbon)).toBe("Flight to Lisbon, Jan 15 to Jan 18");
    mount(mode({ suggestions: [lisbon] }));
    fireEvent.click(screen.getByLabelText(/Life mode/));
    expect(screen.getByText("Looks like a trip")).toBeTruthy();
    expect(screen.getByText("Flight to Lisbon, Jan 15 to Jan 18")).toBeTruthy();
    const buttons = screen.getAllByRole("button", { name: "Vacation" });
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(calls.length).toBe(1));
    expect(JSON.parse(calls[0])).toEqual({ mode: "VACATION", until: "date", date: "2027-01-18" });
  });
});
