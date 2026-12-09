import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { AttentionItem } from "../api/types";
import { PrivacyProvider } from "../lib/privacy";
import { attentionClass, briefHue } from "../lib/ui";
import { AttentionStrip } from "../widgets/Attention";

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
    const qc = new QueryClient();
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
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <PrivacyProvider initial={true}>
            <AttentionStrip />
          </PrivacyProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByText("Netflix went up to $17.99").className).toContain("privacy-blur");
    expect(screen.getByText("Was $15.49 per month").className).toContain("privacy-blur");
    expect(screen.getByText("Tornado Warning").className).not.toContain("privacy-blur");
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
