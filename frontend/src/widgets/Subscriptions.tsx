import { ChevronDown, Scissors, ThumbsUp } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { useSubscriptionDecide, useSubscriptions } from "../api/hooks";
import type { SubscriptionItem, SubscriptionsData } from "../api/types";
import { Chip } from "../components/Bars";
import { Card } from "../components/Card";
import { Money } from "../components/Money";
import { SectionLabel } from "../components/SectionLabel";
import { formatDateOnly } from "../lib/format";
import { CADENCE, creepWords } from "../lib/subscriptions";

const BUTTON =
  "inline-flex h-10 items-center gap-1 rounded-lg border border-ink-700 px-3 text-xs text-ink-300 hover:border-accent/50 hover:text-ink-200 disabled:opacity-40";
const INPUT =
  "h-10 min-w-0 rounded-lg border border-ink-700 bg-ink-900 px-3 text-sm text-ink-200 placeholder:text-ink-500 focus:border-accent/60 focus:outline-none";

function CancelForm({ item, onDone }: { item: SubscriptionItem; onDone: () => void }) {
  const decide = useSubscriptionDecide();
  const [by, setBy] = useState(item.by ?? item.next_expected);
  const [note, setNote] = useState(item.note ?? "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    decide.mutate({ key: item.key, decision: "cancel", by, note }, { onSuccess: onDone });
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2" aria-label={`${item.name}: cancel by`}>
      <input type="date" value={by} onChange={(e) => setBy(e.target.value)} aria-label="Cancel by" className={INPUT} />
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Why, or how" aria-label="Note" className={`${INPUT} flex-1`} />
      <button type="button" onClick={onDone} className={BUTTON}>
        Back
      </button>
      <button type="submit" disabled={decide.isPending || !by} className={`${BUTTON} border-accent/60 text-ink-100`}>
        Save
      </button>
    </form>
  );
}

