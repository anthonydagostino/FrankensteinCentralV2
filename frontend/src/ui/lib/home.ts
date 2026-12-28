import { differenceInCalendarDays, endOfMonth } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import type {
  BenefitsSummary,
  BriefData,
  CalEvent,
  CalendarData,
  FinanceSummary,
  OuraData,
  PlannedTrip,
  TrainingData,
  TransitData,
  WeatherData,
  WithingsData,
} from "../../api/types";
import { daysWords, dollars, sentence } from "./words";
import { TZ } from "../../lib/format";
import { loadWords } from "../../lib/oura";
import type { DayItem, Sky } from "./dayline";

const FLIGHT_WORDS = /\b(flight|fly|flying|airport|jfk|lga|ewr|boarding)\b/i;
const TRAVEL_WORDS = /\b(trip|travel|hotel|check-?in|checkout|train to|amtrak|vacation|getaway)\b/i;
const WORKOUT_WORDS = /\b(gym|run|workout|lift|training|legs|push|pull|swim|yoga|ride|bike)\b/i;

/** YYYY-MM-DD in New York. */
export const localDate = (now: Date) => now.toLocaleDateString("en-CA", { timeZone: TZ });

/** What kind of mark a calendar event makes on the day line. */
export function eventKind(ev: Pick<CalEvent, "title" | "location" | "description">): DayItem["kind"] {
  const hay = `${ev.title} ${ev.location ?? ""}`;
  if (FLIGHT_WORDS.test(hay) || TRAVEL_WORDS.test(hay)) return "travel";
  if (WORKOUT_WORDS.test(ev.title)) return "workout";
  return "event";
}

