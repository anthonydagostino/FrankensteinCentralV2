import { Bot, Send, Square, SquarePen } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { useLlm } from "../api/hooks";
import { ErrorState, SetupHint, Skeleton } from "../components/Card";
import { applyEvent, historyForModel, loadChat, saveChat, streamChat, type ChatMessage } from "../lib/chat";
import { PANEL_CLASS } from "../lib/ui";

const MODEL_KEY = "fc.chat.model";

function readModel(): string | null {
  try {
    return localStorage.getItem(MODEL_KEY);
  } catch {
    return null;
  }
}

/** Memoized: while a reply streams in, only its own bubble is redrawn. */
const Bubble = memo(function Bubble({ message, waiting }: { message: ChatMessage; waiting: boolean }) {
  const mine = message.role === "user";
  const s = message.stats;
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] rounded-xl px-3 py-2 text-sm leading-relaxed ${
          mine ? "bg-accent/15 text-ink-200" : "border border-ink-700 bg-ink-800/60 text-ink-200"
        }`}
      >
        {waiting && !message.content ? (
          <span className="text-ink-400" aria-live="polite">
            Thinking (the first reply after a few idle minutes waits about 10 seconds for the model to load)
          </span>
        ) : (
          <div className="whitespace-pre-wrap break-words">{message.content}</div>
        )}
        {message.error && <div className="mt-1 text-xs text-red-300">{message.error}</div>}
        {s && (
          <div className="mt-1 text-[11px] text-ink-500">
            {s.tokens} tokens in {s.seconds}s{s.tokens_per_second ? `, ${s.tokens_per_second} per second` : ""}
          </div>
        )}
      </div>
    </div>
  );
});

export function ChatPage() {
  const status = useLlm();
  const [messages, setMessages] = useState<ChatMessage[]>(loadChat);
  const [draft, setDraft] = useState("");
  const [model, setModel] = useState<string | null>(readModel);
  const [streaming, setStreaming] = useState(false);
  const [pulse, setPulse] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const list = useRef<HTMLDivElement | null>(null);

  // Saved when a message is sent, when the reply ends, and when the page goes away, not on every streamed word.
  // Leaving saves only a reply cut off part way: an idle tab must not put its old copy over what another tab wrote.
  const unsaved = useRef<ChatMessage[] | null>(null);
  useEffect(() => {
    unsaved.current = streaming && messages.at(-1)?.content !== "" ? messages : null;
    if (!unsaved.current) saveChat(messages);
  }, [messages, streaming]);
  useEffect(() => {
    const save = () => {
      if (unsaved.current) saveChat(unsaved.current);
    };
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      save();
      abort.current?.abort();
    };
  }, []);
  // Follow the reply as it streams, unless the reader scrolled up to read something earlier.
  // Whether they did is read when they scroll: after a tall message arrives it is too late to tell.
  const following = useRef(true);
  const onScroll = () => {
    const el = list.current;
    if (el) following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };
  useEffect(() => {
    const el = list.current;
    if (el && following.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const env = status.data;
  const data = env?.data;
  const models = data?.models.length ? data.models : data ? [data.model] : [];
  const active = model && models.includes(model) ? model : (data?.model ?? undefined);

  const updateReply = (fn: (reply: ChatMessage) => ChatMessage) =>
    // After "New chat" during a reply the list is empty, and the late events have nowhere to go.
    setMessages((prev) => (prev.at(-1)?.role === "assistant" ? [...prev.slice(0, -1), fn(prev[prev.length - 1])] : prev));

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || streaming) return;
    following.current = true;
    setPulse((n) => n + 1);
    const history = historyForModel([...messages, { role: "user", content: text }]);
    setMessages((prev) => [...prev, { role: "user", content: text }, { role: "assistant", content: "" }]);
    setDraft("");
    setStreaming(true);
    const controller = new AbortController();
    abort.current = controller;
    try {
      await streamChat(history, active, (event) => updateReply((r) => applyEvent(r, event)), controller.signal);
    } catch (err) {
      const stopped = controller.signal.aborted;
      updateReply((r) => ({ ...r, error: stopped ? "Stopped" : `Could not reach the model: ${(err as Error).message}` }));
    } finally {
      abort.current = null;
      setStreaming(false);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) void send(e);
  };

  const newChat = () => {
    abort.current?.abort();
    setMessages([]);
    setPulse((n) => n + 1);
  };

  let notice: string | null = null;
  if (env?.status === "error" || env?.status === "degraded") notice = env.error;
  else if (data?.mocked) notice = "Mock mode: replies are canned. Set MOCK_LLM=false to talk to the real model.";

  let body;
  if (status.error && !env) body = <ErrorState message={status.error.message} onRetry={() => status.refetch()} />;
  else if (!env)
    body = (
      <div className="space-y-2 p-4" aria-busy="true">
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  else if (env.status === "disabled")
    body = (
      <div className="p-4">
        <SetupHint title="Local LLM" vars={env.setup_hint} />
      </div>
    );
  else
    body = (
      <>
        {notice && <div className="mx-4 mt-3 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-xs text-amber-200">{notice}</div>}
        <div ref={list} onScroll={onScroll} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {messages.length === 0 ? (
            <div className="grid h-full place-items-center text-center text-sm text-ink-400">
              <div>
                <Bot size={28} className="mx-auto mb-2 text-ink-500" />
                Ask {active ?? "the local model"} anything. It runs on this box, offline.
                <div className="mt-1 text-xs text-ink-500">Small models make things up confidently: check anything that matters.</div>
              </div>
            </div>
          ) : (
            messages.map((m, i) => <Bubble key={i} message={m} waiting={streaming && i === messages.length - 1} />)
          )}
        </div>
        <form onSubmit={send} className="flex items-end gap-2 border-t border-ink-700 p-3">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKey}
            rows={Math.min(6, Math.max(1, draft.split("\n").length))}
            maxLength={20000}
            placeholder="Message the local model (Enter sends, Shift+Enter for a new line)"
            aria-label="Message"
            className="min-h-10 min-w-0 flex-1 resize-none rounded-lg border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-ink-200 placeholder:text-ink-500 focus:border-accent/60 focus:outline-none"
          />
          {streaming ? (
            <button
              type="button"
              onClick={() => abort.current?.abort()}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-ink-700 text-ink-300 hover:border-red-400/60 hover:text-ink-200"
              title="Stop the reply"
              aria-label="Stop the reply"
            >
              <Square key="stop" size={16} className="icon-in" />
            </button>
          ) : (
            <button
              key={pulse}
              type="submit"
              disabled={!draft.trim()}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border border-ink-700 text-ink-300 hover:border-accent/50 hover:text-ink-200 disabled:opacity-40 ${pulse ? "confirm-pulse" : ""}`}
              title="Send"
              aria-label="Send"
            >
              <Send key="send" size={16} className="icon-in" />
            </button>
          )}
        </form>
      </>
    );

  return (
    <main className="mx-auto max-w-3xl p-4">
      <section className={`${PANEL_CLASS} rise-in flex h-[calc(100dvh-7.5rem)] min-h-[360px] flex-col`}>
        <div className="flex items-center gap-2 border-b border-ink-700 px-4 py-2">
          <Bot size={16} className="text-accent" />
          <h1 className="text-sm font-semibold text-ink-200">Local LLM</h1>
          {models.length > 1 ? (
            <select
              value={active}
              onChange={(e) => {
                setModel(e.target.value);
                try {
                  localStorage.setItem(MODEL_KEY, e.target.value);
                } catch {
                  /* the choice lasts for this visit */
                }
              }}
              disabled={streaming}
              aria-label="Model"
              className="ml-2 h-10 min-w-0 max-w-[16rem] truncate rounded-lg border border-ink-700 bg-ink-900 px-2 text-xs text-ink-300"
            >
              {models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          ) : (
            active && <span className="ml-2 truncate text-xs text-ink-400">{active}</span>
          )}
          <button
            type="button"
            onClick={newChat}
            disabled={messages.length === 0}
            className="ml-auto inline-flex h-10 items-center gap-1 rounded-lg px-3 text-xs text-ink-300 hover:bg-ink-700 hover:text-ink-200 disabled:opacity-40"
            title="Start a new chat (long chats make replies slower)"
          >
            <SquarePen size={14} /> New chat
          </button>
        </div>
        {body}
      </section>
    </main>
  );
}
