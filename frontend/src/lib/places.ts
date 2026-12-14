import { formatDateOnly } from "./format";

export function whereLine(v: { place: string; region: string | null; country: string }): string {
  return [v.place, v.region && v.region !== v.place ? v.region : null, v.country].filter(Boolean).join(", ");
}

/** "Jun 12 to 18, 2025", "Jun 12, 2025", "Mar 2 to Mar 7, 2024", or "" with no dates. */
export function whenLine(started: string | null, ended: string | null): string {
  if (!started && !ended) return "";
  if (!started || !ended || started === ended) return formatDateOnly(started ?? ended, "MMM d, yyyy");
  const sameMonth = started.slice(0, 7) === ended.slice(0, 7);
  const sameYear = started.slice(0, 4) === ended.slice(0, 4);
  if (sameMonth) return `${formatDateOnly(started, "MMM d")} to ${formatDateOnly(ended, "d, yyyy")}`;
  if (sameYear) return `${formatDateOnly(started, "MMM d")} to ${formatDateOnly(ended, "MMM d, yyyy")}`;
  return `${formatDateOnly(started, "MMM d, yyyy")} to ${formatDateOnly(ended, "MMM d, yyyy")}`;
}
