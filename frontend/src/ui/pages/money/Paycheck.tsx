import { CalendarCheck, CalendarClock, Check as CheckIcon, Landmark, Layers, Pencil, PiggyBank, Plus, Receipt, Wallet, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useMovePot, usePaycheck } from "../../../api/hooks";
import type { CheckRow, PaycheckData, PlanLineRow } from "../../../api/types";
import { Money } from "../../../components/Money";
import { formatDateOnly } from "../../../lib/format";
import { readEnvelope } from "../../lib/tile";
import { dollars } from "../../lib/words";
import { PaycheckEditor } from "./PaycheckEditor";

const ICON = "h-4 w-4";
const GROUPS: { key: PlanLineRow["group"]; title: string; icon: ReactNode; hint: string }[] = [
  { key: "fixed", title: "Bills", icon: <Receipt aria-hidden className={ICON} />, hint: "paid from the first check, posted or due" },
  { key: "envelope", title: "Envelopes", icon: <Wallet aria-hidden className={ICON} />, hint: "the month's spend money, on the cards" },
  {
    key: "sinking",
    title: "Set aside",
    icon: <PiggyBank aria-hidden className={ICON} />,
    hint: "pots: tick a month once its amount is in Marcus; the thing is paid from the pot",
  },
];
const EVERY: Record<PaycheckData["every"], string> = { weekly: "weekly", biweekly: "every two weeks", semimonthly: "twice a month", monthly: "monthly" };

function Chip({ children, tone = "money" }: { children: ReactNode; tone?: "money" | "warning" | "urgent" | "quiet" }) {
  const look =
    tone === "money"
      ? "bg-money/15 text-money"
      : tone === "warning"
        ? "bg-warning/15 text-warning"
        : tone === "urgent"
          ? "bg-urgent/15 text-urgent"
          : "bg-raised text-txt2";
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-small font-semibold tabular-nums ${look}`}>{children}</span>;
}

/** The toggle on a set-aside: this month's amount moved to savings, or not yet. Pulses once; the pot updates on the reply. */
function MovedToggle({ line, month }: { line: PlanLineRow; month: string }) {
  const move = useMovePot();
  const [pulsed, setPulsed] = useState(false);
  const moved = !!line.moved_this_month;
  const flip = () => {
    setPulsed(true);
    window.setTimeout(() => setPulsed(false), 250);
    move.mutate({ name: line.name, month, moved: !moved });
  };
  return (
    <button
      type="button"
      onClick={flip}
      disabled={move.isPending}
      aria-pressed={moved}
      aria-label={moved ? `${line.name}: moved this month, press to unmark` : `${line.name}: mark this month's amount as moved to savings`}
      className={`tap-ack flex h-10 w-10 shrink-0 items-center justify-center rounded-control ${moved ? "bg-money/15 text-money" : "bg-raised text-txt2 hover:bg-control/30"} ${pulsed ? "confirm-pulse" : ""}`}
    >
      <span key={String(moved)} className="icon-in flex">
        {moved ? <CheckIcon aria-hidden className={ICON} /> : <Plus aria-hidden className={ICON} />}
      </span>
    </button>
  );
}

