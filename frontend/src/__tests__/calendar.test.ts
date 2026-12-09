import { describe, expect, it } from "vitest";
import type { CalDay } from "../api/types";
import { dayRows, freeLabel } from "../lib/calendar";

const ev = (id: string, all_day = false) =>
  ({
    id,
    title: id,
    start: "2026-12-11T14:00:00Z",
    end: "2026-12-11T15:00:00Z",
    all_day,
    multi_day: false,
    calendar: "personal",
    color: "#fff",
    location: null,
    description: null,
    join_url: null,
    tentative: false,
    in_progress: false,
  }) as CalDay["events"][number];

const days: CalDay[] = [
  { date: "2026-12-08", label: "Today", events: [] },
  { date: "2026-12-09", label: "Tomorrow", events: [] },
  { date: "2026-12-10", label: "Thursday", events: [] },
  { date: "2026-12-11", label: "Friday", events: [ev("park"), ev("boo", true)] },
  { date: "2026-12-12", label: "Saturday", events: [ev("santa", true)] },
  { date: "2026-12-13", label: "Sunday", events: [] },
  { date: "2026-12-14", label: "Monday", events: [] },
  { date: "2026-12-15", label: "Tuesday", events: [ev("far")] },
];

describe("dayRows", () => {
  it("folds runs of free days into one row and puts all-day events first", () => {
    const rows = dayRows(days);
    expect(rows.map((r) => (r.kind === "free" ? freeLabel(r) : r.day.label))).toEqual(["Today to Thursday", "Friday", "Saturday", "Sunday to Monday"]);
    const friday = rows[1];
    expect(friday.kind === "day" && friday.events.map((e) => e.id)).toEqual(["boo", "park"]);
    expect(dayRows(days, 1)).toEqual([{ kind: "free", from: days[0], to: days[0] }]);
    expect(freeLabel({ kind: "free", from: days[0], to: days[0] })).toBe("Today");
    expect(dayRows([])).toEqual([]);
  });
});
