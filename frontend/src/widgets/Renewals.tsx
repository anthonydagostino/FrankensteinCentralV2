import { CalendarClock, Check, ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { useRenewals, useRenewalMutations } from "../api/hooks";
import type { Renewal, RenewalInput, RenewalsData } from "../api/types";
import { Chip } from "../components/Bars";
import type { ChipTone } from "../components/Bars";
import { Card } from "../components/Card";
import { formatDate, formatDateOnly } from "../lib/format";
import { EVERY, dueWords, everyWords } from "../lib/renewals";

const TONE: Record<Renewal["status"], ChipTone> = { overdue: "bad", urgent: "warn", soon: "info", ok: "neutral", done: "good" };
const LABEL: Record<Renewal["status"], string> = { overdue: "Overdue", urgent: "This month", soon: "Soon", ok: "", done: "Done" };

const INPUT =
  "h-10 min-w-0 rounded-lg border border-ink-700 bg-ink-900 px-3 text-sm text-ink-200 placeholder:text-ink-500 focus:border-accent/60 focus:outline-none";
const BUTTON =
  "inline-flex h-10 items-center gap-1 rounded-lg border border-ink-700 px-3 text-sm text-ink-300 hover:border-accent/50 hover:text-ink-200 disabled:opacity-40";

function Form({
  initial,
  onSave,
  onCancel,
  saving,
  error,
  label,
}: {
  initial: RenewalInput;
  onSave: (body: RenewalInput) => void;
  onCancel: () => void;
  saving: boolean;
  error: string | undefined;
  label: string;
}) {
  const [form, setForm] = useState<RenewalInput>(initial);
  const set = <K extends keyof RenewalInput>(k: K, v: RenewalInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.due) return;
    onSave({ ...form, name: form.name.trim(), note: form.note.trim() });
  };
  return (
    <form onSubmit={submit} className="grid grid-cols-2 gap-2" aria-label={label}>
      <input
        value={form.name}
        onChange={(e) => set("name", e.target.value)}
        maxLength={80}
        placeholder="What"
        aria-label="Name"
        className={`${INPUT} col-span-2`}
      />
      <input type="date" value={form.due} onChange={(e) => setForm((f) => ({ ...f, due: e.target.value, unsure: false }))} aria-label="Due" className={INPUT} />
      <select value={form.every_months} onChange={(e) => set("every_months", Number(e.target.value))} aria-label="Repeats" className={INPUT}>
        {!EVERY.some((e) => e.months === form.every_months) && <option value={form.every_months}>{everyWords(form.every_months)}</option>}
        {EVERY.map((e) => (
          <option key={e.months} value={e.months}>
            {e.label}
          </option>
        ))}
      </select>
      <input
        value={form.note}
        onChange={(e) => set("note", e.target.value)}
        maxLength={300}
        placeholder="Note (where, what it needs)"
        aria-label="Note"
        className={`${INPUT} col-span-2`}
      />
      {initial.unsure && (
        <label className="col-span-2 flex min-h-10 items-center gap-2 text-sm text-ink-300">
          <input type="checkbox" checked={form.unsure} onChange={(e) => set("unsure", e.target.checked)} className="h-4 w-4" />
          The date is still a guess
        </label>
      )}
      {error && (
        <p role="alert" className="col-span-2 text-xs text-red-300">
          Not saved: {error}
        </p>
      )}
      <div className="col-span-2 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={BUTTON}>
          Cancel
        </button>
        <button type="submit" disabled={saving || !form.name.trim() || !form.due} className={`${BUTTON} border-accent/60 text-ink-100`}>
          Save
        </button>
      </div>
    </form>
  );
}

