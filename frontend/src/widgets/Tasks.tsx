import { Check, ListTodo, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useTaskMutations, useTasks } from "../api/hooks";
import type { Task, TasksData } from "../api/types";
import { Card } from "../components/Card";
import { doneOn, dueClass, priorityOf, tasksLine } from "../lib/tasks";

const SHOWN = 5;
const FIELD =
  "h-11 min-w-0 rounded-lg border border-ink-700 bg-ink-900 px-3 text-sm text-ink-200 placeholder:text-ink-400 focus:border-accent/60 focus:outline-none";

function Row({ task, pulsed, onToggle }: { task: Task; pulsed: boolean; onToggle: () => void }) {
  const done = task.status === "done";
  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={done}
        aria-label={`${done ? "Reopen" : "Finish"} ${task.title}`}
        className="flex min-h-11 w-full items-center gap-3 rounded-lg bg-ink-800/50 px-3 py-1.5 text-left hover:bg-ink-700/60"
      >
        <span
          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${done ? "border-accent bg-accent/25 text-accent" : "border-ink-400"} ${pulsed ? "confirm-pulse" : ""}`}
        >
          {done && (
            <span className="icon-in inline-flex">
              <Check size={14} />
            </span>
          )}
        </span>
        <span className={`min-w-0 flex-1 truncate text-sm ${done ? "text-ink-400 line-through" : "text-ink-100"}`}>{task.title}</span>
        {!done && task.priority === "high" && <span className={`shrink-0 rounded-md border px-1.5 py-0.5 text-xs ${priorityOf("high").chip}`}>High</span>}
        {task.due_label && <span className={`shrink-0 text-xs ${dueClass(task)}`}>{task.due_label}</span>}
      </button>
    </li>
  );
}

function Body({ data, readOnly }: { data: TasksData; readOnly: boolean }) {
  const { move, add } = useTaskMutations();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [pulsed, setPulsed] = useState<number | null>(null);
  const open = data.tasks.filter((t) => t.status !== "done");
  // what was finished today stays in view, so a wrong tap is undone in the same place
  const rows = [...open.slice(0, SHOWN), ...data.tasks.filter((t) => doneOn(t, data.today)).slice(0, 3)];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || add.isPending) return;
    add.mutate(
      { title: title.trim(), due_date: due || null },
      {
        onSuccess: () => {
          setTitle("");
          setDue("");
        },
      },
    );
  };
  return (
    <div className="space-y-3">
      <p className={`text-sm ${data.overdue ? "text-red-300" : "text-ink-300"}`}>{tasksLine(data)}</p>
      {rows.length > 0 && (
        <ul className="space-y-1.5">
          {rows.map((task) => (
            <Row
              key={task.id}
              task={task}
              pulsed={pulsed === task.id}
              onToggle={() => {
                setPulsed(task.id);
                move.mutate({ id: task.id, status: task.status === "done" ? "todo" : "done" });
              }}
            />
          ))}
        </ul>
      )}
      {open.length > SHOWN && <p className="text-xs text-ink-300">and {open.length - SHOWN} more on the board</p>}
      {!readOnly && (
        <form onSubmit={submit} className="flex flex-wrap gap-2" aria-label="Add a task">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={120}
            placeholder="Add something you need to do"
            aria-label="New task"
            className={`${FIELD} flex-[1_1_200px]`}
          />
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" className={`${FIELD} flex-1 sm:flex-none`} />
          <button
            type="submit"
            disabled={!title.trim() || add.isPending}
            className="inline-flex h-11 items-center gap-1 rounded-lg border border-ink-700 px-3 text-sm text-ink-200 hover:border-accent/50 disabled:opacity-40"
          >
            <Plus size={16} aria-hidden /> Add
          </button>
          {add.error && (
            <p role="alert" className="w-full text-sm text-red-300">
              Not saved: {add.error.message}
            </p>
          )}
        </form>
      )}
    </div>
  );
}

/** What is due next, a quick way to add something, and the door to the board. */
export function TasksWidget({ readOnly }: { readOnly: boolean }) {
  const q = useTasks();
  return (
    <Card
      title="Tasks"
      icon={<ListTodo size={16} />}
      query={q}
      actions={
        <Link to="/tasks" className="-my-2 inline-flex min-h-10 items-center rounded-lg px-2 text-xs text-ink-300 hover:bg-ink-700 hover:text-ink-100">
          Open board
        </Link>
      }
    >
      {(d) => <Body data={d} readOnly={readOnly} />}
    </Card>
  );
}
