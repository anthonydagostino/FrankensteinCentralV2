import type { NetWorthData } from "../api/types";
import { formatMoney, toNumber } from "./format";

/** "Up $420 in 30 days" or "Down $80 this month": the one sentence under the net worth number. */
export function netWorthChange(nw: NetWorthData | null | undefined): string | null {
  if (!nw) return null;
  const pick = nw.change_30d !== null ? ([nw.change_30d, "in 30 days"] as const) : nw.change_7d !== null ? ([nw.change_7d, "in 7 days"] as const) : null;
  if (!pick) return null;
  const n = toNumber(pick[0]);
  if (Math.abs(n) < 1) return `Flat ${pick[1]}`;
  return `${n > 0 ? "Up" : "Down"} ${formatMoney(Math.abs(n), { whole: true })} ${pick[1]}`;
}
