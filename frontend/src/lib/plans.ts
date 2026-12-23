import type { PlannedTrip } from "../api/types";
import { formatDateOnly } from "./format";

export const KIND_LABEL: Record<PlannedTrip["kind"], string> = { work: "Work trip", weekend: "Weekend away", vacation: "Vacation" };

/** "Lisbon in 17 days", "Lisbon tomorrow", "Day 3 of 7 in Lisbon", "Last day in Lisbon". */
export function tripHeadline(t: PlannedTrip): string {
  if (t.status === "away") return t.days_left === 0 ? `Last day in ${t.place}` : `Day ${t.day_of} of ${t.nights + 1} in ${t.place}`;
  if (t.days_until === 0) return `${t.name} today`;
  if (t.days_until === 1) return `${t.name} tomorrow`;
  return `${t.name} in ${t.days_until} days`;
}

/** "Jan 9 to 15, 6 nights" from the trip's dates. */
export function tripDates(t: PlannedTrip): string {
  const sameMonth = t.starts.slice(0, 7) === t.ends.slice(0, 7);
  const span =
    t.starts === t.ends ? formatDateOnly(t.starts, "MMM d") : `${formatDateOnly(t.starts, "MMM d")} to ${formatDateOnly(t.ends, sameMonth ? "d" : "MMM d")}`;
  return `${span}, ${t.nights === 0 ? "day trip" : `${t.nights} night${t.nights === 1 ? "" : "s"}`}`;
}

/** "Home Fri Jan 15, TAP 203 lands Newark 2:10 PM" */
export function homeLine(t: PlannedTrip): string {
  return `Home ${formatDateOnly(t.ends, "EEE MMM d")}${t.back ? `, ${t.back}` : ""}`;
}

/** "Lisboa, Portugal": where the place is, without repeating the place itself. */
export function wherePart(t: Pick<PlannedTrip, "place" | "region" | "country">): string {
  return [t.region && t.region !== t.place ? t.region : null, t.country && t.country !== t.place ? t.country : null].filter(Boolean).join(", ");
}
