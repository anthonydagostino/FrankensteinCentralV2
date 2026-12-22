import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import type { AuthStatus } from "../api/types";
import { useRestartContainer } from "../api/hooks";
import { PrivacyProvider } from "../lib/privacy";
import { SettingsPage } from "../pages/Settings";

afterEach(() => void vi.unstubAllGlobals());

const auth = (over: Partial<AuthStatus>): AuthStatus => ({
  configured: true,
  connected: false,
  connected_at: null,
  expires_at: null,
  mocked: false,
  redirect_uri: "http://box/cb",
  ...over,
});

function page(oura: AuthStatus, withings: AuthStatus, url = "/settings", extra = <></>) {
  const calls: [string, string, unknown][] = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    calls.push([init?.method ?? "GET", input, init?.body]);
    // the page's own reads stay pending: these tests are about the sign-in state and the requests sent
    if (!init?.method) return new Promise<Response>(() => {});
    return new Response('{"ok":true}', { status: 200 });
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(["oura-auth"], oura);
  qc.setQueryData(["withings-auth"], withings);
  qc.setQueryData(["status"], { integrations: [], mock_mode: false });
  render(
    <QueryClientProvider client={qc}>
      <PrivacyProvider initial={false}>
        <MemoryRouter initialEntries={[url]}>
          <SettingsPage />
          {extra}
        </MemoryRouter>
      </PrivacyProvider>
    </QueryClientProvider>,
  );
  return calls;
}

it("each service shows its own state, link and setup words", () => {
  page(auth({}), auth({ configured: false }), "/settings?oura=denied");
  const oura = within(screen.getByLabelText("Oura"));
  expect(oura.getByText("Connect Oura").getAttribute("href")).toBe("/api/oura/auth/start");
  expect(oura.getByText("Oura sign-in was canceled")).toBeTruthy();
  const withings = screen.getByLabelText("Withings");
  expect(withings.textContent).toContain(
    "at developer.withings.com with the callback URL http://box/cb, then set WITHINGS_CLIENT_ID and WITHINGS_CLIENT_SECRET in .env",
  );
  expect(withings.textContent).not.toContain("canceled");
});

it("disconnect asks the right service and then refetches it", async () => {
  const calls = page(auth({ mocked: true }), auth({ connected: true, connected_at: "2026-10-20T14:00:00Z" }));
  expect(screen.getByLabelText("Oura").textContent).toContain("turn MOCK_OURA off to connect a real ring");
  await act(async () => void fireEvent.click(screen.getByText("Disconnect")));
  expect(calls).toContainEqual(["POST", "/api/withings/auth/disconnect", undefined]);
  await vi.waitFor(() => expect(calls.map((c) => c[1])).toContain("/api/withings/auth/status"));
});

it("a mutation addressed by id sends no body", async () => {
  function Restart() {
    const restart = useRestartContainer();
    return <button onClick={() => restart.mutate("abc")}>restart</button>;
  }
  const calls = page(auth({}), auth({}), "/settings", <Restart />);
  await act(async () => void fireEvent.click(screen.getByText("restart")));
  expect(calls).toContainEqual(["POST", "/api/containers/abc/restart", undefined]);
});
