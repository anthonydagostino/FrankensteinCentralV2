import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Task, TasksData } from "../api/types";
import { byDate, draftInput, draftOf, inColumn, matching, moved, quickDates, taskCounts, tasksLine } from "../lib/tasks";
import { TasksPage } from "../pages/Tasks";
import { pickNeeds } from "../ui/lib/needs";
import { TasksWidget } from "../widgets/Tasks";
import { envelope, renderWithProviders, testClient } from "./helpers";

const task = (id: number, title: string, over: Partial<Task> = {}): Task => ({
  id,
  title,
  notes: "",
  priority: "medium",
  status: "todo",
  due_date: null,
  due_time: null,
  category: null,
  repeat: null,
  created_at: "2026-11-01T12:00:00Z",
  done_at: null,
  due_state: "none",
  due_label: null,
  days_until: null,
  ...over,
});
const LATE = task(1, "Renew passport", { due_date: "2026-11-10", due_state: "overdue", due_label: "2 days overdue", days_until: -2, priority: "high" });
const DOING = task(2, "Send the lease", { status: "doing", due_date: "2026-11-12", due_state: "today", due_label: "Due today", days_until: 0 });
const DONE = task(3, "Pay the ticket", { status: "done", done_at: "2026-11-12T15:00:00Z" });

const board = (tasks: Task[]): TasksData => ({ tasks, ...taskCounts(tasks), today: "2026-11-12" });
let sent: { url: string; method: string; body: unknown }[] = [];
let tasks: Task[] = [];
let failWith: string | null = null;

beforeEach(() => {
  localStorage.clear();
  sent = [];
  failWith = null;
  tasks = [LATE, DOING, DONE];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (method === "GET") return json(envelope("tasks", board(tasks)));
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    sent.push({ url, method, body });
    if (failWith) return json({ detail: failWith }, 400);
    const id = Number(url.split("/").pop());
    if (method === "POST") {
      const made = task(9, body.title, body);
      tasks = [...tasks, made];
      return json({ ok: true, task: made });
    }
    tasks = method === "DELETE" ? tasks.filter((t) => t.id !== id) : tasks.map((t) => (t.id === id ? { ...t, ...body } : t));
    return json({ ok: true, task: tasks.find((t) => t.id === id) });
  });
});
afterEach(() => vi.unstubAllGlobals());

const open = (ui: React.ReactNode) => {
  const qc = testClient();
  qc.setQueryData(["tasks"], envelope("tasks", board(tasks)));
  return renderWithProviders(ui, qc);
};
const column = (name: string) => within(screen.getByRole("region", { name }));

describe("task helpers", () => {
  it("counts only open tasks and says the pressing part first", () => {
    expect(taskCounts([LATE, DOING, DONE])).toEqual({ open: 2, overdue: 1, due_today: 1 });
    expect(tasksLine(board([LATE, DOING]))).toBe("1 overdue, 1 due today");
    expect(tasksLine(board([task(4, "x")]))).toBe("1 open, nothing due today");
    expect(tasksLine(board([DONE]))).toBe("Nothing to do");
  });
  it("shows a finished task as no longer late, newest finished first", () => {
    const now = moved(LATE, "done");
    expect(now).toMatchObject({ status: "done", due_state: "none", due_label: null });
    expect(inColumn([DONE, now], "done").map((t) => t.id)).toEqual([1, 3]);
    expect(moved(now, "todo").done_at).toBeNull();
  });
  it("offers dates across a month end and drops a time that has no date", () => {
    expect(quickDates("2026-12-31").map((q) => q.date)).toEqual(["2026-12-31", "2027-01-01", "2027-01-07"]);
    expect(draftInput({ ...draftOf(), title: " Call ", due_time: "09:00" })).toEqual({
      title: "Call",
      notes: "",
      priority: "medium",
      due_date: null,
      due_time: null,
      category: null,
      repeat: null,
    });
  });
});

