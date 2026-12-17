import { Scale } from "lucide-react";
import { useMemo } from "react";
import { ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useWithings } from "../api/hooks";
import type { ScaleInsights, WithingsData } from "../api/types";
import { Chip } from "../components/Bars";
import { Card } from "../components/Card";
import { signed } from "../lib/fitness";
import { formatDateOnly, formatTime } from "../lib/format";
import { TOOLTIP_PROPS } from "../lib/ui";
import {
  QUALITY_LABEL,
  bandLabel,
  bandTone,
  compositionStats,
  consistencyLabel,
  paceLabel,
  projectionLabel,
  qualityTone,
  weighInLabel,
  weighInTone,
  weightChart,
} from "../lib/withings";
import type { WeightRow } from "../lib/withings";

const TICK = { fill: "#9da1a8", fontSize: 10 } as const;
const dateTick = (v: unknown) => formatDateOnly(String(v));
const dateLabel = (v: unknown) => formatDateOnly(String(v), "EEE, MMM d");

/** Weigh-in dots: a misread the trend ignored is drawn hollow so it is visibly not part of the line. */
function WeighInDot(props: { cx?: number; cy?: number; payload?: WeightRow; index?: number }) {
  const { cx, cy, payload, index } = props;
  if (cx === undefined || cy === undefined || !payload || payload.raw === null) return <circle key={index} r={0} />;
  if (payload.outlier) return <circle key={index} cx={cx} cy={cy} r={2.4} fill="none" stroke="#f59e0b" strokeWidth={1} />;
  return <circle key={index} cx={cx} cy={cy} r={1.6} fill="#6b7280" />;
}

const SIGNAL_DOT: Record<string, string> = { bad: "bg-rose-400", warn: "bg-amber-300", info: "bg-sky-300" };

