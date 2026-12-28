import type { SalaryEntry, SalaryInput } from "../api/types";

const MONTH = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** "February 2027" for a start date. */
export function monthWords(starts: string): string {
  return MONTH.format(new Date(`${starts.slice(0, 10)}T00:00:00Z`));
}

/** The parts of an entry worth saying beside the total: "base plus $10,000 bonus, $70,000 equity, $18,000 stipend". */
export function partsWords(e: SalaryEntry): string {
  const extras = [
    [e.bonus, "bonus"],
    [e.equity, "equity"],
    [e.stipend, "stipend"],
  ].filter(([v]) => Number(v) > 0);
  if (extras.length === 0) return "base only";
  return `base plus ${extras.map(([v, k]) => `$${Math.round(Number(v)).toLocaleString("en-US")} ${k}`).join(", ")}`;
}

/** "+12.3%" or "" when there is nothing before it. */
export function changeWords(e: SalaryEntry): string {
  if (e.change_pct === null || e.change_pct === undefined) return "";
  const sign = e.change_pct > 0 ? "+" : "";
  return `${sign}${e.change_pct.toFixed(1)}%`;
}

export interface SalaryDraft {
  starts: string; // YYYY-MM
  base: string;
  bonus: string;
  equity: string;
  stipend: string;
  age: string;
  note: string;
}

export const EMPTY_DRAFT: SalaryDraft = { starts: "", base: "", bonus: "", equity: "", stipend: "", age: "", note: "" };

export function draftFrom(e: SalaryEntry): SalaryDraft {
  const show = (v: string) => (Number(v) > 0 ? v.replace(/\.0+$/, "") : "");
  return {
    starts: e.starts.slice(0, 7),
    base: show(e.base),
    bonus: show(e.bonus),
    equity: show(e.equity),
    stipend: show(e.stipend),
    age: e.age === null ? "" : String(e.age),
    note: e.note,
  };
}

/** What the form sends; the backend does the real validation. */
export function draftToInput(d: SalaryDraft): SalaryInput {
  const num = (v: string) => (v.trim() === "" ? "0" : v.replace(/[$,\s]/g, ""));
  return {
    starts: d.starts,
    base: num(d.base),
    bonus: num(d.bonus),
    equity: num(d.equity),
    stipend: num(d.stipend),
    age: d.age.trim() === "" ? null : Number(d.age),
    note: d.note.trim(),
  };
}

export function draftReady(d: SalaryDraft): boolean {
  if (!/^\d{4}-\d{2}$/.test(d.starts)) return false;
  if (!/^\s*\d{0,3}\s*$/.test(d.age)) return false;
  return [d.base, d.bonus, d.equity, d.stipend].some((v) => Number(v.replace(/[$,\s]/g, "")) > 0);
}
