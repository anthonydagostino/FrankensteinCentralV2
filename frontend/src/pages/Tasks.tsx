import { ListTodo, Plus } from "lucide-react";
import { useState } from "react";
import { useTaskMutations, useTasks } from "../api/hooks";
import type { Task, TasksData, TaskStatus } from "../api/types";
import { ErrorState, Skeleton } from "../components/Card";
import { IconButton } from "../components/IconButton";
import { TaskCard } from "../components/tasks/TaskCard";
import { TaskForm } from "../components/tasks/TaskForm";
import { COLUMNS, inColumn, tasksLine } from "../lib/tasks";
import { PANEL_CLASS } from "../lib/ui";

/** The one form that is open: a new task at the top of a column, or a card being edited where it stands. */
type Open = { at: TaskStatus } | { id: number } | null;

const DONE_SHOWN = 8;

function Board({ data, readOnly, open, setOpen }: { data: TasksData; readOnly: boolean; open: Open; setOpen: (o: Open) => void }) {
  const { move, add, edit, remove } = useTaskMutations();
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [landed, setLanded] = useState<number | null>(null);
  const [allDone, setAllDone] = useState(false);
  const show = (next: Open) => {
    add.reset();
    edit.reset();
    setOpen(next);
  };
  const moveTo = (id: number, status: TaskStatus) => {
    if (data.tasks.find((t) => t.id === id)?.status === status) return;
    setLanded(id);
    move.mutate({ id, status });
  };
  const card = (task: Task) =>
    open && "id" in open && open.id === task.id ? (
      <TaskForm
        task={task}
        today={data.today}
        pending={edit.isPending}
        error={edit.error?.message ?? null}
        onSubmit={(input) => edit.mutate({ id: task.id, ...input }, { onSuccess: () => show(null) })}
        onCancel={() => show(null)}
        onDelete={() => {
          remove.mutate(task.id);
          show(null);
        }}
      />
    ) : (
      <TaskCard task={task} onMove={(to) => moveTo(task.id, to)} onEdit={readOnly ? undefined : () => show({ id: task.id })} />
    );
  const failed = move.error ?? remove.error;
  return (
    <>
      {failed && <ErrorState message={`That change was not saved: ${failed.message}`} />}
      <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
        {COLUMNS.map((c, i) => {
          const rows = inColumn(data.tasks, c.status);
          const shown = c.status === "done" && !allDone ? rows.slice(0, DONE_SHOWN) : rows;
          return (
            <section
              key={c.status}
              aria-label={c.label}
              style={{ animationDelay: `${i * 60}ms` }}
              className={`rise-in min-w-0 p-3 ${PANEL_CLASS} ${over === c.status ? "outline outline-2 outline-accent/60" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(c.status);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                moveTo(Number(e.dataTransfer.getData("text/plain")), c.status);
              }}
            >
              <header className="mb-2 flex min-h-11 items-center gap-2 px-1">
                <span className={`h-2.5 w-2.5 rounded-full ${c.dot}`} aria-hidden />
                <h2 className="text-base font-semibold text-ink-100">{c.label}</h2>
                <span className="tabular text-sm text-ink-300">{rows.length}</span>
                {!readOnly && c.status !== "done" && (
                  <IconButton label={`Add to ${c.label}`} onClick={() => show({ at: c.status })} className="ml-auto text-ink-200 hover:bg-ink-700">
                    <Plus size={18} />
                  </IconButton>
                )}
              </header>
              <ul className="space-y-3">
                {open && "at" in open && open.at === c.status && (
                  <li>
                    <TaskForm
                      today={data.today}
                      pending={add.isPending}
                      error={add.error?.message ?? null}
                      onSubmit={(input) => add.mutate({ ...input, status: c.status }, { onSuccess: ({ task }) => (setLanded(task.id), show(null)) })}
                      onCancel={() => show(null)}
                    />
                  </li>
                )}
                {shown.map((task) => (
                  <li key={task.id} className={landed === task.id ? "rise-in" : ""}>
                    {card(task)}
                  </li>
                ))}
              </ul>
              {rows.length === 0 && !(open && "at" in open && open.at === c.status) && (
                <p className="px-1 py-3 text-sm text-ink-300">
                  {c.status === "todo" ? "Nothing waiting." : c.status === "doing" ? "Nothing started." : "Nothing finished yet."}
                </p>
              )}
              {shown.length < rows.length && (
                <button
                  type="button"
                  onClick={() => setAllDone(true)}
                  className="mt-2 min-h-11 w-full rounded-lg text-sm text-ink-300 hover:bg-ink-800 hover:text-ink-100"
                >
                  Show all {rows.length}
                </button>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}

/** The task board: what there is to do, what is under way and what is finished, soonest due first. */
export function TasksPage({ readOnly }: { readOnly: boolean }) {
  const q = useTasks();
  const data = q.data?.data;
  const [open, setOpen] = useState<Open>(null);
  return (
    <main className="mx-auto max-w-[1400px] space-y-4 px-4 py-4 pb-24">
      <header className="flex flex-wrap items-center gap-3">
        <ListTodo size={20} className="text-ink-300" aria-hidden />
        <h1 className="text-xl font-semibold text-ink-100">Tasks</h1>
        {data && <p className={`text-sm ${data.overdue ? "text-red-300" : "text-ink-300"}`}>{tasksLine(data)}</p>}
        {!readOnly && data && (
          <button
            type="button"
            onClick={() => setOpen({ at: "todo" })}
            className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-ink-950 hover:brightness-110"
          >
            <Plus size={18} aria-hidden /> New task
          </button>
        )}
      </header>
      {data ? (
        <Board data={data} readOnly={readOnly} open={open} setOpen={setOpen} />
      ) : q.error || q.data ? (
        <ErrorState message={q.error?.message ?? q.data?.error ?? null} onRetry={() => void q.refetch()} />
      ) : (
        <Skeleton className="h-64 w-full" />
      )}
    </main>
  );
}
