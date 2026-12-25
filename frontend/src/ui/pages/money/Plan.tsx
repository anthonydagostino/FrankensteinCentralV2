import {
  BookOpen,
  Car,
  Check,
  HeartPulse,
  Home,
  Layers,
  PiggyBank,
  Plane,
  Plus,
  Repeat,
  ShieldCheck,
  ShoppingBag,
  ShoppingBasket,
  Utensils,
  X,
  Zap,
} from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { useAddGoal, useGoals } from "../../../api/hooks";
import type { FinanceSummary, GoalRow } from "../../../api/types";
import { Money } from "../../../components/Money";
import { Button } from "../../components/Button";
import { readEnvelope } from "../../lib/tile";
import { dollars, sentence } from "../../lib/words";

type Budget = FinanceSummary["budgets"][number];

const ICON = "h-4 w-4";
const BUDGET_ICONS: [RegExp, ReactNode][] = [
  [/hous|rent|mortgage|home/i, <Home aria-hidden className={ICON} />],
  [/grocer|food|market/i, <ShoppingBasket aria-hidden className={ICON} />],
  [/transport|transit|gas|fuel|car|uber|commut/i, <Car aria-hidden className={ICON} />],
  [/dining|restaurant|eat|coffee/i, <Utensils aria-hidden className={ICON} />],
  [/util|electric|power|phone|internet|water/i, <Zap aria-hidden className={ICON} />],
  [/health|gym|fitness|medical/i, <HeartPulse aria-hidden className={ICON} />],
  [/subscri|recurring/i, <Repeat aria-hidden className={ICON} />],
  [/shop|cloth|lifestyle|fun|entertain/i, <ShoppingBag aria-hidden className={ICON} />],
];
const GOAL_ICONS: [RegExp, ReactNode][] = [
  [/emergency|safety|rainy/i, <ShieldCheck aria-hidden className={ICON} />],
  [/travel|trip|vacation|flight/i, <Plane aria-hidden className={ICON} />],
  [/learn|course|school|book|class/i, <BookOpen aria-hidden className={ICON} />],
  [/house|home|apartment|move/i, <Home aria-hidden className={ICON} />],
  [/car|bike|vehicle/i, <Car aria-hidden className={ICON} />],
];
const GOAL_COLORS = ["money", "schedule", "warning"] as const;

function iconFor(name: string, table: [RegExp, ReactNode][], fallback: ReactNode): ReactNode {
  return table.find(([re]) => re.test(name))?.[1] ?? fallback;
}

