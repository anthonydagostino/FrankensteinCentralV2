import {
  Activity,
  AlertTriangle,
  BadgeDollarSign,
  CalendarDays,
  CloudSun,
  LayoutDashboard,
  ListChecks,
  Moon,
  Sparkles,
  TrainFront,
  Wallet,
} from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  useAttention,
  useBenefits,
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
import type { Envelope, OuraData, PublicConfig } from "../api/types";
import { Chip } from "../components/Bars";
import { Money } from "../components/Money";
import { PrivacyToggle } from "../components/PrivacyToggle";
import { BucketRows } from "../components/BucketList";
import { useKiosk } from "../lib/kioskContext";
import { HEALTH_TONE, healthTitle, hoursMinutes, ouraGlance, scoreTone, stageShares, tempDelta } from "../lib/oura";
import { formatDateOnly, formatHour, formatTime, greeting } from "../lib/format";
import {
  BRIEF_TONE_CLASS,
  benefitSummary,
  briefGlance,
  homeGlance,
  moneyGlance,
  routeColor,
  subwayGlance,
  trainingGlance,
  transitGlance,
  upcomingEvents,
  weatherGlance,
  writeViewMode,
} from "../lib/glance";
import type { SubwayRow, TransitRow } from "../lib/glance";
import { DynamicIcon } from "../lib/icons";
import { PANEL_CLASS, attentionClass } from "../lib/ui";
import { useNow } from "../lib/useNow";
import { TZ } from "../lib/format";
import { formatInTimeZone } from "date-fns-tz";
import { Area, AreaChart, Bar, BarChart, ResponsiveContainer, YAxis } from "recharts";
import { ProgressBar } from "../components/Bars";

/** A panel that never grows the page: content past its box is clipped, not scrolled. */
function Panel({
  title,
  icon,
  envelope,
  children,
  className = "",
  order = 0,
}: {
  title: string;
  icon: ReactNode;
  envelope?: Envelope<unknown>;
  children: ReactNode;
  className?: string;
  /** Position in the entrance sequence: each panel arrives 60ms after the one before (stage the focus). */
  order?: number;
}) {
  const dot = !envelope
    ? "bg-ink-500"
    : envelope.stale || envelope.status === "degraded"
      ? "bg-amber-400"
      : envelope.status === "ok"
        ? "bg-accent"
        : "bg-red-500";
  return (
    <section
      aria-label={title}
      className={`rise-in flex min-h-0 flex-col overflow-hidden ${PANEL_CLASS} p-4 ${className}`}
      style={{ animationDelay: `${order * 60}ms` }}
    >
      <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-400">
        <span className={`h-2 w-2 rounded-full ${dot}`} />
        {icon}
        {title}
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
    </section>
  );
}

/** One module's bad payload empties its own panel instead of taking down the page. */
function safely<T>(module: string, derive: () => T, fallback: T): T {
  try {
    return derive();
  } catch (error) {
    console.error(`[glance] ${module} payload could not be read`, error);
    return fallback;
  }
}

const Empty = ({ text }: { text: string }) => <p className="text-sm text-ink-500">{text}</p>;

const SCORE_TEXT = { good: "text-accent", ok: "text-ink-200", warn: "text-amber-300" } as const;
const STAGE_BG = { deep: "bg-indigo-400", rem: "bg-sky-400", light: "bg-ink-500", awake: "bg-amber-300/70" } as const;

