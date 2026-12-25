import { PiggyBank } from "lucide-react";
import { useGoals } from "../api/hooks";
import { Chip, ProgressBar } from "../components/Bars";
import { Money } from "../components/Money";
import { SectionLabel } from "../components/SectionLabel";

/** The classic dashboard's savings goals: Firefly piggy banks with what went in this month and the total they hold.
 *  Goals are added on the Money page of the new interface. */
export function GoalsList({ className = "" }: { className?: string }) {
  const q = useGoals();
  const data = q.data?.data;
  if (!data || data.goals.length === 0) return null;
  return (
    <section aria-label="Savings goals" className={className}>
      <SectionLabel>
        <span className="inline-flex items-center gap-1">
          <PiggyBank aria-hidden className="h-3.5 w-3.5" /> Savings goals
        </span>
      </SectionLabel>
      <ul className="space-y-2">
        {data.goals.map((g) => (
          <li key={g.id}>
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="truncate text-ink-200">{g.name}</span>
              <span className="shrink-0 text-ink-400">
                <Money value={g.saved} />
                {Number(g.target) > 0 && (
                  <>
                    {" "}
                    of <Money value={g.target} />
                  </>
                )}
              </span>
            </div>
            <ProgressBar value={g.pct ?? 0} color="bg-accent" className="mt-1" label={g.name} />
            <div className="mt-0.5 flex items-center justify-between text-[11px] text-ink-500">
              <span>{Number(g.this_month) !== 0 ? <Money value={g.this_month} sign /> : "Nothing in"} this month</span>
              {g.pct !== null && <Chip tone={g.pct >= 100 ? "good" : "neutral"}>{Math.round(g.pct)}%</Chip>}
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex items-center justify-between border-t border-ink-700/60 pt-2 text-xs">
        <span className="text-ink-400">Goal reserve</span>
        <Money value={data.total_saved} className="font-semibold text-ink-200" />
      </div>
    </section>
  );
}
