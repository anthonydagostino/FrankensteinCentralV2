import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, describe, expect, it } from "vitest";
import type { Envelope, ScaleInsights, WithingsData, WithingsPoint } from "../api/types";
import { PrivacyProvider } from "../lib/privacy";
import {
  bandLabel,
  bandTone,
  compositionStats,
  consistencyLabel,
  paceLabel,
  projectionLabel,
  qualityTone,
  severityTone,
  weighInLabel,
  weighInTone,
  weeklyChangeLabel,
  weightChart,
} from "../lib/withings";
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
    metabolic_age: null,
    extracellular_water_lb: null,
    intracellular_water_lb: null,
    period: "morning",
    outlier: false,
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
  height_m: 1.8,
  bmi: 24.4,
  daily_swing_lb: 0.9,
  outliers: 0,
  periods: { morning: 3, afternoon: 0, evening: 0 },
};

const insights: ScaleInsights = {
  pace: { lb_per_week: -0.49, pct_per_month: -1.2, direction: "losing", window_days: 28, points: 20, band: "in" },
  target: { lb_per_week: -0.5, goal_date: null },
  projection: { goal_date: "2027-06-01", goal_lb: 165.3, milestone_lb: 175, milestone_date: "2027-01-13" },
  composition: {
    window_days: 30,
    from: "2026-10-31",
    to: "2026-11-30",
    weight_change_lb: -1.9,
    fat_change_lb: -1.0,
    lean_change_lb: -0.9,
    quality: "mixed_loss",
    summary: "lost 1.9 lb: 1.0 fat, 0.9 lean",
  },
  consistency: { days_per_week: 5.0, morning_share: 80, daily_swing_lb: 0.9 },
  signals: [
    { key: "water", severity: "warn", title: "Hydration is low", detail: "water 48.9%, two points under your two week average" },
    { key: "evening", severity: "info", title: "Evening weigh-in", detail: "evening readings run heavier; compare mornings to mornings" },
  ],
  headline: "Losing 0.5 lb a week, on plan; about 165 lb by Jun 1 at this pace",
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
  it("labels the pace band, the projection, the quality and the habits", () => {
    expect(bandLabel("in", "losing")).toBe("On plan");
    expect(bandTone("in")).toBe("good");
    expect(bandLabel("above", "losing")).toBe("Faster than plan");
    expect(bandTone("wrong_direction")).toBe("warn");
    expect(bandLabel(null, "flat")).toBe("Holding steady");
    expect(bandLabel(null, "gaining")).toBe("Gaining");
    expect(bandTone(null)).toBe("neutral");
    expect(paceLabel(insights.pace!)).toBe("-0.5 lb/wk");
    expect(paceLabel({ ...insights.pace!, direction: "flat" })).toBe("flat");
    expect(projectionLabel(insights.projection)).toBe("about 165.3 lb by Jun 1, 175 lb around Jan 13");
    expect(projectionLabel({ goal_date: null, goal_lb: null, milestone_lb: null, milestone_date: null })).toBeNull();
    expect(projectionLabel(null)).toBeNull();
    expect(qualityTone("fat_loss")).toBe("good");
    expect(qualityTone("muscle_loss")).toBe("warn");
    expect(qualityTone("mixed_loss")).toBe("neutral");
    expect(severityTone("bad")).toBe("bad");
    expect(severityTone("info")).toBe("info");
    expect(consistencyLabel(insights.consistency)).toBe("5.0 weigh-ins a week, 80% in the morning, day to day swing about 0.9 lb");
    expect(consistencyLabel({ days_per_week: null, morning_share: null, daily_swing_lb: null })).toBeNull();
  });
  it("pads the chart domain around the data", () => {
    const chart = weightChart(data.series);
    expect(chart.rows.length).toBe(3);
    expect(chart.min).toBe(176);
    expect(chart.max).toBe(180);
    expect(weightChart([])).toEqual({ rows: [], min: 0, max: 1 });
    expect(weightChart([point("2026-11-28", 190, { outlier: true })]).rows[0].outlier).toBe(true);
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
  it("renders the readings: headline, signals, pace and composition tiles, habits and BMI", () => {
    renderWidget({ ...data, insights });
    expect(screen.getByLabelText("Scale readings")).toBeTruthy();
    expect(screen.getByText(/Losing 0.5 lb a week, on plan/)).toBeTruthy();
    expect(screen.getByText("Hydration is low")).toBeTruthy();
    expect(screen.getByText(/two points under/)).toBeTruthy();
    expect(screen.getByText("Evening weigh-in")).toBeTruthy();
    expect(screen.getByText("On plan")).toBeTruthy();
    expect(screen.getByText("-0.5 lb/wk")).toBeTruthy();
    expect(screen.getByText("about 165.3 lb by Jun 1, 175 lb around Jan 13")).toBeTruthy();
    expect(screen.getByText("plan -0.5 lb/wk")).toBeTruthy();
    expect(screen.getByText("Mixed loss")).toBeTruthy();
    expect(screen.getByText("fat -1.0, lean -0.9")).toBeTruthy();
    expect(screen.getByText(/5.0 weigh-ins a week/)).toBeTruthy();
    expect(screen.getByText("BMI 24.4")).toBeTruthy();
  });
  it("keeps the card quiet when the backend sent no readings", () => {
    renderWidget({ ...data, bmi: null });
    expect(screen.queryByLabelText("Scale readings")).toBeNull();
    expect(screen.queryByText(/BMI/)).toBeNull();
  });
  it("says so when the scale has no weigh-ins yet", () => {
    renderWidget({ ...data, has_data: false, latest: null, latest_day: null, weighed_today: false, days_since_weigh_in: null, weigh_ins: 0, series: [] });
    expect(screen.getByText(/no weigh-ins yet/)).toBeTruthy();
    expect(screen.queryByLabelText("Weight, last 90 days")).toBeNull();
  });
});
