import { ProgressBar } from "../../components/Bars";
import { Money } from "../../components/Money";
import type { benefitSummary } from "../../lib/glance";

/** Credits used per card, and the ones about to expire. */
export function BenefitsPanel({ cards }: { cards: ReturnType<typeof benefitSummary> }) {
  return (
    <div className="flex h-full flex-col justify-between">
      <div className="grid grid-cols-2 gap-4">
        {cards.map((c) => (
          <div key={c.card}>
            <div className="text-xs text-ink-400">{c.label}</div>
            <div className="text-3xl font-semibold text-ink-200">
              {c.used} <span className="text-base font-normal text-ink-400">of {c.total} used</span>
            </div>
            <ProgressBar value={c.used} max={Math.max(c.total, 1)} className="my-2" />
            <div className="text-xs text-ink-400 short:hidden">
              {c.open} open{c.pending ? `, ${c.pending} pending` : ""}
            </div>
          </div>
        ))}
      </div>
      <div>
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-500">Expiring soon</div>
        <ul className="space-y-1.5 text-base">
          {cards
            .flatMap((c) => c.expiring.map((e) => ({ ...e, card: c.label })))
            .sort((a, b) => a.days_left - b.days_left)
            .slice(0, 5)
            .map((e) => (
              <li
                key={`${e.card}:${e.name}`}
                className="flex items-center justify-between gap-2 rounded-lg bg-ink-800/50 px-3 py-1.5 short:py-1 short:[&:nth-child(n+4)]:hidden"
              >
                <span className="min-w-0 truncate text-ink-200">
                  {e.name} <span className="text-xs text-ink-500">{e.card}</span>
                </span>
                <span className="shrink-0 text-amber-300">
                  <Money open value={e.remaining} /> · {e.days_left}d
                </span>
              </li>
            ))}
          {cards.every((c) => c.expiring.length === 0) && <li className="text-sm text-ink-500">Nothing expiring soon</li>}
        </ul>
      </div>
    </div>
  );
}