function Chip({ children, tone = "money" }: { children: React.ReactNode; tone?: "money" | "warning" | "urgent" }) {
  const look = tone === "money" ? "bg-money/15 text-money" : tone === "warning" ? "bg-warning/15 text-warning" : "bg-urgent/15 text-urgent";
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-small font-semibold tabular-nums ${look}`}>{children}</span>;
}

/** The month's budgets as a plan: each line with its icon, spent of limit, a bar and what is left; the total under it. */
export function SpendingPlan({ budgets, month }: { budgets: Budget[]; month: string }) {
  const limit = budgets.reduce((sum, b) => sum + Number(b.limit), 0);
  const spent = budgets.reduce((sum, b) => sum + Number(b.spent), 0);
  const left = limit - spent;
  const used = limit > 0 ? Math.round((spent / limit) * 100) : null;
  return (
    <section aria-labelledby="plan-title" className="rounded-tile bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="plan-title" className="text-body font-semibold">
            Spending plan
          </h2>
          <p className="text-small text-txt2">{month} allocation</p>
        </div>
        {used !== null && <Chip tone={used >= 100 ? "urgent" : used >= 85 ? "warning" : "money"}>{used}% used</Chip>}
      </div>
      {budgets.length === 0 ? (
        <p className="mt-3 text-body text-txt2">No budgets in Firefly yet. Set them under Budgets there and they show up here.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {budgets.map((b) => {
            const icon = iconFor(b.name, BUDGET_ICONS, <Layers aria-hidden className={ICON} />);
            const lim = Number(b.limit);
            const sp = Number(b.spent);
            const rest = lim - sp;
            const pct = lim > 0 ? Math.min(100, (sp / lim) * 100) : 0;
            const bar = b.level === "over" ? "bg-urgent" : b.level === "warn" ? "bg-warning" : "bg-money";
            return (
              <li key={b.id} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-money/10 text-money">{icon}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3 text-body">
                    <span className="truncate font-semibold text-txt">{sentence(b.name)}</span>
                    <span className="shrink-0 tabular-nums text-txt2">
                      <Money value={sp} whole /> / <Money value={lim} whole />
                    </span>
                  </div>
                  <div
                    role="img"
                    aria-label={`${sentence(b.name)}: ${dollars(sp)} of ${dollars(lim)}`}
                    className="mt-1 h-2 w-full overflow-hidden rounded-full bg-raised"
                  >
                    <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
                  </div>
                  <p className="mt-0.5 text-right text-small tabular-nums text-txt2">
                    {rest >= 0 ? (
                      <>
                        <Money value={rest} whole /> left
                      </>
                    ) : (
                      <span className="text-urgent">
                        <Money value={-rest} whole /> over
                      </span>
                    )}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {budgets.length > 0 && (
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-raised pt-3 text-body">
          <span className="font-semibold tabular-nums text-txt">
            <Money value={spent} whole /> / <Money value={limit} whole />
          </span>
          <Chip tone={left < 0 ? "urgent" : "money"}>
            {left >= 0 ? (
              <>
                <Money value={left} whole /> left
              </>
            ) : (
              <>
                <Money value={-left} whole /> over
              </>
            )}
          </Chip>
        </div>
      )}
    </section>
  );
}

const INPUT =
  "min-h-[44px] w-full rounded-control border border-raised bg-bg px-3 text-body text-txt placeholder:text-txt2 focus:border-txt2 focus:outline-none";

function GoalForm({ accounts, onDone }: { accounts: { id: string; name: string }[]; onDone: () => void }) {
  const add = useAddGoal();
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [account, setAccount] = useState(accounts[0]?.id ?? "");
  const [date, setDate] = useState("");
  const [pulsed, setPulsed] = useState(false);
  const ready = name.trim().length > 0 && Number(target) > 0 && account !== "";
  return (
    <form
      className="mt-3 grid grid-cols-1 gap-2 rounded-tile bg-raised p-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready || add.isPending) return;
        setPulsed(true);
        add.mutate(
          { name: name.trim(), target: Number(target).toFixed(2), account_id: account, target_date: date || null },
          { onSuccess: onDone, onError: () => setPulsed(false) },
        );
      }}
    >
      <label className="text-small text-txt2 sm:col-span-2">
        Goal
        <input className={INPUT} value={name} onChange={(e) => setName(e.target.value)} placeholder="Emergency fund" maxLength={80} autoFocus />
      </label>
      <label className="text-small text-txt2">
        Target
        <input className={INPUT} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="6000" />
      </label>
      <label className="text-small text-txt2">
        Account
        <select className={INPUT} value={account} onChange={(e) => setAccount(e.target.value)}>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <label className="text-small text-txt2">
        By (optional)
        <input className={INPUT} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <div className="flex items-end justify-end gap-2">
        <Button type="button" onClick={onDone} icon={X}>
          Cancel
        </Button>
        <Button type="submit" look="primary" icon={pulsed ? Check : Plus} disabled={!ready || add.isPending} className={pulsed ? "confirm-pulse" : ""}>
          Add goal
        </Button>
      </div>
      {add.isError && <p className="text-small text-urgent sm:col-span-2">Firefly did not take it. Check the amount and try again.</p>}
    </form>
  );
}

function Segments({ pct, color, label }: { pct: number | null; color: (typeof GOAL_COLORS)[number]; label: string }) {
  const filled = pct === null ? 0 : Math.min(20, Math.round(pct / 5));
  const fill = color === "money" ? "bg-money" : color === "schedule" ? "bg-schedule" : "bg-warning";
  return (
    <div role="img" aria-label={label} className="flex gap-0.5">
      {Array.from({ length: 20 }, (_, i) => (
        <span key={i} className={`h-2 flex-1 rounded-sm ${i < filled ? fill : "bg-raised"}`} />
      ))}
    </div>
  );
}

function GoalLine({ g, color }: { g: GoalRow; color: (typeof GOAL_COLORS)[number] }) {
  const icon = iconFor(g.name, GOAL_ICONS, <PiggyBank aria-hidden className={ICON} />);
  const text = color === "money" ? "text-money" : color === "schedule" ? "text-schedule" : "text-warning";
  const hasTarget = Number(g.target) > 0;
  return (
    <li className="flex items-start gap-3">
      <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-raised ${text}`}>{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3 text-body">
          <span className="truncate font-semibold text-txt">{g.name}</span>
          {g.pct !== null && <span className={`shrink-0 text-small font-semibold tabular-nums ${text}`}>{Math.round(g.pct)}%</span>}
        </div>
        <p className="text-small tabular-nums text-txt2">
          <Money value={g.saved} whole />
          {hasTarget && (
            <>
              {" "}
              of <Money value={g.target} whole />
            </>
          )}
          {g.account_name ? ` in ${g.account_name}` : ""}
        </p>
        <div className="mt-1">
          <Segments
            pct={g.pct}
            color={color}
            label={hasTarget ? `${g.name}: ${dollars(g.saved)} of ${dollars(g.target)}` : `${g.name}: ${dollars(g.saved)} saved`}
          />
        </div>
        <p className="mt-0.5 text-small tabular-nums text-txt2">
          {Number(g.this_month) !== 0 ? (
            <>
              <Money value={g.this_month} whole sign /> this month
            </>
          ) : (
            "Nothing in yet this month"
          )}
        </p>
      </div>
    </li>
  );
}

