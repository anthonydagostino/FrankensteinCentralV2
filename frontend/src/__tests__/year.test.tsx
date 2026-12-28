import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { YearData, YearDot, YearPlace } from "../api/types";
import { YearCard } from "../ui/pages/money/Year";
import { envelope, renderWithProviders, testClient } from "./helpers";

const dots = (moved: number[], to: number): YearDot[] =>
  Array.from({ length: 12 }, (_, i) => (i > to ? "ahead" : moved.includes(i) ? "moved" : i === to ? "open" : "skipped"));
const place = (name: string, kind: YearPlace["kind"], total: string, moved: number[], over: Partial<YearPlace> = {}): YearPlace => ({
  name,
  kind,
  tracked: true,
  reason: null,
  holds_pots: false,
  total,
  projected: total,
  months_moved: moved.length,
  months_skipped: 4 - moved.length,
  dots: dots(moved, 4),
  ...over,
});
const base: YearData = {
  year: 2027,
  years: [2027],
  as_of: "2027-05-10",
  closed: false,
  just_started: false,
  first_pay: "2027-01-15",
  earned: {
    total: "40000.00",
    checks: 9,
    lumps: 1,
    lumps_total: "3800.00",
    lumps_tracked: true,
    projected: "115400.00",
    checks_ahead: 17,
    lumps_ahead: 2,
    check: "4000.00",
  },
  kept: { total: "18800.00", pct: 47, projected: "68000.00", not_tracked: ["Brokerage"] },
  net_worth: { change: "12000.00", since: "2027-03-03", from_start: false, projected: "73400.00" },
  months: Array.from({ length: 12 }, (_, i) => ({
    month: `2027-${String(i + 1).padStart(2, "0")}`,
    end: i === 4 ? "2027-05-10" : `2027-${String(i + 1).padStart(2, "0")}-28`,
    earned: i <= 4 ? String((i + 1) * 8000) : null,
    kept: i <= 4 ? String((i + 1) * 3760) : null,
    earned_projected: i >= 4 ? String(40000 + (i - 4) * 10000) : null,
    kept_projected: i >= 4 ? String(18800 + (i - 4) * 7000) : null,
    checks: 2,
    checks_ahead: 0,
  })),
  where: {
    bills: { amount: "16000.00", pct: 40 },
    spend: { amount: "4000.00", pct: 10 },
    set_aside: { amount: "1200.00", pct: 3 },
    savings: { amount: "17600.00", pct: 44 },
    unmatched: { amount: "321.00", pct: 1 },
    unmatched_count: 7,
    from_pots: "700.00",
  },
  places: [
    place("HYSA (Marcus)", "savings", "17600.00", [0, 1, 2, 3], { holds_pots: true, projected: "24000.00" }),
    place("Brokerage", "savings", "0", [], {
      tracked: false,
      reason: "no account named in the plan",
      total: null,
      projected: null,
      months_moved: null,
      months_skipped: null,
      dots: [],
    }),
    place("Trips", "pot", "900.00", [0, 1, 3], { projected: "3000.00" }),
    place("Gifts", "pot", "300.00", [0], { projected: "600.00" }),
  ],
  pots_unbacked: "0.00",
  accounts: ["Marcus Savings"],
};

function mount(answers: Record<string, YearData>, blurred = false) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const key = new URL(String(input), "http://x").searchParams.get("year") ?? "now";
      return new Response(JSON.stringify(envelope("finance", answers[key])), { status: 200 });
    }),
  );
  return renderWithProviders(<YearCard />, testClient(), { blurred });
}
afterEach(() => vi.unstubAllGlobals());
const card = () => screen.findByRole("region", { name: "The year" });

