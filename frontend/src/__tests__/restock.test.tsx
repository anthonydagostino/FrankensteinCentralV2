import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { RestockData } from "../api/types";
import { RestockWidget } from "../widgets/Restock";
import { envelope, renderWithProviders, testClient } from "./helpers";

const data: RestockData = {
  items: [
    {
      key: "GNC OCEAN",
      name: "Creatine and protein",
      merchant: "GNC",
      category: "Supplements",
      interval_days: 41,
      interval_words: "about every 6 weeks",
      steady: true,
      occurrences: 9,
      last_bought: "2026-11-28",
      ticked: false,
      next_due: "2027-01-08",
      days_until: 5,
      amount: "61.20",
      amount_avg: "58.40",
      status: "due",
      ignored: false,
      url: null,
    },
    {
      key: "CVS PHARMACY",
      name: "Toiletries",
      merchant: "CVS",
      category: "Toiletries",
      interval_days: 21,
      interval_words: "about every 3 weeks",
      steady: true,
      occurrences: 17,
      last_bought: "2026-12-01",
      ticked: false,
      next_due: "2026-12-22",
      days_until: -6,
      amount: "24.10",
      amount_avg: "27.00",
      status: "overdue",
      ignored: false,
      url: null,
    },
  ],
  totals: { count: 2, due_count: 1, overdue_count: 1, ignored_count: 0 },
  today: "2026-12-28",
};

describe("RestockWidget", () => {
  it("lists what runs out, when, and posts the tick", async () => {
    const qc = testClient();
    qc.setQueryData(["restock"], envelope("restock", data));
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
      async () => new Response(JSON.stringify({ ok: true, bought: {} }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderWithProviders(<RestockWidget readOnly={false} />, qc);
    expect(screen.getByText("Creatine and protein")).toBeTruthy();
    expect(screen.getByText(/about every 6 weeks · last Nov 28 · due about Jan 8, in 5 days/)).toBeTruthy();
    expect(screen.getByText(/was due Dec 22, 6 days ago/)).toBeTruthy();
    expect(screen.getByText("past due")).toBeTruthy();
    expect(screen.getByText(/1 past due/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Creatine and protein: bought it" }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([url]) => String(url).includes("/api/finance/restock/bought"));
      expect(call).toBeTruthy();
      expect(JSON.parse(String(call![1]?.body))).toEqual({ key: "GNC OCEAN", bought: true });
    });
    vi.unstubAllGlobals();
  });

  it("hides the tick and the eye when read only", () => {
    const qc = testClient();
    qc.setQueryData(["restock"], envelope("restock", data));
    renderWithProviders(<RestockWidget readOnly />, qc);
    expect(screen.queryByRole("button", { name: /bought it/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /hide$/ })).toBeNull();
  });

  it("shows the tick at once, and takes it back with a reason when it was not saved", async () => {
    let fail: () => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((resolve) => {
            if (init?.method === "POST") fail = () => resolve(new Response(JSON.stringify({ detail: "down" }), { status: 500 }));
            else resolve(new Response(JSON.stringify(envelope("restock", data)), { status: 200 }));
          }),
      ),
    );
    const qc = testClient();
    qc.setQueryData(["restock"], envelope("restock", data));
    renderWithProviders(<RestockWidget readOnly={false} />, qc);
    fireEvent.click(screen.getByRole("button", { name: "Toiletries: bought it" }));
    expect(await screen.findByRole("button", { name: "Toiletries: bought, take the tick back" })).toBeTruthy();
    expect(screen.getByText(/due about Jan 18, in 21 days/)).toBeTruthy();
    await waitFor(() => {
      fail();
      expect(screen.getByRole("alert").textContent).toContain("Not saved");
    });
    expect(screen.getByRole("button", { name: "Toiletries: bought it" })).toBeTruthy();
    vi.unstubAllGlobals();
  });
});
