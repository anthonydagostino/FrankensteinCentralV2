import { Activity, BatteryLow, Moon, Zap } from "lucide-react";
import { useMemo } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useOura } from "../api/hooks";
import type { OuraData } from "../api/types";
import { Chip, ProgressBar } from "../components/Bars";
import { Card } from "../components/Card";
import { formatDateOnly, formatTime } from "../lib/format";
import { HEALTH_TONE, VERDICT_TONE, healthTitle, hoursMinutes, scoreLabel, scoreTone, stageShares, tempDelta, weekAverage } from "../lib/oura";
import { TOOLTIP_STYLE } from "../lib/ui";

const TONE_TEXT = { good: "text-accent", ok: "text-ink-200", warn: "text-amber-300" } as const;
const TONE_BAR = { good: "bg-accent", ok: "bg-sky-400", warn: "bg-amber-400" } as const;
const STAGE_BG = { deep: "bg-indigo-400", rem: "bg-sky-400", light: "bg-ink-500", awake: "bg-amber-300/70" } as const;

function Score({ label, score, icon }: { label: string; score: number | null | undefined; icon: React.ReactNode }) {
  const tone = scoreTone(score);
  return (
    <div className="rounded-lg bg-ink-800/50 p-3">
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-ink-400">
        {icon} {label}
      </div>
      <div className={`tabular mt-1 text-3xl font-semibold ${tone ? TONE_TEXT[tone] : "text-ink-500"}`}>{score ?? "--"}</div>
      <ProgressBar value={score ?? 0} max={100} className="mt-2" color={tone ? TONE_BAR[tone] : "bg-ink-600"} height="h-1.5" />
      <div className="mt-1 text-[11px] text-ink-400">{scoreLabel(score)}</div>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string | null }) {
  return (
    <div>
      <div className="text-[11px] text-ink-400">{label}</div>
      <div className="tabular text-base font-semibold text-ink-200">{value}</div>
      {sub && <div className="text-[10px] text-ink-500">{sub}</div>}
    </div>
  );
}

