import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { MilestonesData } from "../api/types";
import { PrivacyContext } from "../lib/privacyContext";
import { MilestonesWidget } from "../widgets/Milestones";
import { envelope, renderWithProviders, testClient } from "./helpers";

const data: MilestonesData = {
  reached: [
    { kind: "net_worth", id: "nw:50000", title: "Net worth passed $50k", detail: "Crossed on Dec 26.", date: "2026-12-26", value: "50000.00", new: true },
  ],
  next: [
    {
      kind: "net_worth",
      id: "nw:60000",
      title: "$60k net worth",
      detail: "$9,700 to go, about March 2027 at the last 90 days' pace.",
      date: "2027-03-10",
      value: "60000.00",
    },
    { kind: "lifting", id: "sessions:100", title: "Session 100", detail: "46 more lifts. 54 done so far.", date: null, value: 100, to_go: 46 },
  ],
  streaks: [
    { kind: "lifting", id: "weeks", title: "13 weeks in a row at 4+ lifts", detail: "2 this week so far.", date: null, value: 13 },
    { kind: "pots", id: "pot:Trips", title: "Trips: 3 months in a row", detail: "Put in every month, this month included.", date: null, value: 3 },
  ],
  new_count: 1,
  today: "2026-12-28",
};

describe("milestones", () => {
  it("shows what was crossed, what is next and the streaks, and Nice marks the new one seen", async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => {
      if (String(url).endsWith("/seen")) return new Response(JSON.stringify({ ok: true }), { status: 200 });
      return new Response(JSON.stringify(envelope("milestones", data)), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const qc = testClient();
    qc.setQueryData(["milestones"], envelope("milestones", data));
    renderWithProviders(<MilestonesWidget readOnly={false} />, qc);
    expect(screen.getByText("Net worth passed $50k")).toBeTruthy();
    expect(screen.getByText("$60k net worth")).toBeTruthy();
    expect(screen.getByText("46 more lifts. 54 done so far.")).toBeTruthy();
    expect(screen.getByText("13 weeks in a row at 4+ lifts")).toBeTruthy();
    expect(screen.getByText("Trips: 3 months in a row")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Net worth passed $50k: seen it"));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/api/milestones/seen"));
      expect(call).toBeTruthy();
      expect(JSON.parse(String(call![1]?.body))).toEqual({ id: "nw:50000" });
    });
    expect(screen.queryByLabelText("Net worth passed $50k: seen it")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("says what it needs when there is nothing to count", () => {
    const qc = testClient();
    qc.setQueryData(["milestones"], envelope("milestones", { reached: [], next: [], streaks: [], new_count: 0, today: "2026-12-28" }));
    renderWithProviders(<MilestonesWidget readOnly />, qc);
    expect(screen.getByText(/Nothing to count yet/)).toBeTruthy();
  });

  it("blurs the amounts while they are hidden, the k included", () => {
    const qc = testClient();
    qc.setQueryData(["milestones"], envelope("milestones", data));
    const { container } = renderWithProviders(
      <PrivacyContext.Provider value={{ blurred: true, toggle: () => undefined, setBlurred: () => undefined }}>
        <MilestonesWidget readOnly />
      </PrivacyContext.Provider>,
      qc,
    );
    expect([...container.querySelectorAll(".privacy-blur")].map((e) => e.textContent)).toEqual(["$50k", "$60k", "$9,700"]);
  });

  it("puts the glow back and says so when Nice was not saved", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ detail: "down" }), { status: 500 })),
    );
    const qc = testClient();
    qc.setQueryData(["milestones"], envelope("milestones", data));
    renderWithProviders(<MilestonesWidget readOnly={false} />, qc);
    fireEvent.click(screen.getByLabelText("Net worth passed $50k: seen it"));
    expect((await screen.findByRole("alert")).textContent).toContain("Not saved");
    expect(screen.getByLabelText("Net worth passed $50k: seen it")).toBeTruthy();
    vi.unstubAllGlobals();
  });
});
