import type { Renewal } from "../api/types";

/** Pure words for the renewals card. */
export const EVERY: { months: number; label: string }[] = [
  { months: 0, label: "Once" },
  { months: 1, label: "Monthly" },
  { months: 3, label: "Quarterly" },
  { months: 6, label: "Every 6 months" },
  { months: 12, label: "Yearly" },
  { months: 24, label: "Every 2 years" },
  { months: 48, label: "Every 4 years" },
  { months: 60, label: "Every 5 years" },
  { months: 120, label: "Every 10 years" },
];

export const everyWords = (months: number): string => EVERY.find((e) => e.months === months)?.label ?? `Every ${months} months`;

/** "in 12 days", "today", "8 days ago", or for a done one-off "done". */
export function dueWords(item: Renewal): string {
  if (item.done) return "done";
  const d = item.days_until;
  if (d === 0) return "today";
  if (d < 0) return `${-d} day${d === -1 ? "" : "s"} ago`;
  if (d > 90) return `in ${Math.round(d / 30)} months`;
  return `in ${d} day${d === 1 ? "" : "s"}`;
}
