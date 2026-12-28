import { Check, ThumbsUp, TrendingDown, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useDecision, useWeekly } from "../api/hooks";
import type { Decision, WeeklyData } from "../api/types";
import { ErrorState, Skeleton } from "../components/Card";
import { Money } from "../components/Money";
import { formatDateOnly } from "../lib/format";
import { decisionWords, progressWords } from "../lib/progress";
import { PANEL_CLASS } from "../lib/ui";
import { Panel } from "./smarthome/Panel";

const TONE = { good: "text-emerald-300", warn: "text-amber-300", neutral: "text-ink-100" } as const;
const BUTTON = "tap-ack inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold disabled:opacity-60";

function Numbers({ data }: { data: WeeklyData }) {
  return (
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
      {data.rows.map((r, i) => (
        <div key={r.key} className={`${PANEL_CLASS} rise-in px-4 py-3`} style={{ animationDelay: `${i * 60}ms` }}>
          <dt className="text-xs text-ink-300">{r.label}</dt>
          <dd className={`tabular mt-1 text-xl font-semibold tracking-tight sm:text-2xl ${TONE[r.tone]}`}>
            {r.money ? <Money value={r.money} whole /> : r.value}
          </dd>
          <dd className="text-xs text-ink-300">{r.detail}</dd>
        </div>
      ))}
    </dl>
  );
}

function Lines({ items, good }: { items: string[]; good: boolean }) {
  const Icon = good ? ThumbsUp : TrendingDown;
  return (
    <ul className="space-y-2.5">
      {items.map((t) => (
        <li key={t} className="flex items-start gap-2.5 text-sm text-ink-200">
          <Icon size={16} className={`mt-0.5 shrink-0 ${good ? "text-emerald-300" : "text-amber-300"}`} aria-hidden />
          {t}
        </li>
      ))}
    </ul>
  );
}

function LastDecision({ last, readOnly, onAnswer }: { last: Decision; readOnly: boolean; onAnswer: (kept: boolean) => void }) {
  const said = { kept: "Kept it", missed: "Not this time", ask: "Did you do it?", going: "Still open today", upcoming: "" }[last.status];
  return (
    <Panel title="What you decided last time" order={1}>
      <p className="text-base font-medium text-ink-100">{decisionWords(last)}</p>
      <p className={`tabular mt-1 text-sm ${last.status === "kept" ? "text-emerald-300" : "text-ink-300"}`}>
        {said}
        {last.done !== null && <>: {progressWords(last)}</>}
        {last.status === "kept" && ", 75 XP"}
      </p>
      {last.status === "ask" && !readOnly && (
        <div className="mt-3 flex gap-2">
          <button type="button" className={`${BUTTON} bg-accent text-ink-950`} onClick={() => onAnswer(true)}>
            <Check size={16} aria-hidden /> Yes
          </button>
          <button type="button" className={`${BUTTON} border border-ink-600 text-ink-200`} onClick={() => onAnswer(false)}>
            <X size={16} aria-hidden /> No
          </button>
        </div>
      )}
    </Panel>
  );
}

