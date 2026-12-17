import type { CompositionQuality, PaceBand, ScaleInsights, SignalSeverity, WithingsData, WithingsPoint } from "../api/types";
import { formatDateOnly } from "./format";
import type { ChipTone } from "../components/Bars";
import { signed } from "./fitness";

/** "+0.4 lb/wk" style summary of the seven day average against the week before; null when a week is missing. */
export function weeklyChangeLabel(data: WithingsData): string | null {
  if (data.weekly_change_lb === null) return null;
  return `${signed(data.weekly_change_lb)} lb vs last week`;
}

/** Days since the scale saw its owner: today is "good", a day or two is fine, longer is a nudge. */
export function weighInTone(days: number | null): ChipTone {
  if (days === null) return "neutral";
  if (days === 0) return "good";
  return days <= 2 ? "neutral" : "warn";
}

export function weighInLabel(data: WithingsData): string {
  if (data.latest === null || data.days_since_weigh_in === null) return "No weigh-ins yet";
  if (data.days_since_weigh_in === 0) return "Weighed today";
  if (data.days_since_weigh_in === 1) return "Last weigh-in yesterday";
  return `Last weigh-in ${data.days_since_weigh_in} days ago`;
}

export interface Stat {
  key: string;
  label: string;
  value: string;
  sub?: string | null;
}

/** The composition grid: only the measures this scale reports, in a fixed order, formatted for display. */
export function compositionStats(p: WithingsPoint, data: WithingsData): Stat[] {
  const out: Stat[] = [];
  if (p.fat_pct !== null) {
    const change = data.fat_weekly_change_pct;
    out.push({
      key: "fat",
      label: "Body fat",
      value: `${p.fat_pct.toFixed(1)}%`,
      sub: change !== null ? `${signed(change)} pts vs last week` : p.fat_mass_lb !== null ? `${p.fat_mass_lb.toFixed(1)} lb` : null,
    });
  }
  if (p.muscle_mass_lb !== null) out.push({ key: "muscle", label: "Muscle", value: `${p.muscle_mass_lb.toFixed(1)} lb` });
  else if (p.lean_mass_lb !== null) out.push({ key: "lean", label: "Lean mass", value: `${p.lean_mass_lb.toFixed(1)} lb` });
  if (p.water_pct !== null)
    out.push({ key: "water", label: "Water", value: `${p.water_pct.toFixed(1)}%`, sub: p.water_mass_lb !== null ? `${p.water_mass_lb.toFixed(1)} lb` : null });
  if (p.bone_mass_lb !== null) out.push({ key: "bone", label: "Bone", value: `${p.bone_mass_lb.toFixed(1)} lb` });
  if (p.heart_rate !== null) out.push({ key: "hr", label: "Heart rate", value: `${p.heart_rate} bpm`, sub: "standing" });
  if (p.visceral_fat !== null)
    out.push({
      key: "visceral",
      label: "Visceral fat",
      value: p.visceral_fat.toFixed(1),
      sub: p.visceral_fat < 10 ? "normal range" : p.visceral_fat < 15 ? "elevated" : "high",
    });
  if (p.vascular_age !== null)
    out.push({
      key: "vascular",
      label: "Vascular age",
      value: `${p.vascular_age}`,
      sub: p.pulse_wave_velocity !== null ? `${p.pulse_wave_velocity.toFixed(1)} m/s` : null,
    });
  if (p.basal_metabolic_rate !== null) out.push({ key: "bmr", label: "Resting burn", value: `${p.basal_metabolic_rate.toLocaleString("en-US")} kcal` });
  return out;
}

export interface WeightRow {
  date: string;
  raw: number | null;
  trend: number | null;
  outlier: boolean;
}

/** Chart rows and a padded y domain for the weight series. */
export function weightChart(series: WithingsPoint[]): { rows: WeightRow[]; min: number; max: number } {
  const rows = series.map((p) => ({ date: p.date, raw: p.weight_lb, trend: p.trend_lb, outlier: p.outlier }));
  const values = rows.flatMap((r) => [r.raw, r.trend]).filter((v): v is number => typeof v === "number");
  if (values.length === 0) return { rows, min: 0, max: 1 };
  return { rows, min: Math.floor(Math.min(...values) - 1), max: Math.ceil(Math.max(...values) + 1) };
}

// ---- insights (computed by the backend, labeled here)

export function bandTone(band: PaceBand | null): ChipTone {
  switch (band) {
    case "in":
      return "good";
    case "below":
      return "info";
    case "above":
    case "wrong_direction":
      return "warn";
    default:
      return "neutral";
  }
}

export function bandLabel(band: PaceBand | null, direction: "losing" | "gaining" | "flat"): string {
  switch (band) {
    case "in":
      return "On plan";
    case "below":
      return "Slower than plan";
    case "above":
      return "Faster than plan";
    case "wrong_direction":
      return "Wrong direction";
    default:
      return direction === "flat" ? "Holding steady" : direction === "losing" ? "Losing" : "Gaining";
  }
}

/** "-0.5 lb/wk" with a per-month percent, or a flat label when the trend is not moving. */
export function paceLabel(pace: NonNullable<ScaleInsights["pace"]>): string {
  if (pace.direction === "flat") return "flat";
  return `${signed(pace.lb_per_week)} lb/wk`;
}

/** Where the trend lands if the pace holds: the goal date when there is one, else the next 5 lb mark. */
export function projectionLabel(projection: ScaleInsights["projection"]): string | null {
  if (!projection) return null;
  const parts: string[] = [];
  if (projection.goal_lb !== null && projection.goal_date)
    parts.push(`about ${projection.goal_lb.toFixed(1)} lb by ${formatDateOnly(projection.goal_date, "MMM d")}`);
  if (projection.milestone_lb !== null && projection.milestone_date)
    parts.push(`${projection.milestone_lb} lb around ${formatDateOnly(projection.milestone_date, "MMM d")}`);
  return parts.length ? parts.join(", ") : null;
}

export function severityTone(severity: SignalSeverity): ChipTone {
  return severity === "bad" ? "bad" : severity === "warn" ? "warn" : "info";
}

export const QUALITY_LABEL: Record<CompositionQuality, string> = {
  steady: "Steady",
  fat_loss: "Fat loss",
  muscle_loss: "Losing lean mass",
  mixed_loss: "Mixed loss",
  lean_gain: "Lean gain",
  fat_gain: "Fat gain",
  mixed_gain: "Mixed gain",
};

/** "4.5 days a week, 80% mornings, swings about 1.2 lb" from the consistency block; null when nothing is known. */
export function consistencyLabel(c: ScaleInsights["consistency"]): string | null {
  const parts: string[] = [];
  if (c.days_per_week !== null) parts.push(`${c.days_per_week.toFixed(1)} weigh-ins a week`);
  if (c.morning_share !== null) parts.push(`${Math.round(c.morning_share)}% in the morning`);
  if (c.daily_swing_lb !== null) parts.push(`day to day swing about ${c.daily_swing_lb.toFixed(1)} lb`);
  return parts.length ? parts.join(", ") : null;
}

export function qualityTone(quality: CompositionQuality): ChipTone {
  switch (quality) {
    case "fat_loss":
    case "lean_gain":
      return "good";
    case "muscle_loss":
    case "fat_gain":
      return "warn";
    default:
      return "neutral";
  }
}
