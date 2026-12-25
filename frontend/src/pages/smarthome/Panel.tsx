import type { ReactNode } from "react";
import { PANEL_CLASS } from "../../lib/ui";

/** A titled panel that arrives in turn on first paint (`order` counts from the top). */
export function Panel({ title, note, order, children }: { title: string; note?: ReactNode; order: number; children: ReactNode }) {
  return (
    <section className={`${PANEL_CLASS} rise-in min-w-0 p-4`} style={{ animationDelay: `${order * 60}ms` }} aria-label={title}>
      <header className="mb-3 flex min-h-[1.5rem] items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-ink-200">{title}</h2>
        {note && <div className="text-xs text-ink-400">{note}</div>}
      </header>
      {children}
    </section>
  );
}
