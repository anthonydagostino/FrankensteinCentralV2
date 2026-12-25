import { Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { Task, TaskCategory, TaskRepeat } from "../../api/types";
import { CATEGORIES, REPEATS, draftInput, draftOf, PRIORITIES, quickDates, type TaskDraft } from "../../lib/tasks";

const FIELD =
  "min-h-11 w-full min-w-0 rounded-lg border border-ink-700 bg-ink-950 px-3 text-base text-ink-100 placeholder:text-ink-400 focus:border-accent/60 focus:outline-none sm:text-sm";
const PILL = "min-h-11 rounded-lg border px-3 text-sm";
const pill = (on: boolean) => `${PILL} ${on ? "confirm-pulse border-accent/60 bg-accent/15 text-ink-100" : "border-ink-700 text-ink-300 hover:text-ink-100"}`;

/** Write or change one task, in the place where its card is. Only the title is required. */
export function TaskForm({
  task,
  category = "",
  today,
  pending,
  error,
  onSubmit,
  onCancel,
  onDelete,
}: {
  task?: Task;
  /** The category a new task starts in: the one the page is filtered to. */
  category?: TaskCategory | "";
  today: string;
  pending: boolean;
  error: string | null;
  onSubmit: (input: ReturnType<typeof draftInput>) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [d, setD] = useState<TaskDraft>(() => (task ? draftOf(task) : { ...draftOf(), category }));
  const [sure, setSure] = useState(false);
  const set = (change: Partial<TaskDraft>) => setD((prev) => ({ ...prev, ...change }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (d.title.trim() && !pending) onSubmit(draftInput(d));
  };
  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => e.key === "Escape" && onCancel()}
      aria-label={task ? `Edit ${task.title}` : "New task"}
      className="space-y-3 rounded-xl border border-accent/40 bg-ink-900 p-3"
    >
      <input
        autoFocus
        value={d.title}
        onChange={(e) => set({ title: e.target.value })}
        maxLength={120}
        placeholder="What do you need to do?"
        aria-label="Task"
        className={FIELD}
      />
      <fieldset className="space-y-2">
        <legend className="mb-1 text-xs text-ink-300">Due</legend>
        <div className="flex flex-wrap gap-2">
          {quickDates(today).map((q) => (
            <button
              key={q.label}
              type="button"
              aria-pressed={d.due_date === q.date}
              onClick={() => set({ due_date: d.due_date === q.date ? "" : q.date })}
              className={pill(d.due_date === q.date)}
            >
              {q.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input type="date" value={d.due_date} onChange={(e) => set({ due_date: e.target.value })} aria-label="Due date" className={FIELD} />
          <input
            type="time"
            value={d.due_date ? d.due_time : ""}
            onChange={(e) => set({ due_time: e.target.value })}
            disabled={!d.due_date}
            aria-label="Due time, optional"
            className={`${FIELD} disabled:opacity-40`}
          />
        </div>
        <select
          value={d.due_date ? d.repeat : ""}
          onChange={(e) => set({ repeat: e.target.value as TaskRepeat | "" })}
          disabled={!d.due_date}
          aria-label="Repeat"
          className={`${FIELD} disabled:opacity-40`}
        >
          <option value="">Does not repeat</option>
          {REPEATS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-xs text-ink-300">Priority</legend>
        <div className="grid grid-cols-3 gap-2">
          {PRIORITIES.map((p) => (
            <button
              key={p.value}
              type="button"
              aria-pressed={d.priority === p.value}
              onClick={() => set({ priority: p.value })}
              className={pill(d.priority === p.value)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </fieldset>
      <select value={d.category} onChange={(e) => set({ category: e.target.value as TaskCategory | "" })} aria-label="Category" className={FIELD}>
        <option value="">No category</option>
        {CATEGORIES.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
      <textarea
        value={d.notes}
        onChange={(e) => set({ notes: e.target.value })}
        maxLength={1000}
        rows={2}
        placeholder="Notes, if you want them"
        aria-label="Notes"
        className={`${FIELD} py-2`}
      />
      {error && (
        <p role="alert" className="text-sm text-red-300">
          Not saved: {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={!d.title.trim() || pending}
          className="min-h-11 rounded-lg bg-accent px-4 text-sm font-semibold text-ink-950 disabled:opacity-40"
        >
          {task ? "Save" : "Add task"}
        </button>
        <button type="button" onClick={onCancel} className={`${PILL} border-transparent text-ink-300 hover:text-ink-100`}>
          Cancel
        </button>
        {onDelete && (
          <button
            type="button"
            onClick={() => (sure ? onDelete() : setSure(true))}
            className={`${PILL} ml-auto inline-flex items-center gap-2 ${sure ? "confirm-pulse border-red-500/60 bg-red-500/15 text-red-200" : "border-transparent text-ink-300 hover:text-red-300"}`}
          >
            <Trash2 size={16} aria-hidden /> {sure ? "Delete for good" : "Delete"}
          </button>
        )}
      </div>
    </form>
  );
}
