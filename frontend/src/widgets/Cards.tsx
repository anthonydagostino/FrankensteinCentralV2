import { Check, CreditCard, Percent } from "lucide-react";
import { useState } from "react";
import { useActivateCashback, useCards, useCashback } from "../api/hooks";
import type { CardData, CashbackData, CashbackQuarter } from "../api/types";
import { Card } from "../components/Card";
import { FeeOffset } from "../components/FeeOffset";
import { Money } from "../components/Money";
import { categoryList, quarterToActivate } from "../lib/cashback";
import { formatDateOnly, toNumber } from "../lib/format";

function CardTile({ c }: { c: CardData }) {
  if (!c.configured) {
    return (
      <div className="rounded-lg border border-dashed border-ink-600 p-3 text-xs text-ink-400">
        <div className="font-medium text-ink-200">{c.label}</div>
        {c.message}
      </div>
    );
  }
  return (
    <div className="rounded-lg bg-ink-800/60 p-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CreditCard size={16} className="text-ink-300" />
          <span className="text-sm font-semibold text-ink-200">{c.label}</span>
        </div>
        {c.url ? (
          <a href={c.url} target="_blank" rel="noreferrer" className="text-[11px] text-ink-400 hover:text-ink-200">
            {c.account?.name}
          </a>
        ) : (
          <span className="text-[11px] text-ink-400">{c.account?.name}</span>
        )}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        <div className="text-ink-400">Balance</div>
        <div className="text-right text-ink-200">
          <Money value={c.balance} href={c.url} />
        </div>
        <div className="text-ink-400">Spent this month</div>
        <div className="text-right text-ink-200">
          <Money value={c.spend_month} />
        </div>
        <div className="text-ink-400">Last 30 days</div>
        <div className="text-right text-ink-200">
          <Money value={c.spend_30d} />
        </div>
        {c.largest_purchase && (
          <>
            <div className="text-ink-400">Largest purchase</div>
            <div className="truncate text-right text-ink-200" title={c.largest_purchase.description}>
              <Money value={c.largest_purchase.amount} /> <span className="text-ink-400">{c.largest_purchase.description}</span>
            </div>
          </>
        )}
        {c.last_credit && (
          <>
            <div className="text-ink-400">Last credit</div>
            <div className="truncate text-right text-accent" title={c.last_credit.description}>
              <Money value={c.last_credit.amount} /> <span className="text-ink-400">{formatDateOnly(c.last_credit.date)}</span>
            </div>
          </>
        )}
        {c.credit_limit && (
          <>
            <div className="text-ink-400">Limit set in Firefly</div>
            <div className="text-right text-ink-400">
              <Money value={c.credit_limit} />
            </div>
          </>
        )}
      </div>
      <FeeOffset captured={c.captured_ytd} fee={c.annual_fee} offset={c.fee_offset} className="mt-3" />
    </div>
  );
}

function ActivateButton({ quarter }: { quarter: CashbackQuarter }) {
  const activate = useActivateCashback();
  const [pressed, setPressed] = useState(false);
  const done = pressed || quarter.activation.activated;
  return (
    <span>
      <button
        type="button"
        disabled={done}
        onClick={() => {
          setPressed(true);
          activate.mutate({ quarter: quarter.key }, { onError: () => setPressed(false) });
        }}
        className={`inline-flex h-10 items-center gap-1 rounded border border-ink-600 px-3 text-xs text-ink-200 hover:border-accent/50 disabled:opacity-70 ${pressed ? "confirm-pulse" : ""}`}
      >
        {done ? <Check size={14} className="text-accent" /> : <Percent size={14} />}
        {done ? "Activated" : `I activated ${quarter.label}`}
      </button>
      {activate.error && <span className="mt-1 block text-red-300">Not saved: {activate.error.message}</span>}
    </span>
  );
}

function DiscoverTile({ d, readOnly }: { d: CashbackData; readOnly: boolean }) {
  if (!d.configured || !d.quarter) {
    return (
      <div className="rounded-lg border border-dashed border-ink-600 p-3 text-xs text-ink-400">
        <div className="font-medium text-ink-200">Discover 5%</div>
        {d.message ?? "No Discover account in Firefly."}
      </div>
    );
  }
  const q = d.quarter;
  const pending = quarterToActivate(d.quarter, d.next);
  const spent = toNumber(q.spent ?? "0");
  const cap = toNumber(q.cap ?? "1500");
  return (
    <div className="rounded-lg bg-ink-800/60 p-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Percent size={16} className="text-ink-300" />
          <span className="text-sm font-semibold text-ink-200">Discover 5%, {q.label}</span>
        </div>
        <span className="text-[11px] text-ink-400">{d.card?.name}</span>
      </div>
      {q.known ? (
        <>
          <p className="mt-2 text-xs text-ink-200">
            {q.tip} until {formatDateOnly(q.end, "MMM d")}.
          </p>
          <div className="mt-2 flex items-center justify-between text-xs">
            <span className="text-ink-400">
              <Money value={Math.min(spent, cap)} /> of <Money value={q.cap} whole /> at 5%
            </span>
            <span className="text-accent">
              <Money value={q.cashback} /> back
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-ink-700">
            <div className="h-full rounded-full bg-accent" style={{ width: `${cap > 0 ? Math.min(100, (spent / cap) * 100) : 0}%` }} />
          </div>
          {toNumber(q.elsewhere ?? "0") > 0 && (
            <p className="mt-2 text-xs text-amber-300">
              <Money value={q.elsewhere} /> in those categories went on other cards (about <Money value={q.elsewhere_missed} /> missed).
            </p>
          )}
          {!q.activation.activated && !pending && <p className="mt-2 text-xs text-ink-400">Not marked as activated here.</p>}
        </>
      ) : (
        <p className="mt-2 text-xs text-ink-400">
          Discover has not published this quarter's categories here yet. Add them under cashback.calendar in dashboard.yaml.
        </p>
      )}
      {pending && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded border border-amber-400/40 bg-amber-400/10 p-2 text-xs">
          <span className="text-ink-200">
            {pending.label}: {categoryList(pending)}. Activate by {formatDateOnly(pending.activation.deadline, "MMM d")}.
          </span>
          {!readOnly && <ActivateButton key={pending.key} quarter={pending} />}
        </div>
      )}
    </div>
  );
}

export function CardsWidget({ readOnly }: { readOnly: boolean }) {
  const q = useCards();
  const cashback = useCashback();
  return (
    <Card title="Cards" query={q}>
      {(d) => (
        <div className="space-y-3">
          {d.cards.map((c) => (
            <CardTile key={c.id} c={c} />
          ))}
          {cashback.data?.data && <DiscoverTile d={cashback.data.data} readOnly={readOnly} />}
        </div>
      )}
    </Card>
  );
}
