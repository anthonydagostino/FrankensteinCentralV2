import { AlertTriangle, ExternalLink, Eye, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { useHomePress, usePublicConfig, useSmartHome, useSmartHomeSetup, useWeather } from "../api/hooks";
import type { HomePress, SmartHomeData, SmartHomeSetup } from "../api/types";
import { ErrorState, Skeleton } from "../components/Card";
import { relativeTime } from "../lib/format";
import { doorsWords } from "../lib/smarthome";
import { PANEL_CLASS } from "../lib/ui";
import { useNow } from "../lib/useNow";
import { hasForecast } from "../lib/weather";
import { CameraPanel } from "./smarthome/Camera";
import { ClimatePanel } from "./smarthome/Climate";
import { LightsPanel } from "./smarthome/Lights";
import { MusicPanel } from "./smarthome/Music";
import { Panel } from "./smarthome/Panel";
import { StillToCome } from "./smarthome/StillToCome";
import { VacuumPanel } from "./smarthome/Vacuum";

interface Figure {
  label: string;
  value: string;
  detail: string;
  warn?: boolean;
}

/** The apartment in a row of answers. A figure with no device behind it is left out rather than shown empty. */
function Figures({ data, outside }: { data: SmartHomeData; outside: number | null }) {
  const s = data.summary;
  const doors = doorsWords(data);
  const figures: Figure[] = [];
  if (s.temperature !== null)
    figures.push({ label: "Inside", value: `${Math.round(s.temperature)}°`, detail: outside !== null ? `${outside}° outside` : "Right now" });
  if (s.humidity !== null)
    figures.push({
      label: "Humidity",
      value: `${Math.round(s.humidity)}%`,
      detail: s.humidity < 30 ? "Dry air" : s.humidity > 60 ? "Damp air" : "Comfortable",
      warn: s.humidity > 60,
    });
  if (s.lights_total > 0) figures.push({ label: "Lights on", value: String(s.lights_on), detail: `of ${s.lights_total}` });
  if (doors) figures.push({ label: "Doors and windows", ...doors });
  if (figures.length === 0) return null;
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {figures.map((f, i) => (
        <div key={f.label} className={`${PANEL_CLASS} rise-in px-4 py-3`} style={{ animationDelay: `${i * 60}ms` }}>
          <dt className="text-xs text-ink-300">{f.label}</dt>
          <dd className={`tabular mt-1 text-2xl font-semibold tracking-tight ${f.warn ? "text-amber-300" : "text-ink-100"}`}>{f.value}</dd>
          <dd className="truncate text-xs text-ink-300" title={f.detail}>
            {f.detail}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Recent({ data, order }: { data: SmartHomeData; order: number }) {
  const now = useNow(30_000);
  if (data.activity.length === 0) return null;
  return (
    <Panel title="Recent changes" order={order}>
      <ul className="space-y-2.5">
        {data.activity.slice(0, 6).map((a) => (
          <li key={a.id} className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 text-ink-200">{a.text}</span>
            <span className="shrink-0 text-xs text-ink-400">{relativeTime(a.at, now)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Home({
  data,
  setup,
  readOnly,
  preview,
  connected,
}: {
  data: SmartHomeData;
  setup?: SmartHomeSetup;
  readOnly: boolean;
  preview: boolean;
  connected: boolean;
}) {
  const control = useHomePress(preview);
  const weather = useWeather(usePublicConfig().data?.selected_location).data?.data;
  const outside = weather && hasForecast(weather) && weather.current.temp !== null ? Math.round(weather.current.temp) : null;
  const press = (p: HomePress) => control.mutate(p);
  const alarms = data.hazards.filter((h) => h.on);
  const controls = { press, readOnly };
  return (
    <div className="space-y-4">
      {alarms.map((h) => (
        <p key={h.id} role="alert" className="flex items-center gap-2 rounded-xl border border-red-500/60 bg-red-500/15 p-4 font-semibold text-red-100">
          <AlertTriangle size={18} aria-hidden /> {h.label}: {h.name}
          {h.room ? `, ${h.room}` : ""}
        </p>
      ))}
      {control.isError && <ErrorState message={`That did not go through: ${control.error.message}`} />}
      <Figures data={data} outside={outside} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
        <div className="min-w-0 space-y-4 lg:col-span-8">
          {data.cameras.length > 0 &&
            (readOnly ? (
              <p className={`${PANEL_CLASS} p-4 text-sm text-ink-300`}>The camera shows only when you are signed in, never on the kiosk.</p>
            ) : (
              <CameraPanel cameras={data.cameras} views={setup?.views ?? []} preview={preview} order={2} />
            ))}
          <MusicPanel preview={preview} readOnly={readOnly} order={2} />
          {data.scenes.length > 0 && !readOnly && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Scenes">
              {data.scenes.slice(0, 5).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => press({ entity_id: s.id, action: "scene" })}
                  className={`${PANEL_CLASS} inline-flex h-11 items-center gap-2 px-4 text-sm text-ink-200 hover:border-ink-500`}
                >
                  <Sparkles size={16} className="text-ink-300" aria-hidden /> {s.name}
                </button>
              ))}
            </div>
          )}
          <LightsPanel data={data} {...controls} order={3} />
        </div>
        <div className="min-w-0 space-y-4 lg:col-span-4">
          {data.climate.map((c) => (
            <ClimatePanel key={c.id} climate={c} {...controls} order={2} />
          ))}
          {data.vacuums.map((v) => (
            <VacuumPanel key={v.id} vacuum={v} {...controls} order={3} />
          ))}
          {data.low_batteries.length > 0 && (
            <p className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
              <AlertTriangle size={16} className="shrink-0" aria-hidden />
              {data.low_batteries.map((b) => `${b.name} ${Math.round(b.level)}%`).join(", ")}
            </p>
          )}
          <Recent data={data} order={4} />
          {setup && <StillToCome setup={setup} connected={connected} order={5} />}
        </div>
      </div>
    </div>
  );
}

/** The apartment: camera, lights, thermostat, vacuum. Before Home Assistant is connected it is the list of what is
 * left to do, with the finished page one press away on sample devices. */
export function SmartHomePage({ readOnly }: { readOnly: boolean }) {
  const [preview, setPreview] = useState(false);
  const real = useSmartHome();
  const sample = useSmartHome(true, preview);
  const setup = useSmartHomeSetup().data?.data ?? undefined;
  const env = preview ? sample.data : real.data;
  const data = env?.data ?? null;
  const waiting = real.data?.status === "disabled" && !preview;
  const connected = !!real.data?.data && !real.data.data.sample;
  const failed = (preview ? sample.error?.message : real.error?.message) ?? (env?.status === "error" && env.fetched_at !== null ? env.error : null);
  return (
    <main className="mx-auto max-w-[1500px] space-y-4 px-4 py-4 pb-24">
      <header className="flex min-h-[44px] flex-wrap items-center gap-x-4 gap-y-2 px-1">
        <h1 className="text-xl font-semibold tracking-tight text-ink-100">Smart home</h1>
        {data?.sample && <p className="text-sm text-ink-300">Sample devices, nothing here is real yet.</p>}
        {preview && (
          <button
            type="button"
            onClick={() => setPreview(false)}
            className="ml-auto inline-flex h-10 items-center gap-2 rounded-lg border border-ink-600 px-3 text-sm text-ink-200 hover:bg-ink-800"
          >
            <X size={16} aria-hidden /> Leave the preview
          </button>
        )}
        {data?.url && (
          <a
            href={data.url}
            target="_blank"
            rel="noreferrer"
            className="ml-auto inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm text-ink-300 hover:text-ink-100"
          >
            Open Home Assistant <ExternalLink size={14} aria-hidden />
          </a>
        )}
      </header>
      {failed && <ErrorState message={failed} onRetry={() => void (preview ? sample : real).refetch()} />}
      {waiting ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
          <div className="min-w-0 lg:col-span-7">
            {setup ? <StillToCome setup={setup} connected={false} order={0} /> : <Skeleton className="h-64 w-full" />}
          </div>
          <section className={`${PANEL_CLASS} rise-in p-5 lg:col-span-5`} style={{ animationDelay: "60ms" }} aria-label="Preview">
            <h2 className="text-lg font-semibold text-ink-100">Ready for the new apartment</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-300">
              This page fills itself in as Home Assistant finds devices: rooms, lights, the vacuum, the camera. Until then you can try it with a made-up
              apartment.
            </p>
            <button
              type="button"
              onClick={() => setPreview(true)}
              className="mt-4 inline-flex h-11 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-ink-950 hover:bg-ink-100"
            >
              <Eye size={16} aria-hidden /> Try it with sample devices
            </button>
          </section>
        </div>
      ) : data ? (
        <Home key={String(preview)} data={data} setup={setup} readOnly={readOnly} preview={preview} connected={connected && !preview} />
      ) : (
        !failed && (
          <div className="space-y-4" aria-busy="true">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-96 w-full" />
          </div>
        )
      )}
    </main>
  );
}