describe("finding tasks", () => {
  it("matches every word in the title or notes, inside a category", () => {
    const list = [task(1, "Fix the gutter", { notes: "Back of the house", category: "home" }), task(2, "House insurance", { category: "money" })];
    expect(matching(list, "house", "").map((t) => t.id)).toEqual([1, 2]);
    expect(matching(list, "gutter HOUSE", "").map((t) => t.id)).toEqual([1]);
    expect(matching(list, "house", "money").map((t) => t.id)).toEqual([2]);
  });
  it("groups open tasks by when they are due and leaves out empty groups", () => {
    const soon = task(5, "Soon", { due_state: "later", days_until: 6 });
    const later = task(6, "Later", { due_state: "later", days_until: 7 });
    expect(byDate([LATE, DOING, DONE, soon, later]).map((g) => [g.label, g.tasks.map((t) => t.id)])).toEqual([
      ["Overdue", [1]],
      ["Today", [2]],
      ["Next 7 days", [5]],
      ["Later", [6]],
    ]);
  });
  it("switches to the date view, remembers it, and filters as you type", () => {
    open(<TasksPage readOnly={false} />);
    fireEvent.click(screen.getByRole("button", { name: "By date" }));
    expect(column("Overdue").getByText("Renew passport")).toBeTruthy();
    expect(localStorage.getItem("fc.tasks.view")).toBe("date");
    fireEvent.change(screen.getByLabelText("Search tasks"), { target: { value: "lease" } });
    expect(screen.queryByText("Renew passport")).toBeNull();
    expect(column("Today").getByText("Send the lease")).toBeTruthy();
  });
  it("starts a new task in the category on show and sends the repeat only with a date", async () => {
    open(<TasksPage readOnly={false} />);
    fireEvent.change(screen.getByLabelText("Show category"), { target: { value: "home" } });
    fireEvent.click(screen.getByRole("button", { name: "New task" }));
    fireEvent.change(screen.getByLabelText("Task"), { target: { value: "Clean the filter" } });
    expect(screen.getByLabelText<HTMLSelectElement>("Repeat").disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    fireEvent.change(screen.getByLabelText("Repeat"), { target: { value: "monthly" } });
    fireEvent.click(screen.getByRole("button", { name: "Add task" }));
    await waitFor(() => expect(sent[0]?.body).toMatchObject({ category: "home", repeat: "monthly", due_date: "2026-11-12" }));
  });
});

describe("the board", () => {
  it("puts each task in its column with its due words", () => {
    open(<TasksPage readOnly={false} />);
    expect(column("To do").getByText("2 days overdue")).toBeTruthy();
    expect(column("In progress").getByText("Send the lease")).toBeTruthy();
    expect(column("Done").getByText("Finished Nov 12")).toBeTruthy();
  });
  it("moves a card on the click", async () => {
    open(<TasksPage readOnly={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Done: Renew passport" }));
    await waitFor(() => expect(column("Done").getByText("Renew passport")).toBeTruthy());
    await waitFor(() => expect(sent).toEqual([{ url: "/api/tasks/1", method: "PATCH", body: { status: "done" } }]));
  });
  it("moves a card by dropping it on another column", async () => {
    open(<TasksPage readOnly={false} />);
    fireEvent.drop(screen.getByRole("region", { name: "In progress" }), { dataTransfer: { getData: () => "1" } });
    await waitFor(() => expect(column("In progress").getByText("Renew passport")).toBeTruthy());
  });
  it("adds a task with a due date to the column whose plus was pressed", async () => {
    open(<TasksPage readOnly={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Add to In progress" }));
    fireEvent.change(screen.getByLabelText("Task"), { target: { value: "Call the bank" } });
    fireEvent.click(screen.getByRole("button", { name: "Tomorrow" }));
    fireEvent.click(screen.getByRole("button", { name: "High" }));
    fireEvent.click(screen.getByRole("button", { name: "Add task" }));
    await waitFor(() =>
      expect(sent[0]?.body).toEqual({
        title: "Call the bank",
        notes: "",
        priority: "high",
        due_date: "2026-11-13",
        due_time: null,
        category: null,
        repeat: null,
        status: "doing",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
    expect(await column("In progress").findByText("Call the bank")).toBeTruthy();
  });
  it("edits in place, keeps the words when a save fails, and asks twice before deleting", async () => {
    open(<TasksPage readOnly={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit Renew passport" }));
    const field = screen.getByLabelText("Task");
    fireEvent.change(field, { target: { value: "Renew the passport" } });
    failWith = "the disk is full";
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Not saved: the disk is full");
    expect((field as HTMLInputElement).value).toBe("Renew the passport");
    failWith = null;
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(sent.filter((s) => s.method === "DELETE")).toHaveLength(0);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Delete for good" })));
    expect(sent.at(-1)).toMatchObject({ url: "/api/tasks/1", method: "DELETE" });
    expect(screen.queryByText("Renew passport")).toBeNull();
  });
  it("lets the kiosk move a task but not add or edit one", () => {
    open(<TasksPage readOnly />);
    expect(screen.queryByRole("button", { name: /New task|Add to|Edit/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Start: Renew passport" })).toBeTruthy();
  });
});

describe("the dashboard card", () => {
  it("finishes a task in place and keeps today's finished ones in reach", async () => {
    open(<TasksWidget readOnly={false} />);
    expect(screen.getByRole("button", { name: "Reopen Pay the ticket" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Finish Renew passport" }));
    await waitFor(() => expect(sent[0]?.body).toEqual({ status: "done" }));
  });
  it("adds with a title and a date, then clears the fields", async () => {
    open(<TasksWidget readOnly={false} />);
    fireEvent.change(screen.getByLabelText("New task"), { target: { value: "Buy stamps" } });
    fireEvent.change(screen.getByLabelText("Due date"), { target: { value: "2026-11-20" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>("New task").value).toBe(""));
    expect(sent[0].body).toEqual({ title: "Buy stamps", due_date: "2026-11-20" });
  });
});

it("Needs you says the tasks once, from the item that can be waved away", () => {
  const needs = pickNeeds(
    [
      {
        id: "a",
        severity: "warning",
        icon: "list-todo",
        title: "Overdue: Pay rent",
        detail: null,
        link: "/tasks",
        source: "tasks",
        time: null,
        dismissable: true,
      },
    ],
    [{ key: "tasks", kind: "action", icon: "list-todo", tone: "warn", title: "Overdue: Pay rent", detail: null, sources: ["tasks"] }],
  );
  expect(needs).toHaveLength(1);
  expect(needs[0]).toMatchObject({ dismissId: "a", action: { label: "Open tasks", to: "/tasks" } });
});

describe("a board that others can reach", () => {
  it("ignores something dropped on it that is not a task", () => {
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["tasks"], envelope("tasks", board(tasks)));
    renderWithProviders(<TasksPage readOnly={false} />, qc);
    fireEvent.drop(screen.getByLabelText("In progress"), { dataTransfer: { getData: () => "https://example.com" } });
    expect(sent).toEqual([]);
  });
  it("takes a move back when the server says no", async () => {
    const qc = testClient({ staleTime: Infinity });
    qc.setQueryData(["tasks"], envelope("tasks", board(tasks)));
    renderWithProviders(<TasksPage readOnly={false} />, qc);
    failWith = "not today";
    fireEvent.drop(screen.getByLabelText("In progress"), { dataTransfer: { getData: () => "1" } });
    expect(await screen.findByText(/not today/)).toBeTruthy();
    await waitFor(() => expect(qc.getQueryData<{ data: TasksData }>(["tasks"])!.data.tasks.find((t) => t.id === 1)!.status).toBe("todo"));
  });
});
