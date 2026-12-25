import { Repeat } from "lucide-react";
import { useState } from "react";
import { useRecurrenceActive, useRecurrences } from "../api/hooks";
import type { RecurrenceRow } from "../api/types";
import { Money } from "../components/Money";
import { SectionLabel } from "../components/SectionLabel";
import { formatDateOnly } from "../lib/format";

const WORD: Record<string, string> = {
  daily: "every day",
  weekly: "every week",
  monthly: "every month",
  quarterly: "every quarter",
  half_year: "twice a year",
  yearly: "every year",
  ndom: "monthly",
};

function Switch({ r }: { r: RecurrenceRow }) {
  const send = useRecurrenceActive();
  const [pulsed, setPulsed] = useState(false);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={r.active}
      aria-label={`${r.title}: ${r.active ? "on" : "off"}`}
      disabled={send.isPending}
      onAnimationEnd={() => setPulsed(false)}
      onClick={() => {
        setPulsed(true);
        send.mutate({ id: r.id, active: !r.active });
      }}
      className={`relative inline-flex h-10 w-16 shrink-0 items-center rounded-full border px-1 transition-colors ${r.active ? "border-accent/60 bg-accent/20" : "border-ink-700 bg-ink-800"} ${pulsed ? "confirm-pulse" : ""}`}
    >
      <span className={`h-7 w-7 rounded-full transition-transform ${r.active ? "translate-x-7 bg-accent" : "translate-x-0 bg-ink-500"}`} />
      <span className="sr-only">{r.active ? "On" : "Off"}</span>
    </button>
  );
}

function what(r: RecurrenceRow): string {
  const when = WORD[r.frequency] ?? r.frequency;
  if (r.type === "deposit") return `into ${r.destination_name} ${when}`;
  if (r.type === "transfer") return `${r.source_name} to ${r.destination_name} ${when}`;
  return `from ${r.source_name} ${when}`;
}

/** Firefly's own scheduled transactions (paychecks and transfers it creates by itself), each with an on/off switch.
 *  Off stops new rows; rows Firefly already created stay in the ledger. */
export function RecurrencesCard({ className = "" }: { className?: string }) {
  const recs = useRecurrences();
  const rows = recs.data?.data?.recurrences ?? [];
  const err = recs.data?.error ?? recs.error?.message;
  return (
    <section aria-label="Automatic transactions in Firefly" className={`rounded-lg bg-ink-800/40 p-3 ${className}`}>
      <SectionLabel>
        <span className="inline-flex items-center gap-1">
          <Repeat size={12} /> Automatic in Firefly
        </span>
      </SectionLabel>
      {rows.length === 0 ? (
        <p className="text-xs text-ink-500">{err ? `Unavailable: ${err}` : recs.isLoading ? "Loading" : "Firefly has no recurring transactions."}</p>
      ) : (
        <ul className="space-y-1">
          {rows.map((r) => (
            <li key={r.id} className={`flex items-center justify-between gap-3 rounded px-2 py-1 text-sm ${r.active ? "" : "opacity-60"}`}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-ink-200">{r.title}</span>
                  <Money value={r.amount} className="text-ink-300" />
                  {!r.active && <span className="text-[11px] uppercase tracking-wide text-ink-500">off</span>}
                </div>
                <div className="truncate text-[11px] text-ink-500">
                  {what(r)}
                  {r.active && r.next_date ? `, next ${formatDateOnly(r.next_date, "MMM d")}` : ""}
                </div>
              </div>
              <Switch r={r} />
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[11px] text-ink-500">Off means Firefly stops creating it. Rows it already made stay in the ledger; delete those in Firefly.</p>
    </section>
  );
}
