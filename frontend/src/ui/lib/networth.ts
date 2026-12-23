import type { NetWorthData } from "../../api/types";
import { dollars } from "./words";

/** "Up $420 this month, up $1,100 over 30 days" from the history's change figures. */
export function netWorthWords(nw: NetWorthData): string {
  const part = (value: string | null, when: string) => {
    if (value === null) return null;
    const n = Number(value);
    if (Math.abs(n) < 1) return `flat ${when}`;
    return `${n > 0 ? "up" : "down"} ${dollars(Math.abs(n))} ${when}`;
  };
  const bits = [part(nw.change_mtd, "this month"), part(nw.change_30d, "over 30 days")].filter((b): b is string => b !== null);
  if (bits.length === 0) return "History builds up from the first day the box runs.";
  const text = bits.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1) + ".";
}
