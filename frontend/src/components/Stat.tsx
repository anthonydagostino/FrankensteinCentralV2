import type { ReactNode } from "react";

/** A small tile: a label, the value, and an optional note under it. `className` styles the value. */
export function Stat({ label, value, sub, className = "text-ink-200" }: { label: string; value: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className="rounded-lg bg-ink-800/40 p-2 text-xs">
      <div className="text-ink-400">{label}</div>
      <div className={`tabular text-base font-semibold ${className}`}>{value}</div>
      {sub && <div className="text-[10px] text-ink-500">{sub}</div>}
    </div>
  );
}

/** The same three lines with no tile around them. `className` sets the value's size and color; `children` is the note. */
export function Figure({
  label,
  value,
  className = "text-2xl text-ink-200",
  children,
}: {
  label: string;
  value: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div>
      <div className="text-xs text-ink-400">{label}</div>
      <div className={className}>{value}</div>
      {children}
    </div>
  );
}
