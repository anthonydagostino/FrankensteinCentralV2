import { Check, ChevronDown, PiggyBank, Search, Undo2 } from "lucide-react";
import { useState } from "react";
import { usePaidFrom, useTransactions } from "../api/hooks";
import type { CashPosition, SavingsMark, TransactionRow } from "../api/types";
import { Chip } from "../components/Bars";
import { Money } from "../components/Money";
import { SectionLabel } from "../components/SectionLabel";
import { formatDateOnly } from "../lib/format";

const BTN =
  "inline-flex h-10 items-center gap-1 rounded-lg border border-ink-700 px-3 text-xs text-ink-300 hover:border-accent/50 hover:text-ink-100 disabled:opacity-50";

// the same button placed straight on the new interface's surface, where the classic grays would vanish in the light theme
const BTN_THEMED = "inline-flex h-9 items-center gap-1 rounded-lg border px-2 text-xs hover:text-txt disabled:opacity-50";

/** "From Marcus" on one purchase: marks it as paid from savings, or clears the mark. Beats once on press. `themed` follows the light or dark theme. */
export function PaidFromButton({
  row,
  savings,
  compact = false,
  themed = false,
}: {
  row: TransactionRow;
  savings: { id: string; name: string } | null;
  compact?: boolean;
  themed?: boolean;
}) {
  const send = usePaidFrom();
  const [pulsed, setPulsed] = useState(false);
  if (!savings || row.type !== "withdrawal") return null;
  const marked = !!row.paid_from;
  const short = savings.name.split(" ")[0];
  const look = themed
    ? `${BTN_THEMED} ${marked ? "border-money text-money" : "border-control text-txt2"}`
    : `${BTN} ${compact ? "h-9 px-2" : ""} ${marked ? "border-accent/60 text-accent" : ""}`;
  return (
    <button
      type="button"
      aria-pressed={marked}
      aria-label={marked ? `Paid from ${savings.name}; click to undo` : `Mark as paid from ${savings.name}`}
      title={marked ? `Paid from ${savings.name}. Click to undo.` : `This purchase comes out of ${savings.name}, not checking`}
      disabled={send.isPending}
      onAnimationEnd={() => setPulsed(false)}
      onClick={(e) => {
        e.stopPropagation();
        setPulsed(true);
        send.mutate({ journal_id: row.journal_id, account_id: marked ? null : savings.id });
      }}
      className={`${look} ${pulsed ? "confirm-pulse" : ""}`}
    >
      {marked ? <Check size={12} className="icon-in" key="on" /> : <PiggyBank size={12} className="icon-in" key="off" />}
      {marked ? `From ${short}` : compact ? short : `From ${short}`}
    </button>
  );
}

function MarkRow({ m, savings }: { m: SavingsMark; savings: { id: string; name: string } | null }) {
  const send = usePaidFrom();
  return (
    <li className="flex items-center justify-between gap-2 rounded px-2 py-1 text-xs hover:bg-ink-800">
      <span className="min-w-0 flex-1 truncate text-ink-200" title={m.description}>
        {m.description || `Transaction ${m.journal_id}`}
        <span className="ml-2 text-ink-500">{m.date ? formatDateOnly(m.date, "MMM d") : ""}</span>
      </span>
      {m.known === false ? (
        <Chip tone="warn">out of window</Chip>
      ) : m.settled ? (
        <Chip tone="good">moved {m.settled_on ? formatDateOnly(m.settled_on, "MMM d") : ""}</Chip>
      ) : (
        <Chip>open</Chip>
      )}
      <Money value={m.amount} className="text-ink-200" />
      {savings && (
        <button
          type="button"
          aria-label={`Undo: ${m.description} is paid from checking after all`}
          title="Undo"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-400 hover:text-ink-100"
          onClick={() => send.mutate({ journal_id: m.journal_id, account_id: null })}
        >
          <Undo2 size={14} />
        </button>
      )}
    </li>
  );
}

/** Find a card purchase and mark it as paid from savings, in place. */
function MarkPicker({ savings }: { savings: { id: string; name: string } }) {
  const [q, setQ] = useState("");
  const results = useTransactions(12, q, true);
  const rows = results.data?.data?.transactions ?? [];
  return (
    <div className="mt-2 space-y-2">
      <label className="relative block">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search card purchases (apple, costco, 149.99)"
          className="h-10 w-full rounded-lg border border-ink-700 bg-ink-900 pl-9 pr-3 text-sm text-ink-200 placeholder:text-ink-500 focus:border-accent/60 focus:outline-none"
          aria-label="Search card purchases"
        />
      </label>
      <ul className="max-h-64 space-y-0.5 overflow-y-auto">
        {rows.map((t) => (
          <li key={t.journal_id} className="flex items-center gap-2 rounded px-2 py-1 text-xs hover:bg-ink-800">
            <span className="w-12 shrink-0 text-ink-500">{formatDateOnly(t.date, "MMM d")}</span>
            <span className="min-w-0 flex-1 truncate text-ink-200" title={t.description}>
              {t.description}
              <span className="ml-2 text-ink-500">{t.account}</span>
            </span>
            <Money value={t.amount} className="text-ink-200" />
            <PaidFromButton row={t} savings={savings} compact />
          </li>
        ))}
        {rows.length === 0 && <li className="px-2 py-2 text-xs text-ink-500">{results.isLoading ? "Loading" : "No card purchases match."}</li>}
      </ul>
    </div>
  );
}