/** Savings goals: Firefly's piggy banks with what went in this month, the total they hold, and a plus that opens the add form in place. */
export function SavingsGoals({ readOnly = false }: { readOnly?: boolean }) {
  const q = useGoals();
  const read = readEnvelope(q, { now: new Date() });
  const data = q.data?.data;
  const [adding, setAdding] = useState(false);
  const goals = data?.goals ?? [];
  return (
    <section aria-labelledby="goals-title" className="rounded-tile bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="goals-title" className="text-body font-semibold">
            Savings goals
          </h2>
          <p className="text-small text-txt2">Small steps. Clear progress.</p>
        </div>
        {!readOnly && data && (
          <button
            type="button"
            aria-label={adding ? "Close the new goal form" : "Add a savings goal"}
            aria-expanded={adding}
            className="tap-ack flex h-10 w-10 items-center justify-center rounded-full bg-raised text-txt hover:bg-control/30"
            onClick={() => setAdding((v) => !v)}
          >
            <span key={String(adding)} className="icon-in flex">
              {adding ? <X aria-hidden className="h-5 w-5" /> : <Plus aria-hidden className="h-5 w-5" />}
            </span>
          </button>
        )}
      </div>
      {adding && data && <GoalForm accounts={data.accounts} onDone={() => setAdding(false)} />}
      {!data ? (
        <p className="mt-3 text-body text-txt2">{read.problem ?? "Waiting for Firefly."}</p>
      ) : goals.length === 0 ? (
        <p className="mt-3 text-body text-txt2">No savings goals yet. Add one here; Firefly keeps it as a piggy bank on the account you pick.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {goals.map((g, i) => (
            <GoalLine key={g.id} g={g} color={GOAL_COLORS[i % GOAL_COLORS.length]} />
          ))}
        </ul>
      )}
      {data && goals.length > 0 && (
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-raised pt-3 text-body">
          <span className="text-txt2">Goal reserve</span>
          <Money value={data.total_saved} whole strong className="text-txt" />
        </div>
      )}
    </section>
  );
}
