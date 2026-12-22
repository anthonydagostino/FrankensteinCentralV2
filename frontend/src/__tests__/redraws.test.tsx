import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Envelope } from "../api/types";
import { useSaveSettings } from "../api/hooks";
import { Card } from "../components/Card";
import { loadChat, saveChat } from "../lib/chat";
import { useMinute } from "../lib/useNow";
import { ChatPage } from "../pages/Chat";
import { GlancePage } from "../pages/Glance";
import { renderWithProviders, testClient } from "./helpers";

const START = new Date("2026-10-20T14:00:20Z");

function envelope<T>(data: T): Envelope<T> {
  return { module: "x", status: "ok", configured: true, fetched_at: START.toISOString(), stale: true, error: null, data, setup_hint: null };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("timers", () => {
  beforeEach(() => void vi.useFakeTimers({ now: START }));

  it("a card's age text ticks without redrawing its content", () => {
    const body = vi.fn(() => <p>content</p>);
    render(
      <Card title="Money" query={{ data: envelope({}), error: null, refetch: () => {} }}>
        {body}
      </Card>,
    );
    expect(screen.getByText("stale, just now")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(5 * 60_000));
    expect(screen.getByText("stale, 5 min ago")).toBeTruthy();
    expect(screen.getByText("Updated 5 min ago")).toBeTruthy();
    expect(body).toHaveBeenCalledTimes(1);
  });

  it("a card that failed to draw tries again on its own", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let broken = true;
    const Body = () => {
      if (broken) throw new Error("bad payload");
      return <p>recovered</p>;
    };
    render(
      <Card title="Money" query={{ data: envelope({}), error: null, refetch: () => {} }}>
        {() => <Body />}
      </Card>,
    );
    expect(screen.getByText("Money could not render")).toBeTruthy();
    broken = false;
    act(() => void vi.advanceTimersByTime(30_000));
    expect(screen.getByText("recovered")).toBeTruthy();
  });

  it("useMinute changes as the clock minute begins, once a minute", () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useMinute();
    });
    act(() => void vi.advanceTimersByTime(39_000));
    expect(renders).toBe(1);
    act(() => void vi.advanceTimersByTime(2_000));
    expect(result.current.toISOString().slice(0, 16)).toBe("2026-10-20T14:01");
    act(() => void vi.advanceTimersByTime(60_000));
    expect(result.current.toISOString().slice(0, 16)).toBe("2026-10-20T14:02");
    expect(renders).toBe(3);
    // the laptop slept: the wall clock moved and the timers did not
    vi.setSystemTime(new Date("2026-10-20T20:30:10Z"));
    act(() => void vi.advanceTimersByTime(1_000));
    expect(result.current.toISOString().slice(0, 16)).toBe("2026-10-20T20:30");
  });
});

describe("the wall", () => {
  it("a train's minutes change at half past the minute, when the rounded value does", () => {
    vi.useFakeTimers({ now: new Date("2026-10-20T14:00:20Z") });
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    const stop = { code: "A", name: "A" };
    const train = { train_id: "1", departs: "2026-10-20T14:09:00Z", state: "on_time", delay_min: 0, destination: "B", via: null, direct: true, track: null };
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["transit"], envelope({ from: stop, to: stop, via: null, outbound: [train], inbound: [], messages: [] }));
    renderWithProviders(<GlancePage />, qc);
    expect(screen.getByText(/^in 9 min/)).toBeTruthy();
    act(() => void vi.advanceTimersByTime(11_000));
    expect(screen.getByText(/^in 8 min/)).toBeTruthy();
  });
});

describe("chat", () => {
  it("an idle tab that closes leaves the conversation another tab wrote", () => {
    localStorage.clear();
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["llm"], envelope({ model: "m", models: ["m"], mocked: false }));
    const { unmount } = renderWithProviders(<ChatPage />, qc);
    saveChat([{ role: "user", content: "from the other tab" }]);
    window.dispatchEvent(new Event("pagehide"));
    unmount();
    expect(loadChat()).toHaveLength(1);
  });

  it("saves the question at once, the reply when it ends, and nothing in between", async () => {
    localStorage.clear();
    // jsdom has no streams, so the reply is a reader that hands out what the test says
    const chunks: { value?: Uint8Array; done: boolean }[] = [];
    let wake = () => {};
    const push = (chunk: { value?: Uint8Array; done: boolean }) =>
      act(async () => {
        chunks.push(chunk);
        wake();
      });
    const say = (event: object) => push({ value: new TextEncoder().encode(JSON.stringify(event) + "\n"), done: false });
    const read = async () => {
      if (!chunks.length) await new Promise<void>((resolve) => (wake = resolve));
      return chunks.shift();
    };
    vi.stubGlobal("fetch", async () => ({ ok: true, status: 200, body: { getReader: () => ({ read }) } }));
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["llm"], envelope({ model: "m", models: ["m"], mocked: false }));
    renderWithProviders(<ChatPage />, qc);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "hello" } });
    await act(async () => void fireEvent.click(screen.getByLabelText("Send")));
    expect(loadChat().map((m) => m.content)).toEqual(["hello", ""]);
    await say({ type: "delta", text: "Hi " });
    expect(await screen.findByText("Hi")).toBeTruthy();
    expect(loadChat()[1].content).toBe("");
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(loadChat()[1].content).toBe("Hi ");
    await say({ type: "delta", text: "there" });
    await push({ done: true });
    expect(await screen.findByLabelText("Send")).toBeTruthy();
    expect(loadChat()[1].content).toBe("Hi there");
  });
});

describe("saving a setting", () => {
  it("refetches the money views only for a pinned card account", async () => {
    vi.stubGlobal("fetch", async () => new Response('{"ok":true}', { status: 200 }));
    const qc = testClient();
    const refetched = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useSaveSettings(), { wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> });
    const keys = () => refetched.mock.calls.map(([filter]) => String(filter?.queryKey?.[0]));
    await act(() => result.current.mutateAsync({ weather_location: "Home" }));
    expect(keys()).toEqual(expect.arrayContaining(["weather", "attention", "brief"]));
    expect(keys()).not.toContain("finance");
    refetched.mockClear();
    await act(() => result.current.mutateAsync({ "card_account:amex_gold": "4" }));
    expect(keys()).toEqual(expect.arrayContaining(["finance", "cards", "benefits"]));
  });
});
