import { ChevronDown, Send, Sparkles } from "lucide-react";
import { useState } from "react";
import { useBrief, useBriefSend } from "../api/hooks";
import type { BriefData, BriefItem } from "../api/types";
import { Card } from "../components/Card";
import { BRIEF_DISC_CLASS } from "../lib/glance";
import { DynamicIcon } from "../lib/icons";
import { formatTime } from "../lib/format";

/** One action: an icon disc, the imperative title, and the reason underneath in a quieter voice. The first one is the headline. */
function ActionRow({ item, lead }: { item: BriefItem; lead: boolean }) {
  return (
    <li className="flex items-start gap-3">
      <span className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${BRIEF_DISC_CLASS[item.tone] ?? BRIEF_DISC_CLASS.info}`}>
        <DynamicIcon name={item.icon} size={lead ? 18 : 15} />
      </span>
      <span className="min-w-0 pt-0.5">
        <span className={`block leading-snug text-ink-100 ${lead ? "text-lg font-medium" : "text-sm font-medium"}`}>{item.title}</span>
        {item.detail && <span className="block text-xs leading-snug text-ink-400">{item.detail}</span>}
      </span>
    </li>
  );
}

/** The notes, folded: one muted line of titles that expands in place (the same element grows) into titles with their details. */
function Notes({ notes }: { notes: BriefItem[] }) {
  const [open, setOpen] = useState(false);
  const [pulse, setPulse] = useState(0);
  if (notes.length === 0) return null;
  const toggle = () => {
    setPulse((n) => n + 1);
    setOpen((o) => !o);
  };
  return (
    <div className="rounded-lg border border-ink-800 bg-ink-900/40">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex min-h-10 w-full items-center gap-2 px-3 py-2 text-left text-xs text-ink-400 hover:text-ink-200"
      >
        <span key={pulse} className={`inline-flex shrink-0 ${pulse ? "confirm-pulse" : ""}`}>
          <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} />
        </span>
        <span className="shrink-0 font-medium uppercase tracking-wide text-ink-500">Also</span>
        {!open && <span className="truncate">{notes.map((n) => n.title).join(" · ")}</span>}
        {open && <span className="text-ink-500">{notes.length === 1 ? "1 note" : `${notes.length} notes`}</span>}
      </button>
      {open && (
        <ul className="space-y-2 px-3 pb-3" aria-label="Brief notes">
          {notes.map((n) => (
            <li key={n.key} className="flex items-start gap-2 text-sm">
              <DynamicIcon
                name={n.icon}
                size={14}
                className={`mt-0.5 shrink-0 ${n.tone === "bad" ? "text-red-300" : n.tone === "warn" ? "text-amber-300" : "text-ink-400"}`}
              />
              <span className="min-w-0">
                <span className="block text-ink-200">{n.title}</span>
                {n.detail && <span className="block text-xs text-ink-500">{n.detail}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The daily brief as a card: what to do (at most three things, the first one large), then the notes folded away, then the push status. */
export function BriefWidget({ location, readOnly }: { location?: string; readOnly?: boolean }) {
  const q = useBrief(location);
  const send = useBriefSend();
  const [pulse, setPulse] = useState(0);
  const sendNow = () => {
    setPulse((n) => n + 1);
    send.mutate();
  };
  return (
    <Card<BriefData>
      title="Brief"
      icon={<Sparkles size={16} />}
      envelope={q.data}
      error={q.error}
      onRetry={() => void q.refetch()}
      actions={
        !readOnly && q.data?.data?.push.configured ? (
          <button
            type="button"
            onClick={sendNow}
            disabled={send.isPending}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-ink-700 px-3 text-xs text-ink-300 hover:border-accent/50 hover:text-ink-200 disabled:opacity-50"
            title="Push this brief to your phone now"
          >
            <span key={pulse} className={`inline-flex ${pulse ? "confirm-pulse" : ""}`}>
              <Send size={12} />
            </span>
            Send now
          </button>
        ) : undefined
      }
    >
      {(data) => (
        <div className="space-y-3">
          {data.actions.length > 0 ? (
            <ul className="space-y-3" aria-label="Brief actions">
              {data.actions.map((item, i) => (
                <ActionRow key={item.key} item={item} lead={i === 0} />
              ))}
            </ul>
          ) : (
            <p className="text-lg text-ink-100">{data.headline}</p>
          )}
          <Notes notes={data.notes} />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-500">
            <span>{data.sources.length > 0 ? `From ${data.sources.join(", ")}` : "No module has data yet"}</span>
            <span>
              {data.push.configured
                ? `Pushed to your phone at ${data.push.at}${data.push.last ? `; last ${data.push.last.ok ? "sent" : "failed"} ${formatTime(data.push.last.at)}` : ""}`
                : "Set NTFY_TOPIC in .env to get this on your phone each morning"}
              {send.data && !send.data.ok && send.data.error && <span className="ml-2 text-red-300">{send.data.error}</span>}
            </span>
          </div>
        </div>
      )}
    </Card>
  );
}
