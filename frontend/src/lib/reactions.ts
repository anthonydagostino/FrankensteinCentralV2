import type { ModeReaction, WorkoutHint } from "../api/types";
import type { SectionKey } from "./sections";

export interface Tile<T> {
  key: string;
  node: T;
}

/**
 * Apply the mode's row to one column of tiles: hidden ones go, the ones the mode lists come first in its order,
 * the rest keep their place. With no row (mode not loaded yet) the column is returned as is, so the page never
 * waits on the mode.
 */
export function arrange<T>(tiles: Tile<T>[], reaction: ModeReaction | undefined): Tile<T>[] {
  if (!reaction) return tiles;
  const hidden = new Set(reaction.hidden);
  const rank = new Map(reaction.tiles.map((t, i) => [t, i]));
  return tiles
    .filter((t) => !hidden.has(t.key))
    .map((t, i) => ({ t, i, r: rank.has(t.key) ? rank.get(t.key)! : Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.t);
}

export const WORKOUT_HINT_TEXT: Record<WorkoutHint, string> = {
  normal: "",
  evening: "Evening session after the office.",
  midday: "Midday slot, you are home.",
  hotel: "Hotel workout: bodyweight or whatever the hotel gym has.",
  paused: "Workout paused while you are sick.",
};

/** The tiles a mode asks for that the dashboard does not have yet, as one readable line, or null. */
export function missingText(reaction: ModeReaction | undefined): string | null {
  if (!reaction || reaction.missing.length === 0) return null;
  return `Not built yet for this mode: ${reaction.missing.join(", ")}.`;
}

/** The tiles each dashboard section holds, so a section can be hidden when the mode hides all of them. */
export const SECTION_TILES: Record<SectionKey, string[]> = {
  today: ["attention", "weekly", "brief", "tasks", "calendar", "weather", "subway", "milestones"],
  money: ["finance", "recurring", "restock", "subscriptions", "cards", "benefits", "salary"],
  body: ["training", "fitness", "oura", "withings"],
  life: ["trip", "globe", "plex", "bucket", "renewals", "character"],
  home: ["containers", "vault", "health", "homelab", "smarthome", "energy"],
};

/** Whether the mode leaves anything of a section on the page. With no row (mode not loaded yet) every section shows. */
export function sectionVisible(key: SectionKey, reaction: ModeReaction | undefined): boolean {
  if (!reaction) return true;
  const hidden = new Set(reaction.hidden);
  return SECTION_TILES[key].some((t) => !hidden.has(t));
}
