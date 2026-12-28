import { FlaskConical, History, Plus, Save, Settings2, Trash2 } from "lucide-react";
import { formatInTimeZone } from "date-fns-tz";
import { useMemo, useState } from "react";
import { useMode, useModeHistory, useModeSettings, useSaveModeSettings, useSimulateMode } from "../api/hooks";
import type { ModeName, ModeSettings, OverrideUntil, SimCalendar, SimLocation, SimulateBody, SimulateResult } from "../api/types";
import { Chip } from "../components/Bars";
import { ErrorState } from "../components/Card";
import { TZ, formatDate, formatTime } from "../lib/format";
import { STEP_LABEL, durations, localToIso, minutesText, triggerText } from "../lib/modeHistory";
import { EXPIRY_OPTIONS, MODE_ICON, MODE_LABEL, modeTone } from "../lib/modes";
import { PANEL_CLASS } from "../lib/ui";

const INPUT = "h-10 w-full rounded-lg border border-ink-700 bg-ink-900 px-2 text-sm text-ink-200";
const LABEL = "block text-xs text-ink-400";
const BUTTON = "flex h-10 items-center justify-center gap-2 rounded-lg border px-3 text-sm";
const PRIMARY = `${BUTTON} border-accent/50 bg-accent/10 text-accent hover:bg-accent/20 disabled:opacity-50`;
const QUIET = `${BUTTON} border-ink-700 bg-ink-800/60 text-ink-300 hover:bg-ink-700`;
const MODES: ModeName[] = ["HOME", "OFFICE", "WFH", "WORK_TRAVEL", "WEEKEND_AWAY", "VACATION", "SICK"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Now as a datetime-local value in New York, the zone the rules run in. */
const nowLocal = () => formatInTimeZone(new Date(), TZ, "yyyy-MM-dd'T'HH:mm");

/** The list with some fields of one row changed. */
const patchAt = <T,>(rows: T[], index: number, change: Partial<T>): T[] => rows.map((row, i) => (i === index ? { ...row, ...change } : row));

function Panel({
  title,
  icon: Icon,
  children,
  delay = 0,
  aria,
}: {
  title: string;
  icon: typeof History;
  children: React.ReactNode;
  delay?: number;
  aria?: string;
}) {
  return (
    <section className={`${PANEL_CLASS} rise-in p-4`} style={{ animationDelay: `${delay}ms` }} aria-label={aria ?? title}>
      <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-ink-200">
        <Icon size={16} className="text-ink-400" aria-hidden /> {title}
      </h2>
      {children}
    </section>
  );
}

function ModeChip({ mode, source }: { mode: ModeName; source: string }) {
  const Icon = MODE_ICON[mode];
  return (
    <Chip tone={modeTone({ mode, source: source as never })}>
      <Icon size={12} aria-hidden /> {MODE_LABEL[mode]}
    </Chip>
  );
}

function HistoryPanel() {
  const q = useModeHistory(30);
  const rows = useMemo(() => q.data?.items ?? [], [q.data]);
  const lengths = useMemo(() => durations(rows), [rows]);
  return (
    <Panel title="Last 30 days" icon={History} delay={60}>
      {q.isLoading ? (
        <p className="text-sm text-ink-500">Loading</p>
      ) : !q.data ? (
        <ErrorState message={q.error?.message ?? null} onRetry={() => void q.refetch()} />
      ) : rows.length === 0 ? (
        <p className="text-sm text-ink-500">No mode changes yet. A row is written only when the mode changes.</p>
      ) : (
        <ol className="divide-y divide-ink-800" aria-label="Mode history">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5">
              <ModeChip mode={r.mode} source={r.source} />
              <span className="text-sm text-ink-200">
                {formatDate(r.started_at)} {formatTime(r.started_at)}
              </span>
              <span className="tabular text-xs text-ink-400">{minutesText(lengths.get(r.id) ?? 0)}</span>
              <span className="w-full text-xs text-ink-400 sm:w-auto sm:flex-1">
                {r.reason}, {triggerText(r.trigger)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function Simulator({ zones }: { zones: string[] }) {
  const run = useSimulateMode();
  const [at, setAt] = useState(nowLocal);
  const [overrideMode, setOverrideMode] = useState<"live" | "none" | ModeName>("live");
  const [until, setUntil] = useState<OverrideUntil>("4h");
  const [liveCalendar, setLiveCalendar] = useState(true);
  const [calendar, setCalendar] = useState<SimCalendar[]>([]);
  const [liveLocations, setLiveLocations] = useState(true);
  const [locations, setLocations] = useState<SimLocation[]>([]);
  const [pulse, setPulse] = useState(false);
  const result: SimulateResult | undefined = run.data;
  const submit = () => {
    const body: SimulateBody = {};
    const iso = localToIso(at);
    if (iso) body.at = iso;
    if (overrideMode === "none") body.no_override = true;
    else if (overrideMode !== "live") body.override = { mode: overrideMode, until };
    if (!liveCalendar) body.calendar = calendar.map((c) => ({ ...c, start: localToIso(c.start) ?? c.start, end: localToIso(c.end) ?? c.end }));
    if (!liveLocations) body.locations = locations.map((l) => ({ ...l, at: localToIso(l.at) ?? l.at }));
    setPulse(true);
    window.setTimeout(() => setPulse(false), 300);
    run.mutate(body);
  };
  return (
    <Panel title="Simulator" icon={FlaskConical} delay={120}>
      <p className="mb-3 text-xs text-ink-400">Ask what the engine would decide at a time with these inputs. Nothing is saved.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={LABEL}>
          At (New York time)
          <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className={INPUT} aria-label="Simulate at" />
        </label>
        <label className={LABEL}>
          Manual override
          <select
            value={overrideMode}
            onChange={(e) => setOverrideMode(e.target.value as typeof overrideMode)}
            className={INPUT}
            aria-label="Simulated override"
          >
            <option value="live">What is set now</option>
            <option value="none">None</option>
            {MODES.map((m) => (
              <option key={m} value={m}>
                {MODE_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
        {overrideMode !== "live" && overrideMode !== "none" && (
          <label className={LABEL}>
            Override lasts
            <select value={until} onChange={(e) => setUntil(e.target.value as OverrideUntil)} className={INPUT}>
              {EXPIRY_OPTIONS.filter((o) => o.key !== "date").map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11px] uppercase tracking-wide text-ink-500">Tagged calendar events</span>
          <label className="flex min-h-10 items-center gap-2 text-xs text-ink-400">
            <input type="checkbox" className="accent-[#dfe3e8]" checked={liveCalendar} onChange={(e) => setLiveCalendar(e.target.checked)} /> Use the live
            calendar
          </label>
        </div>
        {!liveCalendar && (
          <div className="space-y-2">
            {calendar.map((c, i) => (
              <div key={i} className="grid gap-2 rounded-lg bg-ink-800/50 p-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]">
                <select
                  value={c.mode}
                  onChange={(e) => setCalendar(patchAt(calendar, i, { mode: e.target.value as ModeName }))}
                  className={INPUT}
                  aria-label="Event mode"
                >
                  {MODES.filter((m) => m !== "SICK" && m !== "HOME").map((m) => (
                    <option key={m} value={m}>
                      {MODE_LABEL[m]}
                    </option>
                  ))}
                </select>
                <input
                  value={c.title}
                  placeholder="Title"
                  onChange={(e) => setCalendar(patchAt(calendar, i, { title: e.target.value }))}
                  className={INPUT}
                  aria-label="Event title"
                />
                <input
                  type="datetime-local"
                  value={c.start}
                  onChange={(e) => setCalendar(patchAt(calendar, i, { start: e.target.value }))}
                  className={INPUT}
                  aria-label="Event start"
                />
                <input
                  type="datetime-local"
                  value={c.end}
                  onChange={(e) => setCalendar(patchAt(calendar, i, { end: e.target.value }))}
                  className={INPUT}
                  aria-label="Event end"
                />
                <button
                  type="button"
                  className={`${QUIET} h-10 w-10 px-0`}
                  aria-label="Remove event"
                  onClick={() => setCalendar(calendar.filter((_, j) => j !== i))}
                >
                  <Trash2 size={14} aria-hidden />
                </button>
              </div>
            ))}
            <button type="button" className={QUIET} onClick={() => setCalendar([...calendar, { mode: "WFH", title: "", start: at, end: at, all_day: false }])}>
              <Plus size={14} aria-hidden /> Add event
            </button>
          </div>
        )}
      </div>

      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11px] uppercase tracking-wide text-ink-500">Phone location events</span>
          <label className="flex min-h-10 items-center gap-2 text-xs text-ink-400">
            <input type="checkbox" className="accent-[#dfe3e8]" checked={liveLocations} onChange={(e) => setLiveLocations(e.target.checked)} /> Use the live
            events
          </label>
        </div>
        {!liveLocations && (
          <div className="space-y-2">
            {locations.map((l, i) => (
              <div key={i} className="grid gap-2 rounded-lg bg-ink-800/50 p-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
                <select value={l.zone} onChange={(e) => setLocations(patchAt(locations, i, { zone: e.target.value }))} className={INPUT} aria-label="Zone">
                  {zones.map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </select>
                <select
                  value={l.event}
                  onChange={(e) => setLocations(patchAt(locations, i, { event: e.target.value as "arrive" | "leave" }))}
                  className={INPUT}
                  aria-label="Event"
                >
                  <option value="arrive">arrive</option>
                  <option value="leave">leave</option>
                </select>
                <input
                  type="datetime-local"
                  value={l.at}
                  onChange={(e) => setLocations(patchAt(locations, i, { at: e.target.value }))}
                  className={INPUT}
                  aria-label="Event time"
                />
                <button
                  type="button"
                  className={`${QUIET} h-10 w-10 px-0`}
                  aria-label="Remove location event"
                  onClick={() => setLocations(locations.filter((_, j) => j !== i))}
                >
                  <Trash2 size={14} aria-hidden />
                </button>
              </div>
            ))}
            <button type="button" className={QUIET} onClick={() => setLocations([...locations, { zone: zones[0] ?? "home", event: "arrive", at }])}>
              <Plus size={14} aria-hidden /> Add location event
            </button>
          </div>
        )}
      </div>

      <button type="button" onClick={submit} disabled={run.isPending} className={`${PRIMARY} mt-4 w-full sm:w-auto ${pulse ? "confirm-pulse" : ""}`}>
        <FlaskConical size={14} aria-hidden /> Run
      </button>
      {run.isError && <p className="mt-2 text-xs text-red-300">{String(run.error?.message ?? "The simulation failed")}</p>}
      {result && (
        <div className="mt-4 rounded-lg bg-ink-800/60 p-3" aria-label="Simulation result">
          <div className="flex flex-wrap items-center gap-2">
            <ModeChip mode={result.mode} source={result.source} />
            <span className="text-sm text-ink-200">{result.reason}</span>
          </div>
          <div className="mt-1 text-xs text-ink-400">
            At {formatDate(result.at)} {formatTime(result.at)}
            {result.expires_at ? `, ends ${formatDate(result.expires_at)} ${formatTime(result.expires_at)}` : ""}
            {result.next_change_at ? `, next check ${formatDate(result.next_change_at)} ${formatTime(result.next_change_at)}` : ""}
          </div>
          <ol className="mt-3 space-y-1" aria-label="Decision steps">
            {result.trace.map((t) => (
              <li key={t.step} className={`flex flex-wrap items-baseline gap-x-2 text-xs ${t.won ? "text-ink-100" : "text-ink-500"}`}>
                <span className="w-40 shrink-0">{STEP_LABEL[t.step]}</span>
                <span className={t.won ? "font-semibold text-accent" : ""}>{t.mode ? MODE_LABEL[t.mode] : "no opinion"}</span>
                {t.reason && <span>{t.reason}</span>}
                {t.won && <span className="text-accent">(wins)</span>}
              </li>
            ))}
          </ol>
        </div>
      )}
    </Panel>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className={LABEL}>
      {label}
      {children}
    </label>
  );
}

function SettingsPanel() {
  const q = useModeSettings();
  const save = useSaveModeSettings();
  const [draft, setDraft] = useState<ModeSettings | null>(null);
  // what stands in the number boxes and the holiday box while it is typed: half a date, or nothing yet, is not a setting
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [pulse, setPulse] = useState(false);
  const blank = Object.entries(typed).some(([key, value]) => key !== "holidays" && value.trim() === "");
  const done = () => {
    setDraft(null);
    setTyped({});
  };
  const s = draft ?? q.data;
  if (!s) {
    return (
      <Panel title="Rules" icon={Settings2} delay={180}>
        {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : <p className="text-sm text-ink-500">Loading</p>}
      </Panel>
    );
  }
  const set = <K extends keyof ModeSettings>(key: K, value: ModeSettings[K]) => setDraft({ ...s, [key]: value });
  const text = <K extends keyof ModeSettings>(key: K, type = "text") => (
    <input type={type} value={String(s[key] ?? "")} onChange={(e) => set(key, e.target.value as ModeSettings[K])} className={INPUT} />
  );
  const number = (key: "location_expiry_hours" | "location_min_gap_minutes" | "override_hours" | "location_retention_days") => (
    <input
      type="number"
      value={typed[key] ?? String(s[key])}
      onChange={(e) => {
        setTyped({ ...typed, [key]: e.target.value });
        set(key, e.target.value.trim() === "" ? s[key] : Number(e.target.value));
      }}
      className={INPUT}
    />
  );
  const weekdayTime = (name: string, day: "weekend_from_weekday" | "weekend_until_weekday", time: "weekend_from" | "weekend_until") => (
    <div className="flex gap-2">
      <select value={s[day]} onChange={(e) => set(day, Number(e.target.value))} className={INPUT} aria-label={name}>
        {WEEKDAYS.map((d, i) => (
          <option key={d} value={i}>
            {d}
          </option>
        ))}
      </select>
      {text(time, "time")}
    </div>
  );
  const submit = () => {
    setPulse(true);
    window.setTimeout(() => setPulse(false), 300);
    save.mutate(s, { onSuccess: done });
  };
  return (
    <Panel title="Rules" icon={Settings2} delay={180}>
      <p className="mb-3 text-xs text-ink-400">
        Every time, zone, tag, holiday and expiry the engine uses. Times are in the home zone, or the travel zone while one is set.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Work starts on">{text("work_start_date", "date")}</Field>
        <Field label="Home time zone">{text("timezone")}</Field>
        <Field label="Travel time zone (blank when home)">
          <input
            value={s.travel_timezone ?? ""}
            onChange={(e) => set("travel_timezone", e.target.value || null)}
            className={INPUT}
            placeholder="Europe/Lisbon"
          />
        </Field>
        <Field label="Office from">{text("office_start", "time")}</Field>
        <Field label="Office until">{text("office_end", "time")}</Field>
        <Field label="Still home at (switch to WFH)">{text("wfh_check", "time")}</Field>
        <Field label="After leaving the office, stay Office until">{text("leave_office_until", "time")}</Field>
        <Field label="Weekend away from">{weekdayTime("Weekend from weekday", "weekend_from_weekday", "weekend_from")}</Field>
        <Field label="Weekend away until">{weekdayTime("Weekend until weekday", "weekend_until_weekday", "weekend_until")}</Field>
        <Field label="Location expires after (hours)">{number("location_expiry_hours")}</Field>
        <Field label="Minimum gap between location changes (minutes)">{number("location_min_gap_minutes")}</Field>
        <Field label="Short override (hours)">{number("override_hours")}</Field>
        <Field label="Keep location events (days)">{number("location_retention_days")}</Field>
      </div>
      <div className="mt-3">
        <div className="mb-1.5 text-[11px] uppercase tracking-wide text-ink-500">Workdays</div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Workdays">
          {WEEKDAYS.map((d, i) => {
            const on = s.workdays.includes(i);
            return (
              <button
                key={d}
                type="button"
                aria-pressed={on}
                onClick={() => set("workdays", on ? s.workdays.filter((x) => x !== i) : [...s.workdays, i].sort())}
                className={`${BUTTON} h-10 w-14 px-0 ${on ? "border-accent/50 bg-accent/10 text-accent" : "border-ink-700 bg-ink-800/60 text-ink-400"}`}
              >
                {d}
              </button>
            );
          })}
        </div>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Holidays, one date per line (YYYY-MM-DD)">
          <textarea
            value={typed.holidays ?? s.holidays.join("\n")}
            onChange={(e) => {
              setTyped({ ...typed, holidays: e.target.value });
              set("holidays", e.target.value.split(/\s+/).filter(Boolean));
            }}
            rows={4}
            className="w-full rounded-lg border border-ink-700 bg-ink-900 px-2 py-1.5 text-sm text-ink-200"
          />
        </Field>
        <div className="grid gap-3">
          <div className="grid grid-cols-3 gap-2">
            {(["home", "office", "weekend"] as const).map((z) => (
              <Field key={z} label={`Zone: ${z}`}>
                <input value={s.zones[z]} onChange={(e) => set("zones", { ...s.zones, [z]: e.target.value })} className={INPUT} />
              </Field>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {(["worktrip", "vacation", "away", "office", "wfh"] as const).map((t) => (
              <Field key={t} label={`Tag: ${t}`}>
                <input value={s.tags[t]} onChange={(e) => set("tags", { ...s.tags, [t]: e.target.value })} className={INPUT} />
              </Field>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={submit} disabled={!draft || blank || save.isPending} className={`${PRIMARY} ${pulse ? "confirm-pulse" : ""}`}>
          <Save size={14} aria-hidden /> Save rules
        </button>
        {draft && (
          <button type="button" onClick={done} className={QUIET}>
            Discard
          </button>
        )}
        {save.isError && <span className="text-xs text-red-300">{String(save.error?.message ?? "Could not save")}</span>}
        {save.isSuccess && !draft && <span className="text-xs text-ink-400">Saved. The mode was re-evaluated.</span>}
      </div>
    </Panel>
  );
}

export function ModesPage({ readOnly }: { readOnly: boolean }) {
  const mode = useMode();
  const data = mode.data?.data;
  const zones = data?.location.zones ?? ["home", "office", "union"];
  return (
    <main className="mx-auto max-w-[1100px] space-y-4 px-4 py-4 pb-24">
      <h1 className="text-xl font-semibold text-ink-200">Life modes</h1>
      <section className={`${PANEL_CLASS} rise-in p-4`} aria-label="Current mode">
        {data ? (
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <ModeChip mode={data.mode} source={data.source} />
            <span className="text-sm text-ink-200">{data.reason}</span>
            <span className="text-xs text-ink-400">
              since {formatDate(data.since)} {formatTime(data.since)}
              {data.next_change_at ? `, next check ${formatDate(data.next_change_at)} ${formatTime(data.next_change_at)}` : ""}
            </span>
          </div>
        ) : mode.error || mode.data ? (
          <ErrorState message={mode.error?.message ?? mode.data?.error ?? null} onRetry={() => void mode.refetch()} />
        ) : (
          <p className="text-sm text-ink-500">Loading</p>
        )}
      </section>
      <HistoryPanel />
      <Simulator zones={zones} />
      {!readOnly && <SettingsPanel />}
    </main>
  );
}