function Line({ line, month, readOnly }: { line: PlanLineRow; month: string; readOnly: boolean }) {
  const monthly = Number(line.monthly);
  const spent = Number(line.spent);
  const left = Number(line.left);
  const pct = monthly > 0 ? Math.min(100, Math.max(0, (spent / monthly) * 100)) : 0;
  const bar = line.status === "over" ? "bg-urgent" : line.status === "warn" ? "bg-warning" : "bg-money";
  const fixed = line.group === "fixed";
  if (line.group === "sinking") {
    const funded = Number(line.funded ?? 0);
    const drawn = Number(line.drawn ?? 0);
    const balance = Number(line.balance ?? 0);
    const short = line.status === "short";
    const fill = funded > 0 ? Math.min(100, Math.max(0, (Math.max(0, balance) / funded) * 100)) : 0;
    return (
      <li className="flex min-w-0 items-start gap-2">
        {!readOnly && <MovedToggle line={line} month={month} />}
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3 text-body">
            <span className="truncate text-txt">{line.name}</span>
            <span className={`shrink-0 tabular-nums ${short ? "text-urgent" : "text-txt2"}`}>
              <Money value={Math.abs(balance)} whole /> {short ? "short" : "in the pot"}
            </span>
          </div>
          <div
            role="img"
            aria-label={`${line.name}: ${dollars(balance)} in the pot of ${dollars(funded)} put in`}
            className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-raised"
          >
            <div className={`h-full rounded-full ${short ? "bg-urgent" : "bg-money"}`} style={{ width: `${fill}%` }} />
          </div>
          <p className="mt-0.5 flex justify-between gap-2 text-small tabular-nums text-txt2">
            <span>
              {line.moved_this_month ? (
                <span className="text-money">
                  <Money value={monthly} whole /> moved this month
                </span>
              ) : (
                <>
                  <Money value={monthly} whole /> to move this month
                </>
              )}
              {line.months_moved ? ` · ${line.months_moved} month${line.months_moved === 1 ? "" : "s"} in` : ""}
            </span>
            <span>
              {spent > 0 ? (
                <>
                  <Money value={spent} whole /> used this month
                </>
              ) : drawn > 0 ? (
                <>
                  <Money value={drawn} whole /> used so far
                </>
              ) : (
                "nothing used yet"
              )}
            </span>
          </p>
        </div>
      </li>
    );
  }
  return (
    <li className="min-w-0">
      <div className="flex items-baseline justify-between gap-3 text-body">
        <span className="truncate text-txt">{line.name}</span>
        <span className="shrink-0 tabular-nums text-txt2">
          {fixed ? (
            line.status === "paid" ? (
              <span className="text-money">
                paid <Money value={spent} whole />
              </span>
            ) : (
              <>
                <Money value={monthly} whole /> due
              </>
            )
          ) : (
            <>
              <Money value={spent} whole /> / <Money value={monthly} whole />
            </>
          )}
        </span>
      </div>
      {!fixed && (
        <>
          <div
            role="img"
            aria-label={`${line.name}: ${dollars(spent)} of ${dollars(monthly)}`}
            className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-raised"
          >
            <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-0.5 text-right text-small tabular-nums text-txt2">
            {Math.round(-left) <= 0 ? (
              <>
                <Money value={Math.max(0, left)} whole /> left
              </>
            ) : (
              <span className="text-urgent">
                <Money value={-left} whole /> over
              </span>
            )}
          </p>
        </>
      )}
    </li>
  );
}

function Check({ row }: { row: CheckRow }) {
  return (
    <li className="flex items-baseline justify-between gap-3 text-body">
      <span className="min-w-0 truncate text-txt">
        <span className="text-txt2">{row.n === 1 ? "First" : row.n === 2 ? "Second" : `${row.n}th`} check</span> {row.job}
        {row.job_amount && (
          <span className="text-txt2">
            {" "}
            <Money value={row.job_amount} whole />
          </span>
        )}
      </span>
      <span className="shrink-0 tabular-nums text-small">
        {row.landed ? (
          <span className="text-money">
            landed {formatDateOnly(row.date)}, <Money value={row.amount} whole />
          </span>
        ) : row.amount ? (
          <span className="text-txt2">
            {formatDateOnly(row.expected)}, about <Money value={row.amount} whole />
          </span>
        ) : (
          <span className="text-txt2">{formatDateOnly(row.expected)}, amount unknown</span>
        )}
      </span>
    </li>
  );
}

