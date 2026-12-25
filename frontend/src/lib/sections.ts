import type { LucideIcon } from "lucide-react";
import { Banknote, HeartPulse, Home, Sun, Compass } from "lucide-react";

/**
 * The five sections of the dashboard, in the order they sit on the page. Fixed on purpose: spatial memory only forms
 * when things stay where they were (NN/g), so nothing here is reordered by activity or by the time of day.
 *
 *   Today  the morning read: attention, brief, tasks, calendar, weather, subway
 *   Money  finances, recurring charges, the Amex cards and their benefits
 *   Body   Lock-In training, the Oura ring, the muscle map
 *   Life   places visited, the bucket list, Plex
 *   Home   the box: containers, Vaultwarden, service health
 */
export type SectionKey = "today" | "money" | "body" | "life" | "home";

export interface Section {
  key: SectionKey;
  label: string;
  icon: LucideIcon;
  /** The keyboard shortcut (1 to 5) that jumps to it. */
  shortcut: string;
}

export const SECTIONS: Section[] = [
  { key: "today", label: "Today", icon: Sun, shortcut: "1" },
  { key: "money", label: "Money", icon: Banknote, shortcut: "2" },
  { key: "body", label: "Body", icon: HeartPulse, shortcut: "3" },
  { key: "life", label: "Life", icon: Compass, shortcut: "4" },
  { key: "home", label: "Home", icon: Home, shortcut: "5" },
];

export const sectionId = (key: SectionKey) => `section-${key}`;

/** The section whose heading is nearest above the reading line (a third of the way down), or the first. */
export function activeSection(tops: { key: SectionKey; top: number }[], line: number): SectionKey {
  let active: SectionKey = tops[0]?.key ?? "today";
  for (const { key, top } of tops) if (top <= line) active = key;
  return active;
}
