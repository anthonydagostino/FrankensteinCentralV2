import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { AttentionData, ContainersData, Envelope, FinanceSummary, PublicConfig, TripsData } from "../api/types";
import { Sidebar } from "../components/Sidebar";
import { footerText } from "../lib/freshness";
import { PrivacyProvider } from "../lib/privacy";
import { bodyReading, homeReading, lifeReading, moneyReading, todayReading } from "../lib/readings";
import { SECTIONS, activeSection } from "../lib/sections";

const NOW = "2026-10-20T12:00:00Z";
const env = <T,>(module: string, data: T): Envelope<T> => ({
  module,
  status: "ok",
  configured: true,
  fetched_at: NOW,
  stale: false,
  error: null,
  data,
  setup_hint: null,
});

describe("sections", () => {
  it("are five, fixed, and each has a shortcut key", () => {
    expect(SECTIONS.map((s) => s.label)).toEqual(["Today", "Money", "Body", "Life", "Home"]);
    expect(SECTIONS.map((s) => s.shortcut)).toEqual(["1", "2", "3", "4", "5"]);
  });
  it("picks the last section whose heading has passed the reading line", () => {
    const tops = [
      { key: "today" as const, top: -900 },
      { key: "money" as const, top: -100 },
      { key: "body" as const, top: 250 },
      { key: "life" as const, top: 900 },
    ];
    expect(activeSection(tops, 300)).toBe("body");
    expect(activeSection(tops, 200)).toBe("money");
    expect(activeSection([], 300)).toBe("today");
  });
});

describe("readings", () => {
  it("spend color only on trouble, and say what the number means", () => {
    const attention = { items: [{ severity: "warning" }, { severity: "critical" }] } as AttentionData;
    expect(todayReading(undefined, attention)).toMatchObject({ value: "1 alert", tone: "bad" });
    expect(todayReading(undefined, { items: [] })).toMatchObject({ value: null, tone: "none" });
    const finance = { left_to_spend: "566.00", bills: [{ paid: false, days: 3, amount: "10" }] } as unknown as FinanceSummary;
    expect(moneyReading(finance)).toMatchObject({ value: "$566", tone: "warn", money: true });
    expect(moneyReading({ ...finance, left_to_spend: "-20", bills: [] })).toMatchObject({ tone: "bad" });
    expect(moneyReading({ ...finance, left_to_spend: null })).toMatchObject({ value: null, detail: "No budget set" });
    expect(
      bodyReading({ readiness: { score: 81 } } as never, { sessions_this_week: 2, sessions_planned: 4, day_streak: { at_risk: true } } as never),
    ).toMatchObject({ value: "81", tone: "warn" });
    expect(bodyReading(undefined, { sessions_this_week: 2, sessions_planned: 4, day_streak: null } as never)).toMatchObject({ value: "2/4", tone: "none" });
    expect(lifeReading({ places: 4, countries: ["a", "b"], visits: [] } as TripsData)).toMatchObject({ value: "4", detail: "4 places in 2 countries" });
    const containers = { summary: { total: 12, running: 9, stopped: 2, unhealthy: 1, restarting: 0, paused: 0 } } as unknown as ContainersData;
    expect(homeReading(containers)).toMatchObject({ value: "3 down", tone: "bad" });
    expect(homeReading({ summary: { ...containers.summary, stopped: 0, unhealthy: 0 } } as ContainersData)).toMatchObject({ value: "9 up", tone: "none" });
  });
});

describe("card footer", () => {
  it("is silent for fresh data and speaks for stale, old or unconfigured data", () => {
    const now = new Date("2026-10-20T12:05:00Z");
    expect(footerText(env("x", 1), now)).toBeNull();
    expect(footerText({ ...env("x", 1), fetched_at: "2026-10-20T11:00:00Z" }, now)).toBe("Updated 1 h ago");
    expect(footerText({ ...env("x", 1), stale: true }, now)).toBe("Updated 5 min ago");
    expect(footerText({ ...env("x", null), status: "disabled" }, now)).toBe("Not configured");
    expect(footerText(undefined, now)).toBe("Waiting for first refresh");
  });
});

describe("Sidebar", () => {
  it("lists labeled sections with their readings and marks the current one", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
    qc.setQueryData(["trips"], env("trips", { places: 4, countries: ["Spain"], visits: [] }));
    qc.setQueryData(["containers"], env("containers", { summary: { total: 3, running: 3, stopped: 0, unhealthy: 0, restarting: 0, paused: 0 } }));
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <PrivacyProvider initial={false}>
            <Sidebar readOnly={false} />
          </PrivacyProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const nav = screen.getByRole("navigation", { name: "Sections" });
    const links = nav.querySelectorAll("a");
    expect([...links].map((a) => a.textContent)).toEqual(["Today–", "Money–", "Body–", "Life4", "Home3 up"]);
    expect(links[0].getAttribute("aria-current")).toBe("location");
    expect(screen.getByRole("navigation", { name: "Pages" }).textContent).toContain("Settings");
    fireEvent.click(links[3]); // no section elements in this test, so the jump is a no-op that must not throw
  });
  it("hides the full session pages from a read only session", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/benefits"]}>
          <PrivacyProvider initial={false}>
            <Sidebar readOnly />
          </PrivacyProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const pages = screen.getByRole("navigation", { name: "Pages" }).textContent ?? "";
    expect(pages).toContain("Benefits");
    expect(pages).toContain("Modes");
    expect(pages).not.toContain("Settings");
    expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
    expect(screen.getByText("Dashboard")).toBeTruthy();
  });
  it("shows the product version beside the brand when the config carries one", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
    const config = {
      version: "2.1.0",
      links: [],
      features: { finance_sync: false, docker_restart: false, writeback_tags: false, kiosk: false, mock_mode: true },
    } as unknown as PublicConfig;
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <PrivacyProvider initial={false}>
            <Sidebar readOnly={false} config={config} />
          </PrivacyProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByLabelText("Version 2.1.0").textContent).toBe("v2.1.0");
    expect(screen.getByText("Life dashboard, mock data")).toBeTruthy();
  });
});

describe("Sidebar under a life mode", () => {
  it("drops the sections the mode hides, so the rail matches the page", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
    const reactions = {
      mode: "SICK",
      tiles: ["attention", "brief", "calendar"],
      hidden: [
        "weather",
        "subway",
        "finance",
        "recurring",
        "cards",
        "benefits",
        "training",
        "fitness",
        "oura",
        "withings",
        "globe",
        "plex",
        "bucket",
        "containers",
        "vault",
        "health",
      ],
      missing: [],
      notification_level: "urgent",
      brief_first: [],
      brief_drop: [],
      workout_hint: "paused",
    };
    qc.setQueryData(["mode"], env("mode", { mode: "SICK", source: "manual", reactions }));
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <PrivacyProvider initial={false}>
            <Sidebar readOnly={false} />
          </PrivacyProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const nav = screen.getByRole("navigation", { name: "Sections" });
    expect([...nav.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["Today–"]);
  });
});
