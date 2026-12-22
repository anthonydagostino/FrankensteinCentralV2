import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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
  },
  { severity: "critical", icon: "cloud-lightning", title: "Tornado Warning", detail: "until 5 PM", link: null, source: "weather", time: null },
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
      data: { items },
      setup_hint: [],
    });
    renderWithProviders(<AttentionStrip />, qc, { blurred: true });
    expect(screen.getByText("Netflix went up to $17.99").className).toContain("privacy-blur");
    expect(screen.getByText("Was $15.49 per month").className).toContain("privacy-blur");
    expect(screen.getByText("Tornado Warning").className).not.toContain("privacy-blur");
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
      data: { items },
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
