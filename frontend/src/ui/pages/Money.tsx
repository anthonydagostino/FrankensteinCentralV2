import { ArrowUpRight, Briefcase, Check, CreditCard, Percent, Receipt, Repeat, TrendingUp, Wallet } from "lucide-react";
import { Suspense, lazy, useState } from "react";
import { useActivateCashback, useCards, useCashback, useFinance, useNetWorth, useRecurring, useTransactions } from "../../api/hooks";
import type { CashbackData, CashbackQuarter } from "../../api/types";
import { categoryList, quarterToActivate } from "../../lib/cashback";
import { formatDateOnly } from "../../lib/format";
import { useNow } from "../../lib/useNow";
import { Amounts, Money } from "../../components/Money";
import { SectionTitle } from "../components/Bits";
import { Button } from "../components/Button";
import { Progress, Trend } from "../components/Charts";
import { Tile } from "../components/Tile";
import { SafeAnswer, SafeContext } from "../components/SafeToSpend";
import { ClassicIsland } from "../components/ClassicIsland";
import { CashPositionCard, PaidFromButton } from "../../widgets/CashPosition";
import { RecurrencesCard } from "../../widgets/Recurrences";
import { RestockCard } from "../../widgets/Restock";
import { SavingsGoals } from "./money/Plan";
import { PaycheckPlan } from "./money/Paycheck";
import { YearCard } from "./money/Year";
import { ErrorBoundary } from "../../components/ErrorBoundary";
import { moneyGlance } from "../lib/home";
import { netWorthWords } from "../lib/networth";
import { readEnvelope } from "../lib/tile";
import { agoWords, daysWords, dollars, sentence } from "../lib/words";

const SalaryWidget = lazy(() => import("../../widgets/Salary").then((m) => ({ default: m.SalaryWidget })));

function Activate({ quarter }: { quarter: CashbackQuarter }) {
  const activate = useActivateCashback();
  const [done, setDone] = useState(false);
  return (
    <div>
      <Button
        look="primary"
        icon={done ? Check : Percent}
        disabled={done}
        className={done ? "confirm-pulse" : ""}
        onClick={() => {
          setDone(true);
          activate.mutate({ quarter: quarter.key }, { onError: () => setDone(false) });
        }}
      >
        {done ? "Activated" : `I activated ${quarter.label}`}
      </Button>
      {activate.error && <p className="mt-1 text-small text-urgent">Not saved: {activate.error.message}</p>}
    </div>
  );
}

/** Discover 5%: the quarter's categories with cap progress, and the activation reminder for the quarter that needs it. */
function Discover({ d, readOnly }: { d: CashbackData; readOnly: boolean }) {
  if (!d.configured || !d.quarter) return null;
  const q = d.quarter;
  const pending = quarterToActivate(d.quarter, d.next);
  const atFive = Math.min(Number(q.spent), Number(q.cap)); // what is over the cap earns 1%
  return (
    <div className="mt-3 border-t border-raised pt-3">
      <p className="flex items-center gap-2 text-body font-semibold text-txt">
        <Percent aria-hidden className="h-5 w-5 text-money" /> Discover 5%, {q.label}
      </p>
      {q.known ? (
        <>
          <p className="mt-1 text-body text-txt2">
            {q.tip} until {formatDateOnly(q.end, "MMM d")}. <Money value={atFive} whole /> of {dollars(q.cap)} at 5% so far (
            <Money value={q.cashback} whole /> back)
            {Number(q.elsewhere) > 0 && (
              <>
                ; <Money value={q.elsewhere} whole /> in those categories went on other cards
              </>
            )}
            .
          </p>
          <div className="mt-2">
            <Progress value={Number(q.spent)} max={Number(q.cap)} area="money" label={`Spent ${dollars(q.spent)} of the ${dollars(q.cap)} cap at 5%`} />
          </div>
        </>
      ) : (
        <p className="mt-1 text-body text-txt2">This quarter's categories are not in the calendar yet. Add them under cashback.calendar in dashboard.yaml.</p>
      )}
      {pending && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-tile bg-raised p-3">
          <p className="text-body text-txt">
            {pending.label}: {categoryList(pending)}. Activate at Discover by {formatDateOnly(pending.activation.deadline, "MMM d")}.
          </p>
          {!readOnly && <Activate key={pending.key} quarter={pending} />}
        </div>
      )}
    </div>
  );
}

