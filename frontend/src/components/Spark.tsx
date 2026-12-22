/** Two tiny charts for the kiosk, with no axes or tooltips. Plain SVG and HTML, so the kiosk needs no chart library. */

const COLOR = "#dfe3e8";

/** A filled line over evenly spaced points. A null is skipped and the line joins its neighbors. */
export function Sparkline({ values, min, max }: { values: (number | null | undefined)[]; min: number; max: number }) {
  const known = values.flatMap((v, i) => (v == null ? [] : [{ i, v }]));
  if (known.length < 2) return null;
  const lo = Math.min(min, ...known.map((p) => p.v));
  const hi = Math.max(max, ...known.map((p) => p.v));
  const x = (i: number) => (i / (values.length - 1)) * 100;
  const line = known.map((p) => `${x(p.i).toFixed(2)},${(100 - ((p.v - lo) / (hi - lo)) * 100).toFixed(2)}`).join(" ");
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full" aria-hidden="true">
      <polygon points={`${x(known[0].i)},100 ${line} ${x(known[known.length - 1].i)},100`} fill={COLOR} fillOpacity={0.15} />
      <polyline points={line} fill="none" stroke={COLOR} strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** One bar per value, scaled to the tallest. */
export function MiniBars({ values }: { values: number[] }) {
  const top = Math.max(...values, 0) || 1;
  return (
    <div className="flex h-full items-end" aria-hidden="true">
      {values.map((v, i) => (
        <div key={i} className="mx-[0.4%] flex-1 rounded-t-sm" style={{ height: `${(Math.max(v, 0) / top) * 100}%`, backgroundColor: COLOR, opacity: 0.55 }} />
      ))}
    </div>
  );
}
