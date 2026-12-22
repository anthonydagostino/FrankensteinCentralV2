import type { OuraData } from "../../api/types";
import { Chip } from "../../components/Bars";
import { Sparkline } from "../../components/Spark";
import { formatDateOnly, formatTime } from "../../lib/format";
import { HEALTH_TONE, SCORE_TEXT, STAGE_BG, healthTitle, hoursMinutes, scoreTone, stageShares, tempDelta } from "../../lib/oura";

/** The ring on the kiosk: three scores, last night's stage bar, four vitals, and a 14 day readiness line. */
export function OuraPanel({ data }: { data: OuraData }) {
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
          <Sparkline values={data.series.map((d) => d.readiness_score)} min={40} max={100} />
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
