import type { Envelope } from "../api/types";
import { relativeTime } from "./format";

/** Data older than this says so under the card; fresher data is silent (sixteen "Updated just now" lines said nothing). */
const QUIET_MINUTES = 10;

/** The footer line, or null when the data is fresh and the card has nothing to add. The dot's tooltip always has the age. */
export function footerText(envelope: Envelope<unknown> | undefined, now: Date): string | null {
  if (!envelope) return "Waiting for first refresh";
  if (envelope.status === "disabled") return "Not configured";
  if (!envelope.fetched_at) return "Waiting for first refresh";
  const minutes = (now.getTime() - new Date(envelope.fetched_at).getTime()) / 60_000;
  return envelope.stale || minutes >= QUIET_MINUTES ? `Updated ${relativeTime(envelope.fetched_at, now)}` : null;
}
