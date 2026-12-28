import {
  CalendarCheck,
  CalendarClock,
  Check as CheckIcon,
  ChevronDown,
  ChevronUp,
  Landmark,
  Layers,
  Pencil,
  PiggyBank,
  Plus,
  Receipt,
  Wallet,
  X,
} from "lucide-react";
import { format } from "date-fns";
import { useState, type ReactNode } from "react";
import { useMovePot, usePaycheck, useSavePaycheck } from "../../../api/hooks";
import type { PaycheckData, PaycheckPlan as Plan, PlanLineRow } from "../../../api/types";
import { Amounts, Money } from "../../../components/Money";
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
    hint: "pots: press the plus and say what went to Marcus this month; the thing is paid from the pot",
  },
];
const EVERY: Record<PaycheckData["every"], string> = { weekly: "weekly", biweekly: "every two weeks", semimonthly: "twice a month", monthly: "monthly" };

/** An amount as it is typed: "150" for "150.00", and "150.50" stays, or saving it untouched would round it. */
const typed = (amount: string) => amount.replace(/\.0+$/, "");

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

/** The button on a set-aside: a plus before anything went in this month, a check after. Either opens the amount form in
 *  place; the pot updates on the reply. */
function PotButton({ line, open, onToggle }: { line: PlanLineRow; open: boolean; onToggle: () => void }) {
  const moved = !!line.moved_this_month;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-label={moved ? `${line.name}: change what went in this month` : `${line.name}: add this month's contribution`}
      className={`tap-ack flex h-10 w-10 shrink-0 items-center justify-center rounded-control ${moved ? "bg-money/15 text-money" : "bg-raised text-txt2 hover:bg-control/30"}`}
    >
      <span key={String(moved)} className="icon-in flex">
        {moved ? <CheckIcon aria-hidden className={ICON} /> : <Plus aria-hidden className={ICON} />}
      </span>
    </button>
  );
}

/** What went into the pot this month: prefilled with the line's amount (or what is already in), one button to record it,
 *  and a way to take it back out. */
function PotForm({ line, month, onDone }: { line: PlanLineRow; month: string; onDone: () => void }) {
  const move = useMovePot();
  const [amount, setAmount] = useState(typed(line.moved_amount ?? line.monthly));
  const [pulsed, setPulsed] = useState(false);
  const moved = !!line.moved_this_month;
  const valid = amount.trim() !== "" && Number.isFinite(Number(amount)) && Number(amount) >= 0;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setPulsed(true);
    window.setTimeout(() => setPulsed(false), 250);
    move.mutate({ name: line.name, month, moved: true, amount }, { onSuccess: onDone });
  };
  return (
    <form onSubmit={submit} aria-label={`${line.name}: this month's contribution`} className="mt-2 flex flex-wrap items-center gap-2 text-small text-txt2">
      <span>Moved to savings this month</span>
      <input
        className="h-10 w-28 rounded-control border border-control/40 bg-surface px-2 text-right text-body tabular-nums text-txt"
        inputMode="decimal"
        aria-label={`${line.name} amount moved this month`}
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        autoFocus
      />
      <button
        type="submit"
        disabled={!valid || move.isPending}
        className={`tap-ack h-10 rounded-control bg-money/15 px-3 text-body font-semibold text-money disabled:opacity-50 ${pulsed ? "confirm-pulse" : ""}`}
      >
        {moved ? "Save" : "Add to the pot"}
      </button>
      {moved && (
        <button
          type="button"
          disabled={move.isPending}
          onClick={() => move.mutate({ name: line.name, month, moved: false }, { onSuccess: onDone })}
          className="tap-ack h-10 rounded-control px-3 text-body text-txt2 hover:bg-control/30"
        >
          Take it out
        </button>
      )}
      <button type="button" onClick={onDone} className="tap-ack h-10 rounded-control px-3 text-body text-txt2 hover:bg-control/30">
        Cancel
      </button>
      {move.isError && <span className="text-urgent">Not saved: {move.error.message}</span>}
    </form>
  );
}

