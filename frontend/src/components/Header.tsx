import {
  Activity,
  Bot,
  House,
  LayoutGrid,
  LogOut,
  Settings as SettingsIcon,
  BadgeDollarSign,
  MonitorPlay,
  ListTodo,
  Footprints,
  RotateCcw,
  Swords,
} from "lucide-react";
import type { ReactNode } from "react";
import { IconButton } from "./IconButton";
import { PrivacyToggle } from "./PrivacyToggle";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useLogout } from "../api/hooks";
import type { PublicConfig } from "../api/types";
import { greeting } from "../lib/format";
import { useMinute } from "../lib/useNow";
import { useWide } from "../lib/useMedia";
import { writeViewMode } from "../lib/glance";
import { Clock } from "./Clock";
import { ModeBadge } from "./ModeBadge";

/**
 * The top bar. On a wide screen the sidebar carries the brand, the pages and the app links, so this is a thin strip:
 * the greeting, the clock and the three controls (glance, privacy, log out). Under `lg` there is no sidebar, so the
 * brand and the page links live here, with the section rail (when given) as a third row.
 */
export function Header({ config, readOnly, rail }: { config?: PublicConfig; readOnly: boolean; rail?: ReactNode }) {
  const logout = useLogout();
  const now = useMinute();
  const navigate = useNavigate();
  // On a wide screen the sidebar carries the brand, the pages and the glance button, so none of them render here.
  const wide = useWide();
  const nav = ({ isActive }: { isActive: boolean }) =>
    `shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-sm text-ink-300 hover:bg-ink-700 hover:text-ink-200 ${isActive ? "bg-ink-800 text-ink-200" : ""}`;
  return (
    <header className="sticky top-0 z-30 border-b border-ink-700/60 bg-ink-950/85 backdrop-blur">
      <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
        {!wide && (
          <Link to="/" className="flex items-center gap-2" onClick={() => writeViewMode("full")}>
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent/15 font-black text-accent">F</span>
            <div className="leading-tight">
              <div className="text-base font-semibold text-ink-200">FrankensteinCentral</div>
              <div className="hidden text-[11px] text-ink-400 sm:block">
                {config ? greeting(now, config.owner_name) : ""}
                {config?.features.mock_mode ? " (mock data)" : ""}
                {config?.version ? <span className="ml-1.5 font-mono text-[10px] text-ink-500">v{config.version}</span> : null}
              </div>
            </div>
          </Link>
        )}
        {wide && (
          <div className="text-sm text-ink-300">
            {config ? greeting(now, config.owner_name) : ""}
            {config?.features.mock_mode ? <span className="text-ink-500"> (mock data)</span> : ""}
          </div>
        )}
        <ModeBadge readOnly={readOnly} />
        {!wide && (
          <nav
            className="scrollbar-thin order-last flex w-full min-w-0 items-center gap-1 overflow-x-auto whitespace-nowrap sm:order-none sm:ml-4 sm:w-auto"
            aria-label="Pages"
          >
            <NavLink to="/" end className={nav} onClick={() => writeViewMode("full")}>
              Dashboard
            </NavLink>
            <NavLink to="/tasks" className={nav}>
              <span className="inline-flex items-center gap-1">
                <ListTodo size={14} /> Tasks
              </span>
            </NavLink>
            <NavLink to="/week" className={nav}>
              <span className="inline-flex items-center gap-1">
                <RotateCcw size={14} /> Sunday reset
              </span>
            </NavLink>
            <NavLink to="/character" className={nav}>
              <span className="inline-flex items-center gap-1">
                <Swords size={14} /> Character
              </span>
            </NavLink>
            <NavLink to="/benefits" className={nav}>
              <span className="inline-flex items-center gap-1">
                <BadgeDollarSign size={14} /> Benefits
              </span>
            </NavLink>
            <NavLink to="/fitness" className={nav}>
              <span className="inline-flex items-center gap-1">
                <Activity size={14} /> Fitness
              </span>
            </NavLink>
            <NavLink to="/smart-home" className={nav}>
              <span className="inline-flex items-center gap-1">
                <House size={14} /> Smart home
              </span>
            </NavLink>
            {!readOnly && (
              <NavLink to="/city" className={nav}>
                <span className="inline-flex items-center gap-1">
                  <Footprints size={14} /> City
                </span>
              </NavLink>
            )}
            {!readOnly && (
              <NavLink to="/chat" className={nav}>
                <span className="inline-flex items-center gap-1">
                  <Bot size={14} /> Chat
                </span>
              </NavLink>
            )}
            {!readOnly && (
              <NavLink to="/settings" className={nav}>
                <span className="inline-flex items-center gap-1">
                  <SettingsIcon size={14} /> Settings
                </span>
              </NavLink>
            )}
            {config?.features.kiosk && (
              <NavLink to="/kiosk" className={nav} title="Kiosk view" aria-label="Kiosk view">
                <MonitorPlay size={14} />
              </NavLink>
            )}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-3">
          <Clock />
          {!wide && (
            <IconButton
              label="Glance view"
              title="Glance view: one screen, no scrolling"
              onClick={() => {
                writeViewMode("glance");
                navigate("/glance");
              }}
            >
              <LayoutGrid size={18} />
            </IconButton>
          )}
          <PrivacyToggle size={18} />
          {!readOnly && (
            <IconButton label="Log out" onClick={() => logout.mutate()}>
              <LogOut size={18} />
            </IconButton>
          )}
        </div>
        {rail && !wide && <div className="order-last w-full">{rail}</div>}
      </div>
    </header>
  );
}
