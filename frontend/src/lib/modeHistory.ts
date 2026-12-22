import { differenceInMinutes, parseISO } from "date-fns";
import type { ModeHistoryRow, SimTraceStep } from "../api/types";

/** How long each row lasted: until the next newer row, or until now for the newest. Rows are newest first. */
export function durations(rows: ModeHistoryRow[], now: Date = new Date()): Map<number, number> {
  const out = new Map<number, number>();
  rows.forEach((row, i) => {
    const end = i === 0 ? now : parseISO(rows[i - 1].started_at);
    out.set(row.id, Math.max(0, differenceInMinutes(end, parseISO(row.started_at))));
  });
  return out;
}

/** "12 min", "3 h 20 min", "2 d 4 h". */
export function minutesText(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h < 48) return m ? `${h} h ${m} min` : `${h} h`;
  const d = Math.floor(h / 24);
  const rh = h % 24;
  return rh ? `${d} d ${rh} h` : `${d} d`;
}

export const TRIGGER_TEXT: Record<string, string> = {
  startup: "at startup",
  override: "by hand",
  location: "from the phone",
  calendar: "after a calendar sync",
  schedule: "on the clock",
  settings: "after a settings change",
  read: "on first read",
};

export function triggerText(trigger: string): string {
  return TRIGGER_TEXT[trigger] ?? trigger;
}

export const STEP_LABEL: Record<SimTraceStep["step"], string> = {
  override: "1. Manual override",
  calendar: "2. Calendar tag",
  location: "3. Phone location",
  schedule: "4. Weekday schedule",
  default: "5. Home",
};

/** The local date-time input value (no zone) to an ISO instant in New York, the zone every mode rule runs in. */
export function localToIso(value: string, offset = nyOffset(value)): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return null;
  return `${value.length === 16 ? value + ":00" : value}${offset}`;
}

/** The UTC offset New York keeps at a wall-clock time (DST from the second Sunday of March to the first of November). */
export function nyOffset(value: string): string {
  const [date, time] = value.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [hh] = (time ?? "00:00").split(":").map(Number);
  const firstSunday = (month: number) => 1 + ((7 - new Date(Date.UTC(y, month, 1)).getUTCDay()) % 7);
  const secondSundayMarch = firstSunday(2) + 7;
  const firstSundayNov = firstSunday(10);
  const start = Date.UTC(y, 2, secondSundayMarch, 2);
  const end = Date.UTC(y, 10, firstSundayNov, 2);
  const t = Date.UTC(y, m - 1, d, hh);
  return t >= start && t < end ? "-04:00" : "-05:00";
}