/** Change one line's monthly amount from the card: the whole plan is saved with that one figure replaced. */
function AmountForm({ line, plan, onDone }: { line: PlanLineRow; plan: Plan; onDone: () => void }) {
  const save = useSavePaycheck();
  const [value, setValue] = useState(typed(line.monthly));
  const [pulsed, setPulsed] = useState(false);
  const valid = value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setPulsed(true);
    window.setTimeout(() => setPulsed(false), 250);
    save.mutate({ ...plan, lines: plan.lines.map((l) => (l.name === line.name ? { ...l, monthly: value } : l)) }, { onSuccess: onDone });
  };
  return (
    <form onSubmit={submit} aria-label={`${line.name}: monthly amount`} className="mt-2 flex flex-wrap items-center gap-2 text-small text-txt2">
      <span>{line.group === "fixed" ? "Bill" : line.group === "sinking" ? "Put in each month" : "Budget"}</span>
      <input
        className="h-10 w-28 rounded-control border border-control/40 bg-surface px-2 text-right text-body tabular-nums text-txt"
        inputMode="decimal"
        aria-label={`${line.name} monthly amount`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <button
        type="submit"
        disabled={!valid || save.isPending}
        className={`tap-ack h-10 rounded-control bg-money/15 px-3 text-body font-semibold text-money disabled:opacity-50 ${pulsed ? "confirm-pulse" : ""}`}
      >
        Save amount
      </button>
      <button type="button" onClick={onDone} className="tap-ack h-10 rounded-control px-3 text-body text-txt2 hover:bg-control/30">
        Cancel
      </button>
      {save.isError && <span className="text-urgent">Not saved: {save.error.message}</span>}
    </form>
  );
}

const monthName = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return format(new Date(y, (m || 1) - 1, 1), "MMM yyyy");
};

