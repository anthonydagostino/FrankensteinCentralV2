import { Activity, BadgeDollarSign, Bot, LayoutGrid, MonitorPlay, Settings as SettingsIcon, Waypoints } from "lucide-react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAttention, useContainers, useFinance, useMode, useOura, useTraining, useTrips, useWeather } from "../api/hooks";
import type { PublicConfig } from "../api/types";
import { writeViewMode } from "../lib/glance";
import { DynamicIcon } from "../lib/icons";
import { usePrivacy } from "../lib/privacyContext";
import { bodyReading, homeReading, lifeReading, moneyReading, todayReading, type Reading, type Readings } from "../lib/readings";
import { SECTIONS, sectionId } from "../lib/sections";
import { sectionVisible } from "../lib/reactions";
import { jumpTo, useActiveSection, useSectionShortcuts } from "../lib/useSections";

/**
 * The left rail: brand, the five sections of the dashboard with one live reading each, then the other pages.
 *
 * Why it looks the way it does (see docs/DESIGN.md for the sources):
 * - Labels are always visible next to icons; hidden navigation halves discoverability and icon-only rails are guessed
 *   wrong four times in ten. So this never collapses to icons, and on a phone it becomes a labeled row, not a menu.
 * - The current section is marked (a bar on the left, aria-current) so the page always answers "where am I".
 * - Five entries, fixed order, never reordered: broad and shallow beats deep, and spatial memory needs stillness.
 * - Each entry carries a reading (the temperature, what is left to spend, readiness, pins, containers up): the rail is
 *   a strip of instruments, so the question a section exists for is answered before it is opened. Color appears on a
 *   reading only when something is wrong, so a red mark means a red mark.
 */

const PAGES = [
  { to: "/benefits", label: "Benefits", icon: BadgeDollarSign, full: false },
  { to: "/fitness", label: "Fitness", icon: Activity, full: false },
  { to: "/modes", label: "Modes", icon: Waypoints, full: false },
  { to: "/chat", label: "Chat", icon: Bot, full: true },
  { to: "/settings", label: "Settings", icon: SettingsIcon, full: true },
] as const;

/** One reading per section, from the same queries the widgets use (TanStack dedupes them, so nothing is fetched twice). */
function useReadings(location?: string): Readings {
  const weather = useWeather(location);
  const attention = useAttention(location);
  const finance = useFinance();
  const oura = useOura();
  const training = useTraining();
  const trips = useTrips();
  const containers = useContainers();
  return {
    today: todayReading(weather.data?.data, attention.data?.data),
    money: moneyReading(finance.data?.data),
    body: bodyReading(oura.data?.data, training.data?.data),
    life: lifeReading(trips.data?.data),
    home: homeReading(containers.data?.data),
  };
}

function ReadingText({ reading }: { reading: Reading }) {
  const { blurred } = usePrivacy();
  if (reading.value === null) return <span className="text-xs text-ink-500">–</span>;
  const tone = reading.tone === "bad" ? "text-red-300" : reading.tone === "warn" ? "text-amber-300" : "text-ink-300";
  return (
    <span className={`tabular text-xs ${tone} ${reading.money && blurred ? "privacy-blur" : ""} money`} aria-label={reading.detail}>
      {reading.value}
    </span>
  );
}

/** A section entry, shared by the side rail and the phone rail. */
function SectionItem({ section, reading, active, rail }: { section: (typeof SECTIONS)[number]; reading: Reading; active: boolean; rail?: boolean }) {
  const Icon = section.icon;
  const dot = reading.tone === "bad" ? "bg-red-400" : reading.tone === "warn" ? "bg-amber-400" : null;
  return (
    <a
      href={`#${sectionId(section.key)}`}
      onClick={(e) => {
        e.preventDefault();
        jumpTo(section.key);
      }}
      aria-current={active ? "location" : undefined}
      title={`${section.label}: ${reading.detail}. Press ${section.shortcut} to jump here.`}
      className={
        rail
          ? `relative inline-flex h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-sm ${active ? "bg-ink-800 text-ink-100" : "text-ink-300 hover:bg-ink-800/60 hover:text-ink-200"}`
          : `nav-item relative flex h-10 items-center gap-2.5 rounded-lg pl-3 pr-2 text-sm ${active ? "is-active bg-ink-800/80 text-ink-100" : "text-ink-300 hover:bg-ink-800/50 hover:text-ink-200"}`
      }
    >
      <Icon size={16} className={active ? "text-accent" : "text-ink-400"} aria-hidden />
      <span className="font-medium">{section.label}</span>
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden />}
      <span className="ml-auto pl-2">
        <ReadingText reading={reading} />
      </span>
    </a>
  );
}

