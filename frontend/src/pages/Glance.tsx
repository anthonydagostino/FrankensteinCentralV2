import { Activity, BadgeDollarSign, CalendarDays, CloudSun, LayoutDashboard, ListChecks, Moon, Sparkles, TrainFront, Wallet } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  useAttention,
  useBenefitsSummary,
  useBrief,
  useBucket,
  useCalendar,
  useContainers,
  useFinance,
  useOura,
  usePlex,
  useSubway,
  useTraining,
  useTransit,
  useVault,
  useWeather,
} from "../api/hooks";
import type { PublicConfig } from "../api/types";
import { IconButton } from "../components/IconButton";
import { PrivacyToggle } from "../components/PrivacyToggle";
import { BucketRows } from "../components/BucketList";
import { useKiosk } from "../lib/kioskContext";
import { ouraGlance } from "../lib/oura";
import { TZ, greeting } from "../lib/format";
import {
  benefitSummary,
  briefGlance,
  homeGlance,
  moneyGlance,
  subwayGlance,
  trainingGlance,
  transitGlance,
  upcomingEvents,
  weatherGlance,
  writeViewMode,
} from "../lib/glance";
import { DynamicIcon } from "../lib/icons";
import { attentionClass, briefHue } from "../lib/ui";
import { useClock } from "../lib/useNow";
import { formatInTimeZone } from "date-fns-tz";
import { ProgressBar } from "../components/Bars";
import { BenefitsPanel } from "./glance/BenefitsPanel";
import { CalendarPanel } from "./glance/CalendarPanel";
import { MoneyPanel } from "./glance/MoneyPanel";
import { OuraPanel } from "./glance/OuraPanel";
import { Empty, Panel } from "./glance/Panel";
import { TrainingPanel } from "./glance/TrainingPanel";
import { TrainsPanel } from "./glance/TrainsPanel";
import { WeatherPanel } from "./glance/WeatherPanel";

/** One module's bad payload empties its own panel instead of taking down the page. */
function safely<T>(module: string, derive: () => T, fallback: T): T {
  try {
    return derive();
  } catch (error) {
    console.error(`[glance] ${module} payload could not be read`, error);
    return fallback;
  }
}

