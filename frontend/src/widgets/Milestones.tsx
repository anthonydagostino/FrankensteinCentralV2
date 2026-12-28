import { Flame, Sparkles, Trophy } from "lucide-react";
import { useState } from "react";
import { useMilestoneSeen, useMilestones } from "../api/hooks";
import type { Milestone, MilestonesData } from "../api/types";
import { Card } from "../components/Card";
import { Amounts } from "../components/Money";
import { SectionLabel } from "../components/SectionLabel";

const KIND: Record<Milestone["kind"], string> = { net_worth: "Net worth", lifting: "Lifting", pots: "Pots" };

function Reached({ item, readOnly }: { item: Milestone; readOnly: boolean }) {
  const seen = useMilestoneSeen();
  const [pulsed, setPulsed] = useState(false);
  const glow = item.new && !pulsed;
  return (
    <li className={`flex items-center gap-3 rounded-lg px-3 py-2 ${glow ? "border border-amber-400/40 bg-amber-400/10" : "bg-ink-800/50"}`}>
      <span key={glow ? "new" : "seen"} className={`icon-in inline-flex ${glow ? "text-amber-300" : "text-ink-500"} ${pulsed ? "confirm-pulse" : ""}`}>
        {glow ? <Sparkles size={16} /> : <Trophy size={16} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-ink-200">
          <Amounts text={item.title} />
        </span>
        <span className="block truncate text-xs text-ink-400">
          <Amounts text={item.detail} />
        </span>
        {seen.error && (
          <span role="alert" className="block text-xs text-red-300">
            Not saved: {seen.error.message}
          </span>
        )}
      </span>
      {glow && !readOnly && (
        <button
          type="button"
          onClick={() => {
            setPulsed(true);
            seen.mutate({ id: item.id }, { onError: () => setPulsed(false) });
          }}
          aria-label={`${item.title}: seen it`}
          className="inline-flex h-10 shrink-0 items-center rounded-lg border border-amber-400/40 px-3 text-xs text-amber-200 hover:bg-amber-400/10"
        >
          Nice
        </button>
      )}
    </li>
  );
}

function Line({ item, icon }: { item: Milestone; icon?: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3 rounded-lg bg-ink-800/50 px-3 py-2">
      {icon && <span className="mt-0.5 shrink-0 text-ink-500">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-ink-200">
          <Amounts text={item.title} /> <span className="text-xs text-ink-500">{KIND[item.kind]}</span>
        </span>
        <span className="block text-xs text-ink-400">
          <Amounts text={item.detail} />
        </span>
      </span>
    </li>
  );
}

export function MilestonesBody({ data, readOnly }: { data: MilestonesData | undefined; readOnly: boolean }) {
  const reached = data?.reached ?? [];
  const next = data?.next ?? [];
  const streaks = data?.streaks ?? [];
  if (reached.length + next.length + streaks.length === 0) {
    return <p className="text-sm text-ink-500">Nothing to count yet: net worth needs Firefly, lifting needs Lock-In, the pots need a month marked as moved.</p>;
  }
  return (
    <div className="space-y-3">
      {reached.length > 0 && (
        <div>
          <SectionLabel>Just crossed</SectionLabel>
          <ul className="mt-1 space-y-1.5">
            {reached.map((m) => (
              <Reached key={m.id} item={m} readOnly={readOnly} />
            ))}
          </ul>
        </div>
      )}
      {next.length > 0 && (
        <div>
          <SectionLabel>Next up</SectionLabel>
          <ul className="mt-1 space-y-1.5">
            {next.map((m) => (
              <Line key={m.id} item={m} />
            ))}
          </ul>
        </div>
      )}
      {streaks.length > 0 && (
        <div>
          <SectionLabel>Streaks</SectionLabel>
          <ul className="mt-1 space-y-1.5">
            {streaks.map((m) => (
              <Line key={m.id} item={m} icon={<Flame size={14} />} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function MilestonesWidget({ readOnly }: { readOnly: boolean }) {
  const q = useMilestones();
  return (
    <Card title="Milestones" icon={<Trophy size={16} />} query={q}>
      {(d) => <MilestonesBody data={d} readOnly={readOnly} />}
    </Card>
  );
}
