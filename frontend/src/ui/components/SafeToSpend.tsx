import { Money } from "../../components/Money";
import type { MoneyGlance } from "../lib/home";

/** The headline of the Safe to spend tile: checking after every card, red when the next paycheck has to cover it.
 *  Without a known checking account it falls back to the budget plan's headroom. */
export function SafeAnswer({ money }: { money: MoneyGlance | null }) {
  if (!money) return <>Unknown</>;
  if (money.afterCards) return <Money value={money.afterCards.amount} whole className={Number(money.afterCards.amount) < 0 ? "text-urgent" : ""} />;
  if (money.left === null) return <>Unknown</>;
  return <Money value={money.left} whole />;
}

/** The line under it: whose balance that is, and how much of the budget plan is still unspent with the daily amount. */
export function SafeContext({ money, long = false }: { money: MoneyGlance; long?: boolean }) {
  const plan =
    money.left === null || money.perDay === null ? (
      "No budget plan in Firefly."
    ) : Number(money.left) < 0 ? (
      <>
        <Money value={-Number(money.left)} whole /> over the budget plan{long ? " this month" : ""}.
      </>
    ) : (
      <>
        <Money value={money.left} whole /> of the budget plan unused, <Money value={money.perDay} whole /> a day for {long ? "the " : ""}
        {money.daysLeft} days{long ? " left this month" : ""}.
      </>
    );
  if (!money.afterCards) return <>{plan}</>;
  const amount = Number(money.afterCards.amount);
  if (amount < 0) {
    return (
      <>
        {money.afterCards.name} goes to $0 against the cards; <Money value={-amount} whole /> stays on them until the next paycheck. {plan}
      </>
    );
  }
  return (
    <>
      {money.afterCards.name} after the cards. {plan}
    </>
  );
}
