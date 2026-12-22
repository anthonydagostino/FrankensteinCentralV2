import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Envelope, ModeData, ModeLocationStatus } from "../api/types";
import { LocationPanel } from "../components/LocationPanel";
import { lastEventText, locationUrl, shortcutSteps } from "../lib/location";

const base: ModeLocationStatus = { token_set: false, token_since: null, last_event: null, retention_days: 30, zones: ["home", "office", "union"] };

function env(location: ModeLocationStatus): Envelope<ModeData> {
  const data = {
    mode: "HOME",
    reason: "nothing says otherwise",
    source: "default",
    expires_at: null,
    next_change_at: null,
    details: {},
    since: null,
    evaluated_at: null,
    trigger: "startup",
    override: null,
    suggestions: [],
    location,
    modes: ["HOME"],
    manual_only: ["SICK"],
    settings: {},
  } as unknown as ModeData;
  return { module: "mode", status: "ok", configured: true, fetched_at: "2027-02-01T14:00:00Z", stale: false, error: null, data, setup_hint: null };
}

function mount(location: ModeLocationStatus) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(["mode"], env(location));
  render(
    <QueryClientProvider client={qc}>
      <LocationPanel origin="http://100.64.0.5:8088/" />
    </QueryClientProvider>,
  );
}

describe("location helpers", () => {
  it("builds the URL, the last event text and the shortcut steps", () => {
    expect(locationUrl("http://100.64.0.5:8088/")).toBe("http://100.64.0.5:8088/api/location");
    expect(lastEventText(base, () => "x")).toBe("No event from the phone yet.");
    expect(lastEventText({ ...base, last_event: { zone: "office", event: "arrive", at: "2027-02-01T13:52:00Z" } }, () => "8:52 AM")).toBe(
      "Arrived at office, 8:52 AM",
    );
    expect(lastEventText({ ...base, last_event: { zone: "home", event: "leave", at: "2027-02-01T13:52:00Z" } }, () => "8:52 AM")).toBe("Left home, 8:52 AM");
    const steps = shortcutSteps("http://x/api/location", ["home", "office", "union"]);
    expect(steps.length).toBe(5);
    expect(steps[1].detail).toContain("http://x/api/location");
    expect(steps[0].detail).toContain("arrive union");
    expect(steps[2].detail).toContain("refuses coordinates");
  });
});

describe("LocationPanel", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("makes a token, shows it once, then revokes it", async () => {
    const calls: { url: string; method?: string }[] = [];
    let status = base;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (!init?.method) return new Response(JSON.stringify(env(status)), { status: 200 });
        calls.push({ url, method: init.method });
        if (init.method === "POST") {
          status = { ...base, token_set: true, token_since: "2027-02-01T14:00:00Z" };
          return new Response(JSON.stringify({ token: "abc123secret", since: "2027-02-01T14:00:00Z", path: "/api/location" }), { status: 200 });
        }
        status = base;
        return new Response(JSON.stringify(env(status)), { status: 200 });
      }),
    );
    mount(base);
    expect(screen.getByText("no token")).toBeTruthy();
    expect(screen.getByText("No event from the phone yet.")).toBeTruthy();
    expect(screen.queryByText("Revoke")).toBeNull();
    fireEvent.click(screen.getByText("Create token"));
    await waitFor(() => expect(screen.getByLabelText("Location token").textContent).toBe("abc123secret"));
    expect(calls[0]).toEqual({ url: "/api/mode/location-token", method: "POST" });
    await waitFor(() => expect(screen.getByText("token set")).toBeTruthy());
    expect(screen.getByText("Rotate token")).toBeTruthy();
    expect(screen.getByText("http://100.64.0.5:8088/api/location")).toBeTruthy();
    fireEvent.click(screen.getByText("Revoke"));
    await waitFor(() => expect(calls[1]).toEqual({ url: "/api/mode/location-token", method: "DELETE" }));
    await waitFor(() => expect(screen.getByText("no token")).toBeTruthy());
    expect(screen.queryByLabelText("Location token")).toBeNull();
  });

  it("shows the last event the phone sent", () => {
    mount({ ...base, token_set: true, token_since: "2027-02-01T14:00:00Z", last_event: { zone: "office", event: "arrive", at: "2027-02-01T13:52:00Z" } });
    expect(screen.getByText(/^Arrived at office, /).textContent).toContain("8:52 AM");
  });
});