/** Today's timed events, Oura workouts and the leave-by mark, as positions on the band. */
export function dayItems(
  calendar: CalendarData | null | undefined,
  oura: OuraData | null | undefined,
  brief: BriefData | null | undefined,
  now: Date,
): DayItem[] {
  const today = localDate(now);
  const items: DayItem[] = [];
  const day = calendar?.days.find((d) => d.date === today);
  for (const ev of day?.events ?? []) {
    if (ev.all_day) continue;
    items.push({ id: `c:${ev.id}`, kind: eventKind(ev), title: ev.title, start: new Date(ev.start), end: new Date(ev.end), location: ev.location });
  }
  for (const w of oura?.workouts ?? []) {
    if (!w.start || !w.end || w.day !== today) continue;
    const title = w.label ?? w.activity ?? "Workout";
    if (items.some((it) => it.kind === "workout" && Math.abs(it.start.getTime() - new Date(w.start!).getTime()) < 30 * 60 * 1000)) continue;
    items.push({ id: `o:${w.start}`, kind: "workout", title: title.charAt(0).toUpperCase() + title.slice(1), start: new Date(w.start), end: new Date(w.end) });
  }
  if (brief?.leave) {
    const at = new Date(brief.leave.at);
    items.push({
      id: "leave",
      kind: "leave",
      title: `Leave for ${brief.leave.event}`,
      start: at,
      end: at,
    });
  }
  return items.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Today's sunrise and sunset from the forecast, when it has them. */
export function skyFor(weather: WeatherData | null | undefined, now: Date): Sky | null {
  const today = localDate(now);
  const day = weather?.daily?.find((d) => d.date === today);
  if (!day?.sunrise || !day?.sunset) return null;
  return { sunrise: new Date(day.sunrise), sunset: new Date(day.sunset) };
}

/** The next timed event that has not ended, for the sentence. */
export function nextTimed(calendar: CalendarData | null | undefined): { title: string; start: Date; inProgress: boolean } | null {
  const next = calendar?.next_event;
  if (!next) return null;
  return { title: next.title, start: new Date(next.start), inProgress: next.in_progress };
}

export interface MoneyGlance {
  /** checking minus every card (the cash position), null when no checking account is known */
  afterCards: { name: string; amount: string } | null;
  /** Firefly's budget headroom: the month's limits minus what was spent against them */
  left: string | null;
  perDay: string | null;
  daysLeft: number;
  nextBill: { name: string; amount: string; days: number } | null;
  spent: number;
  budget: number;
}

/** What is left after the cards first, then the budget plan's headroom and the daily amount until the month ends,
 *  then the next bill. Unknown stays unknown. */
export function moneyGlance(fin: FinanceSummary | null | undefined, now: Date): MoneyGlance | null {
  if (!fin) return null;
  const zoned = toZonedTime(now, TZ);
  const daysLeft = Math.max(1, differenceInCalendarDays(endOfMonth(zoned), zoned) + 1);
  const left = fin.left_to_spend;
  const leftNum = left === null ? null : Number(left);
  const perDay = leftNum === null || Number.isNaN(leftNum) ? null : String(Math.floor(leftNum / daysLeft));
  const bill = fin.bills.filter((b) => !b.paid).sort((a, b) => a.days - b.days)[0];
  const spent = Number(fin.mtd_spend);
  const checking = fin.cash?.checking ?? null;
  const afterCards = checking && fin.cash.checking_after_cards !== null ? { name: checking.name.split(" ")[0], amount: fin.cash.checking_after_cards } : null;
  return {
    afterCards,
    left,
    perDay,
    daysLeft,
    nextBill: bill ? { name: bill.name, amount: bill.amount, days: bill.days } : null,
    spent: Number.isNaN(spent) ? 0 : spent,
    budget: leftNum === null || Number.isNaN(spent) ? 0 : spent + leftNum,
  };
}

/** The first sentence of a longer reason; the rest waits on the detail page. */
export const firstSentence = (text: string) => text.split(/(?<=[.!?])\s/)[0].replace(/[.!?]$/, "");

export interface WorkoutGlance {
  answer: string;
  reason: string | null;
  verdict: "go" | "light" | "rest" | "unknown";
  /** The last weeks of lifting in one line, when Lock-In's export is there. */
  load: string | null;
  week: { date: string; label: string; done: boolean; today: boolean; future: boolean }[] | null;
  streak: number | null;
  atRisk: boolean;
}

export function workoutGlance(training: TrainingData | null | undefined, oura: OuraData | null | undefined): WorkoutGlance | null {
  if (!training && !oura?.verdict) return null;
  const v = oura?.verdict;
  const next = training?.next_session?.name ?? v?.session ?? null;
  let answer: string;
  if (training?.trained_today) answer = `Done: ${training.last_session?.name ?? "trained today"}`;
  else if (v && v.verdict !== "unknown")
    answer = v.verdict === "rest" ? "Rest today" : v.verdict === "light" ? `Go light${next ? `: ${next}` : ""}` : `${next ?? "Train"} today`;
  else answer = next ? `${next} is next` : "No session planned";
  return {
    answer,
    reason: v?.reason ? firstSentence(v.reason) : null,
    load: loadWords(v),
    verdict: v?.verdict ?? "unknown",
    week: training?.week ?? null,
    streak: training?.day_streak?.days ?? null,
    atRisk: training?.day_streak?.at_risk ?? training?.streak_risk === "at_risk",
  };
}

export interface WeightGlance {
  answer: string;
  trend: number | null;
  context: string;
  series: { x: string; y: number | null }[];
  band: [number, number] | null;
  warn: boolean;
}

export function weightGlance(withings: WithingsData | null | undefined, training: TrainingData | null | undefined): WeightGlance | null {
  const weekly = withings?.weekly_change_lb ?? training?.weight.weekly_change ?? null;
  const trend = withings?.latest?.trend_lb ?? withings?.avg7_lb ?? training?.weight.avg7 ?? null;
  if (weekly === null && trend === null) return null;
  const dir = weekly === null ? "" : weekly > 0.05 ? "Up" : weekly < -0.05 ? "Down" : "Flat";
  const answer = weekly === null ? `${trend} lb` : dir === "Flat" ? "Holding steady" : `${dir} ${Math.abs(weekly).toFixed(1)} lb a week`;
  const target = training?.weight.target_weekly_change ?? null;
  const onTrack = training?.weight.on_track ?? null;
  const context = [
    trend !== null ? `Trend ${trend.toFixed(1)} lb` : null,
    onTrack === null ? null : onTrack ? "on plan" : target !== null ? `plan is ${target > 0 ? "+" : ""}${target.toFixed(1)} lb a week` : "off plan",
  ]
    .filter(Boolean)
    .join(", ");
  const series = (withings?.series ?? []).slice(-30).map((p) => ({ x: p.date, y: p.trend_lb ?? p.weight_lb }));
  return { answer, trend, context, series, band: null, warn: onTrack === false };
}

export interface SleepGlance {
  answer: string;
  context: string;
  readiness: number | null;
  warn: boolean;
}

export function sleepGlance(oura: OuraData | null | undefined): SleepGlance | null {
  if (!oura?.has_data) return null;
  const min = oura.sleep?.night?.total_sleep_min ?? null;
  const readiness = oura.readiness?.score ?? null;
  const score = oura.sleep?.score ?? null;
  const answer = min === null ? "No sleep logged" : `${Math.floor(min / 60)} h ${Math.round(min) % 60} min`;
  const context = [
    readiness !== null ? `Readiness ${readiness}` : null,
    score !== null ? `sleep score ${score}` : null,
    oura.synced_today ? null : "ring not synced today",
  ]
    .filter(Boolean)
    .join(", ");
  return { answer, context, readiness, warn: readiness !== null && readiness < 70 };
}

export interface TrainsGlance {
  answer: string;
  context: string;
  warn: boolean;
}

/** The trains still to come: the board is read every few minutes, so one that left since is dropped here. */
export const trainsAhead = (rows: TransitData["outbound"] | undefined, now: Date) =>
  (rows ?? []).filter((d) => d.state !== "departed" && new Date(d.departs).getTime() > now.getTime() - 60_000);

export function trainsGlance(transit: TransitData | null | undefined, disruptions: number, routes: string[], now: Date): TrainsGlance | null {
  if (!transit) return null;
  const next = trainsAhead(transit.outbound, now)
    .filter((d) => d.state !== "cancelled")
    .slice(0, 2);
  const word = (d: TransitData["outbound"][number]) => (d.state === "delayed" ? `${d.delay_min} min late` : d.state === "boarding" ? "boarding" : "on time");
  const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });
  const answer = next[0] ? `${clock(next[0].departs)} ${word(next[0])}` : "No trains listed";
  const parts: string[] = [];
  if (next[1]) parts.push(`then ${clock(next[1].departs)} ${word(next[1])}`);
  parts.push(`${transit.from.name} to ${transit.to.name}`);
  if (disruptions > 0) parts.push(`${routes.join("/")} subway delayed`);
  return { answer, context: parts.join(". "), warn: next.some((d) => d.state === "delayed") || disruptions > 0 };
}

