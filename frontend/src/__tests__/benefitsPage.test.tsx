import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { BenefitOut, BenefitsData, Envelope, UnclassifiedData } from "../api/types";
import { PrivacyProvider } from "../lib/privacy";
import { BenefitsPage } from "../pages/Benefits";

function envelope<T>(module: string, data: T): Envelope<T> {
  return { module, status: "ok", configured: true, fetched_at: "2026-10-20T14:00:00Z", stale: false, error: null, data, setup_hint: null };
}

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
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(["benefits", undefined], benefits("before the override"));
    qc.setQueryData(["unclassified"], envelope<UnclassifiedData>("benefits_unclassified", { items: [], overrides: [], benefits: [] }));
    render(
      <QueryClientProvider client={qc}>
        <PrivacyProvider initial={false}>
          <BenefitsPage readOnly />
        </PrivacyProvider>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByText("Saks credit"));
    expect(screen.getByText("before the override")).toBeTruthy();
    act(() => void qc.setQueryData(["benefits", undefined], benefits("after the override")));
    expect(await screen.findByText("after the override")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Close"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
