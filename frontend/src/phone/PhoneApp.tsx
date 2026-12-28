import { Check, ChevronDown, CloudOff, CloudUpload, LayoutGrid, Plus, RefreshCw, Share, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import type { TaskCategory, TaskInput, TaskRepeat } from "../api/types";
import { CATEGORIES, categoryOf, draftInput, draftOf, PRIORITIES, quickDates, REPEATS, type TaskDraft } from "../lib/tasks";
import { useNow } from "../lib/useNow";
import { dueWords, todayIn } from "./due";
import { Outbox, type Snapshot } from "./outbox";

const REFRESH_MS = 60_000;
const FIELD =
  "min-h-12 w-full min-w-0 rounded-lg border border-ink-600 bg-ink-900 px-3 text-base text-ink-100 placeholder:text-ink-300 focus:border-accent/60 focus:outline-none";
const pill = (on: boolean) =>
  `min-h-11 rounded-lg border px-3 text-base ${on ? "confirm-pulse border-accent/60 bg-accent/15 text-ink-100" : "border-ink-600 text-ink-200"}`;

/** Opened from the home screen icon rather than in a browser tab. */
const installed = () => window.matchMedia?.("(display-mode: standalone)")?.matches || (navigator as { standalone?: boolean }).standalone === true;

function statusLine({ box, phase }: Snapshot): { text: string; icon: typeof Check; tone: string } {
  const n = Outbox.waiting(box);
  const things = `${n} saved on this phone`;
  if (phase === "signin") return { text: n ? `${things}, sign in to send` : "Sign in to see your tasks", icon: CloudOff, tone: "text-amber-300" };
  if (phase === "sending") return { text: "Sending", icon: CloudUpload, tone: "text-ink-200" };
  if (phase === "offline") return { text: n ? `${things}, not sent yet` : "Dashboard out of reach", icon: CloudOff, tone: "text-amber-300" };
  if (n) return { text: things, icon: CloudUpload, tone: "text-ink-200" };
  return { text: box.synced_at ? "Everything is on the dashboard" : "Connecting", icon: Check, tone: "text-ink-200" };
}

/** A title, a date in one tap, and the rest folded away. It clears itself so the next thing can be typed at once. */
function AddForm({ today, onAdd }: { today: string; onAdd: (input: TaskInput) => void }) {
  const [d, setD] = useState<TaskDraft>(draftOf);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const title = useRef<HTMLInputElement>(null);
  const set = (change: Partial<TaskDraft>) => setD((prev) => ({ ...prev, ...change }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!d.title.trim()) return;
    try {
      onAdd(draftInput(d));
    } catch {
      setFailed(true); // the phone would not store it, so the words stay in the field
      return;
    }
    setFailed(false);
    setD(draftOf());
    setMore(false);
    title.current?.focus();
  };
  return (
    <form onSubmit={submit} aria-label="Add a task" className="space-y-3">
      <input
        ref={title}
        value={d.title}
        onChange={(e) => set({ title: e.target.value })}
        maxLength={120}
        enterKeyHint="done"
        placeholder="What do you need to do?"
        aria-label="Task"
        className={`${FIELD} min-h-14 text-lg`}
      />
      <div role="group" aria-label="Due" className="flex flex-wrap gap-2">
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
      <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="flex min-h-11 items-center gap-2 text-base text-ink-200">
        <ChevronDown size={18} aria-hidden className={`transition-transform motion-reduce:transition-none ${more ? "rotate-180" : ""}`} />
        {more ? "Fewer options" : "Another date, time, priority and more"}
      </button>
      {more && (
        <div className="space-y-3">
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
          <div role="group" aria-label="Priority" className="grid grid-cols-3 gap-2">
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
          <div className="grid grid-cols-2 gap-2">
            <select value={d.category} onChange={(e) => set({ category: e.target.value as TaskCategory | "" })} aria-label="Category" className={FIELD}>
              <option value="">No category</option>
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <select
              value={d.due_date ? d.repeat : ""}
              onChange={(e) => set({ repeat: e.target.value as TaskRepeat | "" })}
              disabled={!d.due_date}
              aria-label="Repeat"
              className={`${FIELD} disabled:opacity-40`}
            >
              <option value="">Once</option>
              {REPEATS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <textarea
            value={d.notes}
            onChange={(e) => set({ notes: e.target.value })}
            maxLength={1000}
            rows={2}
            placeholder="Notes"
            aria-label="Notes"
            className={`${FIELD} py-2`}
          />
        </div>
      )}
      {failed && (
        <p role="alert" className="text-base text-red-300">
          Not saved: this phone would not store it. Free some space, or turn off private browsing.
        </p>
      )}
      <button
        type="submit"
        disabled={!d.title.trim()}
        className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-base font-semibold text-ink-950 disabled:opacity-40"
      >
        <Plus size={20} aria-hidden /> Add
      </button>
    </form>
  );
}

function SignIn({ onSignIn }: { onSignIn: (password: string) => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onSignIn(password);
    } catch (err) {
      setError(err instanceof Error && err.name === "Error" ? err.message : "The dashboard could not be reached");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => void submit(e)} aria-label="Sign in" className="space-y-2 rounded-xl border border-amber-500/40 p-3">
      <p className="text-base text-ink-100">Sign in with your dashboard password. What you add is kept here until then.</p>
      <div className="flex gap-2">
        <input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-label="Password"
          className={FIELD}
        />
        <button
          type="submit"
          disabled={!password || busy}
          className="min-h-12 shrink-0 rounded-lg bg-accent px-4 text-base font-semibold text-ink-950 disabled:opacity-40"
        >
          Sign in
        </button>
      </div>
      {error && (
        <p role="alert" className="text-base text-red-300">
          {error}
        </p>
      )}
    </form>
  );
}

/** How to put it on the phone, shown only in a browser tab. Offline use needs the secure address. */
function Install() {
  return (
    <aside aria-label="Put this on your phone" className="space-y-1 rounded-xl border border-ink-600 p-3 text-base text-ink-200">
      {window.isSecureContext ? (
        <p>
          Put this on your phone: open this page in Safari, press Share <Share size={16} className="inline" aria-hidden />, then Add to Home Screen. Open it
          once from there and sign in, and it works without a connection.
        </p>
      ) : (
        <p>
          This address works only while you are connected. To keep the app on your phone, open the dashboard's https address from Tailscale and go to /add
          there.
        </p>
      )}
    </aside>
  );
}

export function PhoneApp({ outbox }: { outbox: Outbox }) {
  const state = useSyncExternalStore(outbox.subscribe, outbox.snapshot);
  const now = useNow(REFRESH_MS);
  const [pulsed, setPulsed] = useState<number | null>(null);
  useEffect(() => {
    const go = () => {
      if (document.visibilityState === "visible") void outbox.sync();
    };
    go();
    const timer = setInterval(go, REFRESH_MS);
    window.addEventListener("online", go);
    window.addEventListener("pageshow", go);
    document.addEventListener("visibilitychange", go);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", go);
      window.removeEventListener("pageshow", go);
      document.removeEventListener("visibilitychange", go);
    };
  }, [outbox]);
  const { box, phase } = state;
  const status = statusLine(state);
  const open = [...box.tasks].sort(
    (a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || (a.due_time ?? "99").localeCompare(b.due_time ?? "99"),
  );
  return (
    <main
      className="mx-auto max-w-lg space-y-5 px-4"
      style={{ paddingTop: "max(env(safe-area-inset-top), 12px)", paddingBottom: "max(env(safe-area-inset-bottom), 24px)" }}
    >
      <header className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-ink-100">Tasks</h1>
          <p role="status" className={`flex items-center gap-1.5 text-sm ${status.tone}`}>
            <status.icon key={status.text} size={15} aria-hidden className="icon-in shrink-0" /> {status.text}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void outbox.sync()}
          aria-label="Sync now"
          className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-200 active:bg-ink-700"
        >
          <RefreshCw size={20} aria-hidden />
        </button>
        <a
          href="/tasks"
          aria-label="Open the dashboard"
          className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-200 active:bg-ink-700"
        >
          <LayoutGrid size={20} aria-hidden />
        </a>
      </header>

      <AddForm today={todayIn(now)} onAdd={(input) => outbox.add(input)} />
      {phase === "signin" && <SignIn onSignIn={(p) => outbox.signIn(p)} />}

      {box.adds.length > 0 && (
        <section aria-labelledby="waiting-title">
          <h2 id="waiting-title" className="mb-2 text-base font-semibold text-ink-100">
            Waiting to send
          </h2>
          <ul className="space-y-2">
            {box.adds.map((a) => (
              <li key={a.client_id} className="rise-in flex items-center gap-2 rounded-lg border border-dashed border-ink-500 py-1 pl-3 pr-1">
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-base text-ink-100">{a.input.title}</span>
                  {a.refused ? (
                    <span className="block text-sm text-red-300">The dashboard would not take it: {a.refused}</span>
                  ) : (
                    dueWords(a.input, now) && <span className="block text-sm text-ink-200">{dueWords(a.input, now)?.text}</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => outbox.drop(a.client_id)}
                  aria-label={`Remove ${a.input.title}`}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-200 active:bg-ink-700"
                >
                  <X size={18} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {open.length > 0 && (
        <section aria-labelledby="open-title">
          <h2 id="open-title" className="mb-2 text-base font-semibold text-ink-100">
            To do
          </h2>
          <ul className="space-y-2">
            {open.map((t) => {
              const done = box.moves[t.id] === "done";
              const due = dueWords(t, now);
              const category = categoryOf(t.category);
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    aria-pressed={done}
                    onClick={() => {
                      setPulsed(t.id);
                      outbox.move(t.id, done ? t.status : "done");
                    }}
                    className={`flex min-h-12 w-full items-center gap-3 rounded-lg border border-l-4 border-ink-700 bg-ink-900 px-3 py-2 text-left ${category?.stripe ?? "border-l-ink-600"}`}
                  >
                    <span
                      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${done ? "border-accent bg-accent/25 text-accent" : "border-ink-300"} ${pulsed === t.id ? "confirm-pulse" : ""}`}
                    >
                      {done && <Check size={16} aria-hidden className="icon-in" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="sr-only">{done ? "Reopen " : "Finish "}</span>
                      <span className={`block break-words text-base ${done ? "text-ink-300 line-through" : "text-ink-100"}`}>{t.title}</span>
                      {due && !done && <span className={`block text-sm ${due.late ? "text-red-300" : "text-ink-200"}`}>{due.text}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {!installed() && <Install />}
    </main>
  );
}
