import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, describe, expect, it } from "vitest";
import type { Envelope, WithingsData, WithingsPoint } from "../api/types";
import { PrivacyProvider } from "../lib/privacy";
import { compositionStats, weighInLabel, weighInTone, weeklyChangeLabel, weightChart } from "../lib/withings";
import { WithingsWidget } from "../widgets/Withings";

const NOW = "2026-11-30T12:00:00Z";

function point(date: string, weight: number, extra: Partial<WithingsPoint> = {}): WithingsPoint {
  return {
    date,
    at: `${date}T07:05:00-05:00`,
    device: "Body Comp",
    weight_lb: weight,
    weight_kg: Math.round((weight / 2.2046226218) * 100) / 100,
    trend_lb: weight,
    fat_pct: null,
    fat_mass_lb: null,
    lean_mass_lb: null,
    muscle_mass_lb: null,
    water_mass_lb: null,
    water_pct: null,
    bone_mass_lb: null,
    heart_rate: null,
    visceral_fat: null,
    pulse_wave_velocity: null,
    vascular_age: null,
    basal_metabolic_rate: null,
    ...extra,
  };
}

const latest = point("2026-11-30", 177.0, {
  trend_lb: 178.1,
  fat_pct: 18.3,
  fat_mass_lb: 32.4,
  lean_mass_lb: 144.7,
  muscle_mass_lb: 132.1,
  water_mass_lb: 100.1,
  water_pct: 56.5,
  bone_mass_lb: 6.9,
  heart_rate: 61,
  visceral_fat: 7.7,
  pulse_wave_velocity: 6.5,
  vascular_age: 30,
  basal_metabolic_rate: 1813,
});

const data: WithingsData = {
  today: "2026-11-30",
  has_data: true,
  latest,
  latest_day: "2026-11-30",
  weighed_today: true,
  days_since_weigh_in: 0,
  weigh_ins: 3,
  avg7_lb: 177.5,
  avg7_prev_lb: 178.1,
  weekly_change_lb: -0.6,
  fat_avg7_pct: 18.4,
  fat_weekly_change_pct: -0.2,
  change_30d_lb: -1.9,
  change_90d_lb: -4.2,
  series: [point("2026-11-28", 178.2), point("2026-11-29", 177.6), latest],
  series_days: 90,
};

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

describe("withings helpers", () => {
  it("labels the weigh-in gap and colors it", () => {
    expect(weighInLabel(data)).toBe("Weighed today");
    expect(weighInTone(0)).toBe("good");
    expect(weighInLabel({ ...data, days_since_weigh_in: 1 })).toBe("Last weigh-in yesterday");
    expect(weighInTone(1)).toBe("neutral");
    expect(weighInLabel({ ...data, days_since_weigh_in: 5 })).toBe("Last weigh-in 5 days ago");
    expect(weighInTone(5)).toBe("warn");
    expect(weighInLabel({ ...data, latest: null, days_since_weigh_in: null })).toBe("No weigh-ins yet");
    expect(weighInTone(null)).toBe("neutral");
  });
  it("summarizes the week", () => {
    expect(weeklyChangeLabel(data)).toBe("-0.6 lb vs last week");
    expect(weeklyChangeLabel({ ...data, weekly_change_lb: null })).toBeNull();
  });
  it("lists only the measures the scale reported, in order", () => {
    const stats = compositionStats(latest, data);
    expect(stats.map((s) => s.key)).toEqual(["fat", "muscle", "water", "bone", "hr", "visceral", "vascular", "bmr"]);
    expect(stats[0].value).toBe("18.3%");
    expect(stats[0].sub).toBe("-0.2 pts vs last week");
    expect(stats[5].sub).toBe("normal range");
    expect(stats[7].value).toBe("1,813 kcal");
    const bare = compositionStats(point("2026-11-30", 180, { lean_mass_lb: 150 }), data);
    expect(bare.map((s) => s.key)).toEqual(["lean"]);
  });
  it("pads the chart domain around the data", () => {
    const chart = weightChart(data.series);
    expect(chart.rows.length).toBe(3);
    expect(chart.min).toBe(176);
    expect(chart.max).toBe(180);
    expect(weightChart([])).toEqual({ rows: [], min: 0, max: 1 });
  });
});

function renderWidget(payload: WithingsData) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const env: Envelope<WithingsData> = {
    module: "withings",
    status: "ok",
    configured: true,
    fetched_at: NOW,
    stale: false,
    error: null,
    data: payload,
    setup_hint: null,
  };
  qc.setQueryData(["withings"], env);
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <PrivacyProvider initial={false}>
          <WithingsWidget />
        </PrivacyProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("WithingsWidget", () => {
  it("shows the weight, the changes, the chart and the composition", () => {
    renderWidget(data);
    expect(screen.getByText("177.0")).toBeTruthy();
    expect(screen.getByText("trend 178.1")).toBeTruthy();
    expect(screen.getByText("Weighed today")).toBeTruthy();
    expect(screen.getByText("-0.6 lb")).toBeTruthy();
    expect(screen.getByText("-1.9 lb")).toBeTruthy();
    expect(screen.getByText("-4.2 lb")).toBeTruthy();
    expect(screen.getByLabelText("Weight, last 90 days")).toBeTruthy();
    expect(screen.getByText("18.3%")).toBeTruthy();
    expect(screen.getByText("132.1 lb")).toBeTruthy();
    expect(screen.getByText("56.5%")).toBeTruthy();
    expect(screen.getByText("61 bpm")).toBeTruthy();
    expect(screen.getByText("1,813 kcal")).toBeTruthy();
    expect(screen.getByText(/Body Comp/)).toBeTruthy();
  });
  it("says so when the scale has no weigh-ins yet", () => {
    renderWidget({ ...data, has_data: false, latest: null, latest_day: null, weighed_today: false, days_since_weigh_in: null, weigh_ins: 0, series: [] });
    expect(screen.getByText(/no weigh-ins yet/)).toBeTruthy();
    expect(screen.queryByLabelText("Weight, last 90 days")).toBeNull();
  });
});
