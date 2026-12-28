import type { ReactNode } from "react";
import { AREA_BG, AREA_TEXT, type Area } from "../lib/tile";

/** A straight progress bar for a goal. Starts at zero, shows the target as a mark, labels the value directly. */
export function Progress({
  value,
  max,
  target,
  area,
  label,
  warn,
}: {
  value: number;
  max: number;
  target?: number;
  area: Area;
  label: string;
  warn?: boolean;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const targetPct = target !== undefined && max > 0 ? Math.min(100, (target / max) * 100) : null;
  return (
    <div role="img" aria-label={label}>
      <div className="relative h-3 w-full overflow-hidden rounded-full bg-raised">
        <div className={`h-full rounded-full ${warn ? "bg-warning" : AREA_BG[area]}`} style={{ width: `${pct}%` }} />
        {targetPct !== null && <div aria-hidden className="absolute top-0 h-full w-0.5 bg-txt" style={{ left: `${targetPct}%` }} />}
      </div>
    </div>
  );
}

export interface BarPoint {
  label: string;
  value: number | null;
  current?: boolean;
}

/** Bars for comparison. Start at zero, the current bar in the area color, the rest quiet, values labeled directly. */
export function Bars({ points, area, label, unit = "", height = 72 }: { points: BarPoint[]; area: Area; label: string; unit?: string; height?: number }) {
  const max = Math.max(1, ...points.map((p) => p.value ?? 0));
  return (
    <div role="img" aria-label={label} className="flex items-end gap-1" style={{ height }}>
      {points.map((p, i) => {
        const h = p.value === null ? 0 : Math.max(2, ((p.value / max) * (height - 34)) | 0);
        return (
          <div key={i} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <span className={`text-small tabular-nums ${p.current ? "text-txt" : "text-txt2"}`}>{p.value === null ? "" : `${Math.round(p.value)}${unit}`}</span>
            <div className={`w-full rounded-t ${p.current ? AREA_BG[area] : "bg-control/40"}`} style={{ height: h }} />
            <span className={`truncate text-small ${p.current ? "text-txt" : "text-txt2"}`}>{p.label}</span>
          </div>
        );
      })}
    </div>
  );
}

export interface LinePoint {
  x: string;
  y: number | null;
}

/** One line for a trend, with an optional normal band and the last point marked. Takes a one-sentence takeaway. */
export function Trend({
  points,
  area,
  label,
  band,
  height = 64,
  unit = "",
  format,
}: {
  points: LinePoint[];
  area: Area;
  label: string;
  band?: [number, number];
  height?: number;
  unit?: string;
  /** How the last value is written; dollars pass <Money>, so the privacy toggle covers them. */
  format?: (y: number) => ReactNode;
}) {
  const ys = points.map((p) => p.y).filter((y): y is number => y !== null);
  if (ys.length < 2) return <p className="text-small text-txt2">Not enough readings for a trend yet.</p>;
  const lo = Math.min(...ys, band?.[0] ?? Infinity);
  const hi = Math.max(...ys, band?.[1] ?? -Infinity);
  const span = hi - lo || 1;
  const w = 240;
  const pad = 6;
  const X = (i: number) => pad + (i / Math.max(1, points.length - 1)) * (w - pad * 2);
  const Y = (y: number) => pad + (1 - (y - lo) / span) * (height - pad * 2);
  const d = points
    .map((p, i) => (p.y === null ? null : `${X(i).toFixed(1)},${Y(p.y).toFixed(1)}`))
    .filter(Boolean)
    .map((s, i) => `${i === 0 ? "M" : "L"}${s}`)
    .join(" ");
  const lastIndex = points.length - 1 - [...points].reverse().findIndex((p) => p.y !== null);
  const last = points[lastIndex];
  const lastX = (X(lastIndex) / w) * 100;
  const lastY = last?.y === null || last?.y === undefined ? 0 : (Y(last.y) / height) * 100;
  return (
    <div role="img" aria-label={label} className="relative w-full" style={{ height }}>
      <svg aria-hidden viewBox={`0 0 ${w} ${height}`} className="h-full w-full" preserveAspectRatio="none">
        {band && <rect x={0} y={Y(band[1])} width={w} height={Math.max(1, Y(band[0]) - Y(band[1]))} className="fill-control/20" />}
        <path
          d={d}
          fill="none"
          strokeWidth={2.5}
          vectorEffect="non-scaling-stroke"
          className={`${AREA_TEXT[area]} stroke-current`}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
      {last?.y !== null && last?.y !== undefined && (
        <>
          <span
            aria-hidden
            className={`absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ${AREA_BG[area]}`}
            style={{ left: `${lastX}%`, top: `${lastY}%` }}
          />
          <span
            aria-hidden
            className="absolute -translate-y-full rounded-control bg-surface/80 px-1 text-small font-semibold tabular-nums text-txt"
            style={{ right: 0, top: `${Math.max(14, lastY - 6)}%` }}
          >
            {format ? format(last.y) : last.y}
            {unit}
          </span>
        </>
      )}
    </div>
  );
}
