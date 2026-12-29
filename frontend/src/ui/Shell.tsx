import { Menu } from "lucide-react";
import { Suspense, useEffect } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { PublicConfig } from "../api/types";
import { CommandMenu } from "./components/CommandMenu";
import { PreviewPage } from "./pages/Preview";
import { HomePage } from "./pages/Home";
import { MorePage } from "./pages/More";
import { MoneyPage } from "./pages/Money";
import { HealthPage } from "./pages/Health";
import { LifePage } from "./pages/Life";
import { SystemsPage } from "./pages/Systems";
import { WallPage } from "./pages/Wall";
import { ClassicIsland } from "./components/ClassicIsland";
import { BenefitsPage, CharacterPage, ChatPage, CityPage, FitnessPage, ModesPage, SettingsPage, SmartHomePage, TasksPage, WeeklyPage } from "../pages/lazy";
import { applyTheme } from "./lib/prefs";
import { DESTINATIONS, type Dest } from "./lib/nav";

function NavItem({ d, bottom }: { d: Dest; bottom?: boolean }) {
  return (
    <NavLink
      to={d.to}
      end={d.to === "/"}
      className={({ isActive }) =>
        `tap-ack flex items-center justify-center gap-2 rounded-control font-semibold ${bottom ? "min-h-[48px] flex-1 flex-col gap-0.5 text-small" : "min-h-[44px] px-3 text-body"} ${isActive ? `${d.area} bg-raised` : "text-txt2 hover:text-txt"}`
      }
      aria-label={d.label}
    >
      <d.icon aria-hidden className="h-5 w-5" />
      <span>{d.label}</span>
    </NavLink>
  );
}

/** The new interface: a top bar on desktop, a bottom bar on the phone, and the pages between. */
export function NewShell({ config, readOnly }: { config?: PublicConfig; readOnly: boolean }) {
  const pathname = useLocation().pathname;
  useEffect(() => {
    document.documentElement.dataset.ui = "new";
    applyTheme();
    return () => {
      delete document.documentElement.dataset.ui;
      delete document.documentElement.dataset.theme;
    };
  }, []);
  if (pathname === "/wall") {
    return (
      <div className="ui-new">
        <WallPage config={config} />
      </div>
    );
  }
  return (
    <div className="ui-new">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-control focus:bg-surface focus:p-3">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 bg-bg/95" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex max-w-[1440px] items-center gap-2 px-4 py-2 md:px-6">
          <NavLink
            to="/"
            className="flex min-h-[44px] items-center gap-2 rounded-control pr-2 text-body font-bold text-txt"
            aria-label="FrankensteinCentral home"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-control bg-schedule text-onfill">F</span>
            <span className="hidden sm:inline md:hidden lg:inline">FrankensteinCentral</span>
          </NavLink>
          <nav aria-label="Pages" className="ml-2 hidden items-center gap-1 md:flex">
            {DESTINATIONS.map((d) => (
              <NavItem key={d.to} d={d} />
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <CommandMenu readOnly={readOnly} />
            <NavLink
              to="/more"
              className={({ isActive }) =>
                `tap-ack flex h-11 w-11 items-center justify-center rounded-control ${isActive ? "bg-raised text-txt" : "text-txt2 hover:text-txt"}`
              }
              aria-label="More"
            >
              <Menu aria-hidden className="h-6 w-6" />
            </NavLink>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-[1440px] px-4 pb-24 pt-2 md:px-6 md:pb-8">
        <Suspense fallback={<p className="p-4 text-body text-txt2">Loading</p>}>
          <Routes>
            <Route path="/" element={<HomePage config={config} readOnly={readOnly} />} />
            <Route path="/money" element={<MoneyPage readOnly={readOnly} />} />
            <Route path="/health" element={<HealthPage />} />
            <Route path="/life" element={<LifePage config={config} readOnly={readOnly} />} />
            <Route path="/systems" element={<SystemsPage readOnly={readOnly} />} />
            <Route path="/more" element={<MorePage readOnly={readOnly} />} />
            <Route path="/preview" element={<PreviewPage />} />
            <Route
              path="/benefits"
              element={
                <ClassicIsland>
                  <BenefitsPage readOnly={readOnly} />
                </ClassicIsland>
              }
            />
            <Route path="/fitness" element={<Navigate to="/fitness/weight" replace />} />
            <Route
              path="/fitness/:view"
              element={
                <ClassicIsland>
                  <FitnessPage readOnly={readOnly} />
                </ClassicIsland>
              }
            />
            <Route
              path="/tasks"
              element={
                <ClassicIsland>
                  <TasksPage readOnly={readOnly} />
                </ClassicIsland>
              }
            />
            <Route
              path="/character"
              element={
                <ClassicIsland>
                  <CharacterPage readOnly={readOnly} />
                </ClassicIsland>
              }
            />
            <Route
              path="/week"
              element={
                <ClassicIsland>
                  <WeeklyPage readOnly={readOnly} />
                </ClassicIsland>
              }
            />
            <Route
              path="/smart-home"
              element={
                <ClassicIsland>
                  <SmartHomePage readOnly={readOnly} />
                </ClassicIsland>
              }
            />
            <Route
              path="/modes"
              element={
                <ClassicIsland>
                  <ModesPage readOnly={readOnly} />
                </ClassicIsland>
              }
            />
            <Route
              path="/city"
              element={
                readOnly ? (
                  <Navigate to="/" replace />
                ) : (
                  <ClassicIsland>
                    <CityPage />
                  </ClassicIsland>
                )
              }
            />
            <Route
              path="/chat"
              element={
                readOnly ? (
                  <Navigate to="/" replace />
                ) : (
                  <ClassicIsland>
                    <ChatPage />
                  </ClassicIsland>
                )
              }
            />
            <Route
              path="/settings"
              element={
                readOnly ? (
                  <Navigate to="/" replace />
                ) : (
                  <ClassicIsland>
                    <SettingsPage />
                  </ClassicIsland>
                )
              }
            />
            <Route path="/glance" element={<Navigate to="/wall" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </main>
      <nav
        aria-label="Pages"
        className="fixed inset-x-0 bottom-0 z-30 flex gap-1 bg-surface px-2 pt-1 md:hidden"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom), 4px)" }}
      >
        {DESTINATIONS.map((d) => (
          <NavItem key={d.to} d={d} bottom />
        ))}
      </nav>
    </div>
  );
}
