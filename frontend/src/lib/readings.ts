import type { AttentionData, ContainersData, FinanceSummary, OuraData, TrainingData, TripsData, WeatherData } from "../api/types";
import { formatMoney } from "./format";
import { hasForecast } from "./weather";
import type { SectionKey } from "./sections";

/**
 * One reading per section for the sidebar: a short value and whether it wants attention. The sidebar is a strip of
 * instruments, not a menu: each entry answers the question its section exists for before it is opened. Readings
 * use a tone only for a real problem (Few: color is a preattentive signal, so it is spent on nothing else).
 */
export interface Reading {
  /** The value, already formatted; null when the section has nothing to say yet. */
  value: string | null;
  /** What the value means, for the tooltip and for screen readers. */
  detail: string;
  /** "bad" only when something needs doing; "warn" for a soft nudge; "none" otherwise. */
  tone: "none" | "warn" | "bad";
  /** True when the value is a dollar amount that the privacy toggle should blur. */
  money?: boolean;
}

const none = (detail: string): Reading => ({ value: null, detail, tone: "none" });

export function todayReading(weather: WeatherData | null | undefined, attention: AttentionData | null | undefined): Reading {
  const items = attention?.items ?? [];
  const critical = items.filter((i) => i.severity === "critical").length;
  const warnings = items.filter((i) => i.severity === "warning").length;
  const temp = weather && hasForecast(weather) && weather.current.temp !== null ? `${Math.round(weather.current.temp)}°` : null;
  if (critical) return { value: `${critical} ${critical === 1 ? "alert" : "alerts"}`, detail: `${critical} critical, ${warnings} warnings`, tone: "bad" };
  if (warnings)
    return {
      value: `${warnings} ${warnings === 1 ? "warning" : "warnings"}`,
      detail: temp ? `${temp} now, ${warnings} warnings` : `${warnings} warnings`,
      tone: "warn",
    };
  return temp ? { value: temp, detail: `${temp} now, nothing needs attention`, tone: "none" } : none("No weather yet");
}

export function moneyReading(finance: FinanceSummary | null | undefined): Reading {
  if (!finance) return none("No finance data yet");
  const due = finance.bills.filter((b) => !b.paid && b.days >= 0 && b.days <= 7);
  const dueWords = due.length ? `, ${due.length} ${due.length === 1 ? "bill" : "bills"} due this week` : "";
  // checking after the cards is the number Anthony reads first; the budget plan only stands in when there is no checking
  const after = finance.cash?.checking_after_cards ?? null;
  if (after !== null) {
    const amount = Number(after);
    const name = finance.cash.checking?.name ?? "Checking";
    return {
      value: formatMoney(after, { whole: true }),
      detail: `${name} after the cards: ${formatMoney(after, { whole: true })}${dueWords}`,
      tone: amount < 0 ? "bad" : due.length ? "warn" : "none",
      money: true,
    };
  }
  if (finance.left_to_spend === null) return { value: null, detail: "No budget set", tone: "none" };
  const left = Number(finance.left_to_spend);
  return {
    value: formatMoney(finance.left_to_spend, { whole: true }),
    detail: `${formatMoney(finance.left_to_spend, { whole: true })} left to spend this month${dueWords}`,
    tone: left < 0 ? "bad" : due.length ? "warn" : "none",
    money: true,
  };
}

export function bodyReading(oura: OuraData | null | undefined, training: TrainingData | null | undefined): Reading {
  const readiness = oura?.readiness?.score ?? null;
  const sessions = training ? `${training.sessions_this_week}/${training.sessions_planned}` : null;
  const atRisk = training?.day_streak?.at_risk ?? false;
  if (readiness !== null) {
    return {
      value: `${readiness}`,
      detail: `Readiness ${readiness}${sessions ? `, ${sessions} sessions this week` : ""}${atRisk ? ", streak at risk" : ""}`,
      tone: atRisk ? "warn" : "none",
    };
  }
  if (sessions) return { value: sessions, detail: `${sessions} sessions this week${atRisk ? ", streak at risk" : ""}`, tone: atRisk ? "warn" : "none" };
  return none("No training or ring data yet");
}

export function lifeReading(trips: TripsData | null | undefined): Reading {
  if (!trips) return none("No places yet");
  return {
    value: `${trips.places}`,
    detail: `${trips.places} ${trips.places === 1 ? "place" : "places"} in ${trips.countries.length} ${trips.countries.length === 1 ? "country" : "countries"}`,
    tone: "none",
  };
}

export function homeReading(containers: ContainersData | null | undefined): Reading {
  if (!containers) return none("No container data yet");
  const s = containers.summary;
  const trouble = s.unhealthy + s.stopped + s.restarting;
  if (trouble) return { value: `${trouble} down`, detail: `${s.running} running, ${s.stopped} stopped, ${s.unhealthy} unhealthy`, tone: "bad" };
  return { value: `${s.running} up`, detail: `${s.running} of ${s.total} containers running`, tone: "none" };
}

export type Readings = Record<SectionKey, Reading>;
