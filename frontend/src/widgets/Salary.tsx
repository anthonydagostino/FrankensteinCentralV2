import { Briefcase, Pencil, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { useSalary, useSalaryMutations } from "../api/hooks";
import type { SalaryData, SalaryEntry } from "../api/types";
import { Card } from "../components/Card";
import { Amounts, Money } from "../components/Money";
import { Sparkline } from "../components/Spark";
import { changeWords, draftFrom, draftReady, draftToInput, EMPTY_DRAFT, monthWords, partsWords, type SalaryDraft } from "../lib/salary";

const FIELD =
  "h-10 min-w-0 rounded-lg border border-ink-700 bg-ink-900 px-3 text-sm text-ink-200 placeholder:text-ink-500 focus:border-accent/60 focus:outline-none";

/** One raise or offer as a form: month, the four yearly amounts, age and a note. */
export function SalaryForm({
  initial,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  initial: SalaryDraft;
  pending: boolean;
  error?: string;
  onSubmit: (d: SalaryDraft) => void;
  onCancel: () => void;
}) {
  const [d, setD] = useState<SalaryDraft>(initial);
  const set = (k: keyof SalaryDraft) => (v: string) => setD((prev) => ({ ...prev, [k]: v }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (draftReady(d)) onSubmit(d);
  };
  const money = (k: "base" | "bonus" | "equity" | "stipend", label: string) => (
    <label className="flex flex-col gap-1 text-xs text-ink-400">
      {label}
      <input value={d[k]} onChange={(e) => set(k)(e.target.value)} inputMode="numeric" placeholder="0" aria-label={`${label} per year`} className={FIELD} />
    </label>
  );
  return (
    <form onSubmit={submit} className="space-y-2 rounded-lg border border-ink-700 bg-ink-900/40 p-3" aria-label="Salary entry">
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs text-ink-400">
          Starts
          <input type="month" value={d.starts} onChange={(e) => set("starts")(e.target.value)} required aria-label="Month it starts" className={FIELD} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-400">
          Age then
          <input value={d.age} onChange={(e) => set("age")(e.target.value)} inputMode="numeric" placeholder="25" aria-label="Age" className={FIELD} />
        </label>
        {money("base", "Base")}
        {money("stipend", "Stipend")}
        {money("bonus", "Sign-on bonus")}
        {money("equity", "Equity (yearly)")}
      </div>
      <input
        value={d.note}
        onChange={(e) => set("note")(e.target.value)}
        maxLength={200}
        placeholder="Note, like the company or why"
        aria-label="Note"
        className={`${FIELD} w-full`}
      />
      {error && (
        <p role="alert" className="text-xs text-red-300">
          Not saved: {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="inline-flex h-10 items-center gap-1 rounded-lg px-3 text-sm text-ink-400 hover:text-ink-200">
          <X size={14} /> Cancel
        </button>
        <button
          type="submit"
          disabled={!draftReady(d) || pending}
          className="inline-flex h-10 items-center gap-1 rounded-lg border border-accent/50 bg-accent/10 px-3 text-sm text-ink-100 disabled:opacity-40"
        >
          Save
        </button>
      </div>
    </form>
  );
}

function Row({ e, current, editable, onEdit, onDelete }: { e: SalaryEntry; current: boolean; editable: boolean; onEdit: () => void; onDelete: () => void }) {
  const change = changeWords(e);
  return (
    <li className={`flex items-start justify-between gap-3 py-2 ${current ? "text-ink-100" : "text-ink-300"}`}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm">{monthWords(e.starts)}</span>
          {e.age !== null && <span className="text-xs text-ink-500">{e.age} years old</span>}
          {current && <span className="rounded bg-accent/15 px-1.5 text-[10px] uppercase tracking-wide text-accent">now</span>}
        </div>
        <div className="text-xs text-ink-500">
          <Amounts text={partsWords(e)} />
          {e.note ? ` · ${e.note}` : ""}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <div className="text-right">
          <Money value={e.total} whole strong className="text-sm" />
          {change && <div className={`text-xs ${e.change_pct !== null && e.change_pct < 0 ? "text-rose-400" : "text-emerald-400"}`}>{change}</div>}
        </div>
        {editable && (
          <>
            <button
              type="button"
              onClick={onEdit}
              aria-label={`Edit ${monthWords(e.starts)}`}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-500 hover:text-ink-200"
            >
              <Pencil size={14} />
            </button>
            <button
              type="button"
              onClick={onDelete}
              aria-label={`Delete ${monthWords(e.starts)}`}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-500 hover:text-rose-400"
            >
              <Trash2 size={14} />
            </button>
          </>
        )}
      </div>
    </li>
  );
}

function Body({ data, readOnly }: { data: SalaryData; readOnly: boolean }) {
  const { add, update, remove } = useSalaryMutations();
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const cur = data.current;
  const values = data.entries.map((e) => Number(e.total));
  return (
    <div className="space-y-3">
      {cur && (
        <div>
          <div className="flex items-baseline justify-between">
            <Money value={cur.total} whole strong className="text-2xl font-semibold text-ink-100" />
            {data.since_first?.change_pct !== null && data.since_first?.change_pct !== undefined && (
              <span className="text-xs text-ink-400">
                {data.since_first.change_pct > 0 ? "+" : ""}
                {data.since_first.change_pct.toFixed(0)}% in {data.since_first.years} {data.since_first.years === 1 ? "year" : "years"}
              </span>
            )}
          </div>
          <div className="text-xs text-ink-400">
            a year since {monthWords(cur.starts)}, <Amounts text={partsWords(cur)} />
          </div>
          {data.next && (
            <div className="mt-1 text-xs text-ink-300" aria-label="Next step">
              From {monthWords(data.next.starts)}: <Money value={data.next.total} whole strong /> {changeWords(data.next) && `(${changeWords(data.next)})`}
            </div>
          )}
        </div>
      )}
      {values.length > 1 && (
        <div className="h-10">
          <Sparkline values={values} min={Math.min(...values)} max={Math.max(...values)} />
        </div>
      )}
      {remove.error && <p className="text-xs text-red-300">Not deleted: {remove.error.message}</p>}
      <ul className="divide-y divide-ink-800">
        {data.entries.map((e) =>
          editing === e.id ? (
            <li key={e.id} className="py-2">
              <SalaryForm
                initial={draftFrom(e)}
                pending={update.isPending}
                error={update.error?.message}
                onCancel={() => setEditing(null)}
                onSubmit={(d) => update.mutate({ id: e.id, ...draftToInput(d) }, { onSuccess: () => setEditing(null) })}
              />
            </li>
          ) : confirm === e.id ? (
            <li key={e.id} className="flex items-center justify-between gap-2 py-2 text-sm">
              <span className="text-ink-300">Delete {monthWords(e.starts)}?</span>
              <span className="flex gap-1">
                <button type="button" onClick={() => setConfirm(null)} className="h-10 rounded-lg px-3 text-ink-400 hover:text-ink-200">
                  Keep
                </button>
                <button
                  type="button"
                  onClick={() => (remove.mutate(e.id), setConfirm(null))}
                  className="h-10 rounded-lg border border-rose-500/40 px-3 text-rose-300"
                >
                  Delete
                </button>
              </span>
            </li>
          ) : (
            <Row key={e.id} e={e} current={cur?.id === e.id} editable={!readOnly} onEdit={() => setEditing(e.id)} onDelete={() => setConfirm(e.id)} />
          ),
        )}
      </ul>
      {!readOnly &&
        (editing === "new" ? (
          <SalaryForm
            initial={EMPTY_DRAFT}
            pending={add.isPending}
            error={add.error?.message}
            onCancel={() => setEditing(null)}
            onSubmit={(d) => add.mutate(draftToInput(d), { onSuccess: () => setEditing(null) })}
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditing("new")}
            className="inline-flex h-10 items-center gap-1 rounded-lg border border-ink-700 px-3 text-sm text-ink-300 hover:border-accent/50 hover:text-ink-200"
          >
            <Plus size={16} /> Add a raise or offer
          </button>
        ))}
    </div>
  );
}

export function SalaryWidget({ readOnly }: { readOnly: boolean }) {
  const q = useSalary();
  return (
    <Card title="Salary progression" icon={<Briefcase size={16} />} query={q}>
      {(d) => <Body data={d} readOnly={readOnly} />}
    </Card>
  );
}