function Insights({ insights }: { insights: ScaleInsights }) {
  const pace = insights.pace;
  const projection = projectionLabel(insights.projection);
  const consistency = consistencyLabel(insights.consistency);
  return (
    <div className="space-y-3" aria-label="Scale readings">
      <p className="text-sm text-ink-200">{insights.headline}</p>
      {insights.signals.length > 0 && (
        <ul className="space-y-1.5">
          {insights.signals.map((s) => (
            <li key={s.key} className="flex items-start gap-2 text-xs">
              <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${SIGNAL_DOT[s.severity] ?? "bg-ink-500"}`} aria-hidden />
              <span>
                <span className={s.severity === "bad" ? "text-rose-300" : s.severity === "warn" ? "text-amber-200" : "text-ink-200"}>{s.title}</span>
                {s.detail && <span className="text-ink-400">: {s.detail}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {(pace || insights.composition) && (
        <div className="grid grid-cols-2 gap-2">
          {pace && (
            <div className="rounded-lg bg-ink-800/50 px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="whitespace-nowrap text-[11px] text-ink-400">Pace, {pace.window_days}d</span>
                <Chip tone={bandTone(pace.band)}>{bandLabel(pace.band, pace.direction)}</Chip>
              </div>
              <div className="tabular mt-1 text-sm font-semibold text-ink-200">{paceLabel(pace)}</div>
              {projection && <div className="mt-0.5 text-[10px] text-ink-500">{projection}</div>}
              {insights.target?.lb_per_week !== null && insights.target?.lb_per_week !== undefined && (
                <div className="text-[10px] text-ink-500">plan {signed(insights.target.lb_per_week)} lb/wk</div>
              )}
            </div>
          )}
          {insights.composition && (
            <div className="rounded-lg bg-ink-800/50 px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="whitespace-nowrap text-[11px] text-ink-400">Last {insights.composition.window_days}d</span>
                <Chip tone={qualityTone(insights.composition.quality)}>{QUALITY_LABEL[insights.composition.quality]}</Chip>
              </div>
              <div className="tabular mt-1 text-sm font-semibold text-ink-200">{signed(insights.composition.weight_change_lb)} lb</div>
              <div className="mt-0.5 text-[10px] text-ink-500">
                fat {signed(insights.composition.fat_change_lb)}, lean {signed(insights.composition.lean_change_lb)}
              </div>
            </div>
          )}
        </div>
      )}
      {consistency && <p className="text-[11px] text-ink-500">{consistency}</p>}
    </div>
  );
}

function Change({ label, value }: { label: string; value: number | null }) {
  const tone = value === null ? "text-ink-500" : value > 0 ? "text-amber-300" : value < 0 ? "text-sky-300" : "text-ink-300";
  return (
    <div className="rounded-lg bg-ink-800/50 px-3 py-2">
      <div className="text-[11px] text-ink-400">{label}</div>
      <div className={`tabular text-sm font-semibold ${tone}`}>{value === null ? "--" : `${signed(value)} lb`}</div>
    </div>
  );
}

export function WithingsBody({ data }: { data: WithingsData }) {
  const chart = useMemo(() => weightChart(data.series), [data.series]);
  const latest = data.latest;
  if (!data.has_data || !latest) {
    return (
      <div className="rounded-lg border border-dashed border-ink-600 bg-ink-800/40 p-4 text-sm text-ink-300">
        <p className="font-medium text-ink-200">Withings is connected, but the scale has no weigh-ins yet.</p>
        <p className="mt-1">Step on it once. The scale syncs over Wi-Fi within a minute and the number lands here on the next refresh.</p>
      </div>
    );
  }
  const stats = compositionStats(latest, data);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <div className="flex items-baseline gap-2">
            <span className="tabular text-4xl font-semibold text-ink-100">{latest.weight_lb?.toFixed(1) ?? "--"}</span>
            <span className="text-sm text-ink-400">lb</span>
            {latest.trend_lb !== null && (
              <span className="tabular text-xs text-ink-400" title="Smoothed trend weight">
                trend {latest.trend_lb.toFixed(1)}
              </span>
            )}
          </div>
          <div className="mt-1 text-xs text-ink-400">
            {latest.at ? `${formatDateOnly(latest.date, "EEE, MMM d")} at ${formatTime(latest.at)}` : formatDateOnly(latest.date, "EEE, MMM d")}
            {latest.device ? `, ${latest.device}` : ""}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Chip tone={weighInTone(data.days_since_weigh_in)}>{weighInLabel(data)}</Chip>
          {data.bmi !== null && <span className="tabular text-[11px] text-ink-500">BMI {data.bmi.toFixed(1)}</span>}
        </div>
      </div>

      {data.insights && <Insights insights={data.insights} />}

      <div className="grid grid-cols-3 gap-2">
        <Change label="vs last week" value={data.weekly_change_lb} />
        <Change label="30 days" value={data.change_30d_lb} />
        <Change label="90 days" value={data.change_90d_lb} />
      </div>

      {chart.rows.length > 1 && (
        <div className="h-36" aria-label="Weight, last 90 days">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chart.rows} margin={{ top: 6, right: 4, bottom: 0, left: -4 }}>
              <XAxis dataKey="date" tickFormatter={dateTick} tick={TICK} axisLine={false} tickLine={false} minTickGap={40} />
              <YAxis domain={[chart.min, chart.max]} tick={TICK} axisLine={false} tickLine={false} width={36} />
              <Tooltip {...TOOLTIP_PROPS} labelFormatter={dateLabel} formatter={(v: number, name: string) => [`${Number(v).toFixed(1)} lb`, name]} />
              <Line dataKey="raw" name="Weigh-in" stroke="none" dot={<WeighInDot />} activeDot={{ r: 3 }} isAnimationActive={false} />
              <Line dataKey="trend" name="Trend" stroke="#dfe3e8" strokeWidth={1.8} dot={false} connectNulls isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      {stats.length > 0 && (
        <dl className="grid grid-cols-3 gap-x-3 gap-y-3">
          {stats.map((s) => (
            <div key={s.key}>
              <dt className="text-[11px] text-ink-400">{s.label}</dt>
              <dd className="tabular text-sm font-semibold text-ink-200">{s.value}</dd>
              {s.sub && <dd className="text-[10px] text-ink-500">{s.sub}</dd>}
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

export function WithingsWidget() {
  const q = useWithings();
  return (
    <Card title="Scale" icon={<Scale size={16} />} envelope={q.data} error={q.error} onRetry={() => void q.refetch()}>
      {(data) => <WithingsBody data={data} />}
    </Card>
  );
}
