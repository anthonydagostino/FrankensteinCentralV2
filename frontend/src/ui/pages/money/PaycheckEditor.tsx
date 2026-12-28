import { Check, Plus, RotateCcw, Save, Trash2, X } from "lucide-react";
import { useState } from "react";
import { useResetPaycheck, useSavePaycheck, useYear } from "../../../api/hooks";
import type { PaycheckPlan, PlanLineEdit, PlanTransferEdit } from "../../../api/types";
import { Button } from "../../components/Button";

const INPUT =
  "min-h-[40px] w-full rounded-control border border-raised bg-bg px-2 text-body text-txt placeholder:text-txt2 focus:border-txt2 focus:outline-none";
const NUM = `${INPUT} text-right tabular-nums`;
const GROUP_NAMES = { fixed: "Bill", envelope: "Envelope", sinking: "Set aside" } as const;

const blankLine = (): PlanLineEdit => ({ name: "", group: "envelope", monthly: "", match: "", note: "", since: null, opening: "0" });
const blankTransfer = (): PlanTransferEdit => ({ name: "", amount: "", note: "", account: "" });

/** The plan, edited in place: cadence and pay date, every line with its monthly amount and what counts against it,
 * where the rest of the check goes, and the quarterly lump. Saved to the dashboard, over the yaml defaults. */
