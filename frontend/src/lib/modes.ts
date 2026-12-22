import type { LucideIcon } from "lucide-react";
import { Building2, Home, Laptop, Plane, Tent, Thermometer, TreePalm } from "lucide-react";
import type { ModeData, ModeName, ModeSuggestion, OverrideUntil } from "../api/types";
import type { ChipTone } from "../components/Bars";
import { TZ } from "./format";

export const MODE_LABEL: Record<ModeName, string> = {
  HOME: "Home",
  OFFICE: "Office",
  WFH: "Working from home",
  WORK_TRAVEL: "Work travel",
  WEEKEND_AWAY: "Weekend away",
  VACATION: "Vacation",
  SICK: "Sick",
};

export const MODE_ICON: Record<ModeName, LucideIcon> = {
  HOME: Home,
  OFFICE: Building2,
  WFH: Laptop,
  WORK_TRAVEL: Plane,
  WEEKEND_AWAY: Tent,
  VACATION: TreePalm,
  SICK: Thermometer,
};

/** Color says how the mode was chosen, not which mode: by hand is accent, a rule is quiet, sick is the one warning. */
export function modeTone(data: Pick<ModeData, "mode" | "source">): ChipTone {
  if (data.mode === "SICK") return "warn";
  if (data.source === "manual") return "good";
  if (data.source === "calendar" || data.source === "location") return "info";
  return "neutral";
}

/** "Office: arrived at 8:52 AM" */
export function badgeText(data: Pick<ModeData, "mode" | "reason">): string {
  return `${MODE_LABEL[data.mode]}: ${data.reason}`;
}

export const EXPIRY_OPTIONS: { key: OverrideUntil; label: string }[] = [
  { key: "4h", label: "4 hours" },
  { key: "end_of_day", label: "End of day" },
  { key: "date", label: "Until a date" },
  { key: "until_cleared", label: "Until cleared" },
];

/** The expiry a mode gets when none was chosen: SICK runs to the end of the day, everything else four hours. */
export function defaultExpiry(mode: ModeName): OverrideUntil {
  return mode === "SICK" ? "end_of_day" : "4h";
}

/** "Flight to Lisbon, Jan 15 to Jan 18" for a span, "Flight to Lisbon, Jan 15" for one day. */
export function suggestionText(s: ModeSuggestion): string {
  const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: s.all_day ? "UTC" : TZ });
  const first = s.all_day ? fmt(s.start.slice(0, 10) + "T12:00:00Z") : fmt(s.start);
  const last = fmt(s.through + "T12:00:00Z");
  return first === last ? `${s.title}, ${first}` : `${s.title}, ${first} to ${last}`;
}