/** The phone and tablet rail: the same five entries in a row under the top bar. */
export function SectionRail({ location }: { location?: string }) {
  const readings = useReadings(location);
  const reaction = useMode().data?.data?.reactions;
  const active = useActiveSection(true);
  useSectionShortcuts(true);
  return (
    <nav aria-label="Sections" className="scrollbar-thin -mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {SECTIONS.filter((s) => sectionVisible(s.key, reaction)).map((s) => (
        <SectionItem key={s.key} section={s} reading={readings[s.key]} active={active === s.key} rail />
      ))}
    </nav>
  );
}

/** The sections the life mode leaves on the page (lib/reactions.ts); a hidden section has no entry to jump to. */
function SectionList({ location }: { location?: string }) {
  const readings = useReadings(location);
  const reaction = useMode().data?.data?.reactions;
  const active = useActiveSection(true);
  useSectionShortcuts(true);
  return (
    <nav aria-label="Sections" className="space-y-0.5">
      {SECTIONS.filter((s) => sectionVisible(s.key, reaction)).map((s) => (
        <SectionItem key={s.key} section={s} reading={readings[s.key]} active={active === s.key} />
      ))}
    </nav>
  );
}

export function Sidebar({ config, readOnly }: { config?: PublicConfig; readOnly: boolean }) {
  const onDashboard = useLocation().pathname === "/";
  const navigate = useNavigate();
  const page = ({ isActive }: { isActive: boolean }) =>
    `nav-item relative flex h-10 items-center gap-2.5 rounded-lg pl-3 pr-2 text-sm ${isActive ? "is-active bg-ink-800/80 text-ink-100" : "text-ink-300 hover:bg-ink-800/50 hover:text-ink-200"}`;
  return (
    <aside
      className="sticky top-0 flex h-screen w-[232px] shrink-0 flex-col border-r border-ink-700/60 bg-ink-950/70 px-3 py-4 backdrop-blur"
      aria-label="Navigation"
    >
      <Link to="/" onClick={() => writeViewMode("full")} className="flex items-center gap-2.5 px-2">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent/15 font-black text-accent">F</span>
        <div className="min-w-0 leading-tight">
          <div className="truncate text-sm font-semibold text-ink-200">FrankensteinCentral</div>
          <div className="flex items-center gap-1.5 text-[11px] text-ink-400">
            <span className="truncate">Life dashboard{config?.features.mock_mode ? ", mock data" : ""}</span>
            {config?.version && (
              <span className="tabular shrink-0 rounded bg-ink-800 px-1 py-px font-mono text-[10px] text-ink-300" aria-label={`Version ${config.version}`}>
                v{config.version}
              </span>
            )}
          </div>
        </div>
      </Link>

      {onDashboard ? (
        <div className="mt-6">
          <div className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wide text-ink-500">This page</div>
          <SectionList location={config?.selected_location} />
        </div>
      ) : (
        <div className="mt-6">
          <NavLink to="/" end className={page} onClick={() => writeViewMode("full")}>
            <LayoutGrid size={16} className="text-ink-400" aria-hidden /> <span className="font-medium">Dashboard</span>
          </NavLink>
        </div>
      )}

      <div className="mt-6">
        <div className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wide text-ink-500">Pages</div>
        <nav aria-label="Pages" className="space-y-0.5">
          {PAGES.filter((p) => !p.full || !readOnly).map((p) => (
            <NavLink key={p.to} to={p.to} className={page}>
              <p.icon size={16} className="text-ink-400" aria-hidden /> <span className="font-medium">{p.label}</span>
            </NavLink>
          ))}
          {config?.features.kiosk && (
            <NavLink to="/kiosk" className={page}>
              <MonitorPlay size={16} className="text-ink-400" aria-hidden /> <span className="font-medium">Kiosk</span>
            </NavLink>
          )}
        </nav>
      </div>

      {config && config.links.length > 0 && (
        <div className="mt-6">
          <div className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wide text-ink-500">Apps</div>
          <nav aria-label="Apps" className="space-y-0.5">
            {config.links.map((l) => (
              <a
                key={l.name}
                href={l.url}
                target="_blank"
                rel="noreferrer"
                className="flex h-9 items-center gap-2.5 rounded-lg pl-3 pr-2 text-sm text-ink-300 hover:bg-ink-800/50 hover:text-ink-200"
              >
                <DynamicIcon name={l.icon} size={15} /> <span className="truncate">{l.name}</span>
              </a>
            ))}
          </nav>
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          writeViewMode("glance");
          navigate("/glance");
        }}
        className="mt-auto flex h-10 items-center gap-2.5 rounded-lg border border-ink-700/70 pl-3 pr-2 text-sm text-ink-300 hover:border-accent/40 hover:text-ink-200"
        title="Glance view: one screen, no scrolling, for a monitor that stays on"
        aria-label="Glance view"
      >
        <MonitorPlay size={16} className="text-ink-400" aria-hidden /> <span className="font-medium">Glance view</span>
      </button>
    </aside>
  );
}