function Body({ data }: { data: OuraData }) {
  const night = data.sleep?.night ?? null;
  const stages = stageShares(night);
  const series = useMemo(() => data.series.map((p) => ({ ...p, label: formatDateOnly(p.day, "EEE") })), [data.series]);
  if (!data.has_data) {
    return (
      <div className="rounded-lg border border-dashed border-ink-600 bg-ink-800/40 p-4 text-sm text-ink-300">
        <p className="font-medium text-ink-200">Oura is connected, but has no nights for the last two weeks.</p>
        <p className="mt-1">Wear the ring tonight and open the Oura app in the morning so it syncs; scores appear here within ten minutes of that.</p>
      </div>
    );
  }
  const hrvAvg = weekAverage(data, "average_hrv");
  const rhrAvg = weekAverage(data, "lowest_heart_rate");
  const sleepAvg = weekAverage(data, "total_sleep_min");
  return (
    <div className="space-y-4">
      {!data.synced_today && <Chip tone="warn">Last synced night: {formatDateOnly(data.latest_day, "EEE MMM d")}</Chip>}
      {(data.verdict || data.health) && (
        <div className="grid gap-2 sm:grid-cols-2">
          {data.verdict && (
            <div className="rounded-lg bg-ink-800/50 p-3" aria-label="Today's verdict">
              <div className="flex items-center gap-2">
                <Chip tone={VERDICT_TONE[data.verdict.verdict]}>
                  {data.verdict.verdict === "unknown" ? "no verdict" : data.verdict.verdict === "go" ? "lift" : data.verdict.verdict}
                </Chip>
                <span className="text-sm font-medium text-ink-200">{data.verdict.title}</span>
              </div>
              <p className="mt-1 text-xs text-ink-400">{data.verdict.reason}</p>
            </div>
          )}
          {data.health && (
            <div className="rounded-lg bg-ink-800/50 p-3" aria-label="Health signals">
              <Chip tone={HEALTH_TONE[data.health.status]}>{healthTitle(data.health)}</Chip>
              {data.health.signals.length > 0 && (
                <ul className="mt-1 text-xs text-ink-300">
                  {data.health.signals.map((sig) => (
                    <li key={sig.key}>
                      {sig.label} <span className="text-ink-500">{sig.detail}</span>
                    </li>
                  ))}
                </ul>
              )}
              {data.health.advice && <p className="mt-1 text-xs text-ink-400">{data.health.advice}</p>}
            </div>
          )}
        </div>
      )}
      <div className="grid grid-cols-3 gap-2">
        <Score label="Readiness" score={data.readiness?.score} icon={<Zap size={12} />} />
        <Score label="Sleep" score={data.sleep?.score} icon={<Moon size={12} />} />
        <Score label="Activity" score={data.activity?.score} icon={<Activity size={12} />} />
      </div>

      {night && (
        <div>
          <div className="flex items-baseline justify-between text-xs text-ink-400">
            <span>
              Last night {night.bedtime_start ? formatTime(night.bedtime_start) : "--"} to {night.bedtime_end ? formatTime(night.bedtime_end) : "--"}
            </span>
            <span className="tabular text-sm font-semibold text-ink-200">{hoursMinutes(night.total_sleep_min)} asleep</span>
          </div>
          {stages.length > 0 && (
            <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-ink-800" aria-label="Sleep stages">
              {stages.map((s) => (
                <div key={s.key} className={STAGE_BG[s.key]} style={{ width: `${s.pct}%` }} title={`${s.label} ${hoursMinutes(s.min)}`} />
              ))}
            </div>
          )}
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-400">
            {stages.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1">
                <span className={`inline-block h-2 w-2 rounded-sm ${STAGE_BG[s.key]}`} /> {s.label} {hoursMinutes(s.min)}
              </span>
            ))}
            {night.efficiency != null && <span>Efficiency {night.efficiency}%</span>}
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-x-4 gap-y-3 sm:grid-cols-6">
        <Stat label="HRV" value={night?.average_hrv != null ? `${night.average_hrv} ms` : "--"} sub={hrvAvg != null ? `7d avg ${Math.round(hrvAvg)}` : null} />
        <Stat
          label="Resting HR"
          value={night?.lowest_heart_rate != null ? `${night.lowest_heart_rate} bpm` : "--"}
          sub={rhrAvg != null ? `7d avg ${Math.round(rhrAvg)}` : null}
        />
        <Stat label="Body temp" value={tempDelta(data.readiness?.temperature_deviation)} sub="vs baseline" />
        <Stat
          label="SpO2"
          value={data.spo2?.average != null ? `${data.spo2.average.toFixed(1)}%` : "--"}
          sub={data.spo2?.breathing_disturbance_index != null ? `BDI ${data.spo2.breathing_disturbance_index}` : null}
        />
        <Stat label="Breathing" value={night?.average_breath != null ? `${night.average_breath.toFixed(1)}/min` : "--"} />
        <Stat
          label="Steps"
          value={data.activity?.steps != null ? data.activity.steps.toLocaleString() : "--"}
          sub={data.activity ? `${data.activity.walking_km} km walked` : null}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {data.stress?.day_summary && (
          <Chip tone={data.stress.day_summary === "stressful" ? "warn" : data.stress.day_summary === "restored" ? "good" : "neutral"}>
            Stress: {data.stress.day_summary}
            {data.stress.stress_min != null ? ` (${hoursMinutes(data.stress.stress_min)} high)` : ""}
          </Chip>
        )}
        {data.resilience?.level && <Chip tone="info">Resilience: {data.resilience.level}</Chip>}
        {data.vo2_max?.value != null && <Chip>VO2 max {data.vo2_max.value}</Chip>}
        {data.cardio_age?.vascular_age != null && <Chip>Cardio age {data.cardio_age.vascular_age}</Chip>}
        {data.battery?.level != null && (
          <Chip tone={data.battery.level <= 20 && !data.battery.charging ? "warn" : "neutral"}>
            {data.battery.level <= 20 && !data.battery.charging ? <BatteryLow size={12} /> : null} Ring {data.battery.level}%
            {data.battery.charging ? ", charging" : ""}
          </Chip>
        )}
      </div>

      <div>
        <div className="mb-1 flex items-baseline justify-between text-xs text-ink-400">
          <span>Readiness and sleep, 14 days</span>
          {sleepAvg != null && <span>7d avg sleep {hoursMinutes(Math.round(sleepAvg))}</span>}
        </div>
        <div className="h-24" aria-label="Readiness and sleep scores, 14 days">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="oura-readiness" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#dfe3e8" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#dfe3e8" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#6b7a71" }} axisLine={false} tickLine={false} interval={2} />
              <YAxis domain={[40, 100]} hide />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                formatter={(v: number, name: string) => [v, name === "readiness_score" ? "Readiness" : "Sleep"]}
                labelFormatter={(l) => String(l)}
              />
              <Area
                type="monotone"
                dataKey="readiness_score"
                stroke="#dfe3e8"
                fill="url(#oura-readiness)"
                strokeWidth={1.5}
                isAnimationActive={false}
                connectNulls
              />
              <Area type="monotone" dataKey="sleep_score" stroke="#60a5fa" fill="transparent" strokeWidth={1.5} isAnimationActive={false} connectNulls />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {data.workouts.length > 0 && (
        <div>
          <div className="mb-1 text-xs text-ink-400">Workouts, 7 days</div>
          <ul className="space-y-1 text-xs">
            {data.workouts.slice(0, 4).map((w, i) => (
              <li key={`${w.start}-${i}`} className="flex items-center justify-between gap-2 rounded bg-ink-800/40 px-2 py-1">
                <span className="truncate text-ink-200">
                  {w.label ?? w.activity ?? "Workout"} <span className="text-ink-500">{w.day ? formatDateOnly(w.day, "EEE") : ""}</span>
                </span>
                <span className="shrink-0 text-ink-400">
                  {w.intensity ?? ""}
                  {w.calories != null ? ` · ${Math.round(w.calories)} kcal` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function OuraWidget() {
  const q = useOura();
  return (
    <Card title="Oura" icon={<Moon size={16} />} envelope={q.data} error={q.error} onRetry={() => q.refetch()}>
      {(d) => <Body data={d} />}
    </Card>
  );
}
