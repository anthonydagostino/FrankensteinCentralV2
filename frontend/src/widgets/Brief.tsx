import { Send, Sparkles } from "lucide-react";
import { useState } from "react";
import { useBrief, useBriefSend } from "../api/hooks";
import type { BriefData } from "../api/types";
import { Card } from "../components/Card";
import { BRIEF_TONE_CLASS } from "../lib/glance";
import { DynamicIcon } from "../lib/icons";
import { formatTime } from "../lib/format";

/** The daily brief as a card: the headline, one row per fact, and the push status with a Send now button. */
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
          <p className="text-lg text-ink-100">{data.headline}</p>
          {data.lines.length > 0 && (
            <ul className="space-y-1.5" aria-label="Brief lines">
              {data.lines.map((line) => (
                <li
                  key={line.key}
                  className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${BRIEF_TONE_CLASS[line.tone] ?? BRIEF_TONE_CLASS.info}`}
                >
                  <DynamicIcon name={line.icon} size={16} className="mt-0.5 shrink-0" />
                  <span className="min-w-0">
                    <span className="block">{line.text}</span>
                    {line.detail && <span className="block text-xs opacity-80">{line.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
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
