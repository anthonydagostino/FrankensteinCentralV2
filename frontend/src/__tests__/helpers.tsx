import { QueryClient, QueryClientProvider, type DefaultOptions } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import type { Envelope } from "../api/types";
import { PrivacyProvider } from "../lib/privacy";

/** A healthy module envelope around `data`; `over` changes any field. */
export function envelope<T>(module: string, data: T, over: Partial<Envelope<T>> = {}): Envelope<T> {
  return { module, status: "ok", configured: true, fetched_at: "2026-11-12T14:00:00.000Z", stale: false, error: null, data, setup_hint: null, ...over };
}

/** A query client that never retries; seed it with setQueryData before rendering. */
export const testClient = (queries: DefaultOptions["queries"] = {}) => new QueryClient({ defaultOptions: { queries: { retry: false, ...queries } } });

/** Render inside everything the app wraps a page in: the query cache, a router at `url`, and the privacy blur. */
export function renderWithProviders(ui: ReactNode, qc: QueryClient, { url = "/", blurred = false }: { url?: string; blurred?: boolean } = {}) {
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <PrivacyProvider initial={blurred}>{ui}</PrivacyProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
