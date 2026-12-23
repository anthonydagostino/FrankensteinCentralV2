import type { CashbackQuarter } from "../api/types";

/** "grocery stores, home improvement stores and department stores" (brand names keep their capital). */
export function categoryList(q: CashbackQuarter): string {
  const low = q.categories.map((c) => (c.name === "Amazon" || c.name === "Target" ? c.name : c.name.charAt(0).toLowerCase() + c.name.slice(1)));
  if (low.length <= 1) return low.join("");
  return `${low.slice(0, -1).join(", ")} and ${low[low.length - 1]}`;
}

/** The quarter to activate: this one, then the next, when its window is open and the button is unpressed. */
export function quarterToActivate(quarter?: CashbackQuarter, next?: CashbackQuarter): CashbackQuarter | null {
  for (const q of [quarter, next]) {
    if (q && q.known && q.activation.open && !q.activation.activated) return q;
  }
  return null;
}
