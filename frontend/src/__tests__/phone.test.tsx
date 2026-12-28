import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dueWords } from "../phone/due";
import { Outbox } from "../phone/outbox";
import { PhoneApp } from "../phone/PhoneApp";
import type { TaskInput } from "../api/types";

const input = (title: string): TaskInput => ({ title, notes: "", priority: "medium", due_date: null, due_time: null, category: null, repeat: null });
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
type Handler = (url: string, method: string, body: Record<string, unknown>) => Response | Promise<Response>;

/** A small dashboard: it keeps tasks by client_id the way the real one does. */
function dashboard() {
  const tasks: Record<string, unknown>[] = [];
  const handler: Handler = (url, method, body) => {
    if (url === "/api/tasks" && method === "POST") {
      let task = tasks.find((t) => t.client_id === body.client_id);
      if (!task) tasks.push((task = { ...body, id: tasks.length + 1, status: "todo" }));
      return answer({ task });
    }
    if (method === "PATCH") {
      const task = tasks.find((t) => url.endsWith(`/${t.id}`));
      return task ? answer({ task: Object.assign(task, body) }) : answer({ detail: "No such task" }, 404);
    }
    return url === "/api/tasks" ? answer({ data: { tasks } }) : answer({ ok: true });
  };
  return { tasks, handler };
}
let net: Handler;
const offline: Handler = () => Promise.reject(new TypeError("Failed to fetch"));

beforeEach(() => {
  localStorage.clear();
  net = offline;
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
    Promise.resolve(net(url, init?.method ?? "GET", init?.body ? JSON.parse(String(init.body)) : {})),
  );
});

describe("the phone's outbox", () => {
  it("keeps a task through being offline and a restart, then sends it once", async () => {
    const first = new Outbox();
    first.add(input("Call the bank"));
    await first.sync();
    expect(first.snapshot().phase).toBe("offline");
    const { tasks, handler } = dashboard();
    net = handler;
    const later = new Outbox();
    expect(later.snapshot().box.adds).toHaveLength(1);
    await later.sync();
    await later.sync();
    expect(tasks.map((t) => t.title)).toEqual(["Call the bank"]);
    expect(later.snapshot().box.adds).toHaveLength(0);
    expect(later.snapshot().phase).toBe("idle");
  });

  it("does not make a second task when the answer was lost on the way back", async () => {
    const { tasks, handler } = dashboard();
    net = async (url, method, body) => {
      await handler(url, method, body);
      throw new TypeError("connection lost");
    };
    const box = new Outbox();
    box.add(input("Buy milk"));
    await box.sync();
    expect(box.snapshot().box.adds).toHaveLength(1);
    net = handler;
    await box.sync();
    expect(tasks).toHaveLength(1);
    expect(box.snapshot().box.adds).toHaveLength(0);
  });

  it("keeps everything when signed out, and when a hotel page answers instead of the dashboard", async () => {
    const box = new Outbox();
    net = () => answer({ detail: "Not authenticated" }, 401);
    box.add(input("One"));
    await box.sync();
    expect(box.snapshot().phase).toBe("signin");
    net = () => new Response("<html>Welcome to the hotel</html>", { status: 200 });
    await box.sync();
    expect(box.snapshot().phase).toBe("offline");
    expect(box.snapshot().box.adds).toHaveLength(1);
  });

  it("marks a task the dashboard refuses and still sends the next one", async () => {
    const { tasks, handler } = dashboard();
    net = (url, method, body) => (method === "POST" && body.title === "Bad" ? answer({ detail: "That is not a date" }, 400) : handler(url, method, body));
    const box = new Outbox();
    box.add(input("Bad"));
    box.add(input("Good"));
    await box.sync();
    await box.sync();
    expect(tasks.map((t) => t.title)).toEqual(["Good"]);
    expect(box.snapshot().box.adds.map((a) => a.refused)).toEqual(["That is not a date"]);
  });

  it("finishes a task offline and sends that later, also when it was deleted meanwhile", async () => {
    const { tasks, handler } = dashboard();
    net = handler;
    const box = new Outbox();
    box.add(input("One"));
    await box.sync();
    await box.sync();
    net = offline;
    box.move(1, "done");
    box.move(99, "done");
    await box.sync();
    expect(Outbox.waiting(box.snapshot().box)).toBe(2);
    net = handler;
    await box.sync();
    expect(tasks[0].status).toBe("done");
    expect(Outbox.waiting(box.snapshot().box)).toBe(0);
    expect(box.snapshot().box.tasks).toHaveLength(0);
  });

  it("does not lose what another open tab added", async () => {
    const a = new Outbox();
    const b = new Outbox();
    a.add(input("From a"));
    b.add(input("From b"));
    await Promise.all([a.sync(), b.sync()]);
    expect(new Outbox().snapshot().box.adds.map((x) => x.input.title)).toEqual(["From a", "From b"]);
  });
});

