import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Renewal, RenewalsData } from "../api/types";
import { dueWords } from "../lib/renewals";
import { RenewalsWidget } from "../widgets/Renewals";
import { envelope, renderWithProviders, testClient } from "./helpers";

const row = (over: Partial<Renewal>): Renewal => ({
  id: 1,
  key: null,
  name: "Lease ends",
  due: "2027-01-09",
  every_months: 12,
  note: "Give notice sixty days before, or renew",
  url: null,
  unsure: false,
  done: false,
  renewed_at: null,
  days_until: 12,
  status: "urgent",
  ...over,
});

const data: RenewalsData = {
  items: [
    row({}),
    row({ id: 2, name: "Passport", due: "2031-06-01", days_until: 1616, status: "ok", unsure: true, every_months: 120, note: "" }),
    row({ id: 3, name: "Send the form", due: "2026-12-20", days_until: -8, status: "done", done: true, every_months: 0, renewed_at: "2026-12-21T10:00:00Z" }),
  ],
  counts: { overdue: 0, urgent: 1, soon: 0, unsure: 1 },
  today: "2026-12-28",
};

describe("documents and renewals", () => {
  it("words", () => {
    expect(dueWords(row({ days_until: 0 }))).toBe("today");
    expect(dueWords(row({ days_until: -1 }))).toBe("1 day ago");
    expect(dueWords(row({ days_until: 400 }))).toBe("in 13 months");
    expect(dueWords(row({ done: true }))).toBe("done");
  });

  it("lists the rows with their state, opens one in place, and Renewed posts", async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => {
      if (String(url).endsWith("/renew"))
        return new Response(JSON.stringify({ ok: true, item: row({ due: "2028-01-09", days_until: 377, status: "ok" }) }), { status: 200 });
      return new Response(JSON.stringify(envelope("renewals", data)), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const qc = testClient();
    qc.setQueryData(["renewals"], envelope("renewals", data));
    renderWithProviders(<RenewalsWidget readOnly={false} />, qc);
    expect(screen.getByText("Documents and renewals")).toBeTruthy();
    expect(screen.getByText("1 to renew this month · 1 date unsure")).toBeTruthy();
    expect(screen.getByText("This month")).toBeTruthy();
    expect(screen.getByText("date unsure")).toBeTruthy();
    expect(screen.getByText("Done")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Lease ends: open"));
    expect(screen.getByText("Give notice sixty days before, or renew")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Lease ends: renewed"));
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/api/renewals/1/renew"))).toBe(true));
    expect(screen.queryByLabelText("Passport: renewed")).toBeTruthy();
    expect(screen.queryByLabelText("Send the form: done")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("read-only shows no buttons", () => {
    const qc = testClient();
    qc.setQueryData(["renewals"], envelope("renewals", data));
    renderWithProviders(<RenewalsWidget readOnly />, qc);
    expect(screen.queryByText("Add a renewal")).toBeNull();
    expect(screen.queryByLabelText("Lease ends: renewed")).toBeNull();
  });

  it("keeps a guess a guess when only the note changes, and settles it when the date does", async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
      async (_url, init) =>
        new Response(JSON.stringify(init?.method === "PATCH" ? { detail: "name is taken" } : envelope("renewals", data)), {
          status: init?.method === "PATCH" ? 400 : 200,
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const qc = testClient();
    qc.setQueryData(["renewals"], envelope("renewals", data));
    renderWithProviders(<RenewalsWidget readOnly={false} />, qc);
    const sent = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH").map(([, init]) => JSON.parse(String(init!.body)) as Renewal);
    fireEvent.click(screen.getByLabelText("Passport: open"));
    fireEvent.click(screen.getByLabelText("Passport: edit"));
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "in the drawer" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ note: "in the drawer", unsure: true });
    expect((await screen.findByRole("alert")).textContent).toContain("name is taken");
    fireEvent.change(screen.getByLabelText("Due"), { target: { value: "2031-08-09" } });
    expect((screen.getByLabelText("The date is still a guess") as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toMatchObject({ due: "2031-08-09", unsure: false });
    vi.unstubAllGlobals();
  });
});
