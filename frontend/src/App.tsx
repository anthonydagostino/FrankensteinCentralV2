import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Suspense, lazy, useCallback, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ApiError, sendJson } from "./api/client";
import type { PublicConfig } from "./api/types";
import { useMe, usePublicConfig } from "./api/hooks";
import { useFreshBundle } from "./lib/freshBundle";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Header } from "./components/Header";
import { SectionNav, Sidebar } from "./components/Sidebar";
import { readViewMode } from "./lib/glance";
import { applyBackdrop } from "./lib/ui";
import { useWide } from "./lib/useMedia";
import { PrivacyProvider } from "./lib/privacy";
import { KioskFrame } from "./pages/Kiosk";
import { LoginPage } from "./pages/Login";
import { BenefitsPage, ChatPage, Dashboard, FitnessPage, GlancePage, ModesPage, SettingsPage, SmartHomePage, TasksPage } from "./pages/lazy";
import { readUiChoice } from "./ui/lib/prefs";

/** The new interface is its own download as well: the classic one, the kiosk and the login page never need it. */
const NewShell = lazy(() => import("./ui/Shell").then((m) => ({ default: m.NewShell })));

const isUnauthorized = (error: unknown) => error instanceof ApiError && error.status === 401;

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    // A 401 on any query means the session cookie expired: re-check auth so the login page comes back.
    onError: (error) => {
      if (isUnauthorized(error)) void queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  }),
  defaultOptions: {
    queries: {
      retry: (count, error) => !isUnauthorized(error) && count < 2,
      refetchOnWindowFocus: false,
      staleTime: 15_000,
    },
  },
});

const KIOSK_RELOAD_MS = 6 * 60 * 60 * 1000;
/** A page that failed to render tries again by itself, so the wall monitor recovers once the data does. */
const CRASH_RETRY_MS = 30_000;

/** The kiosk route: locked until the kiosk cookie is present, then the glance view (one screen, no scrolling) with the cursor hidden when idle. */
function KioskGate() {
  // Keep polling auth while locked so a backend restart at boot cannot strand the kiosk on the locked screen.
  const me = useMe({ refetchInterval: 30_000 });
  const config = usePublicConfig(!!me.data?.authenticated);
  useEffect(() => applyBackdrop(config.data?.ui.backdrop), [config.data?.ui.backdrop]);
  useFreshBundle(config.data?.version);
  // The reload (to pick up new builds) lives here so it also runs while the kiosk is locked.
  useEffect(() => {
    const t = setTimeout(() => window.location.reload(), KIOSK_RELOAD_MS);
    return () => clearTimeout(t);
  }, []);
  if (me.isLoading) return <div className="p-8 text-ink-400">Starting kiosk</div>;
  if (!me.data?.authenticated) {
    return (
      <main className="flex min-h-screen items-center justify-center p-8 text-center text-ink-300">
        <div>
          <h1 className="text-2xl font-semibold text-ink-200">Kiosk is locked</h1>
          <p className="mt-2 text-sm">Open /kiosk?token=YOUR_KIOSK_TOKEN once on this device, or sign in on the dashboard first.</p>
        </div>
      </main>
    );
  }
  return (
    <PrivacyProvider initial={config.data?.privacy.kiosk_hide_amounts ?? true}>
      <KioskFrame>
        <Suspense fallback={<div className="p-8 text-ink-400">Starting kiosk</div>}>
          <GlancePage config={config.data} />
        </Suspense>
      </KioskFrame>
    </PrivacyProvider>
  );
}

/** The dashboard route honors the saved view choice, so a monitor left on "/" comes back to the glance view. */
function HomeRoute({ config, readOnly }: { config?: PublicConfig; readOnly: boolean }) {
  return readViewMode() === "glance" ? <Navigate to="/glance" replace /> : <Dashboard config={config} readOnly={readOnly} />;
}

/** Everything behind the login: header, dashboard, benefits, and settings. */
function Shell() {
  const me = useMe();
  const pathname = useLocation().pathname;
  const glance = pathname === "/glance";
  const dashboard = pathname === "/";
  const wide = useWide();
  const config = usePublicConfig(!!me.data?.authenticated);
  useEffect(() => applyBackdrop(config.data?.ui.backdrop), [config.data?.ui.backdrop]);
  useFreshBundle(config.data?.version);
  const persist = useCallback((value: boolean) => {
    sendJson("/api/settings", "POST", { values: { privacy_blur: String(value) } }).catch(() => {});
  }, []);
  if (me.isLoading && me.errorUpdateCount === 0) return <div className="p-8 text-ink-400">Loading</div>;
  // no answer is not "signed out": during a deploy the login page would ask for a password the dashboard still knows
  if (!me.data) {
    return (
      <p role="status" className="p-8 text-ink-300">
        Cannot reach the dashboard. Trying again.
      </p>
    );
  }
  if (!me.data.authenticated) return <LoginPage passwordConfigured={me.data.password_configured} />;
  const readOnly = me.data.read_only;
  const cfg = config.data;
  // until the setting is known the amounts are hidden, or they would show for a moment on every load
  const hidden = cfg?.privacy.hide_amounts_by_default ?? true;
  if (readUiChoice() === "new") {
    return (
      <PrivacyProvider initial={hidden} persist={readOnly ? undefined : persist}>
        <Suspense fallback={<div className="p-8 text-ink-400">Loading</div>}>
          <NewShell config={cfg} readOnly={readOnly} />
        </Suspense>
      </PrivacyProvider>
    );
  }
  const routes = (
    <Suspense fallback={<div className="p-8 text-ink-400">Loading</div>}>
      <Routes>
        <Route path="/" element={<HomeRoute config={cfg} readOnly={readOnly} />} />
        <Route path="/glance" element={<GlancePage config={cfg} />} />
        <Route path="/benefits" element={<BenefitsPage readOnly={readOnly} />} />
        <Route path="/fitness" element={<Navigate to="/fitness/weight" replace />} />
        <Route path="/fitness/:view" element={<FitnessPage readOnly={readOnly} />} />
        <Route path="/tasks" element={<TasksPage readOnly={readOnly} />} />
        <Route path="/smart-home" element={<SmartHomePage readOnly={readOnly} />} />
        <Route path="/modes" element={<ModesPage readOnly={readOnly} />} />
        <Route path="/chat" element={readOnly ? <Navigate to="/" replace /> : <ChatPage />} />
        <Route path="/settings" element={readOnly ? <Navigate to="/" replace /> : <SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
  return (
    <PrivacyProvider initial={hidden} persist={readOnly ? undefined : persist}>
      {glance ? (
        routes
      ) : (
        <div className="lg:flex">
          {wide && <Sidebar config={cfg} readOnly={readOnly} />}
          <div className="min-w-0 flex-1">
            <Header config={cfg} readOnly={readOnly} rail={dashboard && !wide ? <SectionNav location={cfg?.selected_location} rail /> : undefined} />
            {routes}
          </div>
        </div>
      )}
    </PrivacyProvider>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ErrorBoundary name="FrankensteinCentral" retryMs={CRASH_RETRY_MS}>
          <Routes>
            <Route path="/kiosk" element={<KioskGate />} />
            <Route path="/*" element={<Shell />} />
          </Routes>
        </ErrorBoundary>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
