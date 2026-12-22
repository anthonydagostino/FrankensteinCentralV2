import { differenceInCalendarDays, differenceInMinutes, format } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { TZ } from "../../lib/format";

/** "in 18 minutes", "in 2 hours", "now": for a moment ahead of now. */
export function inWords(at: Date, now: Date): string {
  const min = differenceInMinutes(at, now);
  if (min <= 0) return "now";
  if (min < 60) return `in ${min} minute${min === 1 ? "" : "s"}`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 6 && m >= 5) return `in ${h} h ${m} min`;
  if (h < 24) return `in ${h} hour${h === 1 ? "" : "s"}`;
  const d = differenceInCalendarDays(toZonedTime(at, TZ), toZonedTime(now, TZ));
  return d === 1 ? "tomorrow" : `in ${d} days`;
}

/** "40 minutes ago", "2 hours ago", "yesterday": for a moment behind now. */
export function agoWords(iso: string | null | undefined, now: Date): string {
  if (!iso) return "";
  const min = differenceInMinutes(now, new Date(iso));
  if (min < 1) return "just now";
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"} ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

/** "in 9 days", "tomorrow", "today", "3 days late" from a day count. */
export function daysWords(days: number): string {
  if (days < 0) return `${-days} day${days === -1 ? "" : "s"} late`;
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

/** 8:48 AM in New York. */
export const clock = (iso: string | Date) => format(toZonedTime(iso, TZ), "h:mm a");

/** Dollars with no cents for tile answers: $1,850. Null stays "unknown", never zero. */
export function dollars(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "unknown";
  const n = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(n)) return "unknown";
  return `${n < 0 ? "-" : ""}$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
}

/** Sentence case for anything the backend shouts: "RENT PAYMENT" becomes "Rent payment". */
export function sentence(text: string): string {
  if (text !== text.toUpperCase() || !/[A-Z]/.test(text)) return text;
  const lower = text.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}