/** A pot's history: the months put in and every charge it paid for. */
function PotHistory({ line }: { line: PlanLineRow }) {
  const moves = line.moves ?? [];
  const paid = line.paid ?? [];
  const opening = Math.round((Number(line.funded ?? 0) - moves.reduce((sum, m) => sum + Number(m.amount), 0)) * 100) / 100;
  return (
    <div className="mt-2 grid grid-cols-1 gap-3 text-small sm:grid-cols-2">
      <div>
        <p className="font-semibold text-txt2">Put in</p>
        {moves.length === 0 && opening <= 0 && <p className="text-txt2">nothing yet</p>}
        <ul>
          {opening > 0 && (
            <li className="flex justify-between gap-3 py-0.5 text-txt">
              <span>already in the pot</span>
              <span className="tabular-nums text-money">
                <Money value={opening} whole />
              </span>
            </li>
          )}
          {moves.map((m) => (
            <li key={m.month} className="flex justify-between gap-3 py-0.5 text-txt">
              <span>{monthName(m.month)}</span>
              <span className="tabular-nums text-money">
                <Money value={m.amount} whole />
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p className="font-semibold text-txt2">Paid for</p>
        {paid.length === 0 && <p className="text-txt2">nothing yet</p>}
        <ul>
          {paid.map((r, i) => (
            <li key={`${r.date}-${i}`} className="flex justify-between gap-3 py-0.5 text-txt">
              <span className="min-w-0 truncate">
                <span className="text-txt2">{r.date ? formatDateOnly(r.date) : ""}</span> {r.description}
              </span>
              <span className="shrink-0 tabular-nums">
                <Money value={r.amount} whole />
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** `locked` while the whole plan is open in the editor: a figure saved here would be undone when that one is saved. */
function Line({ line, month, readOnly, locked, plan }: { line: PlanLineRow; month: string; readOnly: boolean; locked: boolean; plan: Plan }) {
  const [potOpen, setPotOpen] = useState(false);
  const [open, setOpen] = useState(false);
  const detail = open && (
    <div className="rounded-control bg-raised/40 px-2 pb-2">
      {!readOnly && !locked && <AmountForm key={line.monthly} line={line} plan={plan} onDone={() => setOpen(false)} />}
      {line.group === "sinking" && <PotHistory line={line} />}
    </div>
  );
  const header = (content: ReactNode) => (
    <button
      type="button"
      onClick={() => setOpen((v) => !v)}
      aria-expanded={open}
      aria-label={`${line.name}: open`}
      className="tap-ack flex min-h-10 w-full items-baseline justify-between gap-3 rounded-control text-left text-body hover:bg-control/20"
    >
      {content}
    </button>
  );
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
        {!readOnly && <PotButton line={line} open={potOpen} onToggle={() => setPotOpen((v) => !v)} />}
        <div className="min-w-0 flex-1">
          {header(
            <>
              <span className="truncate text-txt">{line.name}</span>
              <span className={`shrink-0 tabular-nums ${short ? "text-urgent" : "text-txt2"}`}>
                <Money value={Math.abs(balance)} whole /> {short ? "short" : "in the pot"}
              </span>
            </>,
          )}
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
                  <Money value={line.moved_amount ?? monthly} whole /> moved this month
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
          {potOpen && !readOnly && <PotForm key={line.moved_amount ?? "none"} line={line} month={month} onDone={() => setPotOpen(false)} />}
          {detail}
        </div>
      </li>
    );
  }
  return (
    <li className="min-w-0">
      {header(
        <>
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
        </>,
      )}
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
      {detail}
    </li>
  );
}

function Row({
  label,
  note,
  amount,
  tone = "quiet",
  minus = false,
  bold = false,
}: {
  label: string;
  note?: ReactNode;
  amount: ReactNode;
  tone?: "quiet" | "money" | "urgent";
  minus?: boolean;
  bold?: boolean;
}) {
  const color = tone === "money" ? "text-money" : tone === "urgent" ? "text-urgent" : bold ? "text-txt" : "text-txt2";
  return (
    <li className={`py-1 ${bold ? "border-t border-raised font-semibold" : ""}`}>
      <div className="flex items-baseline justify-between gap-3 text-body">
        <span className="text-txt">{label}</span>
        <span className={`shrink-0 tabular-nums ${color}`}>
          {minus && <span aria-hidden>- </span>}
          {amount}
        </span>
      </div>
      {note && <p className="text-small font-normal text-txt2">{note}</p>}
    </li>
  );
}

/** The bottom of the card as one subtraction: the checks in, minus bills, spend money and set-asides, is what is left for savings. */
function MonthLedger({ data }: { data: PaycheckData }) {
  const [quarterOpen, setQuarterOpen] = useState(false);
  const c = data.checks;
  const t = data.totals;
  const planned = Number(t.planned);
  const left = Number(t.left);
  const toSavings = t.to_savings === null ? null : Number(t.to_savings);
  const landed = c.rows.filter((r) => r.landed);
  const next = c.rows.find((r) => !r.landed);
  const income = t.projected ? c.projected_income : c.income;
  const checksNote =
    c.before_start && c.first_pay
      ? `none before ${formatDateOnly(c.first_pay, "MMM d, yyyy")}`
      : c.rows.length === 0
        ? "none expected this month"
        : [
            landed.length > 0 ? `landed ${landed.map((r) => formatDateOnly(r.date)).join(" and ")}` : "none in yet",
            next
              ? next.amount
                ? `next ${formatDateOnly(next.expected)}, about ${dollars(Number(next.amount))}`
                : `next ${formatDateOnly(next.expected)}, amount unknown`
              : "",
          ]
            .filter(Boolean)
            .join(", ");
  return (
    <div className="mt-4 border-t border-raised pt-3">
      <h3 className="flex items-center gap-1.5 text-small font-semibold uppercase tracking-wide text-txt2">
        <Landmark aria-hidden className={`${ICON} text-money`} /> The month
      </h3>
      <ul className="mt-1">
        <Row
          label="Checks in"
          note={<Amounts text={checksNote} />}
          amount={income === null ? "unknown" : <Money value={income} whole />}
          tone={income === null ? "quiet" : "money"}
        />
        {Number(t.bills) > 0 && <Row label="Bills" amount={<Money value={t.bills} whole />} minus />}
        {planned > 0 && (
          <Row
            label="Spend money"
            amount={<Money value={planned} whole />}
            minus
            note={
              left >= 0 ? (
                <>
                  <Money value={t.spent} whole /> used, <Money value={left} whole /> left
                </>
              ) : (
                <span className="text-urgent">
                  <Money value={t.spent} whole /> used, <Money value={-left} whole /> over
                </span>
              )
            }
          />
        )}
        {Number(t.set_aside) > 0 && (
          <Row
            label="Set aside"
            amount={<Money value={t.set_aside} whole />}
            minus
            note={
              <>
                <Money value={t.set_aside_moved} whole /> moved so far
              </>
            }
          />
        )}
        {toSavings === null ? (
          <Row label="Left for savings" amount="unknown" note="until the first check lands" bold />
        ) : toSavings < 0 ? (
          <Row
            label="Short"
            amount={<Money value={-toSavings} whole />}
            tone="urgent"
            note={t.projected ? "the checks will not cover the month" : "the checks do not cover the month"}
            bold
          />
        ) : (
          <Row
            label={t.projected ? "Left for savings, once the checks are in" : "Left for savings"}
            amount={<Money value={toSavings} whole />}
            tone="money"
            bold
          />
        )}
      </ul>
      {data.savings.length > 0 && (
        <div className="mt-1 ml-3 border-l-2 border-raised pl-3">
          <p className="text-small font-semibold text-txt2">To savings each month</p>
          <ul>
            {data.savings.map((s) => {
              const amount = Number(s.amount);
              return (
                <li key={s.name} className="flex items-baseline justify-between gap-3 py-0.5 text-body">
                  <span className="min-w-0 text-txt">
                    {s.name}
                    {s.note && (
                      <span className="block text-small text-txt2">
                        <Amounts text={s.note} />
                      </span>
                    )}
                  </span>
                  <span className={`shrink-0 text-right tabular-nums ${s.rest && amount < 0 ? "text-urgent" : "text-money"}`}>
                    {s.rest ? (
                      s.no_checks ? (
                        <span className="text-small text-txt2">no checks planned this month</span>
                      ) : toSavings === null ? (
                        "unknown until the first check lands"
                      ) : (
                        <>
                          <Money value={amount} whole />
                          <span className="block text-small text-txt2">{amount < 0 ? "the plan does not add up" : "what the plan leaves"}</span>
                        </>
                      )
                    ) : (
                      <Money value={amount} whole />
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {Number(t.unplanned) > 0 && (
        <p className="mt-2 text-small text-txt2">
          <Money value={t.unplanned} whole /> on the cards matched no line ({t.unplanned_count} charge{t.unplanned_count === 1 ? "" : "s"}).
        </p>
      )}
      {data.quarterly.lines.length > 0 && (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setQuarterOpen((v) => !v)}
            aria-expanded={quarterOpen}
            className="tap-ack flex min-h-10 w-full items-center justify-between gap-3 rounded-control px-1 text-body hover:bg-control/30"
          >
            <span className="flex items-center gap-1.5 text-left text-txt">
              <Layers aria-hidden className={`${ICON} shrink-0 text-money`} />
              <span>
                Each quarterly lump
                <span className="block text-small text-txt2 sm:ml-1.5 sm:inline">after {formatDateOnly(data.quarterly.quarter_ends)}</span>
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2 whitespace-nowrap tabular-nums text-txt2">
              <Money value={data.quarterly.total} whole />
              <span key={String(quarterOpen)} className="icon-in flex">
                {quarterOpen ? <ChevronUp aria-hidden className={ICON} /> : <ChevronDown aria-hidden className={ICON} />}
              </span>
            </span>
          </button>
          {quarterOpen && (
            <div className="px-1 pb-1">
              <ul className="text-body">
                {data.quarterly.lines.map((l) => (
                  <li key={l.name} className="flex items-baseline justify-between gap-3 py-0.5">
                    <span className="text-txt">{l.name}</span>
                    <span className="shrink-0 tabular-nums text-txt2">
                      <Money value={l.amount} whole />
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-small text-txt2">Assigned the day it lands.{data.quarterly.note && <Amounts text={` ${data.quarterly.note}.`} />}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The month's plan funded by the paychecks: the lines month to date, the checks expected and landed, and where the rest goes. */
export function PaycheckPlan({ readOnly = false, dense = false }: { readOnly?: boolean; dense?: boolean }) {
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
  const editor = data && editing && <PaycheckEditor plan={data.plan} saved={data.saved} onDone={() => setEditing(false)} />;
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
  const used = planned > 0 ? Math.round((spent / planned) * 100) : null;
  const c = data.checks;
  const daysLeft = data.month.days_left === 0 ? "last day" : `${data.month.days_left} day${data.month.days_left === 1 ? "" : "s"} left`;
  return (
    <section aria-labelledby="paycheck-title" className="rounded-tile bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="paycheck-title" className="text-body font-semibold">
            {data.month.name}'s plan
          </h2>
          <p className="text-small text-txt2">
            {daysLeft}, paid {EVERY[data.every]}
            {data.saved ? ", plan edited here" : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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

      <div className={`mt-3 grid grid-cols-1 gap-4 ${dense ? "md:grid-cols-2 2xl:grid-cols-3" : "md:grid-cols-3"}`}>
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
                  <Line key={line.name} line={line} month={data.month.key} readOnly={readOnly} locked={editing} plan={data.plan} />
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <MonthLedger data={data} />
    </section>
  );
}
