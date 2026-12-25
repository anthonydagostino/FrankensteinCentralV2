import { Chip } from "../../components/Bars";
import { Money } from "../../components/Money";
import { MiniBars } from "../../components/Spark";
import { Figure } from "../../components/Stat";
import type { moneyGlance } from "../../lib/glance";

/** Net worth, the month so far, what is left, and the bills ahead. */
export function MoneyPanel({ money }: { money: NonNullable<ReturnType<typeof moneyGlance>> }) {
  return (
    <div className="flex h-full flex-col justify-between">
      <div className="flex items-end justify-between">
        <Figure label="Net worth" className="text-5xl font-semibold text-ink-200 short:text-4xl" value={<Money value={money.net_worth} whole strong />} />
        {money.stale && <Chip tone="warn">stale</Chip>}
      </div>
      {money.daily.length > 1 && (
        <div className="min-h-0 flex-1 py-3" aria-label="Daily spend this month">
          <MiniBars values={money.daily.map((d) => d.amount)} />
        </div>
      )}
      <div className="grid grid-cols-3 gap-3">
        <Figure label="Spent this month" value={<Money value={money.mtd_spend} whole />}>
          {money.pace && (
            <div className={`text-xs ${money.pace_tone === "warn" ? "text-amber-300" : money.pace_tone === "good" ? "text-accent" : "text-ink-400"}`}>
              {money.pace}
            </div>
          )}
        </Figure>
        {money.after_cards ? (
          <Figure
            label={`${money.after_cards.name} after cards`}
            value={<Money value={money.after_cards.amount} whole className={Number(money.after_cards.amount) < 0 ? "text-red-300" : ""} />}
          >
            <div className="text-xs text-ink-500">
              {money.left_to_spend === null ? (
                "no budget plan in Firefly"
              ) : (
                <>
                  <Money value={money.left_to_spend} whole /> of the plan unused
                </>
              )}
            </div>
          </Figure>
        ) : (
          <Figure label="Left to spend" value={money.left_to_spend === null ? "--" : <Money value={money.left_to_spend} whole />}>
            <div className="text-xs text-ink-500">after bills and budgets</div>
          </Figure>
        )}
        <Figure label="Bills in 7 days" value={money.bills_count === 0 ? "None" : <Money value={money.bills_total} whole />}>
          {money.bills_count > 0 && <div className="text-xs text-ink-400">{money.bills_count} due</div>}
        </Figure>
      </div>
    </div>
  );
}