describe("the phone app", () => {
  it("adds offline, says where it is, and clears for the next one", async () => {
    render(<PhoneApp outbox={new Outbox()} />);
    const title = screen.getByLabelText("Task") as HTMLInputElement;
    fireEvent.change(title, { target: { value: "Renew passport" } });
    await act(async () => fireEvent.submit(title.form!));
    expect(title.value).toBe("");
    expect(screen.getByText("Renew passport")).toBeTruthy();
    expect((await screen.findByRole("status")).textContent).toContain("1 saved on this phone");
  });

  it("keeps the words in the field when the phone will not store them", async () => {
    const full = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } } as unknown as Storage; // prettier-ignore
    render(<PhoneApp outbox={new Outbox(full)} />);
    const title = screen.getByLabelText("Task") as HTMLInputElement;
    fireEvent.change(title, { target: { value: "Renew passport" } });
    await act(async () => fireEvent.submit(title.form!));
    expect(title.value).toBe("Renew passport");
    expect(screen.getByRole("alert").textContent).toContain("Not saved");
  });

  it("works out due words on the phone, in New York time", () => {
    const now = new Date("2026-12-25T03:00:00Z"); // still the 24th in New York, 10 PM
    const words = (due_date: string | null, due_time: string | null = null) => dueWords({ due_date, due_time }, now);
    expect(words(null)).toBeNull();
    expect(words("2026-12-23")).toEqual({ text: "1 day overdue", late: true });
    expect(words("2026-12-24", "17:00")).toEqual({ text: "Today, 5 PM", late: true });
    expect(words("2026-12-24", "23:30")).toEqual({ text: "Today, 11:30 PM", late: false });
    expect(words("2026-12-25")?.text).toBe("Tomorrow");
    expect(words("2026-12-28")?.text).toBe("Monday");
    expect(words("2027-01-15")?.text).toBe("Jan 15");
  });
});

describe("signing in on the phone", () => {
  const signedOut: Handler = (url) => (url === "/api/auth/login" ? answer({ ok: true }) : answer({ detail: "Sign in" }, 401));

  it("does not take the form away while a sync runs behind it", async () => {
    net = signedOut;
    const outbox = new Outbox();
    outbox.add(input("Call the bank"));
    await outbox.sync();
    render(<PhoneApp outbox={outbox} />);
    const password = await screen.findByLabelText<HTMLInputElement>("Password");
    fireEvent.change(password, { target: { value: "half a pass" } });
    let release = () => {};
    net = () => new Promise((resolve) => (release = () => resolve(answer({ detail: "Sign in" }, 401))));
    let running: Promise<void> = Promise.resolve();
    await act(async () => void (running = outbox.sync()));
    expect(screen.getByLabelText<HTMLInputElement>("Password").value).toBe("half a pass");
    await act(async () => {
      release();
      net = signedOut;
      await running;
    });
    expect(screen.getByLabelText<HTMLInputElement>("Password").value).toBe("half a pass");
  });

  it("says so when the browser does not keep the sign-in, and can be tried again", async () => {
    net = signedOut;
    const outbox = new Outbox();
    await outbox.sync();
    render(<PhoneApp outbox={outbox} />);
    fireEvent.change(await screen.findByLabelText("Password"), { target: { value: "right" } });
    await act(async () => fireEvent.submit(screen.getByLabelText("Sign in")));
    expect((await screen.findByRole("alert")).textContent).toContain("did not keep the sign-in");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Sign in" }).disabled).toBe(false);
  });
});

it("a finished task stays finished when the list cannot be read afterwards", async () => {
  const { handler } = dashboard();
  net = handler;
  const outbox = new Outbox();
  outbox.add(input("Call the bank"));
  await outbox.sync();
  const [made] = outbox.snapshot().box.tasks;
  net = (url, method, body) => (method === "PATCH" ? handler(url, method, body) : offline(url, method, body));
  outbox.move(made.id, "done");
  await outbox.sync();
  expect(outbox.snapshot().box.moves).toEqual({});
  expect(outbox.snapshot().box.tasks).toEqual([]);
});
