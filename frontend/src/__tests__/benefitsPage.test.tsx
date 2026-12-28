import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { BenefitOut, BenefitsData, Envelope, UnclassifiedData } from "../api/types";
import { BenefitsPage } from "../pages/Benefits";
import { renderWithProviders, testClient, envelope } from "./helpers";

function benefits(note: string): Envelope<BenefitsData> {
  const benefit: BenefitOut = {
    id: "saks",
    name: "Saks credit",
    tracking: "matched",
    period: "half_year",
    cap: "50.00",
    enrollment_required: false,
    active_from: null,
    active_until: null,
    notes: note,
    current: null,
    history: [],
    evidence: [],
  };
  const card = {
    card: "amex_platinum",
    label: "Platinum",
    annual_fee: "895.00",
    account: null,
    captured_ytd: "0.00",
    fee_offset: 0,
    left_on_table_ytd: "0.00",
    still_available: "50.00",
    benefits: [benefit],
  };
  return envelope("benefits", { year: 2026, today: "2026-10-20", catalog_last_verified: "2026-10-01", cards: [card], expiring_soon: [], missing_credits: [] });
}

describe("BenefitsPage", () => {
  it("an open detail drawer follows the data when it changes", async () => {
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["benefits", undefined], benefits("before the override"));
    qc.setQueryData(["unclassified"], envelope<UnclassifiedData>("benefits_unclassified", { items: [], overrides: [], benefits: [] }));
    renderWithProviders(<BenefitsPage readOnly />, qc);
    fireEvent.click(screen.getByText("Saks credit"));
    expect(screen.getByText("before the override")).toBeTruthy();
    act(() => void qc.setQueryData(["benefits", undefined], benefits("after the override")));
    expect(await screen.findByText("after the override")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Close"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("marking a benefit by hand", () => {
  const period = {
    period_key: "2026-M10",
    label: "October",
    start: "2026-10-01",
    end: "2026-10-31",
    cap: "15.00",
    used: "15.00",
    pending: "0.00",
    remaining: "0.00",
    status: "used",
    days_left: 11,
    expiring_soon: false,
  };
  const withEntry = (manual_entry: string | null) => {
    const env = benefits("lands in the app");
    Object.assign(env.data!.cards[0].benefits[0], { tracking: "manual", current: { ...period, manual_entry } });
    return env;
  };

  it("an unticked credit does not mark itself used again when the box loses the focus", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") sent.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ detail: "no" }), { status: 400 });
    });
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["benefits", undefined], withEntry("15.00"));
    qc.setQueryData(["unclassified"], envelope<UnclassifiedData>("benefits_unclassified", { items: [], overrides: [], benefits: [] }));
    renderWithProviders(<BenefitsPage readOnly={false} />, qc);
    await act(async () => void qc.setQueryData(["benefits", undefined], withEntry(null)));
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>(/amount used/).value).toBe(""));
    const amount = screen.getByLabelText<HTMLInputElement>(/amount used/);
    fireEvent.focus(amount);
    fireEvent.blur(amount);
    expect(sent).toEqual([]);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(await screen.findByText("Not saved: no")).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it("opens the correction on the guess it was given, and an ignored row carries no period", async () => {
    const sent: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") sent.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true }), { status: init?.method === "POST" ? 200 : 503 });
    });
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["benefits", undefined], benefits("x"));
    const item = {
      card: "amex_gold",
      journal_id: 7,
      group_id: "7",
      date: "2026-10-05",
      amount: "10.00",
      description: "UBER ONE",
      account: "Gold",
      kind: "statement_credit",
      benefit_id: "uber_one",
      confidence: "low",
      note: null,
      suggested_pattern: "x",
    };
    const list = [
      { id: "lululemon", name: "Lululemon", card: "amex_platinum" },
      { id: "uber_one", name: "Uber One", card: "amex_gold" },
    ];
    qc.setQueryData(["unclassified"], envelope("benefits_unclassified", { items: [item], overrides: [], benefits: list }));
    renderWithProviders(<BenefitsPage readOnly={false} />, qc);
    fireEvent.click(screen.getByRole("button", { name: /reclassify|label/i }));
    expect(screen.getByLabelText<HTMLSelectElement>("Benefit").value).toBe("uber_one");
    fireEvent.change(screen.getByLabelText(/Period key/), { target: { value: "2026-M10" } });
    fireEvent.change(screen.getByLabelText("This is"), { target: { value: "ignore" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(sent[0]).toMatchObject({ classification: "ignore", benefit_id: null, period_key: null });
    vi.unstubAllGlobals();
  });

  it("an error with no data is shown with a retry", () => {
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["benefits", undefined], envelope("benefits", null, { status: "error", error: "Firefly is away" }));
    renderWithProviders(<BenefitsPage readOnly={false} />, qc);
    expect(screen.getByText("Firefly is away")).toBeTruthy();
  });
});
