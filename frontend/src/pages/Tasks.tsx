import { CalendarDays, Columns3, ListTodo, Plus, Search, Smartphone } from "lucide-react";
import { useState } from "react";
import { useTaskMutations, useTasks } from "../api/hooks";
import type { Task, TaskCategory, TasksData, TaskStatus } from "../api/types";
import { ErrorState, Skeleton } from "../components/Card";
import { IconButton } from "../components/IconButton";
import { TaskCard } from "../components/tasks/TaskCard";
import { TaskForm } from "../components/tasks/TaskForm";
import { byDate, CATEGORIES, COLUMNS, inColumn, matching, tasksLine } from "../lib/tasks";
import { PANEL_CLASS } from "../lib/ui";

/** The one form that is open: a new task at the top of a column, or a card being edited where it stands. */
type Open = { at: TaskStatus } | { id: number } | null;

type View = "board" | "date";
const VIEW_KEY = "fc.tasks.view";
const VIEWS = [
  { value: "board", label: "Board", icon: Columns3 },
  { value: "date", label: "By date", icon: CalendarDays },
] as const;

const readView = (): View => {
  try {
    return localStorage.getItem(VIEW_KEY) === "date" ? "date" : "board";
  } catch {
    return "board";
  }
};

const DONE_SHOWN = 8;
const FIELD =
  "h-11 rounded-lg border border-ink-700 bg-ink-900 text-base text-ink-100 placeholder:text-ink-400 focus:border-accent/60 focus:outline-none sm:text-sm";

function Board({
  data,
  readOnly,
  open,
  setOpen,
  view,
  search,
  category,
  onAdded,
}: {
  data: TasksData;
  readOnly: boolean;
  open: Open;
  setOpen: (o: Open) => void;
  view: View;
  search: string;
  category: TaskCategory | "";
  onAdded: (task: Task) => void;
}) {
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
    const task = data.tasks.find((t) => t.id === id);
    if (!task || task.status === status) return; // anything can be dropped here, a link from another tab as well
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
      <TaskCard task={task} onMove={(to) => moveTo(task.id, to)} onEdit={readOnly ? undefined : () => show({ id: task.id })} showStatus={view === "date"} />
    );
  const newTask = (status: TaskStatus) => (
    <TaskForm
      today={data.today}
      category={category}
      pending={add.isPending}
      error={add.error?.message ?? null}
      onSubmit={(input) =>
        add.mutate(
          { ...input, status },
          {
            onSuccess: ({ task }) => {
              setLanded(task.id);
              show(null);
              onAdded(task);
            },
          },
        )
      }
      onCancel={() => show(null)}
    />
  );
  const tasks = matching(data.tasks, search, category);
  const filtered = search.trim() !== "" || category !== "";
  const failed = move.error ?? remove.error;
  if (view === "date") {
    const groups = byDate(tasks);
    return (
      <div className="space-y-6">
        {failed && <ErrorState message={`That change was not saved: ${failed.message}`} />}
        {open && "at" in open && <div className="max-w-xl">{newTask(open.at)}</div>}
        {groups.length === 0 && <p className="py-3 text-sm text-ink-200">{filtered ? "No open task matches." : "Nothing to do."}</p>}
        {groups.map((g, i) => (
          <section key={g.label} aria-label={g.label} className="rise-in" style={{ animationDelay: `${i * 60}ms` }}>
            <h2 className={`mb-2 text-base font-semibold ${g.label === "Overdue" ? "text-red-300" : "text-ink-100"}`}>
              {g.label} <span className="tabular ml-1 text-sm font-normal text-ink-200">{g.tasks.length}</span>
            </h2>
            <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3 md:items-start">
              {g.tasks.map((task) => (
                <li key={task.id} className="min-w-0">
                  {card(task)}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    );
  }
  return (
    <>
      {failed && <ErrorState message={`That change was not saved: ${failed.message}`} />}
      <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
        {COLUMNS.map((c, i) => {
          const rows = inColumn(tasks, c.status);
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
                {open && "at" in open && open.at === c.status && <li>{newTask(c.status)}</li>}
                {shown.map((task) => (
                  <li key={task.id} className={landed === task.id ? "rise-in" : ""}>
                    {card(task)}
                  </li>
                ))}
              </ul>
              {rows.length === 0 && !(open && "at" in open && open.at === c.status) && (
                <p className="px-1 py-3 text-sm text-ink-300">
                  {filtered ? "No match here." : c.status === "todo" ? "Nothing waiting." : c.status === "doing" ? "Nothing started." : "Nothing finished yet."}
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
  const [view, setView] = useState<View>(readView);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<TaskCategory | "">("");
  const choose = (next: View) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      /* storage is blocked: the choice lasts for this visit */
    }
  };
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
      {data && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-0 flex-[1_1_180px] sm:max-w-sm">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks"
              aria-label="Search tasks"
              className={`${FIELD} w-full pl-9 pr-3`}
            />
          </label>
          <select value={category} onChange={(e) => setCategory(e.target.value as TaskCategory | "")} aria-label="Show category" className={`${FIELD} px-3`}>
            <option value="">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <div role="group" aria-label="View" className="ml-auto flex rounded-lg border border-ink-700 bg-ink-900">
            {VIEWS.map((v) => (
              <button
                key={v.value}
                type="button"
                aria-pressed={view === v.value}
                onClick={() => choose(v.value)}
                className={`inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm ${view === v.value ? "confirm-pulse bg-ink-700 text-ink-100" : "text-ink-300 hover:text-ink-100"}`}
              >
                <v.icon size={16} aria-hidden /> {v.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {data ? (
        <Board
          data={data}
          readOnly={readOnly}
          open={open}
          setOpen={setOpen}
          view={view}
          search={search}
          category={category}
          onAdded={(task) => {
            setSearch("");
            if (task.category !== category) setCategory(""); // or the new task would be filtered away at once
          }}
        />
      ) : q.error || q.data ? (
        <ErrorState message={q.error?.message ?? q.data?.error ?? null} onRetry={() => void q.refetch()} />
      ) : (
        <Skeleton className="h-64 w-full" />
      )}
      {!readOnly && (
        // a real page load, not a route: the phone app is a page of its own
        <a href="/add" className="inline-flex min-h-11 items-center gap-2 text-sm text-ink-300 hover:text-ink-100">
          <Smartphone size={16} aria-hidden /> Phone app: add tasks from anywhere, even with no connection
        </a>
      )}
    </main>
  );
}
