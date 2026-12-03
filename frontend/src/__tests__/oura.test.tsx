import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, describe, expect, it } from "vitest";
import type { Envelope, OuraData } from "../api/types";
import { PrivacyProvider } from "../lib/privacy";
import { hoursMinutes, ouraGlance, scoreLabel, scoreTone, stageShares, tempDelta, weekAverage } from "../lib/oura";
import { OuraWidget } from "../widgets/Oura";

const NOW = "2026-11-30T12:00:00Z";

const data: OuraData = {
  today: "2026-11-30",
  latest_day: "2026-11-30",
  synced_today: true,
  nights_in_window: 14,
  has_data: true,
  verdict: {
    verdict: "go",
    title: "Lift today: Legs A",
    reason: "Recovered. readiness 88, slept 7h 12m.",
    factors: ["readiness 88", "slept 7h 12m"],
    session: "Legs A",
    trained_today: false,
  },
  health: { status: "clear", signals: [], advice: null },
  sleep: {
    score: 82,
    contributors: { deep_sleep: 80 },
    night: {
      day: "2026-11-30",
      type: "long_sleep",
      bedtime_start: "2026-11-29T23:20:00-05:00",
      bedtime_end: "2026-11-30T07:05:00-05:00",
      total_sleep_min: 432,
      time_in_bed_min: 465,
      deep_min: 80,
      rem_min: 95,
      light_min: 257,
      awake_min: 33,
      latency_min: 12,
      efficiency: 91,
      average_hrv: 48,
      average_heart_rate: 56.2,
      lowest_heart_rate: 51,
      average_breath: 14.2,
      restless_periods: 31,
    },
  },
  readiness: { score: 88, contributors: { hrv_balance: 90 }, temperature_deviation: -0.2, temperature_trend_deviation: 0.1 },
  activity: {
    day: "2026-11-30",
    score: 71,
    steps: 8421,
    active_calories: 480,
    total_calories: 2580,
    target_calories: 500,
    walking_km: 6.6,
    high_min: 10,
    medium_min: 40,
    low_min: 180,
    sedentary_min: 500,
    inactivity_alerts: 1,
    contributors: {},
  },
  stress: { day_summary: "restored", stress_min: 45, recovery_min: 120 },
  spo2: { average: 97.4, breathing_disturbance_index: 3 },
  resilience: { level: "solid", contributors: { sleep_recovery: 80, daytime_recovery: 70, stress: 75 } },
  vo2_max: { value: 44, day: "2026-11-27" },
  cardio_age: { vascular_age: 23, day: "2026-11-29" },
  battery: { level: 18, charging: false, at: "2026-11-30T07:40:00Z" },
  workouts: [
    {
      activity: "weightlifting",
      label: "Legs A",
      day: "2026-11-30",
      start: "2026-11-30T18:30:00-05:00",
      end: "2026-11-30T19:30:00-05:00",
      calories: 410,
      distance_m: null,
      intensity: "hard",
      source: "manual",
    },
  ],
  series: Array.from({ length: 14 }, (_, i) => ({
    day: `2026-11-${String(17 + i).padStart(2, "0")}`,
    sleep_score: 70 + i,
    readiness_score: 75 + (i % 5),
    activity_score: 65,
    steps: 8000,
    total_sleep_min: 400 + i,
    average_hrv: 40 + i,
    lowest_heart_rate: 50,
    temperature_deviation: 0,
  })),
  generated_at: NOW,
};

describe("oura helpers", () => {
  it("uses Oura's score bands", () => {
    expect([scoreTone(90), scoreTone(72), scoreTone(60), scoreTone(null)]).toEqual(["good", "ok", "warn", null]);
    expect([scoreLabel(90), scoreLabel(72), scoreLabel(60), scoreLabel(undefined)]).toEqual(["Optimal", "Good", "Pay attention", "--"]);
  });
  it("formats durations and temperature", () => {
    expect(hoursMinutes(432)).toBe("7h 12m");
    expect(hoursMinutes(45)).toBe("45m");
    expect(hoursMinutes(null)).toBe("--");
    expect([tempDelta(-0.2), tempDelta(0.35), tempDelta(null)]).toEqual(["-0.2°", "+0.3°", "--"]);
  });
  it("splits the night into stage shares that add up to the night", () => {
    const shares = stageShares(data.sleep!.night);
    expect(shares.map((s) => s.key)).toEqual(["deep", "rem", "light", "awake"]);
    expect(shares.reduce((s, p) => s + p.pct, 0)).toBeGreaterThanOrEqual(98);
    expect(stageShares(null)).toEqual([]);
  });
  it("picks the four glance numbers and the week averages", () => {
    expect(ouraGlance(data)).toEqual({ readiness: 88, sleep: 82, hrv: 48, rhr: 51, slept: "7h 12m", synced: true });
    expect(ouraGlance(undefined)).toBeNull();
    expect(weekAverage(data, "average_hrv")).toBe(50); // last seven of 40..53 = 47..53
    expect(weekAverage({ ...data, series: data.series.slice(0, 2) }, "average_hrv")).toBeNull();
  });
});

// jsdom has no ResizeObserver; Recharts ResponsiveContainer needs one to mount
beforeAll(() => {
  if (!("ResizeObserver" in globalThis)) {
    class ResizeObserverStub {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    Object.assign(globalThis, { ResizeObserver: ResizeObserverStub });
  }
});

describe("OuraWidget", () => {
  it("shows the scores, the night, the vitals, the flags and the battery warning", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const env: Envelope<OuraData> = { module: "oura", status: "ok", configured: true, fetched_at: NOW, stale: false, error: null, data, setup_hint: null };
    qc.setQueryData(["oura"], env);
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <PrivacyProvider initial={false}>
            <OuraWidget />
          </PrivacyProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByText("88")).toBeTruthy();
    expect(screen.getByText("82")).toBeTruthy();
    expect(screen.getByText("71")).toBeTruthy();
    expect(screen.getByText("7h 12m asleep")).toBeTruthy();
    expect(screen.getByLabelText("Sleep stages")).toBeTruthy();
    expect(screen.getByText("48 ms")).toBeTruthy();
    expect(screen.getByText("51 bpm")).toBeTruthy();
    expect(screen.getByText("-0.2°")).toBeTruthy();
    expect(screen.getByText("97.4%")).toBeTruthy();
    expect(screen.getByText(/Stress: restored/)).toBeTruthy();
    expect(screen.getByText(/Resilience: solid/)).toBeTruthy();
    expect(screen.getByText(/Ring 18%/)).toBeTruthy();
    expect(screen.getAllByText(/Legs A/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Last synced night/)).toBeNull();
    expect(screen.getByText("Lift today: Legs A")).toBeTruthy();
    expect(screen.getByText("All clear")).toBeTruthy();
  });
  it("says so when Oura has no nights yet instead of showing dashes", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const empty: OuraData = { ...data, has_data: false, nights_in_window: 0, sleep: null, readiness: null, activity: null, series: [], workouts: [] };
    qc.setQueryData(["oura"], { module: "oura", status: "ok", configured: true, fetched_at: NOW, stale: false, error: null, data: empty, setup_hint: null });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <PrivacyProvider initial={false}>
            <OuraWidget />
          </PrivacyProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByText(/has no nights for the last two weeks/)).toBeTruthy();
    expect(screen.queryByText("--")).toBeNull();
  });
});
