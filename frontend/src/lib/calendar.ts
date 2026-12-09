import type { CalDay, CalEvent } from "../api/types";

/** A row of the week list: a day with events, or a run of free days folded into one line so empty days take no room. */
export type DayRow = { kind: "day"; day: CalDay; events: CalEvent[] } | { kind: "free"; from: CalDay; to: CalDay };

/** The next `max` days as rows: a day with anything on it stands alone (all-day events first), consecutive free days merge. */
export function dayRows(days: CalDay[], max = 7): DayRow[] {
  const out: DayRow[] = [];
  for (const day of days.slice(0, max)) {
    if (day.events.length > 0) {
      out.push({ kind: "day", day, events: [...day.events.filter((e) => e.all_day), ...day.events.filter((e) => !e.all_day)] });
      continue;
    }
    const last = out[out.length - 1];
    if (last && last.kind === "free") last.to = day;
    else out.push({ kind: "free", from: day, to: day });
  }
  return out;
}

/** "Today", "Tomorrow to Thursday", "Friday": the label of a free run. */
export function freeLabel(row: Extract<DayRow, { kind: "free" }>): string {
  return row.from.date === row.to.date ? row.from.label : `${row.from.label} to ${row.to.label}`;
}
