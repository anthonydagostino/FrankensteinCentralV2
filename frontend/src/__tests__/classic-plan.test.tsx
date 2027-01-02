import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FinanceSummary } from "../api/types";
import { FinanceBody } from "../widgets/Finance";
import { renderWithProviders, testClient, envelope as env } from "./helpers";

const finance = {
  currency: "USD",
  firefly_version: "6",
  net_worth: "25310.55",
  mtd_spend: "1840.00",
  last_month_same_day: "1600.00",
  pace: "ahead",
  pace_pct: 15.4,
  left_to_spend: null,
  earned_mtd: null,
  bills_unpaid: null,
  daily_spend: [],
  categories: [],
  budgets: [{ id: "b1", name: "Food", limit: "120.00", spent: "0.00", pct: 0, level: "ok" }],
  bills: [],
  accounts: { assets: [], credit_cards: [], liabilities: [] },
  cash: {
    checking: { id: "1", name: "Santander", balance: "4000.00" },
    savings: { id: "2", name: "Marcus", balance: "18000.00" },
    cards: [],
    cards_owed: "0.00",
    from_savings: "0.00",
    cards_on_checking: "0.00",
    checking_after_cards: "4000.00",
    checking_left: "4000.00",
    cards_after_checking: "0.00",
    savings_after: "18000.00",
    payments_due: "0.00",
    payments: [],
    marks: [],
    open_marks: 0,
    words: "",
    as_of: "2026-12-22",
  },
  freshness: { newest_transaction: "2026-12-21", hours_since: 20, stale: false, stale_after_hours: 48, per_account: [] },
  links: {},
  privacy_default: false,
} as unknown as FinanceSummary;

const paycheck = env("finance", {
  saved: false,
  plan: { every: "biweekly", anchor: "2026-12-04", match: "(?i)payroll", lines: [], savings: [], quarterly: [], quarterly_note: "" },
  configured: true,
  every: "biweekly",
  month: { start: "2026-12-01", end: "2026-12-31", days_left: 9, name: "December", key: "2026-12" },
  checks: { rows: [], expected: 2, landed: 2, income: "8080.00", projected_income: "8080.00", first_pay: "2026-12-04", before_start: false, next_pay: null },
  lines: [
    { name: "Rent", group: "fixed", monthly: "4000.00", spent: "4000.00", left: "0.00", pct: 100, count: 1, status: "paid", note: "" },
    { name: "Groceries", group: "envelope", monthly: "250.00", spent: "90.00", left: "160.00", pct: 36, count: 3, status: "ok", note: "" },
  ],
  totals: {
    bills: "4000.00",
    set_aside: "0.00",
    set_aside_moved: "0.00",
    planned: "250.00",
    spent: "90.00",
    left: "160.00",
    unplanned: "0.00",
    unplanned_count: 0,
    to_savings: "3830.00",
    projected: false,
  },
  savings: [{ name: "HYSA", amount: "3830.00", note: "", rest: true }],
  quarterly: { lines: [], total: "0.00", quarter_ends: "2026-12-31", note: "" },
  words: "",
  as_of: "2026-12-22T12:00:00Z",
});

describe("the classic Finances card", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const body = url.includes("/api/finance/paycheck") ? paycheck : env("finance", null);
        return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("shows the month's plan in place of Firefly's budgets", async () => {
    renderWithProviders(<FinanceBody data={finance} syncEnabled={false} />, testClient());
    const card = await screen.findByRole("region", { name: "December's plan" });
    expect(within(card).getByText("Groceries").closest("li")?.textContent).toContain("$160 left");
    expect(within(card).getByText("Checks in").closest("li")?.textContent).toContain("$8,080");
    expect(screen.queryByText("Budgets this month")).toBeNull();
    expect(screen.queryByText("Food")).toBeNull();
  });

  it("shows a card payment that has not come off checking yet", async () => {
    const cash = { ...finance.cash, payments_due: "400.00", payments: [{ journal_id: 9, date: "2026-12-28", amount: "400.00", card: "Amex Gold" }] };
    renderWithProviders(<FinanceBody data={{ ...finance, cash }} syncEnabled={false} />, testClient());
    const card = await screen.findByRole("region", { name: "Cash position" });
    const row = within(card).getByText("Card payments still to come off Santander");
    expect(row.parentElement?.textContent).toContain("$400.00");
    expect(within(card).getByText("Amex Gold Dec 28")).toBeTruthy();
  });
});