/** The month's plan funded by the paychecks: the lines month to date, the checks expected and landed, and where the rest goes. */
export function PaycheckPlan({ readOnly = false }: { readOnly?: boolean }) {
  const q = usePaycheck();
  const read = readEnvelope(q, { now: new Date() });
  const data = q.data?.data ?? null;
  const [editing, setEditing] = useState(false);
  const editButton = data && !readOnly && (
    <button
      type="button"
      aria-label={editing ? "Close the plan editor" : "Edit the plan"}
      aria-expanded={editing}
      onClick={() => setEditing((v) => !v)}
      className="tap-ack flex h-10 w-10 shrink-0 items-center justify-center rounded-control text-txt2 hover:bg-raised"
    >
      <span key={editing ? "x" : "pencil"} className="icon-in flex">
        {editing ? <X aria-hidden className={ICON} /> : <Pencil aria-hidden className={ICON} />}
      </span>
    </button>
  );
  const editor = data && editing && (
    <PaycheckEditor key={data.saved ? "saved" : "config"} plan={data.plan} saved={data.saved} onDone={() => setEditing(false)} />
  );
  if (!data && read.state === "loading") {
    return (
      <section aria-labelledby="paycheck-title" className="rounded-tile bg-surface p-4">
        <h2 id="paycheck-title" className="text-body font-semibold">
          The month's plan
        </h2>
        <p className="mt-2 text-small text-txt2">Loading the plan.</p>
      </section>
    );
  }
  if (!data || !data.configured) {
    return (
      <section aria-labelledby="paycheck-title" className="rounded-tile bg-surface p-4">
        <h2 id="paycheck-title" className="text-body font-semibold">
          The month's plan
        </h2>
        <div className="flex items-start justify-between gap-3">
          <p className="mt-2 text-body text-txt2">{read.problem ?? "No plan yet. Press the pencil to add the first lines."}</p>
          {editButton}
        </div>
        {editor}
      </section>
    );
  }
  const planned = Number(data.totals.planned);
  const spent = Number(data.totals.spent);
  const left = Number(data.totals.left);
  const used = planned > 0 ? Math.round((spent / planned) * 100) : null;
  const unplanned = Number(data.totals.unplanned);
  const bills = Number(data.totals.bills);
  const c = data.checks;
  const daysLeft = data.month.days_left === 0 ? "last day" : `${data.month.days_left} day${data.month.days_left === 1 ? "" : "s"} left`;
  return (
    <section aria-labelledby="paycheck-title" className="rounded-tile bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="paycheck-title" className="text-body font-semibold">
            {data.month.name}'s plan
          </h2>
          <p className="text-small text-txt2">
            {daysLeft}, paid {EVERY[data.every]}
            {data.saved ? ", plan edited here" : ""}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          {c.before_start ? (
            <Chip tone="quiet">
              <CalendarClock aria-hidden className="h-3.5 w-3.5" /> no paychecks until {formatDateOnly(c.first_pay)}
            </Chip>
          ) : c.expected === 0 && c.landed === 0 ? (
            <Chip tone="quiet">no check expected this month</Chip>
          ) : (
            <Chip tone={c.landed >= c.expected ? "money" : "quiet"}>
              <CalendarCheck aria-hidden className="h-3.5 w-3.5" />{" "}
              {c.landed >= c.expected ? `${c.landed} check${c.landed === 1 ? "" : "s"} in` : `${c.landed} of ${c.expected} checks in`},{" "}
              <Money value={c.income} whole />
            </Chip>
          )}
          {used !== null && <Chip tone={used >= 100 ? "urgent" : used >= 85 ? "warning" : "money"}>{used}% used</Chip>}
          {editButton}
        </div>
      </div>
      {editor}

      <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
        {GROUPS.map((g) => {
          const rows = data.lines.filter((l) => l.group === g.key);
          if (rows.length === 0) return null;
          const groupPlanned = rows.reduce((sum, l) => sum + Number(l.monthly), 0);
          return (
            <div key={g.key} className="min-w-0">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-small font-semibold uppercase tracking-wide text-txt2">
                  <span className="text-money">{g.icon}</span> {g.title}
                </h3>
                <span className="text-small tabular-nums text-txt2">
                  <Money value={groupPlanned} whole /> a month
                </span>
              </div>
              <p className="text-small text-txt2">{g.hint}</p>
              <ul className="mt-2 space-y-2">
                {rows.map((line) => (
                  <Line key={line.name} line={line} month={data.month.key} readOnly={readOnly} />
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-raised pt-3 text-body">
        <span className="font-semibold tabular-nums text-txt">
          <Money value={spent} whole /> / <Money value={planned} whole /> spend money
          <span className="font-normal text-txt2">
            , <Money value={bills} whole /> bills, <Money value={data.totals.set_aside_moved} whole /> of <Money value={data.totals.set_aside} whole /> set
            aside moved
          </span>
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {unplanned > 0 && (
            <Chip tone="warning">
              <Money value={unplanned} whole /> outside the plan ({data.totals.unplanned_count})
            </Chip>
          )}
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
      </div>

      <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-small font-semibold uppercase tracking-wide text-txt2">
            <Landmark aria-hidden className={`${ICON} text-money`} /> The checks and where they go
          </h3>
          {c.rows.length === 0 ? (
            <p className="mt-1 text-small text-txt2">
              {c.before_start && c.first_pay
                ? `Nothing expected before ${formatDateOnly(c.first_pay, "MMM d, yyyy")}. The plan still tracks this month's spending.`
                : "No check expected this month."}
            </p>
          ) : (
            <ul className="mt-2 space-y-1">
              {c.rows.map((row) => (
                <Check key={row.n} row={row} />
              ))}
            </ul>
          )}
          {data.totals.to_savings !== null && (
            <ul className="mt-2 space-y-1 text-body">
              {data.savings.map((s) => (
                <li key={s.name} className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-txt">
                    {s.name}
                    {s.note && <span className="text-small text-txt2"> {s.note}</span>}
                  </span>
                  <span className="shrink-0 tabular-nums text-txt2">
                    <Money value={s.amount} whole />
                    {s.rest && <span className="text-small"> (the rest)</span>}
                  </span>
                </li>
              ))}
              <li className="flex items-baseline justify-between gap-3 border-t border-raised pt-1 font-semibold">
                <span className="text-txt">To savings this month{data.totals.projected ? ", once the checks are in" : ""}</span>
                <span className={`shrink-0 tabular-nums ${Number(data.totals.to_savings) < 0 ? "text-urgent" : "text-money"}`}>
                  <Money value={data.totals.to_savings} whole />
                </span>
              </li>
            </ul>
          )}
        </div>
        {data.quarterly.lines.length > 0 && (
          <div>
            <h3 className="flex items-center gap-1.5 text-small font-semibold uppercase tracking-wide text-txt2">
              <Layers aria-hidden className={`${ICON} text-money`} /> Each quarterly lump
            </h3>
            <ul className="mt-2 space-y-1 text-body">
              {data.quarterly.lines.map((l) => (
                <li key={l.name} className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-txt">{l.name}</span>
                  <span className="shrink-0 tabular-nums text-txt2">
                    <Money value={l.amount} whole />
                  </span>
                </li>
              ))}
              <li className="flex items-baseline justify-between gap-3 border-t border-raised pt-1 font-semibold">
                <span className="text-txt">Assigned the day it lands</span>
                <span className="shrink-0 tabular-nums text-money">
                  <Money value={data.quarterly.total} whole />
                </span>
              </li>
            </ul>
            <p className="mt-1 text-small text-txt2">
              Quarter ends {formatDateOnly(data.quarterly.quarter_ends)}.{data.quarterly.note ? ` ${data.quarterly.note}.` : ""}
            </p>
          </div>
        )}
      </div>
      <p className="mt-3 text-small text-txt2">{data.words}</p>
    </section>
  );
}
