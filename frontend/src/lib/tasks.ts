import { addDays, format, parseISO } from "date-fns";
import type { Task, TaskInput, TaskPriority, TasksData, TaskStatus } from "../api/types";
import { formatTime } from "./format";

/** The three columns of the board, left to right, with the dot that marks each. */
export const COLUMNS: { status: TaskStatus; label: string; dot: string }[] = [
  { status: "todo", label: "To do", dot: "bg-red-400" },
  { status: "doing", label: "In progress", dot: "bg-amber-400" },
  { status: "done", label: "Done", dot: "bg-ok" },
];

export const PRIORITIES: { value: TaskPriority; label: string; chip: string }[] = [
  { value: "high", label: "High", chip: "border-red-500/40 bg-red-500/15 text-red-200" },
  { value: "medium", label: "Medium", chip: "border-amber-500/40 bg-amber-500/15 text-amber-200" },
  { value: "low", label: "Low", chip: "border-emerald-500/40 bg-emerald-500/15 text-emerald-200" },
];
export const priorityOf = (value: TaskPriority) => PRIORITIES.find((p) => p.value === value) ?? PRIORITIES[1];

/** Late is red, today is amber, the rest is quiet. The words carry the meaning; the color only repeats it. */
export const dueClass = (task: Task) =>
  task.due_state === "overdue" ? "text-red-300" : task.due_state === "today" ? "text-amber-300" : task.due_state === "soon" ? "text-ink-200" : "text-ink-300";

/** One column's cards. Open tasks keep the server's order (soonest due first); finished ones show the newest first. */
export function inColumn(tasks: Task[], status: TaskStatus): Task[] {
  const rows = tasks.filter((t) => t.status === status);
  return status === "done" ? rows.sort((a, b) => (b.done_at ?? "").localeCompare(a.done_at ?? "")) : rows;
}

/** The counts that go with a list, so a change on the page updates them before the server answers. */
export function taskCounts(tasks: Task[]): Pick<TasksData, "open" | "overdue" | "due_today"> {
  const open = tasks.filter((t) => t.status !== "done");
  return {
    open: open.length,
    overdue: open.filter((t) => t.due_state === "overdue").length,
    due_today: open.filter((t) => t.due_state === "today").length,
  };
}

/** A task as it looks the moment it is moved. A finished one is never late; a reopened one gets its due words from the server. */
export const moved = (task: Task, status: TaskStatus): Task =>
  status === "done"
    ? { ...task, status, done_at: new Date().toISOString(), due_state: "none", due_label: null, days_until: null }
    : { ...task, status, done_at: null };

/** "2 overdue, 1 due today", or what is left when nothing is pressing. */
export function tasksLine(d: Pick<TasksData, "open" | "overdue" | "due_today">): string {
  if (d.open === 0) return "Nothing to do";
  const parts = [d.overdue ? `${d.overdue} overdue` : null, d.due_today ? `${d.due_today} due today` : null].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : `${d.open} open, nothing due today`;
}

/** The dates people mean most often, as one tap each. */
export function quickDates(today: string): { label: string; date: string }[] {
  const day = (n: number) => format(addDays(parseISO(today), n), "yyyy-MM-dd");
  return [
    { label: "Today", date: today },
    { label: "Tomorrow", date: day(1) },
    { label: "In a week", date: day(7) },
  ];
}

export const doneOn = (task: Task, today: string) => task.status === "done" && formatTime(task.done_at, "yyyy-MM-dd") === today;

export interface TaskDraft {
  title: string;
  notes: string;
  priority: TaskPriority;
  due_date: string;
  due_time: string;
}
export const draftOf = (task?: Task): TaskDraft => ({
  title: task?.title ?? "",
  notes: task?.notes ?? "",
  priority: task?.priority ?? "medium",
  due_date: task?.due_date ?? "",
  due_time: task?.due_time ?? "",
});
/** What the form sends: an empty date is no date, and a time only counts with a date. */
export const draftInput = (d: TaskDraft): TaskInput => ({
  title: d.title.trim(),
  notes: d.notes.trim(),
  priority: d.priority,
  due_date: d.due_date || null,
  due_time: d.due_date ? d.due_time || null : null,
});
