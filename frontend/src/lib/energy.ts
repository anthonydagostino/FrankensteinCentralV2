import type { EnergyData } from "../api/types";

/** "412 W" or "1.2 kW" */
export function wattsWords(watts: number | null): string | null {
  if (watts === null) return null;
  return watts >= 1000 ? `${(watts / 1000).toFixed(1)} kW` : `${Math.round(watts)} W`;
}

/** "6.4 kWh today, $1.60" or "6.4 kWh today" */
export function todayWords(e: EnergyData): string | null {
  if (e.kwh_today === null) return null;
  const kwh = `${e.kwh_today.toFixed(1)} kWh today`;
  return e.cost_today !== null ? `${kwh}, $${e.cost_today.toFixed(2)}` : kwh;
}

/** The one line under the number: what draws the most, or what is on with nobody home. */
export function energyContext(e: EnergyData): string {
  const parts: string[] = [];
  const today = todayWords(e);
  if (today) parts.push(today);
  if (e.away && e.lights_on.length > 0) {
    parts.push(`${e.lights_on.length} light${e.lights_on.length === 1 ? "" : "s"} on with nobody home: ${e.lights_on.join(", ")}`);
  } else if (e.top[0]) {
    const [first, second] = e.top;
    parts.push(`${first.name} draws the most at ${wattsWords(first.watts)}${second ? `, then ${second.name} at ${wattsWords(second.watts)}` : ""}`);
  }
  return parts.length > 0 ? `${parts.join(". ")}.` : "No power sensor reports yet.";
}

/** The last seven days for a small bar chart, or null when fewer than two days are known. */
export function energyBars(e: EnergyData): { label: string; value: number | null; current?: boolean }[] | null {
  const known = e.days.filter((d) => d.kwh !== null).length;
  if (known < 2) return null;
  return e.days.map((d, i) => ({
    label: new Date(`${d.day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }),
    value: d.kwh,
    current: i === e.days.length - 1,
  }));
}