function Row({ item, readOnly }: { item: SubscriptionItem; readOnly: boolean }) {
  const decide = useSubscriptionDecide();
  const [open, setOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [pulsed, setPulsed] = useState<string | null>(null);
  const creep = creepWords(item);
  const press = (decision: "keep" | null) => {
    setPulsed(decision ?? "clear");
    decide.mutate({ key: item.key, decision }, { onSettled: () => setPulsed(null) });
  };
  return (
    <li className={`rounded-lg ${item.decision === "keep" ? "bg-ink-800/30" : "bg-ink-800/50"}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={`${item.name}: open`}
        className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left hover:bg-ink-700/60"
      >
        <ChevronDown size={14} className={`shrink-0 text-ink-500 transition-transform ${open ? "rotate-180" : ""}`} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={`truncate text-sm ${item.decision === "keep" ? "text-ink-400" : "text-ink-200"}`}>{item.name}</span>
          <span className="flex min-w-0 items-center gap-2 text-xs text-ink-400">
            <span className="truncate">
              <Money value={item.amount} /> {CADENCE[item.cadence]}
              {item.variable ? ", varies" : ""}
            </span>
            {creep && (
              <Chip tone="warn" className="shrink-0">
                creep
              </Chip>
            )}
            {item.charged_after ? (
              <Chip tone="bad" className="shrink-0">
                charged after cancel day
              </Chip>
            ) : item.decision === "cancel" && item.by ? (
              <Chip tone="info" className="shrink-0">
                cancel by {formatDateOnly(item.by)}
              </Chip>
            ) : item.decision === "keep" ? (
              <Chip tone="neutral" className="shrink-0">
                keep
              </Chip>
            ) : null}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-sm text-ink-200">
            <Money value={item.annual_cost} />
          </span>
          <span className="block text-[11px] text-ink-500">a year</span>
        </span>
      </button>
      {open && (
        <div className="space-y-2 px-3 pb-3 pt-1 text-xs text-ink-400">
          <p>
            {item.occurrences} charges since {formatDateOnly(item.first_seen, "MMM d, yyyy")}
            {item.total_paid ? (
              <>
                , <Money value={item.total_paid} /> paid in all
              </>
            ) : null}
            . Last {formatDateOnly(item.last_seen)}, next expected {formatDateOnly(item.next_expected)}.
          </p>
          {creep ? (
            <p className="text-amber-200">
              Price {creep}. {item.price_history.map((h) => `$${h.amount} from ${formatDateOnly(h.date)}`).join(", ")}.
            </p>
          ) : (
            <p>Same price since the first charge.</p>
          )}
          {item.note && <p className="text-ink-300">{item.note}</p>}
          {item.url && (
            <a href={item.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
              Open in Firefly
            </a>
          )}
          {!readOnly &&
            (cancelling ? (
              <CancelForm item={item} onDone={() => setCancelling(false)} />
            ) : (
              <div className="flex flex-wrap gap-2 pt-1">
                {item.decision !== "keep" && (
                  <button
                    type="button"
                    onClick={() => press("keep")}
                    aria-label={`${item.name}: keep`}
                    className={`${BUTTON} ${pulsed === "keep" ? "confirm-pulse" : ""}`}
                  >
                    <ThumbsUp size={14} /> Keep
                  </button>
                )}
                <button type="button" onClick={() => setCancelling(true)} aria-label={`${item.name}: cancel by`} className={BUTTON}>
                  <Scissors size={14} /> {item.decision === "cancel" ? "Change the cancel day" : "Cancel by"}
                </button>
                {item.decision && (
                  <button
                    type="button"
                    onClick={() => press(null)}
                    aria-label={`${item.name}: undecided`}
                    className={`${BUTTON} ${pulsed === "clear" ? "confirm-pulse" : ""}`}
                  >
                    Undecided
                  </button>
                )}
              </div>
            ))}
        </div>
      )}
    </li>
  );
}

export function SubscriptionsBody({ data, readOnly }: { data: SubscriptionsData | undefined; readOnly: boolean }) {
  const items = data?.items ?? [];
  const t = data?.totals;
  if (items.length === 0) return <p className="text-sm text-ink-500">No subscriptions found yet. The recurring charges card finds them from Firefly first.</p>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Chip tone="good">
          <Money value={t?.annual_total ?? "0"} /> a year
        </Chip>
        <Chip>{t?.count ?? 0} subscriptions</Chip>
        {t && Number(t.creep_total) > 0 && (
          <Chip tone="warn">
            <Money value={t.creep_total} /> a year of price creep
          </Chip>
        )}
        {t && t.cancel > 0 && (
          <Chip tone="info">
            {t.cancel} to cancel, <Money value={t.cancel_saves} /> a year back
          </Chip>
        )}
        {t && t.undecided > 0 && <Chip>{t.undecided} undecided</Chip>}
      </div>
      <p className="text-[11px] text-ink-400">
        Every charge that repeats, dearest first, with what its price has done since the first charge. Keep the ones you use; set a cancel day on the rest and
        the attention strip holds you to it.
      </p>
      <ul className="space-y-1.5">
        {items.map((item) => (
          <Row key={item.key} item={item} readOnly={readOnly} />
        ))}
      </ul>
    </div>
  );
}

export function SubscriptionsWidget({ readOnly }: { readOnly: boolean }) {
  const q = useSubscriptions();
  return (
    <Card title="Subscription audit" icon={<Scissors size={16} />} query={q}>
      {(d) => <SubscriptionsBody data={d} readOnly={readOnly} />}
    </Card>
  );
}

export function SubscriptionsCard({ readOnly, className = "" }: { readOnly: boolean; className?: string }) {
  const q = useSubscriptions();
  const data = q.data?.data;
  return (
    <section className={`rounded-xl p-3 ${className}`} aria-labelledby="subscriptions-title">
      <SectionLabel>
        <span id="subscriptions-title" className="inline-flex items-center gap-1.5">
          <Scissors size={12} aria-hidden /> Subscription audit
        </span>
      </SectionLabel>
      {data ? <SubscriptionsBody data={data} readOnly={readOnly} /> : <p className="text-sm text-ink-300">{q.data?.error ?? "Waiting for Firefly."}</p>}
    </section>
  );
}
