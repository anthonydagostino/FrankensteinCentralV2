import type { OuraData, OuraVerdict } from "../api/types";

/** Pure helpers for the Oura widget and the glance row. */

export type ScoreTone = "good" | "ok" | "warn";

/** Oura's own bands: 85 and up is optimal, 70 to 84 good, below 70 pay attention. */
export const scoreTone = (score: number | null | undefined): ScoreTone | null => (score == null ? null : score >= 85 ? "good" : score >= 70 ? "ok" : "warn");

export const scoreLabel = (score: number | null | undefined): string =>
  score == null ? "--" : score >= 85 ? "Optimal" : score >= 70 ? "Good" : "Pay attention";

/** "7h 12m" from minutes; "--" when unknown. */
export function hoursMinutes(min: number | null | undefined): string {
  if (min == null) return "--";
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

/** Signed temperature deviation in degrees C with one decimal; "--" when unknown. */
export const tempDelta = (v: number | null | undefined): string => (v == null ? "--" : `${v > 0 ? "+" : ""}${v.toFixed(1)}°`);

/** The share of the night in each stage, for the stacked bar; empty when the night has no stage data. */
export function stageShares(
  night: OuraData["sleep"] extends infer S ? (S extends { night: infer N } ? N : never) : never,
): { key: "deep" | "rem" | "light" | "awake"; label: string; min: number; pct: number }[] {
  if (!night) return [];
  const parts = [
    { key: "deep" as const, label: "Deep", min: night.deep_min ?? 0 },
    { key: "rem" as const, label: "REM", min: night.rem_min ?? 0 },
    { key: "light" as const, label: "Light", min: night.light_min ?? 0 },
    { key: "awake" as const, label: "Awake", min: night.awake_min ?? 0 },
  ];
  const total = parts.reduce((s, p) => s + p.min, 0);
  if (total === 0) return [];
  return parts.map((p) => ({ ...p, pct: Math.round((p.min / total) * 100) }));
}

/** The four numbers the glance view shows next to Lock-In: readiness, sleep score, HRV, resting heart rate. */
export function ouraGlance(
  d: OuraData | null | undefined,
): { readiness: number | null; sleep: number | null; hrv: number | null; rhr: number | null; slept: string; synced: boolean } | null {
  if (!d) return null;
  return {
    readiness: d.readiness?.score ?? null,
    sleep: d.sleep?.score ?? null,
    hrv: d.sleep?.night?.average_hrv ?? null,
    rhr: d.sleep?.night?.lowest_heart_rate ?? null,
    slept: hoursMinutes(d.sleep?.night?.total_sleep_min),
    synced: d.synced_today,
  };
}

/** Average of the last seven non-null values of a series field, one decimal; null when fewer than three. */
export function weekAverage(
  d: OuraData | null | undefined,
  key: "average_hrv" | "lowest_heart_rate" | "sleep_score" | "readiness_score" | "total_sleep_min",
): number | null {
  const values = (d?.series ?? [])
    .slice(-7)
    .map((p) => p[key])
    .filter((v): v is number => v != null);
  if (values.length < 3) return null;
  return Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 10) / 10;
}

/** Colors of a score by tone, and of the stages in the sleep bar. */
export const SCORE_TEXT = { good: "text-accent", ok: "text-ink-200", warn: "text-amber-300" } as const;
export const STAGE_BG = { deep: "bg-indigo-400", rem: "bg-sky-400", light: "bg-ink-500", awake: "bg-amber-300/70" } as const;
export const VERDICT_TONE = { go: "good", light: "warn", rest: "bad", unknown: "neutral" } as const;
export const HEALTH_TONE = { clear: "good", watch: "warn", alert: "bad", stale: "neutral", unknown: "neutral" } as const;
export const healthTitle = (h: OuraData["health"] | undefined): string =>
  !h || h.status === "unknown"
    ? "No reading yet"
    : h.status === "stale"
      ? "Ring not synced"
      : h.status === "clear"
        ? "All clear"
        : h.status === "watch"
          ? "One sign of strain"
          : "Body under strain";

/** One line on the last weeks of lifting: days in a row, the week against the plan, HRV this week against last. */
export function loadWords(v: { load?: OuraVerdict["load"]; hrv_trend?: OuraVerdict["hrv_trend"]; deload_due?: boolean } | null | undefined): string | null {
  if (!v?.load) return null;
  const parts: string[] = [];
  // a rolling seven days, not the calendar week the training card counts
  const n = `${v.load.sessions_7d} session${v.load.sessions_7d === 1 ? "" : "s"}`;
  if (v.load.days_in_a_row > 0) parts.push(`${v.load.days_in_a_row} day${v.load.days_in_a_row === 1 ? "" : "s"} in a row`);
  parts.push(v.load.planned ? `${n} in 7 days, ${v.load.planned} planned` : `${n} in 7 days`);
  if (v.load.rising) parts.push("load up three weeks");
  if (v.hrv_trend) parts.push(`HRV ${v.hrv_trend.week} vs ${v.hrv_trend.last_week} last week`);
  if (v.deload_due) parts.push("deload due");
  return parts.join(" · ");
}