export interface TripGlance {
  title: string;
  start: Date;
  location: string | null;
  days: number;
  allDay?: boolean;
  /** Set when the trip is a planned one (the Life page's Trip card): items still to pack and where it is. */
  packLeft?: number;
  packTotal?: number;
  place?: string;
  away?: boolean;
}

/** The planned trip first (it knows packing and the place), else a flight or trip on the calendar within the window. */
export function nextTrip(calendar: CalendarData | null | undefined, now: Date, withinDays = 14, planned?: PlannedTrip | null): TripGlance | null {
  if (planned && planned.status !== "past" && planned.days_until <= withinDays) {
    return {
      title: planned.name,
      start: new Date(`${planned.starts}T00:00:00`),
      location: planned.place,
      days: Math.max(planned.days_until, 0),
      packTotal: planned.packing.total,
      packLeft: planned.packing.total - planned.packing.packed,
      place: planned.place,
      away: planned.status === "away",
    };
  }
  for (const day of calendar?.days ?? []) {
    for (const ev of day.events) {
      if (eventKind(ev) !== "travel") continue;
      const start = new Date(ev.start);
      if (start < now && new Date(ev.end) < now) continue;
      const days = differenceInCalendarDays(toZonedTime(start, TZ), toZonedTime(now, TZ));
      if (days > withinDays) return null;
      return { title: ev.title, start, location: ev.location, days: Math.max(days, 0), allDay: ev.all_day }; // under way counts as today
    }
  }
  return null;
}

export interface ComingRow {
  key: string;
  when: number;
  text: string;
  detail: string;
  to: string;
  /** The amounts are a card's terms, not a balance: the privacy toggle leaves them readable. */
  open?: boolean;
}

/** Bills, expiring credits and the next trip in one list by date. Credits on one card with one expiry fold into a row. */
export function comingUp(
  fin: FinanceSummary | null | undefined,
  benefits: BenefitsSummary | null | undefined,
  trip: ReturnType<typeof nextTrip>,
  limit = 6,
): ComingRow[] {
  const rows: ComingRow[] = [];
  for (const b of (fin?.bills ?? []).filter((b) => !b.paid && b.days <= 14)) {
    rows.push({ key: `bill:${b.id}`, when: b.days, text: `${sentence(b.name)}, ${dollars(b.amount)}`, detail: daysWords(b.days), to: "/money" });
  }
  const groups = new Map<string, NonNullable<BenefitsSummary["expiring_soon"]>>();
  for (const c of benefits?.expiring_soon ?? []) {
    const k = `${c.card}:${c.days_left}`;
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  for (const [k, list] of groups) {
    const first = list[0];
    if (list.length === 1) {
      rows.push({
        key: `credit:${k}:${first.id}`,
        when: first.days_left,
        text: `${dollars(first.remaining)} ${first.name} credit expires`,
        detail: `${daysWords(first.days_left)}, ${first.card_label}`,
        to: "/benefits",
        open: true,
      });
    } else {
      const total = list.reduce((sum, c) => sum + Number(c.remaining), 0);
      rows.push({
        key: `credit:${k}`,
        when: first.days_left,
        text: `${list.length} ${first.card_label} credits expire, ${dollars(total)} left`,
        detail: daysWords(first.days_left),
        to: "/benefits",
        open: true,
      });
    }
  }
  if (trip)
    rows.push({
      key: "trip",
      when: trip.days,
      text: trip.packLeft ? `${trip.title}, ${trip.packLeft} to pack` : trip.title,
      detail: `${trip.away ? "on now" : daysWords(trip.days)}${trip.location && trip.location !== trip.title ? `, ${trip.location}` : ""}`,
      to: "/life",
    });
  return rows.sort((a, b) => a.when - b.when).slice(0, limit);
}
