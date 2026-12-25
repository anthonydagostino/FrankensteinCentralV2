import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { TZ } from "../lib/format";

/** Today in New York, worked out on the phone because the server may be out of reach. */
export const todayIn = (now: Date) => now.toLocaleDateString("en-CA", { timeZone: TZ });

/** Due words that stay true offline: the server's words are from the last contact, which may have been yesterday. */
export function dueWords(task: { due_date: string | null; due_time: string | null }, now: Date): { text: string; late: boolean } | null {
  if (!task.due_date) return null;
  const day = parseISO(task.due_date);
  const days = differenceInCalendarDays(day, parseISO(todayIn(now)));
  const clock = now.toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  const at = task.due_time ? format(parseISO(`${task.due_date}T${task.due_time}`), task.due_time.endsWith(":00") ? ", h a" : ", h:mm a") : "";
  if (days < 0) return { text: `${-days} day${days === -1 ? "" : "s"} overdue`, late: true };
  if (days === 0) return { text: `Today${at}`, late: !!task.due_time && clock >= task.due_time };
  if (days === 1) return { text: `Tomorrow${at}`, late: false };
  return { text: `${format(day, days < 7 ? "EEEE" : "MMM d")}${at}`, late: false };
}
