import { ArrowLeft, CalendarClock, Check, Play, RotateCcw, type LucideIcon } from "lucide-react";
import type { DragEvent } from "react";
import type { Task, TaskStatus } from "../../api/types";
import { formatTime } from "../../lib/format";
import { dueClass, priorityOf } from "../../lib/tasks";

/** Where a task can go next from each column, in words rather than only by dragging. */
const MOVES: Record<TaskStatus, { to: TaskStatus; label: string; icon: LucideIcon }[]> = {
  todo: [
    { to: "doing", label: "Start", icon: Play },
    { to: "done", label: "Done", icon: Check },
  ],
  doing: [
    { to: "todo", label: "Back", icon: ArrowLeft },
    { to: "done", label: "Done", icon: Check },
  ],
  done: [{ to: "todo", label: "Reopen", icon: RotateCcw }],
};

export function TaskCard({ task, onMove, onEdit }: { task: Task; onMove: (to: TaskStatus) => void; onEdit?: () => void }) {
  const priority = priorityOf(task.priority);
  const done = task.status === "done";
  const body = (
    <>
      <span className={`inline-block rounded-md border px-2 py-0.5 text-xs font-medium ${priority.chip}`}>{priority.label}</span>
      <span className={`mt-2 block break-words text-base font-semibold ${done ? "text-ink-300 line-through" : "text-ink-100"}`}>{task.title}</span>
      {task.notes && <span className="mt-1 line-clamp-3 whitespace-pre-line break-words text-sm text-ink-300">{task.notes}</span>}
    </>
  );
  return (
    <article
      aria-label={task.title}
      draggable
      onDragStart={(e: DragEvent) => {
        e.dataTransfer.setData("text/plain", String(task.id));
        e.dataTransfer.effectAllowed = "move";
      }}
      className={`rounded-xl border bg-ink-800/70 ${task.due_state === "overdue" ? "border-red-500/50" : "border-ink-700"}`}
    >
      {onEdit ? (
        <button type="button" onClick={onEdit} aria-label={`Edit ${task.title}`} className="block w-full rounded-t-xl p-3 text-left hover:bg-ink-700/40">
          {body}
        </button>
      ) : (
        <div className="p-3">{body}</div>
      )}
      <footer className="flex flex-wrap items-center gap-x-2 border-t border-ink-700/70 py-1 pl-3 pr-1">
        <span className={`inline-flex items-center gap-1.5 text-sm ${done ? "text-ink-300" : dueClass(task)}`}>
          <CalendarClock size={15} aria-hidden />
          {done ? `Finished ${formatTime(task.done_at, "MMM d")}` : (task.due_label ?? "No date")}
        </span>
        <span className="ml-auto flex">
          {MOVES[task.status].map((m) => (
            <button
              key={m.to}
              type="button"
              onClick={() => onMove(m.to)}
              aria-label={`${m.label}: ${task.title}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-sm text-ink-200 hover:bg-ink-700"
            >
              <m.icon size={15} aria-hidden /> {m.label}
            </button>
          ))}
        </span>
      </footer>
    </article>
  );
}
