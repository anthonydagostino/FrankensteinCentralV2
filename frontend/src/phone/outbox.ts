import type { Task, TaskInput, TasksData, TaskStatus } from "../api/types";

/**
 * The phone app's memory. Everything typed is written to the phone first and sent second, so nothing depends on a
 * connection. An item leaves the phone only once the dashboard has answered with the task it made; an answer lost on
 * the way means it is sent again under the same `client_id`, and the dashboard does not make a second one.
 */
export interface Waiting {
  client_id: string;
  input: TaskInput;
  /** Why the dashboard would not take it, when it said no for good. */
  refused?: string;
}
export interface Box {
  adds: Waiting[];
  /** Tasks finished or reopened here and not sent yet: the task's id and where it goes. */
  moves: Record<string, TaskStatus>;
  /** The open tasks as of the last contact, to read without a connection. */
  tasks: Task[];
  synced_at: string | null;
  renewed_at: string | null;
}
export type Phase = "idle" | "sending" | "offline" | "signin";
export interface Snapshot {
  box: Box;
  phase: Phase;
}

const KEY = "fc.phone.v1";
const TIMEOUT_MS = 8_000; // with Tailscale off a request hangs rather than fails
const DAY_MS = 24 * 60 * 60 * 1000;
const EMPTY: Box = { adds: [], moves: {}, tasks: [], synced_at: null, renewed_at: null };

class Refused extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** One request. Throws Refused when the dashboard answered no, and a plain error when it could not be reached. */
async function call<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method,
      credentials: "same-origin",
      headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: stop.signal,
    });
    // a page that is not JSON came from something between here and the dashboard, so this throws and counts as offline
    const data = (await response.json()) as T & { detail?: unknown };
    if (!response.ok) throw new Refused(response.status, typeof data.detail === "string" ? data.detail : "The dashboard said no");
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/** randomUUID exists only on a secure page, and the plain address at home is not one. */
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");

export class Outbox {
  private state: Snapshot;
  private listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private again = false;

  constructor(private storage: Storage = localStorage) {
    this.state = { box: this.read(), phase: "idle" };
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  snapshot = () => this.state;

  /** How many things have not reached the dashboard yet. */
  static waiting = (box: Box) => box.adds.length + Object.keys(box.moves).length;

  private read(): Box {
    try {
      return { ...EMPTY, ...(JSON.parse(this.storage.getItem(KEY) ?? "{}") as Partial<Box>) };
    } catch {
      return EMPTY;
    }
  }
  /** Write to the phone first; the screen only shows what is really kept. Throws when the phone will not store it. */
  private change(fn: (box: Box) => Partial<Box>) {
    const kept = this.read(); // not the copy in memory: a second open tab may have added something since
    const box = { ...kept, ...fn(kept) };
    this.storage.setItem(KEY, JSON.stringify(box));
    this.show({ box });
  }
  private show(next: Partial<Snapshot>) {
    this.state = { ...this.state, ...next };
    this.listeners.forEach((fn) => fn());
  }

  add(input: TaskInput) {
    this.change((b) => ({ adds: [...b.adds, { client_id: newId(), input }] }));
    void this.sync();
  }
  /** Take back something that has not been sent. */
  drop(clientId: string) {
    this.change((b) => ({ adds: b.adds.filter((a) => a.client_id !== clientId) }));
  }
  move(id: number, status: TaskStatus) {
    this.change((b) => ({ moves: { ...b.moves, [id]: status } }));
    void this.sync();
  }
  async signIn(password: string) {
    await call("/api/auth/login", "POST", { password });
    await this.sync();
    if (this.state.phase === "signin") throw new Error("The password is right, but this browser did not keep the sign-in. Check that it allows cookies.");
  }

  /** Send what waits, then read the list. Safe to call at any time: one runs at a time, and a call meanwhile runs after. */
  sync(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    const all = async () => {
      do {
        this.again = false;
        await this.run();
      } while (this.again);
      this.running = null;
    };
    this.running = all();
    return this.running;
  }

  private async run() {
    // while it asks for the password it keeps asking: the form must not come and go under someone typing
    if (Outbox.waiting(this.state.box) > 0 && this.state.phase !== "signin") this.show({ phase: "sending" });
    try {
      for (const item of this.state.box.adds.filter((a) => !a.refused)) await this.sendAdd(item);
      for (const [id, status] of Object.entries(this.state.box.moves)) await this.sendMove(id, status);
      const { data } = await call<{ data: TasksData }>("/api/tasks");
      this.change(() => ({ tasks: data.tasks.filter((t) => t.status !== "done"), synced_at: new Date().toISOString() }));
      if (Date.now() - Date.parse(this.state.box.renewed_at ?? "1970-01-01") > DAY_MS) {
        await call("/api/auth/renew", "POST");
        this.change(() => ({ renewed_at: new Date().toISOString() }));
      }
      this.show({ phase: "idle" });
    } catch (error) {
      this.show({ phase: error instanceof Refused && (error.status === 401 || error.status === 403) ? "signin" : "offline" });
    }
  }

  private async sendAdd(item: Waiting) {
    // taken back while the ones before it were being sent
    if (!this.state.box.adds.some((a) => a.client_id === item.client_id)) return;
    try {
      const { task } = await call<{ task: Task }>("/api/tasks", "POST", { ...item.input, client_id: item.client_id });
      if (!task?.id) throw new Error("no task in the answer");
      this.change((b) => ({ adds: b.adds.filter((a) => a.client_id !== item.client_id), tasks: [...b.tasks.filter((t) => t.id !== task.id), task] }));
    } catch (error) {
      if (!(error instanceof Refused) || (error.status !== 400 && error.status !== 422)) throw error;
      this.change((b) => ({ adds: b.adds.map((a) => (a.client_id === item.client_id ? { ...a, refused: error.message } : a)) }));
    }
  }

  private async sendMove(id: string, status: TaskStatus) {
    let task: Task | null = null;
    try {
      ({ task } = await call<{ task: Task }>(`/api/tasks/${id}`, "PATCH", { status }));
    } catch (error) {
      if (!(error instanceof Refused) || error.status !== 404) throw error; // 404: deleted on the dashboard, nothing left to move
    }
    this.change((b) => {
      if (b.moves[id] !== status) return {}; // changed again while this was on its way: that one still has to go
      const moves = { ...b.moves };
      delete moves[id];
      // the list as well: if it cannot be read again now, the task must not come back as not done
      const others = b.tasks.filter((t) => t.id !== Number(id));
      return { moves, tasks: task && task.status !== "done" ? [...others, task] : others };
    });
  }
}