/** The ring on the kiosk: three scores, last night's stage bar, four vitals, and a 14 day readiness line. */
function OuraPanel({ data }: { data: OuraData }) {
  const night = data.sleep?.night ?? null;
  const stages = stageShares(night);
  const scores: [string, number | null | undefined][] = [
    ["Readiness", data.readiness?.score],
    ["Sleep", data.sleep?.score],
    ["Activity", data.activity?.score],
  ];
  const vitals: [string, string][] = [
    ["HRV", night?.average_hrv != null ? `${night.average_hrv} ms` : "--"],
    ["Resting HR", night?.lowest_heart_rate != null ? `${night.lowest_heart_rate} bpm` : "--"],
    ["Body temp", tempDelta(data.readiness?.temperature_deviation)],
    ["SpO2", data.spo2?.average != null ? `${data.spo2.average.toFixed(1)}%` : "--"],
  ];
  return (
    <div className="flex h-full flex-col justify-between gap-2">
      <div className="grid grid-cols-3 gap-2">
        {scores.map(([label, score]) => {
          const tone = scoreTone(score);
          return (
            <div key={label} className="rounded-lg bg-ink-800/50 px-3 py-2">
              <div className="text-[11px] uppercase tracking-wide text-ink-400">{label}</div>
              <div className={`tabular text-3xl font-semibold ${tone ? SCORE_TEXT[tone] : "text-ink-500"}`}>{score ?? "--"}</div>
            </div>
          );
        })}
      </div>
      {night && (
        <div>
          <div className="flex items-baseline justify-between text-xs text-ink-400">
            <span>
              {!data.synced_today ? `${formatDateOnly(data.latest_day, "EEE")} night` : "Last night"}
              {night.bedtime_start && night.bedtime_end ? ` ${formatTime(night.bedtime_start)} to ${formatTime(night.bedtime_end)}` : ""}
            </span>
            <span className="tabular text-base text-ink-200">{hoursMinutes(night.total_sleep_min)}</span>
          </div>
          {stages.length > 0 && (
            <div className="mt-1.5 flex h-2.5 w-full overflow-hidden rounded-full bg-ink-800" aria-label="Sleep stages">
              {stages.map((s) => (
                <div key={s.key} className={STAGE_BG[s.key]} style={{ width: `${s.pct}%` }} title={`${s.label} ${hoursMinutes(s.min)}`} />
              ))}
            </div>
          )}
        </div>
      )}
      <div className="grid grid-cols-4 gap-2">
        {vitals.map(([label, value]) => (
          <div key={label}>
            <div className="text-[11px] text-ink-400">{label}</div>
            <div className="tabular whitespace-nowrap text-base text-ink-200">{value}</div>
          </div>
        ))}
      </div>
      {data.series.length > 1 && (
        <div className="h-16" aria-label="Readiness, 14 days">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data.series} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
              <YAxis domain={[40, 100]} hide />
              <Area
                type="monotone"
                dataKey="readiness_score"
                stroke="#4ade80"
                fill="#4ade80"
                fillOpacity={0.15}
                strokeWidth={1.5}
                isAnimationActive={false}
                connectNulls
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="rounded-lg bg-ink-800/50 px-3 py-2" aria-label="Health signals">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-sm text-ink-200">
            <Chip tone={HEALTH_TONE[data.health?.status ?? "unknown"]}>{healthTitle(data.health)}</Chip>
            {data.stress?.day_summary && <span className="text-xs text-ink-400">stress {data.stress.day_summary}</span>}
          </span>
          {data.battery?.level != null && (
            <span className={`text-xs ${data.battery.level <= 20 && !data.battery.charging ? "text-amber-300" : "text-ink-500"}`}>
              Ring {data.battery.level}%
            </span>
          )}
        </div>
        {data.health && data.health.signals.length > 0 && (
          <ul className="mt-1 space-y-0.5 text-xs text-ink-300">
            {data.health.signals.slice(0, 3).map((sig) => (
              <li key={sig.key}>
                {sig.label} <span className="text-ink-500">{sig.detail}</span>
              </li>
            ))}
          </ul>
        )}
        {data.health?.advice && <div className="mt-1 text-xs text-ink-400">{data.health.advice}</div>}
      </div>
    </div>
  );
}

/** One direction of the train board: departure time, minutes away, status, and whether it runs through. */
function TrainBoard({ heading, rows }: { heading: string; rows: TransitRow[] }) {
  return (
    <div className="flex min-h-0 flex-col">
      <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-500">{heading}</div>
      {rows.length === 0 ? (
        <Empty text="No trains in the next few hours" />
      ) : (
        <ul className="space-y-1.5">
          {rows.map((r) => (
            <li
              key={r.train_id}
              className={`rounded-lg px-3 py-1.5 short:py-1 short:[&:nth-child(n+4)]:hidden ${r.state === "cancelled" ? "bg-ink-800/30 text-ink-500" : "bg-ink-800/50"}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`tabular whitespace-nowrap text-lg ${r.state === "cancelled" ? "line-through" : "text-ink-200"}`}>
                  {formatTime(r.departs)}
                </span>
                <Chip tone={r.tone}>{r.label}</Chip>
              </div>
              <div className="truncate text-xs text-ink-400">
                {r.state === "cancelled" ? "" : r.minutes === 0 ? "now · " : `in ${r.minutes} min · `}
                {r.direct ? "Direct" : r.via ? `via ${r.via}` : r.destination}
                {r.track ? ` · Track ${r.track}` : ""}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One line per direction: the sign label, then the next trains as line bullets with minutes until they arrive. */
function SubwayRows({ stations, large }: { stations: SubwayRow[]; large?: boolean }) {
  return (
    <ul className={large ? "space-y-3" : "space-y-1.5"} aria-label="Subway">
      {stations.map((st) => (
        <li key={st.id} className="rounded-lg bg-ink-800/50 px-3 py-2">
          <div className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-500">
            <span className="truncate">{st.name}</span>
            <span className="flex gap-1">
              {st.routes.map((r) => (
                <span key={r} className={`grid h-4 w-4 place-items-center rounded-full text-[10px] font-bold ${routeColor(r)}`}>
                  {r}
                </span>
              ))}
            </span>
            <span className="ml-auto font-normal normal-case tracking-normal">next trains, minutes away</span>
          </div>
          <div className={`flex flex-col ${large ? "gap-2" : "gap-1"}`}>
            {st.directions.map((d) => (
              <div key={d.label} className="flex min-w-0 items-center gap-3">
                <span className={`shrink-0 truncate ${large ? "w-28 text-base" : "w-20 text-sm"} text-ink-400`}>{d.label}</span>
                {d.arrivals.length === 0 ? (
                  <span className="text-xs text-ink-500">none in the next 45 min</span>
                ) : (
                  d.arrivals.map((a, i) => (
                    <span key={`${a.route}-${i}`} className="inline-flex items-baseline gap-1 whitespace-nowrap">
                      <span
                        className={`grid ${large ? "h-7 w-7 text-sm" : "h-5 w-5 text-[11px]"} translate-y-0.5 place-items-center rounded-full font-bold ${routeColor(a.route)}`}
                      >
                        {a.route}
                      </span>
                      <span className={`tabular ${large ? "text-xl" : "text-base"} text-ink-200`}>{a.minutes === 0 ? "now" : a.minutes}</span>
                      {a.minutes > 0 && <span className="text-xs text-ink-500">min</span>}
                    </span>
                  ))
                )}
              </div>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function GlancePage({ config }: { config?: PublicConfig }) {
  const now = useNow(1000);
  const navigate = useNavigate();
  const kiosk = useKiosk();
  const [moonPulse, setMoonPulse] = useState(0);
  const attention = useAttention(config?.selected_location);
  const brief = useBrief(config?.selected_location);
  const calendar = useCalendar(7);
  const weather = useWeather(config?.selected_location);
  const finance = useFinance();
  const training = useTraining();
  const benefits = useBenefits();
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
  const metro = safely("subway", () => subwayGlance(subway.data?.data), null);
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
            <button
              type="button"
              onClick={() => {
                setMoonPulse((n) => n + 1);
                kiosk.screenOff();
              }}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-300 hover:bg-ink-700 hover:text-ink-200"
              title="Screen off: click or press a key to wake"
              aria-label="Screen off"
            >
              <span key={moonPulse} className={`inline-flex ${moonPulse ? "confirm-pulse" : ""}`}>
                <Moon size={20} />
              </span>
            </button>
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
            [...daily.actions.slice(1), ...daily.notes.map((n) => ({ ...n, tone: n.tone === "bad" || n.tone === "warn" ? n.tone : ("info" as const) }))]
              .slice(0, 4)
              .map((item) => (
                <span
                  key={item.key}
                  title={item.detail ?? item.title}
                  className={`inline-flex max-w-[30rem] items-center gap-2 truncate rounded-lg border px-3 py-1 text-sm ${BRIEF_TONE_CLASS[item.tone] ?? BRIEF_TONE_CLASS.info}`}
                >
                  <DynamicIcon name={item.icon} size={14} className="shrink-0" />
                  <span className="truncate">{item.title}</span>
                </span>
              ))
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
            <ul className="space-y-1.5">
              {events.map((ev, i) => {
                const first = i === 0 || events[i - 1].date !== ev.date;
                return (
                  <li key={ev.id} className="short:[&:nth-child(n+4)]:hidden">
                    {first && (
                      <div className="mb-1 mt-2 text-xs font-semibold uppercase tracking-wide text-ink-500 first:mt-0">
                        {ev.day === "today" ? "Today" : ev.day === "tomorrow" ? "Tomorrow" : formatDateOnly(ev.date, "EEEE, MMM d")}
                      </div>
                    )}
                    <div className={`flex items-center gap-3 rounded-lg px-3 py-1.5 short:py-1 ${ev.in_progress ? "bg-accent/10" : "bg-ink-800/50"}`}>
                      <span className="h-7 w-1 shrink-0 rounded" style={{ background: ev.color }} />
                      <span className="w-20 shrink-0 text-sm text-ink-400">{ev.all_day ? "All day" : formatTime(ev.start)}</span>
                      <span className="flex min-w-0 flex-1 items-baseline gap-2">
                        <span className="truncate text-base text-ink-200">{ev.title}</span>
                        {ev.location && !/^https?:\/\//i.test(ev.location) && <span className="truncate text-xs text-ink-500">{ev.location}</span>}
                      </span>
                      {ev.in_progress && <Chip tone="good">now</Chip>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title="Weather" order={2} icon={<CloudSun size={14} />} envelope={weather.data}>
          {!w ? (
            <Empty text="No weather data" />
          ) : (
            <div className="flex h-full flex-col justify-between">
              <div className="grid grid-cols-5 gap-2 text-center">
                {w.hours.map((h) => (
                  <div key={h.time} className="rounded-lg bg-ink-800/50 py-3 short:py-2">
                    <div className="text-xs text-ink-400">{formatHour(h.time)}</div>
                    <DynamicIcon name={h.icon} size={28} className="mx-auto my-1.5 text-ink-300" />
                    <div className="text-xl text-ink-200">{h.temp !== null ? `${Math.round(h.temp)}°` : "--"}</div>
                    <div className={`text-xs ${h.pop >= 20 ? "text-sky-300" : "text-transparent"}`}>{h.pop}%</div>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between text-sm text-ink-400 short:hidden">
                <span>Feels {w.feels_like !== null ? `${Math.round(w.feels_like)}°` : "--"}</span>
                <span>Wind {w.wind_mph !== null ? `${Math.round(w.wind_mph)} mph` : "--"}</span>
                <span>Humidity {w.humidity !== null ? `${Math.round(w.humidity)}%` : "--"}</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {w.days.map((d) => (
                  <div key={d.date} className="flex items-center gap-3 rounded-lg bg-ink-800/50 px-3 py-2">
                    <DynamicIcon name={d.icon} size={22} className="shrink-0 text-ink-300" />
                    <div className="min-w-0 leading-tight">
                      <div className="text-xs text-ink-400">{formatDateOnly(d.date, "EEE")}</div>
                      <div className="text-base text-ink-200">
                        {d.hi !== null ? `${Math.round(d.hi)}°` : "--"} <span className="text-ink-500">/ {d.lo !== null ? `${Math.round(d.lo)}°` : "--"}</span>
                      </div>
                      <div className={`text-xs short:hidden ${d.pop >= 20 ? "text-sky-300" : "text-transparent"}`}>{d.pop}% rain</div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex min-h-6 items-center gap-2 text-sm text-ink-300">
                {w.alerts > 0 && (
                  <Chip tone="bad">
                    <AlertTriangle size={12} /> {w.alerts} alert{w.alerts > 1 ? "s" : ""}
                  </Chip>
                )}
                {w.badges.map((b) => (
                  <Chip key={b} tone="info">
                    {b}
                  </Chip>
                ))}
                {w.alerts === 0 && w.badges.length === 0 && <span className="text-ink-500">No alerts</span>}
              </div>
            </div>
          )}
        </Panel>

        <Panel title="Money" order={3} icon={<Wallet size={14} />} envelope={finance.data}>
          {!money ? (
            <Empty text="No finance data" />
          ) : (
            <div className="flex h-full flex-col justify-between">
              <div className="flex items-end justify-between">
                <div>
                  <div className="text-xs text-ink-400">Net worth</div>
                  <div className="text-5xl font-semibold text-ink-200 short:text-4xl">
                    <Money value={money.net_worth} whole strong />
                  </div>
                </div>
                {money.stale && <Chip tone="warn">stale</Chip>}
              </div>
              {money.daily.length > 1 && (
                <div className="min-h-0 flex-1 py-3" aria-label="Daily spend this month">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={money.daily} margin={{ top: 0, right: 0, bottom: 0, left: 0 }} barCategoryGap="20%">
                      <Bar dataKey="amount" fill="#4ade80" fillOpacity={0.55} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <div className="text-xs text-ink-400">Spent this month</div>
                  <div className="text-2xl text-ink-200">
                    <Money value={money.mtd_spend} whole />
                  </div>
                  {money.pace && (
                    <div className={`text-xs ${money.pace_tone === "warn" ? "text-amber-300" : money.pace_tone === "good" ? "text-accent" : "text-ink-400"}`}>
                      {money.pace}
                    </div>
                  )}
                </div>
                <div>
                  <div className="text-xs text-ink-400">Left to spend</div>
                  <div className="text-2xl text-ink-200">{money.left_to_spend === null ? "--" : <Money value={money.left_to_spend} whole />}</div>
                  <div className="text-xs text-ink-500">after bills and budgets</div>
                </div>
                <div>
                  <div className="text-xs text-ink-400">Bills in 7 days</div>
                  <div className="text-2xl text-ink-200">{money.bills_count === 0 ? "None" : <Money value={money.bills_total} whole />}</div>
                  {money.bills_count > 0 && <div className="text-xs text-ink-400">{money.bills_count} due</div>}
                </div>
              </div>
            </div>
          )}
        </Panel>

        <Panel title="Trains" order={4} icon={<TrainFront size={14} />} envelope={transit.data ?? subway.data}>
          {!trains && !metro ? (
            <Empty text="No train data" />
          ) : (
            <div className="flex h-full flex-col gap-3">
              {trains && (
                <div className={`grid grid-cols-2 gap-4 ${metro ? "min-h-0 flex-1 overflow-hidden" : "h-full"}`}>
                  <TrainBoard heading={`${trains.from} to ${trains.to}`} rows={trains.outbound} />
                  <TrainBoard heading={`${trains.to} to ${trains.from}`} rows={trains.inbound} />
                </div>
              )}
              {metro && (
                <div className={trains ? "shrink-0" : "min-h-0 flex-1"}>
                  <SubwayRows stations={metro.stations} large={!trains} />
                  {metro.disruptions > 0 && (
                    <div
                      className="mt-1.5 truncate text-xs text-amber-300"
                      title={metro.alerts
                        .filter((a) => a.disruption)
                        .map((a) => a.header)
                        .join("\n")}
                    >
                      {metro.alerts.find((a) => a.disruption)?.header}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </Panel>

        <Panel title="Lock-In" order={5} icon={<Activity size={14} />} envelope={training.data}>
          {!train ? (
            <Empty text="No training data" />
          ) : (
            <div className="flex h-full flex-col justify-between">
              <div className="flex items-end justify-between">
                <div>
                  <div className="text-xs text-ink-400">Sessions this week</div>
                  <div className="text-5xl font-semibold text-ink-200 short:text-4xl">{train.sessions}</div>
                </div>
                <div className="text-right">
                  <div className="text-2xl text-ink-200">{train.streak_weeks} wk streak</div>
                  {train.risk === "at_risk" && <Chip tone="warn">streak at risk</Chip>}
                  {train.risk === "lost" && <Chip tone="bad">streak lost</Chip>}
                  {train.phase && (train.risk === "safe" || train.risk === "ok") && <div className="text-xs text-ink-400">{train.phase}</div>}
                </div>
              </div>
              {ring && (
                <div className="grid grid-cols-4 gap-2 short:hidden 2xl:hidden" aria-label="Oura summary">
                  {[
                    ["Readiness", ring.readiness == null ? "--" : String(ring.readiness), ring.synced ? "last night" : "not synced"],
                    ["Sleep", ring.sleep == null ? "--" : String(ring.sleep), ring.slept],
                    ["HRV", ring.hrv == null ? "--" : `${ring.hrv} ms`, ""],
                    ["Resting HR", ring.rhr == null ? "--" : `${ring.rhr} bpm`, ""],
                  ].map(([label, value, sub]) => (
                    <div key={label} className="rounded-lg bg-ink-800/50 px-3 py-2">
                      <div className="text-[11px] text-ink-400">{label}</div>
                      <div className={`tabular whitespace-nowrap text-lg ${ring.synced ? "text-ink-200" : "text-ink-500"}`}>{value}</div>
                      <div className="text-[11px] text-ink-500">{sub || "\u00a0"}</div>
                    </div>
                  ))}
                </div>
              )}
              {train.week && (
                <div className="grid grid-cols-7 gap-2">
                  {train.week.map((d) => (
                    <div
                      key={d.date}
                      className={`rounded-md py-3 text-center text-base short:py-2 ${d.done ? "bg-accent/25 text-accent" : d.today ? "border border-ink-500 text-ink-200" : d.future ? "bg-ink-800/40 text-ink-500" : "bg-ink-800/60 text-ink-500"}`}
                    >
                      {d.label}
                    </div>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <div className="text-xs text-ink-400">Weight, 7 day avg</div>
                  <div className="text-2xl text-ink-200">{train.weight.avg7 !== null ? `${train.weight.avg7} lb` : "--"}</div>
                </div>
                <div>
                  <div className="text-xs text-ink-400">Weekly change</div>
                  <div className={`text-2xl ${train.weight.on_track === false ? "text-amber-300" : "text-ink-200"}`}>
                    {train.weight.weekly_change !== null ? `${train.weight.weekly_change > 0 ? "+" : ""}${train.weight.weekly_change} lb` : "--"}
                  </div>
                  {train.weight.target !== null && (
                    <div className="text-xs text-ink-500">
                      target {train.weight.target > 0 ? "+" : ""}
                      {train.weight.target} lb/wk
                    </div>
                  )}
                </div>
                <div className="min-w-0" aria-label="Today's verdict">
                  <div className="text-xs text-ink-400">Today</div>
                  {verdict && verdict.verdict !== "unknown" ? (
                    <>
                      <div
                        className={`truncate text-2xl ${verdict.verdict === "go" ? "text-accent" : verdict.verdict === "light" ? "text-amber-300" : verdict.verdict === "rest" ? "text-red-300" : "text-ink-200"}`}
                      >
                        {verdict.trained_today
                          ? "Trained"
                          : verdict.verdict === "go"
                            ? `Lift: ${verdict.session ?? "go"}`
                            : verdict.verdict === "light"
                              ? "Go light"
                              : "Rest"}
                      </div>
                      <div className="truncate text-xs text-ink-500" title={verdict.reason}>
                        {verdict.factors.slice(0, 2).join(", ")}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-2xl text-ink-200">{train.trained_today ? "Trained" : train.next ? train.next : "Rest"}</div>
                      <div className={`text-xs ${train.weighed_today ? "text-ink-500" : "text-amber-300"}`}>
                        {train.weighed_today ? "Weighed in" : "No weigh-in yet"}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </Panel>

        <Panel title="Amex benefits" order={6} icon={<BadgeDollarSign size={14} />} envelope={benefits.data}>
          {cards.length === 0 ? (
            <Empty text="No benefits data" />
          ) : (
            <div className="flex h-full flex-col justify-between">
              <div className="grid grid-cols-2 gap-4">
                {cards.map((c) => (
                  <div key={c.card}>
                    <div className="text-xs text-ink-400">{c.label}</div>
                    <div className="text-3xl font-semibold text-ink-200">
                      {c.used} <span className="text-base font-normal text-ink-400">of {c.total} used</span>
                    </div>
                    <ProgressBar value={c.used} max={Math.max(c.total, 1)} className="my-2" />
                    <div className="text-xs text-ink-400 short:hidden">
                      {c.open} open{c.pending ? `, ${c.pending} pending` : ""}
                    </div>
                  </div>
                ))}
              </div>
              <div>
                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-500">Expiring soon</div>
                <ul className="space-y-1.5 text-base">
                  {cards
                    .flatMap((c) => c.expiring.map((e) => ({ ...e, card: c.label })))
                    .sort((a, b) => a.days_left - b.days_left)
                    .slice(0, 5)
                    .map((e) => (
                      <li
                        key={`${e.card}:${e.name}`}
                        className="flex items-center justify-between gap-2 rounded-lg bg-ink-800/50 px-3 py-1.5 short:py-1 short:[&:nth-child(n+4)]:hidden"
                      >
                        <span className="min-w-0 truncate text-ink-200">
                          {e.name} <span className="text-xs text-ink-500">{e.card}</span>
                        </span>
                        <span className="shrink-0 text-amber-300">
                          <Money open value={e.remaining} /> · {e.days_left}d
                        </span>
                      </li>
                    ))}
                  {cards.every((c) => c.expiring.length === 0) && <li className="text-sm text-ink-500">Nothing expiring soon</li>}
                </ul>
              </div>
            </div>
          )}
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
          <span className={`h-2 w-2 rounded-full ${home.plex_ok ? "bg-accent" : "bg-red-500"}`} />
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
