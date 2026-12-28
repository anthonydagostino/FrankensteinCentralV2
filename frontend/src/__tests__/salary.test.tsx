import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SalaryData, SalaryEntry } from "../api/types";
import { changeWords, draftReady, draftToInput, monthWords, partsWords } from "../lib/salary";
import { SalaryWidget } from "../widgets/Salary";
import { envelope, renderWithProviders, testClient } from "./helpers";

const entry = (over: Partial<SalaryEntry>): SalaryEntry => ({
  id: 1,
  starts: "2024-07-01",
  base: "76380",
  bonus: "0",
  equity: "0",
  stipend: "0",
  age: 22,
  note: "",
  created_at: "2026-11-21T00:00:00Z",
  total: "76380",
  change: null,
  change_pct: null,
  ...over,
});
const first = entry({});
const now = entry({
  id: 2,
  starts: "2026-02-01",
  base: "90939",
  stipend: "18000",
  age: 24,
  note: "Housing stipend on top",
  total: "108939",
  change: "24076",
  change_pct: 28.4,
});
const next = entry({
  id: 3,
  starts: "2027-02-01",
  base: "175000",
  bonus: "10000",
  equity: "70000",
  age: 25,
  note: "New role",
  total: "255000",
  change: "146061",
  change_pct: 134.1,
});
const data: SalaryData = { entries: [first, now, next], current: now, next, since_first: { from: "2024-07-01", change_pct: 42.6, years: 1.6 } };

function mount(readOnly = false) {
  const qc = testClient();
  qc.setQueryData(["salary"], envelope("salary", data));
  renderWithProviders(<SalaryWidget readOnly={readOnly} />, qc);
  return qc;
}

describe("salary words", () => {
  it("says the month, the parts and the change", () => {
    expect(monthWords("2027-02-01")).toBe("February 2027");
    expect(partsWords(first)).toBe("base only");
    expect(partsWords(next)).toBe("base plus $10,000 bonus, $70,000 equity");
    expect(partsWords(now)).toBe("base plus $18,000 stipend");
    expect(changeWords(first)).toBe("");
    expect(changeWords(next)).toBe("+134.1%");
    expect(changeWords(entry({ change_pct: -5 }))).toBe("-5.0%");
  });
  it("turns the form into a request and knows when it is ready", () => {
    const d = { starts: "2028-02", base: "$200,000", bonus: "", equity: "80000", stipend: "", age: "26", note: " Refresh " };
    expect(draftReady(d)).toBe(true);
    expect(draftReady({ ...d, starts: "" })).toBe(false);
    expect(draftReady({ ...d, base: "", equity: "" })).toBe(false);
    expect(draftToInput(d)).toEqual({ starts: "2028-02", base: "200000", bonus: "0", equity: "80000", stipend: "0", age: 26, note: "Refresh" });
  });
});

describe("Salary card", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("shows the current total, what comes next and every step", () => {
    mount();
    expect(screen.getAllByText("$108,939").length).toBeGreaterThan(0);
    expect(screen.getByText("a year since February 2026, base plus $18,000 stipend")).toBeTruthy();
    expect(screen.getByText("+43% in 1.6 years")).toBeTruthy();
    expect(screen.getByLabelText("Next step").textContent).toContain("From February 2027: $255,000 (+134.1%)");
    expect(screen.getByText("July 2024")).toBeTruthy();
    expect(screen.getByText("+28.4%")).toBeTruthy();
    expect(screen.getByText("now")).toBeTruthy();
  });
  it("adds a raise from the form and deletes after a confirm", async () => {
    const calls: { url: string; method?: string; body?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, method: init?.method, body: init?.body as string | undefined });
        if (init?.method) return new Response(JSON.stringify({ ok: true, entry: next }), { status: 200 });
        return new Response(JSON.stringify(envelope("salary", data)), { status: 200 });
      }),
    );
    const qc = mount();
    fireEvent.click(screen.getByRole("button", { name: "Add a raise or offer" }));
    fireEvent.change(screen.getByLabelText("Month it starts"), { target: { value: "2028-02" } });
    fireEvent.change(screen.getByLabelText("Base per year"), { target: { value: "200,000" } });
    fireEvent.change(screen.getByLabelText("Age"), { target: { value: "26" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.some((c) => c.url === "/api/salary" && c.method === "POST")).toBe(true));
    expect(JSON.parse(calls.find((c) => c.method === "POST")!.body!)).toMatchObject({ starts: "2028-02", base: "200000", age: 26 });
    fireEvent.click(screen.getByRole("button", { name: "Delete July 2024" }));
    expect(screen.getByText("Delete July 2024?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    // the row goes at once, the request follows
    expect(qc.getQueryData<{ data: SalaryData }>(["salary"])!.data.entries.map((e) => e.id)).toEqual([2, 3]);
    await waitFor(() => expect(calls.some((c) => c.url === "/api/salary/1" && c.method === "DELETE")).toBe(true));
  });
  it("keeps the form and says why when a save fails, and asks for a real age", async () => {
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) =>
      init?.method ? new Response(JSON.stringify({ detail: "that month is taken" }), { status: 409 }) : new Response(JSON.stringify(envelope("salary", data))),
    );
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Add a raise or offer" }));
    fireEvent.change(screen.getByLabelText("Month it starts"), { target: { value: "2028-02" } });
    fireEvent.change(screen.getByLabelText("Base per year"), { target: { value: "200000" } });
    fireEvent.change(screen.getByLabelText("Age"), { target: { value: "twenty" } });
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save" });
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Age"), { target: { value: "26" } });
    fireEvent.click(save);
    expect((await screen.findByRole("alert")).textContent).toContain("that month is taken");
  });
  it("edits in place", async () => {
    const calls: { url: string; method?: string; body?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, method: init?.method, body: init?.body as string | undefined });
        if (init?.method) return new Response(JSON.stringify({ ok: true, entry: next }), { status: 200 });
        return new Response(JSON.stringify(envelope("salary", data)), { status: 200 });
      }),
    );
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Edit February 2027" }));
    const bonus = screen.getByLabelText("Sign-on bonus per year") as HTMLInputElement;
    expect(bonus.value).toBe("10000");
    fireEvent.change(bonus, { target: { value: "15000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.some((c) => c.url === "/api/salary/3" && c.method === "PATCH")).toBe(true));
    expect(JSON.parse(calls.find((c) => c.method === "PATCH")!.body!)).toMatchObject({ bonus: "15000", base: "175000", starts: "2027-02" });
  });
  it("hides the controls in the read only session", () => {
    mount(true);
    expect(screen.queryByRole("button", { name: "Add a raise or offer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit February 2027" })).toBeNull();
  });
});