/** What the cards owe, which account pays them, and what checking looks like once they are paid.
 *  Every card comes off checking; savings is only touched by purchases marked "from Marcus". */
export function CashPositionCard({ cash, className = "" }: { cash: CashPosition; className?: string }) {
  const [picking, setPicking] = useState(false);
  const after = cash.checking_after_cards === null ? null : Number(cash.checking_after_cards);
  const fromSavings = Number(cash.from_savings);
  const savings = cash.savings ? { id: cash.savings.id, name: cash.savings.name } : null;
  const openMarks = cash.marks.filter((m) => m.known && m.settled === false);
  const otherMarks = cash.marks.filter((m) => !(m.known && m.settled === false));
  return (
    <section aria-label="Cash position" className={`rounded-lg bg-ink-800/40 p-3 ${className}`}>
      <SectionLabel>Cash position</SectionLabel>
      {cash.checking ? (
        <dl className="space-y-1 text-sm">
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-ink-200">{cash.checking.name}</dt>
            <dd className="shrink-0">
              <Money value={cash.checking.balance} className="text-ink-200" />
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-2 pl-3">
            <dt className="text-ink-400">Cards owed</dt>
            <dd className="shrink-0">
              <Money value={-Number(cash.cards_owed)} className="text-amber-200" />
            </dd>
          </div>
          {cash.cards.length > 1 && (
            <div className="pl-3 text-[11px] text-ink-500">
              {cash.cards.map((c) => `${c.name} ${Number(c.owed).toLocaleString("en-US", { maximumFractionDigits: 0 })}`).join(" · ")}
            </div>
          )}
          {(cash.payments?.length ?? 0) > 0 && (
            <div className="pl-3">
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-ink-400">Card payments still to come off {cash.checking.name.split(" ")[0]}</dt>
                <dd className="shrink-0">
                  <Money value={-Number(cash.payments_due)} className="text-amber-200" />
                </dd>
              </div>
              <div className="text-[11px] text-ink-500">{cash.payments.map((p) => `${p.card} ${formatDateOnly(p.date, "MMM d")}`).join(" · ")}</div>
            </div>
          )}
          {fromSavings > 0 && savings && (
            <div className="flex items-baseline justify-between gap-2 pl-3">
              <dt className="text-ink-400">
                Paid from {savings.name.split(" ")[0]} instead
                <span className="ml-2 text-[11px] text-ink-500">
                  {openMarks.length} purchase{openMarks.length === 1 ? "" : "s"}
                </span>
              </dt>
              <dd className="shrink-0">
                <Money value={cash.from_savings} sign className="text-accent" />
              </dd>
            </div>
          )}
          <div className="flex items-baseline justify-between gap-2 border-t border-ink-700/60 pt-1">
            <dt className="font-medium text-ink-200">{cash.checking.name} after the cards</dt>
            <dd className="shrink-0">
              <Money
                value={cash.checking_left ?? cash.checking_after_cards}
                className={`text-base font-semibold ${after !== null && after < 0 ? "text-ink-200" : "text-accent"}`}
              />
            </dd>
          </div>
          {after !== null && after < 0 && (
            <div className="flex items-baseline justify-between gap-2">
              <dt className="font-medium text-ink-200">Still on the cards</dt>
              <dd className="shrink-0">
                <Money value={-Number(cash.cards_after_checking ?? -after)} className="text-base font-semibold text-red-300" />
              </dd>
            </div>
          )}
          {cash.savings && (
            <>
              <div className="flex items-baseline justify-between gap-2 pt-1">
                <dt className="text-ink-200">{cash.savings.name}</dt>
                <dd className="shrink-0">
                  <Money value={cash.savings.balance} className="text-ink-200" />
                </dd>
              </div>
              {fromSavings > 0 && (
                <div className="flex items-baseline justify-between gap-2 pl-3 text-[11px] text-ink-400">
                  <dt>after the marked purchases</dt>
                  <dd className="shrink-0">
                    <Money value={cash.savings_after} />
                  </dd>
                </div>
              )}
            </>
          )}
        </dl>
      ) : null}
      {cash.words && <p className="mt-2 text-xs text-ink-400">{cash.words}</p>}
      {cash.marks.length > 0 && (
        <div className="mt-3">
          <SectionLabel>From {savings ? savings.name.split(" ")[0] : "savings"}</SectionLabel>
          <ul className="space-y-0.5">
            {openMarks.map((m) => (
              <MarkRow key={m.journal_id} m={m} savings={savings} />
            ))}
            {otherMarks.map((m) => (
              <MarkRow key={m.journal_id} m={m} savings={savings} />
            ))}
          </ul>
        </div>
      )}
      {savings && (
        <div className="mt-3">
          <button type="button" aria-expanded={picking} onClick={() => setPicking(!picking)} className={BTN}>
            <PiggyBank size={14} /> Mark a purchase as paid from {savings.name.split(" ")[0]}
            <ChevronDown size={14} className={`transition-transform ${picking ? "rotate-180" : ""}`} />
          </button>
          {picking && <MarkPicker savings={savings} />}
        </div>
      )}
    </section>
  );
}
