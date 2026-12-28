import { getDayOfYear, getDaysInYear, parseISO } from "date-fns";
import { useState, type KeyboardEvent, type PointerEvent } from "react";
import type { YearData } from "../../../api/types";
import { Money } from "../../../components/Money";
import { formatDateOnly } from "../../../lib/format";
import { dollars } from "../../lib/words";

const W = 1000;
const H = 200;
const PAD = 8;
type Point = [x: number, y: number];

/** Take-home and kept over the year: solid to today, dotted along the plan to December 31. Hover, tap or arrow to a month for its figures. */
export function YearChart({ data }: { data: YearData }) {
  const thisMonth = parseISO(data.as_of).getMonth();
  const [at, setAt] = useState<number | null>(null);
  const picked = at ?? thisMonth;
  const total = getDaysInYear(parseISO(data.as_of));
  const X = (day: string) => (getDayOfYear(parseISO(day)) / total) * W;
  const monthEnd = (i: number) => X(`${data.months[i].month}-${String(new Date(data.year, i + 1, 0).getDate()).padStart(2, "0")}`);
  const top = Math.max(1, ...data.months.flatMap((m) => [m.earned, m.kept, m.earned_projected, m.kept_projected].map((v) => Number(v ?? 0))));
  const Y = (v: string | number) => H - PAD - (Number(v) / top) * (H - PAD * 2);
  const path = (points: Point[]) => points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const lines = (["earned", "kept"] as const).map((key) => {
    const landed: Point[] = data.months.flatMap((m): Point[] => (m[key] === null ? [] : [[X(m.end), Y(m[key])]]));
    const ahead: Point[] = data.months.flatMap((m, i): Point[] => {
      const v = m[`${key}_projected`];
      return v === null ? [] : [[monthEnd(i), Y(v)]];
    });
    return { key, landed: path([[0, Y(0)], ...landed]), ahead: ahead.length ? path([landed[landed.length - 1] ?? [0, Y(0)], ...ahead]) : null };
  });
  const color = { earned: "text-schedule", kept: "text-money" };
  const month = data.months[picked];
  const future = picked > thisMonth;
  const figures = { earned: future ? month.earned_projected : month.earned, kept: future ? month.kept_projected : month.kept };
  const name = formatDateOnly(`${month.month}-01`, "MMMM");
  const when = future
    ? `by the end of ${name}, projection`
    : picked === thisMonth && !data.closed
      ? `by today, ${formatDateOnly(data.as_of)}`
      : `by the end of ${name}`;
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width) setAt(Math.min(11, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * 12))));
  };
  const key = (e: KeyboardEvent) => {
    const to = { ArrowLeft: picked - 1, ArrowDown: picked - 1, ArrowRight: picked + 1, ArrowUp: picked + 1, Home: 0, End: 11 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setAt(Math.min(11, Math.max(0, to)));
  };
  return (
    <div className="mt-4">
      <div className="flex min-h-[44px] flex-wrap items-baseline gap-x-4 gap-y-1 text-small" data-testid="year-figures">
        <span className="text-txt2">{when.charAt(0).toUpperCase() + when.slice(1)}</span>
        {(["earned", "kept"] as const).map((k) => (
          <span key={k} className="inline-flex items-center gap-1.5 text-txt2">
            <span aria-hidden className={`h-0.5 w-4 rounded bg-current ${color[k]}`} />
            {k === "earned" ? "Take-home" : "Kept"}{" "}
            <span className="font-semibold tabular-nums text-txt">{figures[k] === null ? "unknown" : <Money value={figures[k]} whole />}</span>
          </span>
        ))}
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label={`Take-home and kept through ${data.year}, by month`}
        aria-valuemin={1}
        aria-valuemax={12}
        aria-valuenow={picked + 1}
        aria-valuetext={`${when}: take-home ${dollars(figures.earned)}, kept ${dollars(figures.kept)}`}
        onPointerMove={point}
        onPointerDown={point}
        onPointerLeave={(e) => e.pointerType === "mouse" && setAt(null)}
        onKeyDown={key}
        className="relative h-44 w-full cursor-crosshair rounded-control"
        style={{ touchAction: "pan-y" }}
      >
        <svg aria-hidden viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full overflow-visible">
          <rect x={(picked / 12) * W} y={0} width={W / 12} height={H} className="fill-control/20" />
          <line x1={0} x2={W} y1={Y(0)} y2={Y(0)} className="stroke-control/50" vectorEffect="non-scaling-stroke" />
          {data.first_pay && (
            <line
              x1={X(data.first_pay)}
              x2={X(data.first_pay)}
              y1={0}
              y2={H}
              className="stroke-txt2"
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
              data-testid="first-pay"
            />
          )}
          {lines.map((l) => (
            <g key={l.key} className={`${color[l.key]} fill-none stroke-current`} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round">
              <path d={l.landed} vectorEffect="non-scaling-stroke" />
              {l.ahead && <path d={l.ahead} strokeDasharray="1 6" vectorEffect="non-scaling-stroke" data-testid={`${l.key}-ahead`} />}
            </g>
          ))}
        </svg>
        <span className="pointer-events-none absolute left-0 top-0 rounded bg-surface/80 px-1 text-small tabular-nums text-txt2">
          <Money value={top} whole />
        </span>
        {data.first_pay && (
          <span
            className={`pointer-events-none absolute top-6 whitespace-nowrap rounded bg-surface/90 px-1 text-small text-txt2 ${X(data.first_pay) > W / 2 ? "-translate-x-full" : ""}`}
            style={{ left: `calc(${(X(data.first_pay) / W) * 100}% + ${X(data.first_pay) > W / 2 ? -4 : 4}px)` }}
          >
            First pay date, {formatDateOnly(data.first_pay)}
          </span>
        )}
      </div>
      <div aria-hidden className="grid grid-cols-12 text-center text-small text-txt2">
        {data.months.map((m, i) => (
          <span key={m.month} className={i === picked ? "font-semibold text-txt" : ""}>
            {formatDateOnly(`${m.month}-01`, "MMMMM")}
          </span>
        ))}
      </div>
    </div>
  );
}
