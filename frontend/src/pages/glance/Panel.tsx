import type { ReactNode } from "react";
import type { Envelope } from "../../api/types";
import { PANEL_CLASS } from "../../lib/ui";

/** A panel that never grows the page: content past its box is clipped, not scrolled. */
export function Panel({
  title,
  icon,
  envelope,
  children,
  className = "",
  order = 0,
}: {
  title: string;
  icon: ReactNode;
  envelope?: Envelope<unknown>;
  children: ReactNode;
  className?: string;
  /** Position in the entrance sequence: each panel arrives 60ms after the one before (stage the focus). */
  order?: number;
}) {
  const dot =
    !envelope || envelope.status === "disabled"
      ? "bg-ink-500"
      : envelope.stale || envelope.status === "degraded"
        ? "bg-amber-400"
        : envelope.status === "ok"
          ? "bg-ok"
          : "bg-red-500";
  return (
    <section
      aria-label={title}
      className={`rise-in flex min-h-0 flex-col overflow-hidden ${PANEL_CLASS} p-4 ${className}`}
      style={{ animationDelay: `${order * 60}ms` }}
    >
      <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-400">
        <span className={`h-2 w-2 rounded-full ${dot}`} />
        {icon}
        {title}
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
    </section>
  );
}

export const Empty = ({ text }: { text: string }) => <p className="text-sm text-ink-500">{text}</p>;