/** Money: safe to spend, budgets, bills, accounts, cards, recurring charges and the latest transactions. */
export function MoneyPage({ readOnly = false }: { readOnly?: boolean }) {
  const now = useNow(60_000);
  const finance = useFinance();
  const cards = useCards();
  const cashback = useCashback();
  const recurring = useRecurring();
  const transactions = useTransactions(15);
  const fin = finance.data?.data;
  const glance = moneyGlance(fin, now);
  const read = readEnvelope(finance, { now });
  const networth = useNetWorth(90);
  const nw = networth.data?.data ?? null;
  const worthPoints = (nw?.series ?? []).map((p) => ({ x: p.date, y: Math.round(Number(p.net_worth)) }));
  const bills = (fin?.bills ?? []).slice().sort((a, b) => a.days - b.days);
  const rec = recurring.data?.data;
  const firefly = fin?.links.transactions ?? fin?.links.home;
  const changed = (rec?.items ?? []).filter((r) => r.previous_amount && r.previous_amount !== r.amount).slice(0, 5);
  return (
    <div className="space-y-6 pt-2">
      <SectionTitle
        note={
          fin?.freshness.hours_since !== null && fin?.freshness.hours_since !== undefined
            ? `Bank data from ${agoWords(fin.freshness.newest_transaction, now)}`
            : undefined
        }
      >
        Money
      </SectionTitle>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
        <Tile
          title="Safe to spend"
          area="money"
          icon={Wallet}
          state={read.state}
          problem={read.problem}
          updatedAt={read.updatedAt}
          now={now}
          span={6}
          tinted
          answer={<SafeAnswer money={glance} />}
          context={glance ? <SafeContext money={glance} long /> : "Waiting for Firefly."}
          chart={
            glance && glance.budget > 0 ? (
              <Progress value={glance.spent} max={glance.budget} area="money" label={`Spent ${dollars(glance.spent)} of ${dollars(glance.budget)}`} />
            ) : undefined
          }
        />
        <Tile
          title="Spent this month"
          area="money"
          icon={Receipt}
          state={read.state}
          problem={read.problem}
          updatedAt={read.updatedAt}
          now={now}
          span={6}
          answer={fin ? <Money value={fin.mtd_spend} whole /> : undefined}
          context={
            fin ? (
              <>
                Last month by this day: {fin.last_month_same_day === null ? "unknown" : <Money value={fin.last_month_same_day} whole />}
                {fin.pace && fin.pace_pct !== null && `, ${Math.abs(fin.pace_pct)}% ${fin.pace === "ahead" ? "more" : "less"} than last month`}
              </>
            ) : undefined
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
        <Tile
          title="Net worth"
          area="money"
          icon={TrendingUp}
          state={read.state}
          problem={read.problem}
          updatedAt={read.updatedAt}
          now={now}
          span={12}
          answer={fin ? <Money value={fin.net_worth} whole /> : undefined}
          context={nw ? <Amounts text={netWorthWords(nw)} /> : "History builds up from the first day the box runs."}
          chart={
            worthPoints.length > 1 ? (
              <Trend
                area="money"
                label={`Net worth over the last ${nw?.days ?? 90} days`}
                points={worthPoints}
                height={72}
                format={(y) => <Money value={y} whole />}
              />
            ) : undefined
          }
        />
      </div>

      <ErrorBoundary name="The month's plan" retryMs={30_000}>
        <PaycheckPlan readOnly={readOnly} />
      </ErrorBoundary>

      <ErrorBoundary name="The year" retryMs={30_000}>
        <YearCard />
      </ErrorBoundary>

      <ErrorBoundary name="Savings goals" retryMs={30_000}>
        <SavingsGoals readOnly={readOnly} />
      </ErrorBoundary>

      {fin && (
        <ClassicIsland>
          <div className="grid grid-cols-1 gap-3 p-3 md:grid-cols-2">
            <CashPositionCard cash={fin.cash} />
            <RecurrencesCard />
            <RestockCard readOnly={readOnly} className="md:col-span-2" />
          </div>
        </ClassicIsland>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <section aria-labelledby="bills-title" className="rounded-tile bg-surface p-4">
          <h2 id="bills-title" className="text-body font-semibold">
            Bills
          </h2>
          {bills.length === 0 ? (
            <p className="mt-2 text-body text-txt2">{fin ? "No bills in the next 14 days." : "Waiting for Firefly."}</p>
          ) : (
            <ul className="mt-2 divide-y divide-raised">
              {bills.map((b) => (
                <li key={b.id} className="flex min-h-[44px] items-center justify-between gap-3 py-2 text-body">
                  <span className={b.paid ? "text-txt2 line-through" : "text-txt"}>{sentence(b.name)}</span>
                  <span className="shrink-0 tabular-nums text-txt2">
                    <Money value={b.amount} whole /> {b.paid ? "paid" : daysWords(b.days)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="accounts-title" className="rounded-tile bg-surface p-4">
          <h2 id="accounts-title" className="text-body font-semibold">
            Accounts
          </h2>
          {fin ? (
            <>
              {(["assets", "credit_cards", "liabilities"] as const).map((group) =>
                fin.accounts[group].length ? (
                  <div key={group} className="mt-2">
                    <p className="text-small text-txt2">{group === "assets" ? "Cash" : group === "credit_cards" ? "Cards" : "Loans"}</p>
                    <ul className="divide-y divide-raised">
                      {fin.accounts[group].map((a) => (
                        <li key={a.id} className="flex min-h-[40px] items-center justify-between gap-3 py-1 text-body">
                          <span className="text-txt">
                            {a.name}
                            {fin.cash.checking?.id === a.id && fin.cash.checking_after_cards !== null && (
                              <span className="ml-2 text-small text-txt2">
                                after cards{" "}
                                <Money value={fin.cash.checking_after_cards} whole className={Number(fin.cash.checking_after_cards) < 0 ? "text-urgent" : ""} />
                              </span>
                            )}
                          </span>
                          <Money value={a.owed ?? a.balance} whole className="text-txt2" />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null,
              )}
              <p className="mt-3 text-body text-txt2">
                Net worth <Money value={fin.net_worth} whole strong className="text-txt" />
              </p>
            </>
          ) : (
            <p className="mt-2 text-body text-txt2">Waiting for Firefly.</p>
          )}
        </section>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <section aria-labelledby="cards-title" className="rounded-tile bg-surface p-4">
          <h2 id="cards-title" className="flex items-center gap-2 text-body font-semibold">
            <CreditCard aria-hidden className="h-5 w-5 text-money" /> Cards
          </h2>
          <ul className="mt-2 divide-y divide-raised">
            {(cards.data?.data?.cards ?? []).map((c) => (
              <li key={c.id} className="py-2 text-body">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-txt">{c.label}</span>
                  <Money value={c.balance ?? null} whole className="text-txt2" />
                </div>
                <p className="text-small text-txt2">
                  {c.spend_month ? (
                    <>
                      Spent <Money value={c.spend_month} whole /> this month.{" "}
                    </>
                  ) : null}
                  Annual fee <Money value={c.annual_fee} whole open />
                </p>
              </li>
            ))}
            {cards.data?.data?.cards.length === 0 && <li className="py-2 text-body text-txt2">No cards set up.</li>}
          </ul>
          {cashback.data?.data && <Discover d={cashback.data.data} readOnly={readOnly} />}
        </section>
        <section aria-labelledby="recurring-title" className="rounded-tile bg-surface p-4">
          <h2 id="recurring-title" className="flex items-center gap-2 text-body font-semibold">
            <Repeat aria-hidden className="h-5 w-5 text-money" /> Recurring charges
          </h2>
          {rec ? (
            <>
              <p className="mt-1 text-body text-txt2">
                <Money value={rec.totals.monthly_total} whole className="text-txt" /> a month across {rec.totals.active_count} charges
              </p>
              {changed.length > 0 && (
                <ul className="mt-2 divide-y divide-raised">
                  {changed.map((r) => (
                    <li key={r.key} className="flex min-h-[40px] items-center justify-between gap-3 py-1 text-body">
                      <span className="text-txt">{sentence(r.name)}</span>
                      <span className="text-small text-txt2">
                        <Money value={r.previous_amount} /> to <Money value={r.amount} className="text-txt" />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="mt-2 text-body text-txt2">Waiting for Firefly.</p>
          )}
        </section>
      </div>

      <section aria-labelledby="tx-title" className="rounded-tile bg-surface p-4">
        <h2 id="tx-title" className="text-body font-semibold">
          Latest transactions
        </h2>
        <ul className="mt-2 divide-y divide-raised">
          {!transactions.data?.data && (
            <li className="py-2 text-body text-txt2">{transactions.error?.message ?? transactions.data?.error ?? "Waiting for Firefly."}</li>
          )}
          {(transactions.data?.data?.transactions ?? []).map((t) => (
            <li key={t.journal_id} className="flex min-h-[44px] items-center gap-3 py-1 text-body">
              <span className="w-14 shrink-0 text-small text-txt2">{t.date.slice(5)}</span>
              <span className="min-w-0 flex-1 truncate text-txt">{sentence(t.description)}</span>
              <Money value={t.sign < 0 ? -Number(t.amount) : t.amount} sign={t.sign > 0} className={t.sign > 0 ? "text-money" : "text-txt"} />
              <PaidFromButton row={t} savings={fin?.cash.savings ?? null} compact themed />
            </li>
          ))}
        </ul>
        {firefly && (
          <a href={firefly} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-[44px] items-center gap-1 text-body text-money">
            Open Firefly <ArrowUpRight aria-hidden className="h-4 w-4" />
          </a>
        )}
      </section>

      <section aria-labelledby="salary-title">
        <SectionTitle id="salary-title" note={<Briefcase aria-hidden className="inline h-4 w-4" />}>
          What you earn
        </SectionTitle>
        <ClassicIsland>
          <Suspense fallback={<div className="placeholder m-4 h-64" aria-hidden />}>
            <SalaryWidget readOnly={readOnly} />
          </Suspense>
        </ClassicIsland>
      </section>
    </div>
  );
}
