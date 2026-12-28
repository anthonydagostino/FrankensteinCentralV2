import { ChevronRight, RotateCcw } from "lucide-react";
import { Link } from "react-router-dom";
import { useWeekly } from "../api/hooks";
import { PANEL_CLASS } from "../lib/ui";

/** Shown from Sunday to Tuesday until the week's decision is made, then gone. */
export function WeeklyWidget() {
  const data = useWeekly().data?.data;
  if (!data?.due) return null;
  return (
    <Link to="/week" className={`${PANEL_CLASS} flex min-h-[64px] items-center gap-3 px-4 py-3 hover:border-accent/40`}>
      <RotateCcw size={20} className="shrink-0 text-emerald-300" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-ink-100">Sunday reset</span>
        <span className="block text-sm text-ink-300">{data.wins[0] ? `${data.wins[0]}. ` : ""}Look back for a minute, then pick one thing for the week.</span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-ink-400" aria-hidden />
    </Link>
  );
}
