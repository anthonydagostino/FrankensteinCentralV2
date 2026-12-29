import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { SubscriptionItem, SubscriptionsData } from "../api/types";
import { creepWords } from "../lib/subscriptions";
import { SubscriptionsWidget } from "../widgets/Subscriptions";
import { envelope, renderWithProviders, testClient } from "./helpers";

const row = (over: Partial<SubscriptionItem>): SubscriptionItem => ({
  key: "NETFLIX",
  name: "NETFLIX.COM",
  merchant: "Netflix",
  category: "Subscriptions",
  cadence: "monthly",
  amount: "17.99",
  annual_cost: "215.88",
  monthly_cost: "17.99",
  total_paid: "155.40",
  first_seen: "2026-01-03",
  last_seen: "2026-12-03",
  next_expected: "2027-01-02",
  occurrences: 12,
  variable: false,
  first_amount: "15.49",
  creep_year: "30.00",
  creep_since: "2026-09-03",
  price_history: [
    { date: "2026-01-03", amount: "15.49" },
    { date: "2026-09-03", amount: "17.99" },
  ],
  decision: null,
  by: null,
  days_to: null,
  note: null,
  charged_after: false,
  url: null,
  ...over,
});

const data: SubscriptionsData = {
  items: [
    row({}),
    row({
      key: "SPOTIFY",
      name: "SPOTIFY USA",
      amount: "11.99",
      annual_cost: "143.88",
      first_amount: "11.99",
      creep_year: "0.00",
      creep_since: null,
      price_history: [{ date: "2026-01-09", amount: "11.99" }],
      decision: "cancel",
      by: "2027-01-05",
      days_to: 8,
    }),
    row({
      key: "ICLOUD",
      name: "APPLE.COM/BILL 2.99",
      amount: "2.99",
      annual_cost: "35.88",
      first_amount: "2.99",
      creep_year: "0.00",
      creep_since: null,
      decision: "keep",
    }),
  ],
  totals: { count: 3, annual_total: "395.64", creep_total: "30.00", creep_count: 1, undecided: 1, keep: 1, cancel: 1, cancel_saves: "143.88" },
  today: "2026-12-28",
};

describe("subscription audit", () => {
  it("words the creep", () => {
    expect(creepWords(data.items[0])).toBe("up $2.50 a month since Sep 3, $30 a year");
    expect(creepWords(data.items[1])).toBeNull();
  });

  it("lists by yearly cost with creep and decisions, opens in place, and Keep posts", async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => {
      if (String(url).endsWith("/decide")) return new Response(JSON.stringify({ ok: true, decision: { decision: "keep" } }), { status: 200 });
      return new Response(JSON.stringify(envelope("subscriptions", data)), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const qc = testClient();
    qc.setQueryData(["subscriptions"], envelope("subscriptions", data));
    renderWithProviders(<SubscriptionsWidget readOnly={false} />, qc);
    expect(screen.getByText("Subscription audit")).toBeTruthy();
    expect(screen.getByText("3 subscriptions")).toBeTruthy();
    expect(screen.getByText("creep")).toBeTruthy();
    expect(screen.getByText("cancel by Jan 5")).toBeTruthy();
    expect(screen.getByText("keep")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("NETFLIX.COM: open"));
    expect(screen.getByText(/Price up \$2\.50 a month since Sep 3/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText("NETFLIX.COM: keep"));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/api/finance/subscriptions/decide"));
      expect(call).toBeTruthy();
      expect(JSON.parse(String(call![1]?.body))).toEqual({ key: "NETFLIX", decision: "keep" });
    });
    // the cancel form opens in place with the next charge as the default day
    fireEvent.click(screen.getByLabelText("NETFLIX.COM: cancel by"));
    expect((screen.getByLabelText("Cancel by") as HTMLInputElement).value).toBe("2027-01-02");
    vi.unstubAllGlobals();
  });

  it("read-only shows no buttons", () => {
    const qc = testClient();
    qc.setQueryData(["subscriptions"], envelope("subscriptions", data));
    renderWithProviders(<SubscriptionsWidget readOnly />, qc);
    fireEvent.click(screen.getByLabelText("NETFLIX.COM: open"));
    expect(screen.queryByLabelText("NETFLIX.COM: keep")).toBeNull();
  });
});
