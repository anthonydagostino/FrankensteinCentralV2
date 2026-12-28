import { AlertCircle, RefreshCw, WifiOff } from "lucide-react";
import type { ReactNode } from "react";
import type { Envelope, ModuleStatus } from "../api/types";
import { formatTime, relativeTime } from "../lib/format";
import { footerText } from "../lib/freshness";
import { useNow } from "../lib/useNow";
import { ErrorBoundary } from "./ErrorBoundary";
import { PANEL_CLASS } from "../lib/ui";

export function StatusDot({ status, stale }: { status: ModuleStatus | "loading"; stale?: boolean }) {
  const color = stale
    ? "bg-amber-400"
    : status === "ok"
      ? "bg-ok"
      : status === "degraded"
        ? "bg-amber-400"
        : status === "disabled"
          ? "bg-ink-400"
          : status === "loading"
            ? "bg-ink-400 animate-pulse-soft"
            : "bg-red-500";
  return <span className={`inline-block h-2 w-2 rounded-full ${color}`} aria-label={stale ? `${status}, stale` : status} />;
}

/* The two texts with an age in them tick on their own, so a card's content is redrawn only when its data changes. */
function StaleBadge({ fetchedAt }: { fetchedAt: string | null }) {
  const now = useNow(30_000);
  return (
    <span
      className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300"
      title={fetchedAt ? `Last update ${formatTime(fetchedAt, "MMM d, h:mm a")}` : "No data yet"}
    >
      stale, {relativeTime(fetchedAt, now)}
    </span>
  );
}

function CardFooter({ envelope }: { envelope?: Envelope<unknown> }) {
  const text = footerText(envelope, useNow(30_000));
  return text && <footer className="px-4 pb-2 text-[11px] text-ink-400">{text}</footer>;
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse-soft rounded bg-ink-700/70 ${className}`} />;
}

/** The "not configured" card: which env vars would turn the integration on. */
export function SetupHint({ title, vars, message }: { title: string; vars?: string[] | null; message?: string }) {
  return (
    <div className="rounded-lg border border-dashed border-ink-600 bg-ink-800/40 p-4 text-sm text-ink-300">
      <p className="font-medium text-ink-200">{title} is not configured</p>
      <p className="mt-1">{message ?? "Set these variables in .env and restart the container:"}</p>
      {vars && vars.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {vars.map((v) => (
            <li key={v}>
              <code className="rounded bg-ink-900 px-2 py-0.5 font-mono text-xs text-accent">{v}</code>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string | null; onRetry?: () => void }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">
      <AlertCircle size={16} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="break-words">{message ?? "Something went wrong"}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 inline-flex min-h-10 items-center gap-1 rounded border border-red-400/40 px-3 text-xs hover:bg-red-500/20"
          >
            <RefreshCw size={12} /> Retry
          </button>
        )}
      </div>
    </div>
  );
}

const FIRST_REFRESH = "First refresh has not completed yet";
interface CardProps<T> {
  title: string;
  icon?: ReactNode;
  /** The module's query: its envelope, and the error when the backend itself was unreachable. */
  query: { data?: Envelope<T>; error: Error | null; refetch: () => unknown };
  actions?: ReactNode;
  className?: string;
  children: (data: T, envelope: Envelope<T>) => ReactNode;
}

/**
 * The frame every widget renders in. Picks the body from the envelope: waiting skeleton, setup hint
 * (disabled), error with retry (no data), or the widget content with degraded, error, and stale notices.
 */
export function Card<T>({ title, icon, query, actions, className = "", children }: CardProps<T>) {
  const { data: envelope, error } = query;
  const onRetry = () => void query.refetch();
  const status: ModuleStatus | "loading" = envelope ? envelope.status : "loading";
  const waiting = !!envelope && envelope.data === null && envelope.error === FIRST_REFRESH;
  let body: ReactNode;
  if (error && !envelope) {
    body = <ErrorState message={error.message} onRetry={onRetry} />;
  } else if (!envelope || waiting) {
    body = (
      <div className="space-y-2" aria-busy="true">
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  } else if (envelope.status === "disabled") {
    body = <SetupHint title={title} vars={envelope.setup_hint} />;
  } else if (envelope.data === null) {
    body = <ErrorState message={envelope.error} onRetry={onRetry} />;
  } else {
    const notice = error
      ? { tone: "bad", icon: <WifiOff size={12} />, text: `Dashboard unreachable: ${error.message}` }
      : envelope.status === "error" && envelope.error
        ? { tone: "bad", icon: <AlertCircle size={12} />, text: envelope.error }
        : envelope.status === "degraded" && envelope.error
          ? { tone: "warn", icon: <AlertCircle size={12} />, text: `Partial data: ${envelope.error}` }
          : null;
    body = (
      <>
        {notice && (
          <div
            className={`mb-3 flex items-center gap-2 rounded border px-2 py-1 text-xs ${notice.tone === "bad" ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-amber-500/30 bg-amber-500/10 text-amber-200"}`}
            title={notice.text}
          >
            {notice.icon} <span className="truncate">{notice.text}</span>
            <button type="button" onClick={onRetry} className="-my-2 ml-auto min-h-10 shrink-0 px-2 underline">
              retry
            </button>
          </div>
        )}
        <ErrorBoundary name={title} retryMs={30_000}>
          {children(envelope.data as T, envelope)}
        </ErrorBoundary>
      </>
    );
  }
  return (
    <section className={`flex min-w-0 flex-col ${PANEL_CLASS} shadow-sm ${className}`} aria-label={title}>
      <header className="flex items-center gap-2 border-b border-ink-700/70 px-4 py-2.5">
        <span title={envelope?.fetched_at ? `Updated ${formatTime(envelope.fetched_at, "MMM d, h:mm a")}` : undefined} className="inline-flex">
          <StatusDot status={status} stale={envelope?.stale} />
        </span>
        {icon && <span className="text-ink-300">{icon}</span>}
        <h2 className="text-sm font-semibold tracking-wide text-ink-200">{title}</h2>
        {envelope?.stale && <StaleBadge fetchedAt={envelope.fetched_at} />}
        <div className="ml-auto flex items-center gap-2">{actions}</div>
      </header>
      <div className="min-w-0 flex-1 p-4">{body}</div>
      <CardFooter envelope={envelope} />
    </section>
  );
}
