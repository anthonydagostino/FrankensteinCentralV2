import type { Envelope } from "../../api/types";

/** Every tile is in exactly one of these states; the chrome shows the state with a word and an icon, never color alone. */
export type TileState = "loading" | "empty" | "normal" | "warning" | "urgent" | "stale" | "offline" | "error";

/** The life areas. Each keeps its color everywhere: icon, key chart mark, selected state. */
export type Area = "schedule" | "money" | "health" | "travel" | "systems";

export const AREA_TEXT: Record<Area, string> = {
  schedule: "text-schedule",
  money: "text-money",
  health: "text-health",
  travel: "text-travel",
  systems: "text-systems",
};
export const AREA_BG: Record<Area, string> = {
  schedule: "bg-schedule",
  money: "bg-money",
  health: "bg-health",
  travel: "bg-travel",
  systems: "bg-systems",
};
export const AREA_TINT: Record<Area, string> = {
  schedule: "bg-schedule/10",
  money: "bg-money/10",
  health: "bg-health/10",
  travel: "bg-travel/10",
  systems: "bg-systems/10",
};

/** How old a reading may be before the tile says "Updated 3 hours ago" instead of nothing. */
const STALE_AFTER_MS = 60 * 60 * 1000;

export interface Reading {
  state: TileState;
  /** What failed, in plain words, for the error and offline states. */
  problem: string | null;
  /** When the data was last good, for the stale note. */
  updatedAt: string | null;
}

/** Derives the chrome state from a module envelope query. The caller may raise it to warning or urgent from the data. */
export function readEnvelope(
  q: { isLoading: boolean; isError: boolean; error: unknown; data?: Envelope<unknown> | undefined },
  options: { empty?: boolean; now?: Date } = {},
): Reading {
  const env = q.data;
  if (q.isLoading && !env) return { state: "loading", problem: null, updatedAt: null };
  if (q.isError && !env) {
    const message = q.error instanceof Error ? q.error.message : "";
    const offline = /network|fetch|load failed/i.test(message);
    return { state: offline ? "offline" : "error", problem: offline ? "The dashboard could not be reached" : message || "The request failed", updatedAt: null };
  }
  if (!env) return { state: "loading", problem: null, updatedAt: null };
  if (env.status === "disabled" || !env.configured) return { state: "empty", problem: env.error, updatedAt: env.fetched_at };
  if (env.data === null) {
    const first = env.status === "error" && env.fetched_at === null;
    return { state: first ? "loading" : "error", problem: env.error ?? "No data came back", updatedAt: env.fetched_at };
  }
  if (env.status === "error") return { state: "stale", problem: env.error, updatedAt: env.fetched_at };
  if (options.empty) return { state: "empty", problem: null, updatedAt: env.fetched_at };
  const age = env.fetched_at ? (options.now ?? new Date()).getTime() - new Date(env.fetched_at).getTime() : 0;
  if (env.stale || env.status === "degraded" || age > STALE_AFTER_MS) return { state: "stale", problem: env.error, updatedAt: env.fetched_at };
  return { state: "normal", problem: null, updatedAt: env.fetched_at };
}

/** The word that goes with the state icon. Healthy is quiet: normal has no word at all. */
export const STATE_WORD: Record<TileState, string> = {
  loading: "Loading",
  empty: "Not set up",
  normal: "",
  warning: "Check",
  urgent: "Needs you",
  stale: "Stale",
  offline: "Offline",
  error: "Failed",
};
