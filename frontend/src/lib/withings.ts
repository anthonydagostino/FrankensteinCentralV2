import type { WithingsData, WithingsPoint } from "../api/types";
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
}

/** Chart rows and a padded y domain for the weight series. */
export function weightChart(series: WithingsPoint[]): { rows: WeightRow[]; min: number; max: number } {
  const rows = series.map((p) => ({ date: p.date, raw: p.weight_lb, trend: p.trend_lb }));
  const values = rows.flatMap((r) => [r.raw, r.trend]).filter((v): v is number => typeof v === "number");
  if (values.length === 0) return { rows, min: 0, max: 1 };
  return { rows, min: Math.floor(Math.min(...values) - 1), max: Math.ceil(Math.max(...values) + 1) };
}
