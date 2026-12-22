import type { ReactElement } from "react";
import { ResponsiveContainer } from "recharts";

/** A chart that fills a box of a set height, which `className` gives (`h-64`). */
export function ChartBox({ className, children }: { className: string; children: ReactElement }) {
  return (
    <div className={className}>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}