describe("the year card", () => {
  it("answers with three numbers, their pace, and a projection that says it is one", async () => {
    mount({ now: base });
    const el = await card();
    await within(el).findByText("Earned");
    expect(el.textContent).toContain("Earned$40,000on track for $115,400 by Dec 31");
    expect(el.textContent).toContain("Kept$18,80047 percent of take-home kept, on track for $68,000 by Dec 31, without Brokerage");
    expect(el.textContent).toContain("since the first snapshot, Mar 3");
    expect(el.textContent).toContain(
      "ProjectionAt this pace you end 2027 with about $24,000 more in HYSA (Marcus), $3,600 in the pots, and net worth around $73,400.",
    );
    expect(el.textContent).toContain("Brokerage is not tracked, so it is left out.");
  });

  it("opens both rows in place, closed by default, and never shows an untracked account as zero", async () => {
    mount({ now: base });
    const el = await card();
    const where = await within(el).findByRole("button", { name: "Where it went" });
    expect(where.getAttribute("aria-expanded")).toBe("false");
    expect(within(el).queryByText("Matched no line")).toBeNull();
    fireEvent.click(where);
    expect(within(el).getByText("Matched no line").closest("li")?.textContent).toBe("Matched no line7 charges$3211%");
    expect(within(el).getByText("Bills").closest("li")?.textContent).toBe("Bills$16,00040%");
    fireEvent.click(within(el).getByRole("button", { name: "Kept, by place" }));
    expect(within(el).getByText("Brokerage").closest("li")?.textContent).toContain("not trackedNo account named in the plan");
    expect(within(el).getByText("Trips").closest("li")?.textContent).toContain("3 months moved, 1 skipped");
    expect(within(el).getByRole("img", { name: "Trips: Jan moved, Feb moved, Mar skipped, Apr moved, May not moved yet" }).children).toHaveLength(12);
  });

  it("reads any month from the chart with the arrow keys, and marks the first pay date", async () => {
    mount({ now: base });
    const el = await card();
    const chart = await within(el).findByRole("slider");
    const figures = within(el).getByTestId("year-figures");
    expect(figures.textContent).toContain("By today, May 10Take-home $40,000Kept $18,800");
    fireEvent.keyDown(chart, { key: "End" });
    expect(figures.textContent).toContain("By the end of December, projectionTake-home $110,000Kept $67,800");
    fireEvent.keyDown(chart, { key: "Home" });
    expect(figures.textContent).toContain("By the end of JanuaryTake-home $8,000");
    expect(within(el).getByTestId("first-pay")).toBeTruthy();
    expect(within(el).getByText("First pay date, Jan 15")).toBeTruthy();
  });

  it("switches to the year that just ended and back, with no projection on it", async () => {
    const started: YearData = {
      ...base,
      as_of: "2027-01-01",
      years: [2027, 2026],
      just_started: true,
      earned: { ...base.earned, total: "0.00" },
      kept: { ...base.kept, total: "0.00", pct: null },
      net_worth: { ...base.net_worth, change: "0.00", from_start: true },
    };
    const past: YearData = {
      ...base,
      year: 2026,
      as_of: "2026-12-31",
      closed: true,
      first_pay: null,
      earned: { ...base.earned, projected: null },
      kept: { ...base.kept, projected: null },
      months: base.months.map((m) => ({
        ...m,
        month: m.month.replace("2027", "2026"),
        end: m.end.replace("2027", "2026"),
        earned: "1",
        kept: "1",
        earned_projected: null,
        kept_projected: null,
      })),
    };
    mount({ now: started, "2026": past });
    const el = await card();
    expect(await within(el).findByText("The year just started.")).toBeTruthy();
    expect(el.textContent).toContain("Earned$0");
    fireEvent.click(within(el).getByRole("button", { name: "2026" }));
    await waitFor(() => expect(el.textContent).toContain("2026, the whole year"));
    expect(el.textContent).not.toContain("Projection");
    expect(within(el).queryByTestId("earned-ahead")).toBeNull();
    fireEvent.click(within(el).getByRole("button", { name: "2026" }));
    expect(await within(el).findByText("The year just started.")).toBeTruthy();
  });

  it("blurs every amount under the privacy toggle", async () => {
    mount({ now: base }, true);
    const el = await card();
    await within(el).findByText("Earned");
    fireEvent.click(within(el).getByRole("button", { name: "Kept, by place" }));
    const bare = [...el.querySelectorAll("*")].filter((n) => n.children.length === 0 && /\$\d/.test(n.textContent ?? "") && !n.closest(".privacy-blur"));
    expect(bare).toHaveLength(0);
  });
});