function Decide({ data, readOnly }: { data: WeeklyData; readOnly: boolean }) {
  const { decide, clear } = useDecision(data);
  const [text, setText] = useState("");
  const chosen = data.decision;
  const failed = decide.error ?? clear.error;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) decide.mutate({ kind: "custom", target: null, text: text.trim() }, { onSuccess: () => setText("") });
  };
  const when = `${formatDateOnly(data.next_week)} to ${formatDateOnly(addDays(data.next_week, 6))}`;
  return (
    <Panel title="One decision for the week" note={when} order={3}>
      {chosen ? (
        <div className="flex flex-wrap items-center gap-3">
          <span key={chosen.kind} className="icon-in grid h-10 w-10 shrink-0 place-items-center rounded-full bg-emerald-500/15 text-emerald-300">
            <Check size={20} aria-hidden />
          </span>
          <div className="min-w-0 flex-1 basis-40">
            <p className="text-lg font-semibold text-ink-100">{decisionWords(chosen)}</p>
            <p className="tabular text-sm text-ink-300">
              {chosen.status === "kept" ? "Done already: " : chosen.status === "missed" ? "Over the limit: " : ""}
              {progressWords(chosen) ?? "You answer for this one next Sunday"}
            </p>
          </div>
          {!readOnly && (
            <button type="button" className={`${BUTTON} border border-ink-600 text-ink-200`} onClick={() => clear.mutate()}>
              Change
            </button>
          )}
        </div>
      ) : readOnly ? (
        <p className="text-sm text-ink-300">Nothing decided yet. Sign in to pick one.</p>
      ) : (
        <div className="space-y-3">
          <ul className="grid gap-2 md:grid-cols-3">
            {data.options.map((o) => (
              <li key={o.kind}>
                <button
                  type="button"
                  onClick={() => decide.mutate({ kind: o.kind, target: o.target })}
                  className="flex h-full min-h-[64px] w-full flex-col justify-center rounded-lg border border-ink-600 bg-ink-800/60 px-4 py-3 text-left hover:border-accent/60"
                >
                  <span className="text-sm font-semibold text-ink-100">{decisionWords(o)}</span>
                  <span className="text-xs text-ink-300">{o.why}</span>
                </button>
              </li>
            ))}
          </ul>
          <form onSubmit={submit} className="flex gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={120}
              aria-label="Your own decision"
              placeholder="Or write your own"
              className="h-11 min-w-0 flex-1 rounded-lg border border-ink-600 bg-ink-900 px-3 text-base text-ink-100 placeholder:text-ink-300 focus:border-accent/60 focus:outline-none sm:text-sm"
            />
            <button type="submit" disabled={!text.trim() || decide.isPending} className={`${BUTTON} bg-accent text-ink-950`}>
              Decide
            </button>
          </form>
        </div>
      )}
      {failed && (
        <p role="alert" className="mt-3 text-sm text-red-300">
          Not saved: {failed.message}
        </p>
      )}
    </Panel>
  );
}

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function Week({ data, readOnly }: { data: WeeklyData; readOnly: boolean }) {
  const { answer } = useDecision(data);
  return (
    <>
      <Numbers data={data} />
      {data.last && <LastDecision last={data.last} readOnly={readOnly} onAnswer={(kept) => answer.mutate(kept)} />}
      {answer.error && (
        <p role="alert" className="text-sm text-red-300">
          Not saved: {answer.error.message}
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2 md:items-start">
        <Panel title="How it went" order={2}>
          {data.wins.length + data.slips.length > 0 ? (
            <div className="space-y-2.5">
              {data.wins.length > 0 && <Lines items={data.wins} good />}
              {data.slips.length > 0 && <Lines items={data.slips} good={false} />}
            </div>
          ) : (
            <p className="text-sm text-ink-300">A steady week. Nothing stood out either way.</p>
          )}
        </Panel>
        <Panel title="The week ahead" order={2}>
          {data.ahead.length > 0 ? (
            <ul className="space-y-2.5 text-sm">
              {data.ahead.map((a) => (
                <li key={a.key} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 text-ink-200">{a.text}</span>
                  <span className="shrink-0 text-xs text-ink-300">{formatDateOnly(a.day, "EEE, MMM d")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-300">Nothing on the calendar yet.</p>
          )}
        </Panel>
      </div>
      <Decide data={data} readOnly={readOnly} />
    </>
  );
}

/** Sunday reset: the week in a minute, then the one thing to do about it. */
export function WeeklyPage({ readOnly }: { readOnly: boolean }) {
  const q = useWeekly();
  const data = q.data?.data;
  return (
    <main className="mx-auto max-w-[1000px] space-y-4 px-4 py-4 pb-24">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="text-xl font-semibold text-ink-100">Sunday reset</h1>
        {data && (
          <p className="tabular text-sm text-ink-300">
            {formatDateOnly(data.week)} to {formatDateOnly(data.week_end)}, {data.xp.toLocaleString("en-US")} XP earned
          </p>
        )}
      </header>
      {data ? (
        <Week data={data} readOnly={readOnly} />
      ) : q.error || q.data?.error ? (
        <ErrorState message={q.error?.message ?? q.data?.error ?? null} onRetry={() => void q.refetch()} />
      ) : (
        <Skeleton className="h-64 w-full" />
      )}
    </main>
  );
}
