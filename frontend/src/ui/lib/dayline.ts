import { differenceInCalendarDays, differenceInMinutes } from "date-fns";
import { formatInTimeZone, toZonedTime } from "date-fns-tz";
import { TZ } from "../../lib/format";

export type DayItemKind = "event" | "workout" | "travel" | "leave";

export interface DayItem {
  id: string;
  kind: DayItemKind;
  title: string;
  start: Date;
  end: Date;
  location?: string | null;
}

export interface Sky {
  sunrise: Date;
  sunset: Date;
}

/** The band covers a fixed window of the day so positions stay honest across refreshes. */
export const DAY_START_HOUR = 0;
export const DAY_END_HOUR = 24;
export const DAY_MINUTES = (DAY_END_HOUR - DAY_START_HOUR) * 60;

/** Minutes since the band's start for a moment, in New York, clamped to the band. */
export function minuteOfBand(at: Date, now: Date): number {
  const zonedNow = toZonedTime(now, TZ);
  const zonedAt = toZonedTime(at, TZ);
  // by the clock, not by minutes gone since midnight: on the days the clocks change those differ by an hour
  const m = differenceInCalendarDays(zonedAt, zonedNow) * 24 * 60 + zonedAt.getHours() * 60 + zonedAt.getMinutes() - DAY_START_HOUR * 60;
  return Math.max(0, Math.min(DAY_MINUTES, m));
}

/** 0 to 1 along the band. */
export const fraction = (at: Date, now: Date) => minuteOfBand(at, now) / DAY_MINUTES;

/** The sky gradient for the band: deep blue at night, warm at dawn and dusk, clear blue by day. Uses the real sunrise and sunset. */
export function skyGradient(sky: Sky | null, now: Date): string {
  const night = "rgb(var(--sky-night))";
  const dawn = "rgb(var(--sky-dawn))";
  const day = "rgb(var(--sky-day))";
  const dusk = "rgb(var(--sky-dusk))";
  if (!sky) return `linear-gradient(90deg, ${night} 0%, ${day} 40%, ${day} 60%, ${night} 100%)`;
  const rise = fraction(sky.sunrise, now) * 100;
  const set = fraction(sky.sunset, now) * 100;
  const stops = [
    `${night} 0%`,
    `${night} ${Math.max(0, rise - 6).toFixed(1)}%`,
    `${dawn} ${rise.toFixed(1)}%`,
    `${day} ${Math.min(100, rise + 8).toFixed(1)}%`,
    `${day} ${Math.max(0, set - 8).toFixed(1)}%`,
    `${dusk} ${set.toFixed(1)}%`,
    `${night} ${Math.min(100, set + 6).toFixed(1)}%`,
    `${night} 100%`,
  ];
  return `linear-gradient(90deg, ${stops.join(", ")})`;
}

/** Hour ticks across the band: every hour, labeled every third. */
export function hourTicks(): { hour: number; label: string; fraction: number }[] {
  const ticks = [];
  for (let h = DAY_START_HOUR; h <= DAY_END_HOUR; h += 1) {
    const f = ((h - DAY_START_HOUR) * 60) / DAY_MINUTES;
    const h12 = h % 12 === 0 ? 12 : h % 12;
    const label = h === 24 ? "12a" : `${h12}${h < 12 ? "a" : "p"}`;
    ticks.push({ hour: h, label, fraction: f });
  }
  return ticks;
}

/** "", "tomorrow, ", "Friday, " or "Nov 20, ": the day to say before a time, nothing when it is today in New York. */
export function dayBefore(at: Date, now: Date): string {
  const days = differenceInCalendarDays(toZonedTime(at, TZ), toZonedTime(now, TZ));
  if (days <= 0) return "";
  return `${days === 1 ? "tomorrow" : formatInTimeZone(at, TZ, days < 7 ? "EEEE" : "MMM d")}, `;
}

/** The plain sentence under the band. The leave-by time wins; then the next event; then quiet. */
export function nextUpSentence(
  now: Date,
  leave: { at: Date; event: string } | null,
  next: { title: string; start: Date; inProgress: boolean } | null,
  words: { inWords: (at: Date, now: Date) => string; clock: (at: Date) => string },
): string {
  if (leave && leave.at > now) {
    const minutes = differenceInMinutes(leave.at, now);
    return minutes < 60 ? `Leave in ${minutes} minute${minutes === 1 ? "" : "s"} for ${leave.event}` : `Leave at ${words.clock(leave.at)} for ${leave.event}`;
  }
  if (next && (next.inProgress || next.start > now)) {
    if (next.inProgress) return `${next.title} is on now`;
    const minutes = differenceInMinutes(next.start, now);
    if (minutes <= 90) return `${next.title} ${words.inWords(next.start, now)}`;
    return `Nothing until ${dayBefore(next.start, now)}${words.clock(next.start)}`;
  }
  return "Nothing else today";
}