function Row({ item, editable }: { item: Renewal; editable: boolean }) {
  const { edit, remove, renew, reopen } = useRenewalMutations();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pulsed, setPulsed] = useState(false);
  const failed = renew.error ?? reopen.error ?? remove.error;
  const when = formatDateOnly(item.due, item.days_until > 300 || item.days_until < -300 ? "MMM d, yyyy" : "MMM d");
  const renewLabel = item.every_months > 0 ? "Renewed" : "Done";
  return (
    <li className={`rounded-lg ${item.done ? "bg-ink-800/30" : "bg-ink-800/50"}`}>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label={`${item.name}: open`}
          className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg px-3 py-1.5 text-left hover:bg-ink-700/60"
        >
          <ChevronDown size={14} className={`shrink-0 text-ink-500 transition-transform ${open ? "rotate-180" : ""}`} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={`truncate text-sm ${item.done ? "text-ink-500 line-through" : "text-ink-200"}`}>{item.name}</span>
            <span className="flex min-w-0 items-center gap-2 text-xs text-ink-400">
              <span className="truncate">
                {when}
                {!item.done && <span className="text-ink-500"> · {dueWords(item)}</span>}
              </span>
              {item.unsure && !item.done && (
                <Chip tone="neutral" className="shrink-0">
                  date unsure
                </Chip>
              )}
              {LABEL[item.status] && !item.unsure && (
                <Chip tone={TONE[item.status]} className="shrink-0">
                  {LABEL[item.status]}
                </Chip>
              )}
            </span>
          </span>
        </button>
        {editable && !item.done && (
          <button
            type="button"
            onClick={() => {
              setPulsed(true);
              renew.mutate(item.id, { onSettled: () => setPulsed(false) });
            }}
            disabled={renew.isPending}
            aria-label={`${item.name}: ${renewLabel.toLowerCase()}`}
            title={item.every_months > 0 ? `Renewed: moves it on, ${everyWords(item.every_months).toLowerCase()}` : "Done"}
            className={`mr-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-ink-700 text-ink-300 hover:border-accent/50 hover:text-ink-100 ${pulsed ? "confirm-pulse" : ""}`}
          >
            <Check size={16} />
          </button>
        )}
      </div>
      {failed && (
        <p role="alert" className="px-3 pb-2 text-xs text-red-300">
          Not saved: {failed.message}
        </p>
      )}
      {open && (
        <div className="space-y-2 px-3 pb-3 pt-1 text-xs text-ink-400">
          {editing ? (
            <Form
              label={`${item.name}: edit`}
              initial={{ name: item.name, due: item.due, every_months: item.every_months, note: item.note, unsure: item.unsure }}
              saving={edit.isPending}
              error={edit.error?.message}
              onCancel={() => setEditing(false)}
              onSave={(body) => edit.mutate({ id: item.id, ...body }, { onSuccess: () => setEditing(false) })}
            />
          ) : (
            <>
              <p>
                {everyWords(item.every_months)}
                {item.unsure && !item.done && ". The date is a placeholder from the config: set the real one with Edit"}
                {item.renewed_at && !item.done && `. Last renewed ${formatDate(item.renewed_at, "MMM d, yyyy")}`}
              </p>
              {item.note && <p className="text-ink-300">{item.note}</p>}
              {item.url && (
                <a href={item.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                  Open the site
                </a>
              )}
              {editable && (
                <div className="flex gap-2 pt-1">
                  <button type="button" onClick={() => setEditing(true)} aria-label={`${item.name}: edit`} className={BUTTON}>
                    <Pencil size={14} /> Edit
                  </button>
                  {item.done && (
                    <button type="button" onClick={() => reopen.mutate(item.id)} aria-label={`${item.name}: not done after all`} className={BUTTON}>
                      Not done
                    </button>
                  )}
                  <button type="button" onClick={() => remove.mutate(item.id)} aria-label={`${item.name}: delete`} className={`${BUTTON} hover:text-red-300`}>
                    <Trash2 size={14} /> Delete
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </li>
  );
}

export function RenewalsBody({ data, readOnly }: { data: RenewalsData | undefined; readOnly: boolean }) {
  const { add } = useRenewalMutations();
  const [adding, setAdding] = useState(false);
  const items = data?.items ?? [];
  const counts = data?.counts ?? { overdue: 0, urgent: 0, soon: 0, unsure: 0 };
  const due = counts.overdue + counts.urgent;
  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-400">
        {items.length === 0
          ? "Nothing to renew yet. Add the passport, the lease, the insurance, the card fees."
          : due > 0
            ? `${due} to renew this month${counts.soon ? `, ${counts.soon} more within 60 days` : ""}`
            : counts.soon > 0
              ? `${counts.soon} within 60 days, nothing overdue`
              : "Nothing due within 60 days"}
        {counts.unsure > 0 && ` · ${counts.unsure} date${counts.unsure === 1 ? "" : "s"} unsure`}
      </p>
      {items.length > 0 && (
        <ul className="space-y-1.5">
          {items.map((item) => (
            <Row key={item.id} item={item} editable={!readOnly} />
          ))}
        </ul>
      )}
      {!readOnly &&
        (adding ? (
          <Form
            label="New renewal"
            initial={{ name: "", due: "", every_months: 12, note: "", unsure: false }}
            saving={add.isPending}
            error={add.error?.message}
            onCancel={() => setAdding(false)}
            onSave={(body) => add.mutate(body, { onSuccess: () => setAdding(false) })}
          />
        ) : (
          <button type="button" onClick={() => setAdding(true)} className={BUTTON}>
            <Plus size={16} /> Add a renewal
          </button>
        ))}
    </div>
  );
}

export function RenewalsWidget({ readOnly }: { readOnly: boolean }) {
  const q = useRenewals();
  return (
    <Card title="Documents and renewals" icon={<CalendarClock size={16} />} query={q}>
      {(d) => <RenewalsBody data={d} readOnly={readOnly} />}
    </Card>
  );
}
