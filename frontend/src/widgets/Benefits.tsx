import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useBenefitsSummary } from "../api/hooks";
import type { BenefitSummaryCard, BenefitSummaryRow, BenefitsSummary } from "../api/types";
import { Chip, SplitBar } from "../components/Bars";
import { Card } from "../components/Card";
import { FeeOffset } from "../components/FeeOffset";
import { Money } from "../components/Money";
import { sortBenefits } from "../lib/benefits";
import { pct } from "../lib/format";

function Row({ b }: { b: BenefitSummaryRow }) {
  const c = b.current;
  if (!c) return null;
  const used = pct(c.used, c.cap);
  const pending = pct(c.pending, c.cap);
  return (
    <li className="flex items-center gap-3 py-1">
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-sm text-ink-200">{b.name}</span>
          <span className="whitespace-nowrap text-[11px] text-ink-400">
            {c.status === "used" ? (
              "used"
            ) : (
              <>
                <Money open value={c.remaining} className="text-ink-200" /> left, {c.days_left} days
              </>
            )}
          </span>
        </div>
        <SplitBar used={used} pending={pending} height="h-1.5" className="mt-1" />
      </div>
      {c.expiring_soon && <Chip tone="warn">soon</Chip>}
    </li>
  );
}

function CardBlock({ card }: { card: BenefitSummaryCard }) {
  const [showUsed, setShowUsed] = useState(false);
  const { active, used } = useMemo(() => {
    const sorted = sortBenefits(card.benefits.filter((b) => b.current));
    return { active: sorted.filter((b) => b.current?.status !== "used"), used: sorted.filter((b) => b.current?.status === "used") };
  }, [card.benefits]);
  return (
    <div>
      <div className="text-sm font-semibold text-ink-200">{card.label}</div>
      <FeeOffset captured={card.captured_ytd} fee={card.annual_fee} offset={card.fee_offset} />
      <ul className="mt-2 divide-y divide-ink-800">
        {active.map((b) => (
          <Row key={b.id} b={b} />
        ))}
      </ul>
      {used.length > 0 && (
        <button
          type="button"
          onClick={() => setShowUsed(!showUsed)}
          className="mt-1 inline-flex items-center gap-1 text-[11px] text-ink-400 hover:text-ink-200"
          aria-expanded={showUsed}
        >
          <ChevronDown size={12} className={showUsed ? "rotate-180" : ""} /> {used.length} fully used this period
        </button>
      )}
      {showUsed && (
        <ul className="divide-y divide-ink-800 opacity-70">
          {used.map((b) => (
            <Row key={b.id} b={b} />
          ))}
        </ul>
      )}
    </div>
  );
}

export function BenefitsCompactBody({ data }: { data: BenefitsSummary }) {
  return (
    <div className="space-y-4">
      {data.cards.map((card) => (
        <CardBlock key={card.card} card={card} />
      ))}
    </div>
  );
}

export function BenefitsWidget() {
  const q = useBenefitsSummary();
  return (
    <Card
      title="Amex benefits"
      envelope={q.data}
      error={q.error}
      onRetry={() => q.refetch()}
      actions={
        <Link to="/benefits" className="text-[11px] text-accent hover:underline">
          View all
        </Link>
      }
    >
      {(d) => <BenefitsCompactBody data={d} />}
    </Card>
  );
}