export function GlancePage({ config }: { config?: PublicConfig }) {
  // minutes until a train are rounded, so they change at half past the minute as well
  const now = useClock(30_000);
  const navigate = useNavigate();
  const kiosk = useKiosk();
  const [moonPulse, setMoonPulse] = useState(0);
  const attention = useAttention(config?.selected_location);
  const brief = useBrief(config?.selected_location);
  const calendar = useCalendar(7);
  const weather = useWeather(config?.selected_location);
  const finance = useFinance();
  const training = useTraining();
  const benefits = useBenefitsSummary();
  const transit = useTransit();
  const subway = useSubway();
  const bucket = useBucket();
  const oura = useOura();
  const plex = usePlex();
  const vault = useVault();
  const containers = useContainers();

  const items = attention.data?.data?.items ?? [];
  const events = safely("calendar", () => upcomingEvents(calendar.data?.data, now, 8), []);
  const w = safely("weather", () => weatherGlance(weather.data?.data), null);
  const money = safely("finance", () => moneyGlance(finance.data?.data), null);
  const train = safely("lockin", () => trainingGlance(training.data?.data), null);
  const cards = safely("benefits", () => benefitSummary(benefits.data?.data), []);
  const trains = safely("transit", () => transitGlance(transit.data?.data, now), null);
  const metro = safely("subway", () => subwayGlance(subway.data?.data, now), null);
  const daily = safely("brief", () => briefGlance(brief.data?.data), null);
  const ring = safely("oura", () => ouraGlance(oura.data?.data), null);
  const verdict = oura.data?.data?.verdict ?? null;
  const home = safely("home", () => homeGlance(plex.data?.data, vault.data?.data, containers.data?.data), homeGlance(null, null, null));
  const [time, ampm, day] = formatInTimeZone(now, TZ, "h:mm|a|EEEE, MMMM d").split("|");

  return (
    <main className="flex h-screen flex-col gap-3 overflow-hidden px-4 py-3" aria-label="Glance">
      <div className="flex items-center gap-4">
        <div className="tabular text-5xl font-semibold leading-none text-ink-200">
          {time}
          <span className="ml-1 text-xl text-ink-400">{ampm}</span>
        </div>
        <div className="leading-tight">
          <div className="text-lg text-ink-200">{day}</div>
          <div className="text-sm text-ink-400">{config ? greeting(now, config.owner_name) : ""}</div>
        </div>
        {w && (
          <div className="ml-6 flex items-center gap-3 text-ink-200">
            <DynamicIcon name={w.icon} size={36} className="text-ink-300" />
            <div className="leading-tight">
              <div className="text-3xl font-semibold">{w.temp !== null ? `${Math.round(w.temp)}°` : "--"}</div>
              <div className="text-xs text-ink-400">
                {w.label}
                {w.hi !== null && w.lo !== null ? ` · ${Math.round(w.hi)}° / ${Math.round(w.lo)}°` : ""}
              </div>
            </div>
          </div>
        )}
        <div className="ml-auto flex items-center gap-2">
          <PrivacyToggle />
          {kiosk && (
            <IconButton
              label="Screen off"
              title="Screen off: click or press a key to wake"
              onClick={() => {
                setMoonPulse((n) => n + 1);
                kiosk.screenOff();
              }}
            >
              <span key={moonPulse} className={`inline-flex ${moonPulse ? "confirm-pulse" : ""}`}>
                <Moon size={20} />
              </span>
            </IconButton>
          )}
          <button
            type="button"
            onClick={() => {
              writeViewMode("full");
              navigate("/");
            }}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-ink-700 px-3 text-sm text-ink-300 hover:border-accent/50 hover:text-ink-200"
            title="Switch to the full dashboard"
          >
            <LayoutDashboard size={16} /> Full dashboard
          </button>
        </div>
      </div>

      <div className="flex h-[4.25rem] flex-col justify-center gap-1.5 overflow-hidden" aria-label="Brief">
        {daily && (
          <div className="flex items-center gap-2 text-lg text-ink-100">
            <Sparkles size={18} className="shrink-0 text-accent" />
            <span className="truncate" title={daily.actions[0]?.detail ?? undefined}>
              {daily.headline}
            </span>
            {daily.actions[0]?.detail && <span className="hidden truncate text-sm text-ink-400 lg:inline">{daily.actions[0].detail}</span>}
          </div>
        )}
        <div className="flex h-9 items-center gap-2 overflow-hidden" aria-label="Attention">
          {daily && daily.actions.length + daily.notes.length > 0 ? (
            // the rest of the brief: the other actions in color, then the notes in grey, four chips at most
            [...daily.actions.slice(1), ...daily.notes].slice(0, 4).map((item) => (
              <span
                key={item.key}
                title={item.detail ?? item.title}
                className={`inline-flex max-w-[30rem] items-center gap-2 truncate rounded-lg border px-3 py-1 text-sm text-ink-100 ${briefHue(item).box}`}
              >
                <DynamicIcon name={item.icon} size={14} className={`shrink-0 ${briefHue(item).icon}`} />
                <span className="truncate">{item.title}</span>
              </span>
            ))
          ) : !attention.data?.data ? (
            <span className="text-sm text-ink-400">{attention.isLoading ? "" : "Could not check what needs you"}</span>
          ) : items.length === 0 ? (
            <span className="text-sm text-accent">All clear</span>
          ) : (
            items.slice(0, 4).map((item) => (
              <span
                key={`${item.source}:${item.title}`}
                className={`inline-flex max-w-[26rem] items-center gap-2 truncate rounded-lg border px-3 py-1 text-sm text-ink-100 ${attentionClass(item).box}`}
              >
                <DynamicIcon name={item.icon} size={14} className={`shrink-0 ${attentionClass(item).icon}`} />
                <span className="truncate">{item.title}</span>
              </span>
            ))
          )}
          {!daily && items.length > 4 && <span className="text-xs text-ink-400">+{items.length - 4} more</span>}
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-3 grid-rows-2 gap-3 2xl:grid-cols-4">
        <Panel title="Calendar" order={1} icon={<CalendarDays size={14} />} envelope={calendar.data}>
          {!calendar.data?.data ? (
            <Empty text="No calendar data" />
          ) : events.length === 0 ? (
            <Empty text="Nothing coming up this week" />
          ) : (
            <CalendarPanel events={events} />
          )}
        </Panel>

        <Panel title="Weather" order={2} icon={<CloudSun size={14} />} envelope={weather.data}>
          {!w ? <Empty text="No weather data" /> : <WeatherPanel w={w} />}
        </Panel>

        <Panel title="Money" order={3} icon={<Wallet size={14} />} envelope={finance.data}>
          {!money ? <Empty text="No finance data" /> : <MoneyPanel money={money} />}
        </Panel>

        <Panel
          title="Trains"
          order={4}
          icon={<TrainFront size={14} />}
          envelope={transit.data && transit.data.status !== "disabled" ? transit.data : (subway.data ?? transit.data)}
        >
          {!trains && !metro ? <Empty text="No train data" /> : <TrainsPanel trains={trains} metro={metro} />}
        </Panel>

        <Panel title="Lock-In" order={5} icon={<Activity size={14} />} envelope={training.data}>
          {!train ? <Empty text="No training data" /> : <TrainingPanel train={train} ring={ring} verdict={verdict} />}
        </Panel>

        <Panel title="Amex benefits" order={6} icon={<BadgeDollarSign size={14} />} envelope={benefits.data}>
          {cards.length === 0 ? <Empty text="No benefits data" /> : <BenefitsPanel cards={cards} />}
        </Panel>

        <Panel title="Bucket list" icon={<ListChecks size={14} />} envelope={bucket.data} order={7} className="hidden 2xl:col-start-4 2xl:row-start-1 2xl:flex">
          {!bucket.data?.data ? (
            <Empty text="No bucket list yet" />
          ) : (
            <div className="flex h-full flex-col gap-3">
              <div className="flex items-baseline justify-between">
                <span className="text-3xl font-semibold text-ink-200">
                  {bucket.data.data.done} <span className="text-base font-normal text-ink-400">of {bucket.data.data.total} done</span>
                </span>
              </div>
              <ProgressBar value={bucket.data.data.done} max={Math.max(bucket.data.data.total, 1)} />
              <div className="min-h-0 flex-1 overflow-hidden">
                <BucketRows items={bucket.data.data.items} dense />
              </div>
            </div>
          )}
        </Panel>

        <Panel title="Health (Oura)" icon={<Moon size={14} />} envelope={oura.data} order={8} className="hidden 2xl:col-start-4 2xl:row-start-2 2xl:flex">
          {!oura.data?.data ? (
            <Empty text="No Oura data" />
          ) : !oura.data.data.has_data ? (
            <Empty text="No nights yet: wear the ring tonight and sync the Oura app in the morning" />
          ) : (
            <OuraPanel data={oura.data.data} />
          )}
        </Panel>
      </div>

      <div className="flex h-10 items-center gap-8 text-base text-ink-300" aria-label="Home">
        <span className="inline-flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${home.plex_ok ? "bg-accent" : home.plex_ok === false ? "bg-red-500" : "bg-ink-500"}`} />
          {home.plex}
        </span>
        <span className="inline-flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${home.vault === "online" ? "bg-accent" : home.vault === "down" ? "bg-red-500" : "bg-ink-500"}`} />
          Vault {home.vault}
        </span>
        {home.containers && (
          <span className="inline-flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${home.containers.unhealthy || home.containers.stopped ? "bg-amber-400" : "bg-accent"}`} />
            {home.containers.running} running{home.containers.stopped ? `, ${home.containers.stopped} stopped` : ""}
            {home.containers.unhealthy ? `, ${home.containers.unhealthy} unhealthy` : ""}
          </span>
        )}
        <Link to="/" className="ml-auto text-xs text-ink-500 hover:text-ink-300">
          Full dashboard
        </Link>
      </div>
    </main>
  );
}