export function PaycheckEditor({ plan, saved, onDone }: { plan: PaycheckPlan; saved: boolean; onDone: () => void }) {
  const save = useSavePaycheck();
  const reset = useResetPaycheck();
  const accounts = useYear().data?.data?.accounts ?? [];
  const [draft, setDraft] = useState<PaycheckPlan>(() => structuredClone(plan));
  const [pulsed, setPulsed] = useState(false);
  const set = <K extends keyof PaycheckPlan>(key: K, value: PaycheckPlan[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setLine = (i: number, patch: Partial<PlanLineEdit>) =>
    set(
      "lines",
      draft.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)),
    );
  const setTransfer = (key: "savings" | "quarterly", i: number, patch: Partial<PlanTransferEdit>) =>
    set(
      key,
      draft[key].map((t, j) => (j === i ? { ...t, ...patch } : t)),
    );
  const drop = (key: "lines" | "savings" | "quarterly", i: number) => set(key, (draft[key] as unknown[]).filter((_, j) => j !== i) as never);
  const ready =
    draft.lines.every((l) => l.name.trim() && l.monthly !== "") && [...draft.savings, ...draft.quarterly].every((t) => t.name.trim() && t.amount !== "");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setPulsed(true);
    window.setTimeout(() => setPulsed(false), 250);
    const lines = draft.lines.map((l) => ({ ...l, since: l.since || null, opening: l.opening?.trim() ? l.opening : "0" }));
    save.mutate({ ...draft, lines, anchor: draft.anchor || null, check: draft.check?.trim() ? draft.check : null }, { onSuccess: onDone });
  };
  const error = save.error ?? reset.error;

  return (
    <form onSubmit={submit} className="mt-3 space-y-4 border-t border-raised pt-3" aria-label="Edit the paycheck plan">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="text-small text-txt2">
          Paid
          <select className={INPUT} value={draft.every} onChange={(e) => set("every", e.target.value as PaycheckPlan["every"])}>
            <option value="weekly">Weekly</option>
            <option value="biweekly">Every two weeks</option>
            <option value="semimonthly">Twice a month (1st and 15th)</option>
            <option value="monthly">Monthly</option>
          </select>
        </label>
        <label className="text-small text-txt2">
          First pay date (nothing expected before it)
          <input className={INPUT} type="date" value={draft.anchor ?? ""} onChange={(e) => set("anchor", e.target.value || null)} />
        </label>
        <label className="text-small text-txt2">
          Expected take-home per check (counts a check not landed yet)
          <input
            className={INPUT}
            inputMode="decimal"
            value={draft.check ?? ""}
            onChange={(e) => set("check", e.target.value || null)}
            placeholder="unknown: the last check seen stands in"
          />
        </label>
        <label className="text-small text-txt2">
          The paycheck deposit looks like
          <input className={INPUT} value={draft.match} onChange={(e) => set("match", e.target.value)} placeholder="(?i)payroll|direct dep" />
        </label>
      </div>

      <div>
        <div className="mb-1 hidden grid-cols-[1fr_8rem_6rem_1fr_2.5rem] gap-2 text-small text-txt2 sm:grid">
          <span>Line</span>
          <span>Kind</span>
          <span className="text-right">A month</span>
          <span>Counts when the category or description matches</span>
          <span />
        </div>
        <ul className="space-y-2">
          {draft.lines.map((l, i) => (
            <li key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_8rem_6rem_1fr_2.5rem]">
              <input
                className={INPUT}
                aria-label={`Line ${i + 1} name`}
                value={l.name}
                onChange={(e) => setLine(i, { name: e.target.value })}
                placeholder="Groceries"
              />
              <select
                className={INPUT}
                aria-label={`Line ${i + 1} kind`}
                value={l.group}
                onChange={(e) => setLine(i, { group: e.target.value as PlanLineEdit["group"] })}
              >
                {(Object.keys(GROUP_NAMES) as (keyof typeof GROUP_NAMES)[]).map((g) => (
                  <option key={g} value={g}>
                    {GROUP_NAMES[g]}
                  </option>
                ))}
              </select>
              <input
                className={NUM}
                aria-label={`Line ${i + 1} monthly amount`}
                inputMode="decimal"
                value={l.monthly}
                onChange={(e) => setLine(i, { monthly: e.target.value })}
                placeholder="0"
              />
              <input
                className={INPUT}
                aria-label={`Line ${i + 1} match`}
                value={l.match}
                onChange={(e) => setLine(i, { match: e.target.value })}
                placeholder="empty: nothing counts against it"
              />
              <button
                type="button"
                aria-label={`Remove ${l.name || `line ${i + 1}`}`}
                onClick={() => drop("lines", i)}
                className="tap-ack flex h-10 w-10 items-center justify-center rounded-control text-txt2 hover:bg-raised"
              >
                <Trash2 aria-hidden className="h-4 w-4" />
              </button>
              {l.group === "sinking" && (
                <div className="col-span-2 flex flex-wrap items-center gap-2 pl-1 text-small text-txt2 sm:col-span-5">
                  <span>The pot has filled since</span>
                  <input
                    className={`${INPUT} w-auto`}
                    type="date"
                    aria-label={`Line ${i + 1} pot start`}
                    value={l.since ?? ""}
                    onChange={(e) => setLine(i, { since: e.target.value || null })}
                  />
                  <span>(empty: the first pay date), and already held</span>
                  <input
                    className={`${NUM} w-28`}
                    inputMode="decimal"
                    aria-label={`Line ${i + 1} already in the pot`}
                    value={l.opening ?? ""}
                    onChange={(e) => setLine(i, { opening: e.target.value })}
                    placeholder="0"
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
        <Button type="button" icon={Plus} className="mt-2" onClick={() => set("lines", [...draft.lines, blankLine()])}>
          Add a line
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {(["savings", "quarterly"] as const).map((key) => (
          <div key={key}>
            <p className="mb-1 text-small text-txt2">
              {key === "savings" ? "What the month's checks leave goes to (a month each; the last one takes what is left)" : "Each quarterly lump goes to"}
            </p>
            <ul className="space-y-2">
              {draft[key].map((t, i) => (
                <li key={i} className="grid grid-cols-[1fr_6rem_2.5rem] gap-2">
                  <input
                    className={INPUT}
                    aria-label={`${key} ${i + 1} name`}
                    value={t.name}
                    onChange={(e) => setTransfer(key, i, { name: e.target.value })}
                    placeholder="Brokerage"
                  />
                  <input
                    className={NUM}
                    aria-label={`${key} ${i + 1} amount`}
                    inputMode="decimal"
                    value={t.amount}
                    onChange={(e) => setTransfer(key, i, { amount: e.target.value })}
                    placeholder="0"
                  />
                  <button
                    type="button"
                    aria-label={`Remove ${t.name || `${key} ${i + 1}`}`}
                    onClick={() => drop(key, i)}
                    className="tap-ack flex h-10 w-10 items-center justify-center rounded-control text-txt2 hover:bg-raised"
                  >
                    <Trash2 aria-hidden className="h-4 w-4" />
                  </button>
                  {key === "savings" && (
                    <input
                      className={`${INPUT} col-span-2`}
                      aria-label={`savings ${i + 1} account`}
                      list="savings-accounts"
                      value={t.account ?? ""}
                      onChange={(e) => setTransfer(key, i, { account: e.target.value })}
                      placeholder="Its account in Firefly, so the year can count it"
                    />
                  )}
                </li>
              ))}
            </ul>
            {key === "savings" ? (
              <datalist id="savings-accounts">
                {accounts.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            ) : (
              <label className="mt-2 block text-small text-txt2">
                The quarterly deposit looks like
                <input
                  className={INPUT}
                  value={draft.quarterly_match ?? ""}
                  onChange={(e) => set("quarterly_match", e.target.value)}
                  placeholder="empty: lumps are not tracked"
                />
              </label>
            )}
            <Button type="button" icon={Plus} className="mt-2" onClick={() => set(key, [...draft[key], blankTransfer()])}>
              Add
            </Button>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          {saved && (
            <Button type="button" icon={RotateCcw} disabled={reset.isPending} onClick={() => reset.mutate(undefined, { onSuccess: onDone })}>
              Back to the config defaults
            </Button>
          )}
        </div>
        <div className="flex gap-2">
          <Button type="button" onClick={onDone} icon={X}>
            Cancel
          </Button>
          <Button type="submit" look="primary" icon={pulsed ? Check : Save} disabled={!ready || save.isPending} className={pulsed ? "confirm-pulse" : ""}>
            Save plan
          </Button>
        </div>
      </div>
      {error && <p className="text-small text-urgent">{error instanceof Error ? error.message : "The plan was not saved. Check the amounts and try again."}</p>}
    </form>
  );
}
