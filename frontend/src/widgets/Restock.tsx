import { Check, EyeOff, RotateCcw, ShoppingBasket } from "lucide-react";
import { useState } from "react";
import { useRestock, useRestockBought, useRestockIgnore } from "../api/hooks";
import type { RestockData, RestockItem } from "../api/types";
import { Chip } from "../components/Bars";
import { Card } from "../components/Card";
import { Money } from "../components/Money";
import { SectionLabel } from "../components/SectionLabel";
import { formatDateOnly } from "../lib/format";

function dueWords(item: RestockItem): string {
  if (item.status === "overdue") {
    const ago = -item.days_until;
    return `was due ${formatDateOnly(item.next_due)}, ${ago} day${ago === 1 ? "" : "s"} ago`;
  }
  if (item.days_until === 0) return "due today";
  if (item.days_until === 1) return "due tomorrow";
  return `due about ${formatDateOnly(item.next_due)}, in ${item.days_until} days`;
}

/** One tap says "bought it today": the thing moves out of due and counts from today until Firefly shows the purchase. */
function Bought({ item, send }: { item: RestockItem; send: ReturnType<typeof useRestockBought> }) {
  const [pulsed, setPulsed] = useState(false);
  const done = item.ticked;
  return (
    <button
      type="button"
      aria-pressed={done}
      aria-label={done ? `${item.name}: bought, take the tick back` : `${item.name}: bought it`}
      title={done ? "Bought (tap to take it back)" : "Bought it"}
      onAnimationEnd={() => setPulsed(false)}
      onClick={() => {
        setPulsed(true);
        send.mutate({ key: item.key, bought: !done });
      }}
      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
        done ? "border-accent/60 bg-accent/20 text-accent" : "border-ink-700 bg-ink-800 text-ink-300 hover:text-ink-100"
      } ${pulsed ? "confirm-pulse" : ""}`}
    >
      <Check size={16} className="icon-in" key={String(done)} />
    </button>
  );
}

function Row({ item, readOnly }: { item: RestockItem; readOnly: boolean }) {
  const ignore = useRestockIgnore();
  const send = useRestockBought();
  const error = send.error ?? ignore.error;
  const tone = item.status === "overdue" ? "warn" : item.status === "due" ? "info" : null;
  return (
    <li className={`flex items-center gap-3 rounded px-2 py-1.5 text-sm hover:bg-ink-800/70 ${item.ignored ? "opacity-50" : ""}`}>
      {!readOnly && !item.ignored && <Bought item={item} send={send} />}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5">
          {item.url ? (
            <a href={item.url} target="_blank" rel="noreferrer" className="truncate text-ink-200 hover:underline" title={item.name}>
              {item.name}
            </a>
          ) : (
            <span className="truncate text-ink-200">{item.name}</span>
          )}
          {tone && <Chip tone={tone}>{item.status === "overdue" ? "past due" : "due soon"}</Chip>}
          {item.ticked && <Chip tone="neutral">bought {formatDateOnly(item.last_bought)}</Chip>}
          {!item.steady && <Chip tone="neutral">rough guess</Chip>}
        </span>
        <span className="block truncate text-[11px] text-ink-400">
          {item.interval_words} · last {formatDateOnly(item.last_bought)} · {dueWords(item)}
        </span>
        {error && (
          <span role="alert" className="block text-xs text-red-300">
            Not saved: {error.message}
          </span>
        )}
      </span>
      <span className="shrink-0 text-right text-ink-200">
        <Money value={item.amount_avg} whole />
      </span>
      {!readOnly && (
        <button
          type="button"
          onClick={() => ignore.mutate({ key: item.key, ignore: !item.ignored })}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-ink-400 hover:bg-ink-700 hover:text-ink-100"
          title={item.ignored ? "Show again" : "Not a restock, hide it"}
          aria-label={item.ignored ? `${item.name}: show again` : `${item.name}: hide`}
        >
          {item.ignored ? <RotateCcw size={14} /> : <EyeOff size={14} />}
        </button>
      )}
    </li>
  );
}

export function RestockBody({ data, readOnly }: { data: RestockData; readOnly: boolean }) {
  const [showIgnored, setShowIgnored] = useState(false);
  const all = data?.items ?? [];
  const live = all.filter((i) => !i.ignored);
  const hidden = all.filter((i) => i.ignored);
  const t = data?.totals ?? { count: 0, due_count: 0, overdue_count: 0, ignored_count: 0 };
  const summary =
    t.overdue_count > 0
      ? `${t.overdue_count} past due`
      : t.due_count > 0
        ? `${t.due_count} due this week`
        : live.length
          ? "nothing due this week"
          : "nothing bought on a rhythm yet";
  return (
    <div>
      <p className="text-[11px] text-ink-400">Things you buy again and again, learned from Firefly: {summary}. Tick one when you buy it.</p>
      {live.length === 0 ? (
        <p className="mt-2 text-sm text-ink-300">Nothing yet: it takes three purchases of a thing at a steady gap.</p>
      ) : (
        <ul className="mt-1 divide-y divide-ink-800/60">
          {live.map((item) => (
            <Row key={item.key} item={item} readOnly={readOnly} />
          ))}
        </ul>
      )}
      {hidden.length > 0 && (
        <div className="mt-2">
          <button type="button" onClick={() => setShowIgnored((v) => !v)} className="min-h-10 text-[11px] text-ink-400 hover:text-ink-200">
            {showIgnored ? "Hide" : "Show"} {hidden.length} hidden
          </button>
          {showIgnored && (
            <ul className="mt-1 divide-y divide-ink-800/60">
              {hidden.map((item) => (
                <Row key={item.key} item={item} readOnly={readOnly} />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** The classic card: what runs out and when. */
export function RestockWidget({ readOnly }: { readOnly: boolean }) {
  const q = useRestock();
  return (
    <Card title="Running low" icon={<ShoppingBasket size={16} />} query={q}>
      {(data: RestockData) => <RestockBody data={data} readOnly={readOnly} />}
    </Card>
  );
}

/** The same list for the new Money page, inside a classic island next to Firefly's recurrences. */
export function RestockCard({ readOnly, className = "" }: { readOnly: boolean; className?: string }) {
  const q = useRestock();
  const data = q.data?.data;
  return (
    <section className={`rounded-xl p-3 ${className}`} aria-labelledby="restock-title">
      <SectionLabel>
        <span id="restock-title" className="inline-flex items-center gap-1.5">
          <ShoppingBasket size={12} aria-hidden /> Running low
        </span>
      </SectionLabel>
      {data ? <RestockBody data={data} readOnly={readOnly} /> : <p className="text-sm text-ink-300">{q.data?.error ?? "Waiting for Firefly."}</p>}
    </section>
  );
}
