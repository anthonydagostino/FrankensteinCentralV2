import { addDays, format, parseISO } from "date-fns";
import type { Task, TaskCategory, TaskInput, TaskPriority, TaskRepeat, TasksData, TaskStatus } from "../api/types";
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

/** What part of life a task belongs to: the stripe down its card and the word above its title share one color. */
export const CATEGORIES: { value: TaskCategory; label: string; text: string; stripe: string }[] = [
  { value: "home", label: "Home", text: "text-orange-300", stripe: "border-l-orange-400" },
  { value: "errands", label: "Errands", text: "text-sky-300", stripe: "border-l-sky-400" },
  { value: "money", label: "Money", text: "text-teal-300", stripe: "border-l-teal-400" },
  { value: "health", label: "Health", text: "text-lime-300", stripe: "border-l-lime-400" },
  { value: "work", label: "Work", text: "text-violet-300", stripe: "border-l-violet-400" },
  { value: "people", label: "People", text: "text-pink-300", stripe: "border-l-pink-400" },
];
export const categoryOf = (value: TaskCategory | null) => CATEGORIES.find((c) => c.value === value);
export const REPEATS: { value: TaskRepeat; label: string }[] = [
  { value: "weekly", label: "Every week" },
  { value: "monthly", label: "Every month" },
  { value: "yearly", label: "Every year" },
];
export const repeatLabel = (value: TaskRepeat | null) => REPEATS.find((r) => r.value === value)?.label ?? null;

/** Tasks whose title or notes hold every word typed, in the chosen category. */
export function matching(tasks: Task[], search: string, category: TaskCategory | ""): Task[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return tasks.filter((t) => (!category || t.category === category) && words.every((w) => `${t.title} ${t.notes}`.toLowerCase().includes(w)));
}

/** Open tasks by when they are due, for the date view. Empty groups are left out. */
export function byDate(tasks: Task[]): { label: string; tasks: Task[] }[] {
  const open = tasks.filter((t) => t.status !== "done");
  const week = (t: Task) => t.days_until !== null && t.days_until < 7;
  return [
    { label: "Overdue", tasks: open.filter((t) => t.due_state === "overdue") },
    { label: "Today", tasks: open.filter((t) => t.due_state === "today") },
    { label: "Next 7 days", tasks: open.filter((t) => (t.due_state === "soon" || t.due_state === "later") && week(t)) },
    { label: "Later", tasks: open.filter((t) => t.due_state === "later" && !week(t)) },
    { label: "No date", tasks: open.filter((t) => t.due_state === "none") },
  ].filter((g) => g.tasks.length > 0);
}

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
  category: TaskCategory | "";
  repeat: TaskRepeat | "";
}
export const draftOf = (task?: Task): TaskDraft => ({
  title: task?.title ?? "",
  notes: task?.notes ?? "",
  priority: task?.priority ?? "medium",
  due_date: task?.due_date ?? "",
  due_time: task?.due_time ?? "",
  category: task?.category ?? "",
  repeat: task?.repeat ?? "",
});
/** What the form sends: an empty date is no date, and a time only counts with a date. */
export const draftInput = (d: TaskDraft): TaskInput => ({
  title: d.title.trim(),
  notes: d.notes.trim(),
  priority: d.priority,
  due_date: d.due_date || null,
  due_time: d.due_date ? d.due_time || null : null,
  category: d.category || null,
  repeat: d.due_date ? d.repeat || null : null,
});
