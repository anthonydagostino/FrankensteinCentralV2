import { CalendarCheck, Landmark, Layers, PiggyBank, Receipt, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { usePaycheck } from "../../../api/hooks";
import type { PaycheckData, PlanLineRow } from "../../../api/types";
import { Money } from "../../../components/Money";
import { formatDateOnly } from "../../../lib/format";
import { readEnvelope } from "../../lib/tile";
import { dollars } from "../../lib/words";

const ICON = "h-4 w-4";
const GROUPS: { key: PlanLineRow["group"]; title: string; icon: ReactNode; hint: string }[] = [
  { key: "fixed", title: "Bills", icon: <Receipt aria-hidden className={ICON} />, hint: "tracked by whether they posted this cycle" },
  { key: "envelope", title: "Envelopes", icon: <Wallet aria-hidden className={ICON} />, hint: "spend money for the cycle" },
  { key: "sinking", title: "Set aside", icon: <PiggyBank aria-hidden className={ICON} />, hint: "a slice of every check for the once a year things" },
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

function Line({ line }: { line: PlanLineRow }) {
  const per = Number(line.per_check);
  const spent = Number(line.spent);
  const left = Number(line.left);
  const pct = per > 0 ? Math.min(100, Math.max(0, (spent / per) * 100)) : 0;
  const bar = line.status === "over" ? "bg-urgent" : line.status === "warn" ? "bg-warning" : "bg-money";
  const fixed = line.group === "fixed";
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
                <Money value={per} whole /> due
              </>
            )
          ) : (
            <>
              <Money value={spent} whole /> / <Money value={per} whole />
            </>
          )}
        </span>
      </div>
      {!fixed && (
        <>
          <div
            role="img"
            aria-label={`${line.name}: ${dollars(spent)} of ${dollars(per)}`}
            className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-raised"
          >
            <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-0.5 text-right text-small tabular-nums text-txt2">
            {left >= 0 ? (
              <>
                <Money value={left} whole /> left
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

/** This paycheck: the cycle, whether the check landed, each plan line with its spend, and where the rest goes. */
export function PaycheckPlan() {
  const q = usePaycheck();
  const read = readEnvelope(q, { now: new Date() });
  const data = q.data?.data ?? null;
  if (!data && read.state === "loading") {
    return (
      <section aria-labelledby="paycheck-title" className="rounded-tile bg-surface p-4">
        <h2 id="paycheck-title" className="text-body font-semibold">
          This paycheck
        </h2>
        <p className="mt-2 text-small text-txt2">Loading the plan.</p>
      </section>
    );
  }
  if (!data || !data.configured) {
    return (
      <section aria-labelledby="paycheck-title" className="rounded-tile bg-surface p-4">
        <h2 id="paycheck-title" className="text-body font-semibold">
          This paycheck
        </h2>
        <p className="mt-2 text-body text-txt2">{read.problem ?? "No paycheck plan yet. Add lines under paycheck in dashboard.yaml and they show up here."}</p>
      </section>
    );
  }
  const planned = Number(data.totals.planned);
  const spent = Number(data.totals.spent);
  const left = Number(data.totals.left);
  const used = planned > 0 ? Math.round((spent / planned) * 100) : null;
  const unplanned = Number(data.totals.unplanned);
  const range = `${formatDateOnly(data.cycle.start)} to ${formatDateOnly(data.cycle.end)}`;
  const daysLeft = data.cycle.days_left === 0 ? "last day" : `${data.cycle.days_left} day${data.cycle.days_left === 1 ? "" : "s"} left`;
  return (
    <section aria-labelledby="paycheck-title" className="rounded-tile bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="paycheck-title" className="text-body font-semibold">
            This paycheck
          </h2>
          <p className="text-small text-txt2">
            {range}, {daysLeft}, paid {EVERY[data.every]}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          {data.check.landed ? (
            <Chip>
              <CalendarCheck aria-hidden className="h-3.5 w-3.5" /> landed {formatDateOnly(data.check.date)}, <Money value={data.check.amount} whole />
            </Chip>
          ) : data.check.expected ? (
            <Chip tone="quiet">
              not in yet, last was <Money value={data.check.amount} whole />
            </Chip>
          ) : (
            <Chip tone="quiet">no check found</Chip>
          )}
          {used !== null && <Chip tone={used >= 100 ? "urgent" : used >= 85 ? "warning" : "money"}>{used}% used</Chip>}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
        {GROUPS.map((g) => {
          const rows = data.lines.filter((l) => l.group === g.key);
          if (rows.length === 0) return null;
          const groupPlanned = rows.reduce((sum, l) => sum + Number(l.per_check), 0);
          return (
            <div key={g.key} className="min-w-0">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-small font-semibold uppercase tracking-wide text-txt2">
                  <span className="text-money">{g.icon}</span> {g.title}
                </h3>
                <span className="text-small tabular-nums text-txt2">
                  <Money value={groupPlanned} whole /> a check
                </span>
              </div>
              <p className="text-small text-txt2">{g.hint}</p>
              <ul className="mt-2 space-y-2">
                {rows.map((line) => (
                  <Line key={line.name} line={line} />
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-raised pt-3 text-body">
        <span className="font-semibold tabular-nums text-txt">
          <Money value={spent} whole /> / <Money value={planned} whole /> planned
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
            <Landmark aria-hidden className={`${ICON} text-money`} /> The rest of the check
          </h3>
          {data.totals.to_savings === null ? (
            <p className="mt-1 text-small text-txt2">Shows once a check has landed.</p>
          ) : (
            <ul className="mt-2 space-y-1 text-body">
              {data.savings.map((s) => (
                <li key={s.name} className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-txt">
                    {s.name}
                    {s.note && <span className="text-small text-txt2"> {s.note}</span>}
                  </span>
                  <span className="shrink-0 tabular-nums text-txt2">
                    <Money value={s.per_check} whole />
                    {s.rest && <span className="text-small"> (the rest)</span>}
                  </span>
                </li>
              ))}
              <li className="flex items-baseline justify-between gap-3 border-t border-raised pt-1 font-semibold">
                <span className="text-txt">To savings this check</span>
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
