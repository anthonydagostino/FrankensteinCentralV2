import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
type Answer = () => Response | Promise<Response>;
let answers: Record<string, Answer>;

const signedIn = { authenticated: true, read_only: false, password_configured: true };

beforeEach(() => {
  localStorage.clear();
  vi.resetModules(); // the app keeps one query cache for the page's life; every test here is a new page
  window.history.replaceState(null, "", "/modes");
  answers = { "/api/auth/me": () => json(signedIn), "/api/auth/logout": () => json({ ok: true }) };
  vi.stubGlobal("fetch", async (url: string) => (answers[url] ?? (() => json({ detail: "not here" }, 404)))());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open() {
  const { default: App } = await import("../App");
  return render(<App />);
}

describe("signing in and out", () => {
  it("log out brings the login page up at once", async () => {
    await open();
    const buttons = await screen.findAllByRole("button", { name: /log out/i });
    answers["/api/auth/me"] = () => json({ ...signedIn, authenticated: false });
    fireEvent.click(buttons[0]);
    expect(await screen.findByLabelText("Password")).toBeTruthy();
  });

  it("an outage is not a log out: it waits, and comes back by itself", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answers["/api/auth/me"] = () => json({}, 502);
    await open();
    await vi.advanceTimersByTimeAsync(10_000);
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Cannot reach the dashboard"));
    expect(screen.queryByLabelText("Password")).toBeNull();
    answers["/api/auth/me"] = () => json(signedIn);
    await vi.advanceTimersByTimeAsync(10_000);
    await waitFor(() => expect(screen.getAllByRole("button", { name: /log out/i }).length).toBeGreaterThan(0));
  });
});

describe("amounts before the settings are known", () => {
  it.each([
    ["while they load", () => new Promise<Response>(() => {})],
    ["when they cannot be read", () => json({}, 500)],
  ])("are hidden %s", async (_when, config) => {
    window.history.replaceState(null, "", "/");
    answers["/api/config/public"] = config;
    await open();
    expect((await screen.findAllByRole("button", { name: "Show amounts" })).length).toBeGreaterThan(0);
  });
});
