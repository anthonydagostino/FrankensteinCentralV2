import type { SubscriptionItem } from "../api/types";
import { formatDateOnly } from "./format";

/** Pure words for the subscription audit. */
export const CADENCE: Record<SubscriptionItem["cadence"], string> = {
  weekly: "a week",
  biweekly: "every 2 weeks",
  monthly: "a month",
  bimonthly: "every 2 months",
  quarterly: "a quarter",
  semiannual: "twice a year",
  annual: "a year",
};

/** "up $2.50 a month since Sep 3, $30 a year" */
export function creepWords(item: SubscriptionItem): string | null {
  if (Number(item.creep_year) <= 0 || !item.creep_since) return null;
  const step = (Number(item.amount) - Number(item.first_amount)).toFixed(2);
  return `up $${step} ${CADENCE[item.cadence]} since ${formatDateOnly(item.creep_since)}, $${Math.round(Number(item.creep_year))} a year`;
}
