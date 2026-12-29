import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Envelope, ModeData, ModeReaction } from "../api/types";
import { Dashboard } from "../pages/Dashboard";
import { arrange, missingText, sectionVisible } from "../lib/reactions";
import { renderWithProviders, testClient } from "./helpers";

const reaction = (extra: Partial<ModeReaction>): ModeReaction => ({
  mode: "HOME",
  tiles: [],
  hidden: [],
  missing: [],
  notification_level: "all",
  brief_first: [],
  brief_drop: [],
  workout_hint: "normal",
  ...extra,
});

describe("arrange", () => {
  const col = ["brief", "calendar", "weather", "subway"].map((key) => ({ key, node: key }));
  it("hides, promotes and otherwise keeps the order", () => {
    expect(arrange(col, undefined).map((t) => t.key)).toEqual(["brief", "calendar", "weather", "subway"]);
    expect(arrange(col, reaction({ hidden: ["subway"] })).map((t) => t.key)).toEqual(["brief", "calendar", "weather"]);
    expect(arrange(col, reaction({ tiles: ["subway", "calendar"] })).map((t) => t.key)).toEqual(["subway", "calendar", "brief", "weather"]);
    expect(arrange(col, reaction({ tiles: ["subway"], hidden: ["subway", "brief"] })).map((t) => t.key)).toEqual(["calendar", "weather"]);
  });
  it("says which tiles are not built yet", () => {
    expect(missingText(reaction({}))).toBeNull();
    expect(missingText(reaction({ missing: ["trip", "packing"] }))).toBe("Not built yet for this mode: trip, packing.");
  });
});

function modeEnv(r: ModeReaction): Envelope<ModeData> {
  const data = {
    mode: r.mode,
    reason: "x",
    source: "manual",
    expires_at: null,
    next_change_at: null,
    details: {},
    since: null,
    evaluated_at: null,
    trigger: "t",
    override: null,
    suggestions: [],
    location: { token_set: false, token_since: null, last_event: null, retention_days: 30, zones: [] },
    reactions: r,
    modes: [],
    manual_only: ["SICK"],
    settings: {},
  } as unknown as ModeData;
  return { module: "mode", status: "ok", configured: true, fetched_at: "2027-02-01T14:00:00Z", stale: false, error: null, data, setup_hint: null };
}

describe("Dashboard follows the mode's row", () => {
  afterEach(() => vi.unstubAllGlobals());
  function mount(r: ModeReaction) {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ module: "x", status: "error", configured: true, fetched_at: null, stale: false, error: "off", data: null }), {
            status: 200,
          }),
      ),
    );
    const qc = testClient();
    qc.setQueryData(["mode"], modeEnv(r));
    renderWithProviders(<Dashboard readOnly={false} />, qc);
  }
  const tiles = () => [...document.querySelectorAll("[data-tile]")].map((e) => e.getAttribute("data-tile"));
  it("SICK keeps only the attention strip, the brief and the calendar", () => {
    mount(
      reaction({
        mode: "SICK",
        tiles: ["attention", "brief", "calendar"],
        hidden: [
          "trip",
          "weather",
          "subway",
          "finance",
          "recurring",
          "restock",
          "subscriptions",
          "cards",
          "benefits",
          "salary",
          "training",
          "fitness",
          "oura",
          "withings",
          "globe",
          "plex",
          "bucket",
          "renewals",
          "character",
          "weekly",
          "tasks",
          "containers",
          "vault",
          "health",
          "homelab",
          "smarthome",
          "energy",
          "milestones",
        ],
      }),
    );
    expect(tiles()).toEqual(["brief", "calendar"]);
    expect(screen.queryByRole("heading", { name: "Money" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Today" })).toBeTruthy();
  });
  it("WFH drops the subway and OFFICE puts it first", () => {
    mount(reaction({ mode: "WFH", hidden: ["subway"] }));
    expect(tiles().slice(0, 4)).toEqual(["brief", "tasks", "calendar", "weather"]);
    document.body.innerHTML = "";
    mount(reaction({ mode: "OFFICE", tiles: ["subway", "calendar"] }));
    expect(tiles().slice(0, 5)).toEqual(["calendar", "brief", "tasks", "subway", "weather"]);
  });
});

describe("sectionVisible", () => {
  it("keeps a section while any of its tiles is left and shows everything before the mode loads", () => {
    expect(sectionVisible("money", undefined)).toBe(true);
    expect(sectionVisible("money", reaction({ hidden: ["finance", "recurring", "cards"] }))).toBe(true);
    expect(sectionVisible("money", reaction({ hidden: ["finance", "recurring", "restock", "subscriptions", "cards", "benefits", "salary"] }))).toBe(false);
    expect(sectionVisible("today", reaction({ hidden: ["brief", "calendar", "weather", "subway"] }))).toBe(true); // the strip remains
  });
});
