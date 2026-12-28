import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AttentionItem } from "../api/types";
import { attentionClass, briefHue } from "../lib/ui";
import { AttentionStrip } from "../widgets/Attention";
import { renderWithProviders, testClient } from "./helpers";

const items: AttentionItem[] = [
  {
    severity: "warning",
    icon: "receipt",
    title: "Netflix went up to $17.99",
    detail: "Was $15.49 per month",
    link: "/finance",
    source: "recurring",
    time: null,
    id: "i1",
    dismissable: true,
  },
  {
    severity: "critical",
    icon: "cloud-lightning",
    title: "Tornado Warning",
    detail: "until 5 PM",
    link: null,
    source: "weather",
    time: null,
    id: "i2",
    dismissable: false,
  },
];

describe("AttentionStrip", () => {
  it("blurs money sources only when privacy is on", () => {
    const qc = testClient();
    qc.setQueryData(["attention", undefined], {
      module: "attention",
      status: "ok",
      configured: true,
      fetched_at: null,
      stale: false,
      error: null,
      data: { items, dismissed: 0 },
      setup_hint: [],
    });
    renderWithProviders(<AttentionStrip />, qc, { blurred: true });
    expect(screen.getByText("Netflix went up to $17.99").className).toContain("privacy-blur");
    expect(screen.getByText("Was $15.49 per month").className).toContain("privacy-blur");
    expect(screen.getByText("Tornado Warning").className).not.toContain("privacy-blur");
  });

  it("does not say all clear when nobody could be asked", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 502 }));
    renderWithProviders(<AttentionStrip />, testClient());
    expect(await screen.findByText(/Could not check/)).toBeTruthy();
    expect(screen.queryByText("All clear")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("got it hides a chip on the click and sends the dismissal; a critical chip has no got it", async () => {
    const calls: [string, string, unknown][] = [];
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      calls.push([init?.method ?? "GET", input, init?.body]);
      return new Response('{"ok":true,"dismissed":1}', { status: 200 });
    });
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["attention", undefined], {
      module: "attention",
      status: "ok",
      configured: true,
      fetched_at: null,
      stale: false,
      error: null,
      data: { items, dismissed: 0 },
      setup_hint: [],
    });
    renderWithProviders(<AttentionStrip readOnly={false} />, qc, { blurred: false });
    expect(screen.queryByLabelText("Got it, hide: Tornado Warning")).toBeNull();
    await act(async () => void fireEvent.click(screen.getByLabelText("Got it, hide: Netflix went up to $17.99")));
    expect(screen.queryByText("Netflix went up to $17.99")).toBeNull();
    expect(screen.getByText("Tornado Warning")).toBeTruthy();
    expect(calls).toContainEqual(["POST", "/api/attention/dismiss", JSON.stringify({ id: "i1" })]);
    vi.unstubAllGlobals();
  });

  it("leaves out what the brief already says, and disappears rather than saying all clear", () => {
    const qc = testClient();
    qc.setQueryData(["attention", undefined], {
      module: "attention",
      status: "ok",
      configured: true,
      fetched_at: null,
      stale: false,
      error: null,
      data: { items, dismissed: 0 },
      setup_hint: [],
    });
    const first = renderWithProviders(<AttentionStrip saidBy={["weather"]} />, qc, { blurred: false });
    expect(screen.getByText("Netflix went up to $17.99")).toBeTruthy();
    expect(screen.queryByText("Tornado Warning")).toBeNull();
    first.unmount();
    const { container } = renderWithProviders(<AttentionStrip saidBy={["weather", "recurring"]} />, qc, { blurred: false });
    expect(container.textContent).toBe("");
  });
});

describe("attentionClass", () => {
  it("colors by source, red for critical, neutral for a source it does not know", () => {
    expect(attentionClass({ severity: "warning", source: "subway" }).box).toContain("orange");
    expect(attentionClass({ severity: "warning", source: "benefits" }).icon).toContain("indigo");
    expect(attentionClass({ severity: "warning", source: "finance" }).box).not.toEqual(attentionClass({ severity: "warning", source: "recurring" }).box);
    expect(attentionClass({ severity: "critical", source: "subway" }).box).toContain("red");
    expect(attentionClass({ severity: "info", source: "mystery" }).box).toContain("ink");
    // a brief item takes the hue of its deciding source: the calendar and the ring ride along with most rules
    expect(briefHue({ tone: "warn", sources: ["calendar", "weather"] }).icon).toContain("sky");
    expect(briefHue({ tone: "info", sources: ["calendar", "lockin", "oura"] }).disc).toContain("lime");
    expect(briefHue({ tone: "info", sources: ["oura"] }).box).toContain("purple");
    expect(briefHue({ tone: "bad", sources: ["weather"] }).box).toContain("red");
    expect(briefHue({ tone: "info", sources: [] }).box).toContain("ink");
  });
});
