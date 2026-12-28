import { ApiError } from "../api/client";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  /** Set on an assistant reply that stopped early (error or Stop). */
  error?: string;
  stats?: ChatStats;
}

export interface ChatStats {
  tokens: number;
  prompt_tokens: number;
  seconds: number;
  tokens_per_second: number | null;
}

export type ChatEvent = { type: "delta"; text: string } | { type: "done"; stats: ChatStats } | { type: "error"; error: string };

/**
 * Splits newline delimited JSON as it arrives. Network chunks can end mid line, so the unfinished tail is kept
 * for the next call. Lines that are not JSON are skipped.
 */
export function createLineParser() {
  let buffer = "";
  return (chunk: string, flush = false): ChatEvent[] => {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = flush ? "" : (lines.pop() ?? "");
    const events: ChatEvent[] = [];
    for (const raw of lines) {
      if (!raw.trim()) continue;
      try {
        events.push(JSON.parse(raw) as ChatEvent);
      } catch {
        /* a broken line is dropped, the rest of the reply still shows */
      }
    }
    return events;
  };
}

/** Posts the conversation and calls onEvent for every streamed event. Throws ApiError when the request is refused. */
export async function streamChat(messages: ChatMessage[], model: string | undefined, onEvent: (event: ChatEvent) => void, signal: AbortSignal): Promise<void> {
  const resp = await fetch("/api/llm/chat", {
    method: "POST",
    credentials: "same-origin",
    headers: { Accept: "application/x-ndjson", "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages: messages.map(({ role, content }) => ({ role, content })) }),
    signal,
  });
  if (!resp.ok || !resp.body) {
    let detail = resp.statusText;
    try {
      const body = await resp.json();
      if (typeof body?.detail === "string") detail = body.detail;
      else if (Array.isArray(body?.detail)) detail = "The message is too long or the chat has too many messages";
    } catch {
      /* keep the status text */
    }
    throw new ApiError(resp.status, detail);
  }
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  const parse = createLineParser();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    parse(decoder.decode(value, { stream: true })).forEach(onEvent);
  }
  parse(decoder.decode(), true).forEach(onEvent);
}

/** Applies one streamed event to the reply being written (the last message). */
export function applyEvent(reply: ChatMessage, event: ChatEvent): ChatMessage {
  if (event.type === "delta") return { ...reply, content: reply.content + event.text };
  if (event.type === "done") return { ...reply, stats: event.stats };
  return { ...reply, error: event.error };
}

const STORAGE_KEY = "fc.chat";

/** The conversation is kept per browser so a reload does not lose it; nothing is stored on the server. */
export function loadChat(): ChatMessage[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((m): m is ChatMessage => !!m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string");
  } catch {
    return [];
  }
}

export function saveChat(messages: ChatMessage[]): void {
  try {
    if (messages.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage full or blocked: the chat still works for this visit */
  }
}

/** What the backend takes in one request (backend/app/routes/llm.py). */
const MAX_MESSAGES = 100;
const MAX_CHARS = 20_000;

/**
 * The messages sent to the model: failed empty replies are left out, and the history ends with the user's turn. A long
 * chat keeps its newest messages, from a user's turn on; an old message that is too long is cut. The new one is sent
 * whole, so the page can say when that is too long rather than drop its end in silence.
 */
export function historyForModel(messages: ChatMessage[]): ChatMessage[] {
  const kept = messages.filter((m) => m.role === "user" || m.content.trim() !== "").slice(-MAX_MESSAGES);
  const from = kept.findIndex((m) => m.role === "user");
  return kept
    .slice(Math.max(from, 0))
    .map((m, i, all) => (i < all.length - 1 && m.content.length > MAX_CHARS ? { ...m, content: m.content.slice(0, MAX_CHARS) } : m));
}
