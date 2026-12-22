import { History, Undo2 } from "lucide-react";
import { Link } from "react-router-dom";
import { useState } from "react";
import { createPortal } from "react-dom";
import { useMode, useModeOverride } from "../api/hooks";
import type { ModeName, OverrideUntil } from "../api/types";
import { Modal } from "./Modal";
import { EXPIRY_OPTIONS, MODE_ICON, MODE_LABEL, badgeText, defaultExpiry, modeTone, suggestionText } from "../lib/modes";
import { missingText } from "../lib/reactions";

const TONE_CLASS: Record<string, string> = {
  neutral: "border-ink-600 bg-ink-800/70 text-ink-200",
  good: "border-accent/40 bg-accent/10 text-accent",
  warn: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  info: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  bad: "border-red-500/40 bg-red-500/10 text-red-300",
};

/**
 * The life mode in the header: "Office: arrived at 8:52 AM". A tap opens the override sheet (expand the same
 * element: the sheet is the badge's own detail), where one tap on a mode applies it with the chosen expiry, and
 * "Back to automatic" clears the override. Read-only sessions see the badge and cannot open it.
 */
export function ModeBadge({ readOnly }: { readOnly: boolean }) {
  const q = useMode();
  const [open, setOpen] = useState(false);
  const data = q.data?.data;
  if (!data) return null;
  const tone = modeTone(data);
  const Icon = MODE_ICON[data.mode];
  const text = badgeText(data);
  const inner = (
    <>
      <span key={data.mode} className="icon-in inline-flex">
        <Icon size={14} aria-hidden />
      </span>
      <span className="font-medium">{MODE_LABEL[data.mode]}</span>
      <span className="hidden max-w-[28ch] truncate text-ink-400 sm:inline lg:max-w-[52ch]">{data.reason}</span>
    </>
  );
  const cls = `inline-flex h-10 max-w-full items-center gap-1.5 rounded-full border px-3 text-xs ${TONE_CLASS[tone]}`;
  return (
    <>
      {readOnly ? (
        <span className={cls} title={text} aria-label={`Life mode: ${text}`}>
          {inner}
        </span>
      ) : (
        <button
          type="button"
          className={`${cls} hover:brightness-110`}
          title={text}
          aria-label={`Life mode: ${text}`}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          {inner}
        </button>
      )}
      {/* a portal: the header's backdrop blur would otherwise pin the fixed sheet to the header, not the screen */}
      {open && createPortal(<ModeSheet onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function ModeSheet({ onClose }: { onClose: () => void }) {
  const q = useMode();
  const { set, clear } = useModeOverride();
  const [until, setUntil] = useState<OverrideUntil | null>(null);
  const [day, setDay] = useState("");
  const [pulse, setPulse] = useState<string | null>(null);
  const data = q.data?.data;
  if (!data) return null;
  const choose = (mode: ModeName) => {
    const expiry = until ?? defaultExpiry(mode);
    if (expiry === "date" && !day) return;
    setPulse(mode);
    set.mutate({ mode, until: expiry, date: expiry === "date" ? day : undefined }, { onSuccess: onClose });
  };
  const needsDate = until === "date" && !day;
  return (
    <Modal title="Life mode" onClose={onClose}>
      <p className="text-sm text-ink-300">{badgeText(data)}</p>
      {missingText(data.reactions) && <p className="mt-0.5 text-xs text-ink-500">{missingText(data.reactions)}</p>}
      {data.next_change_at && data.source !== "manual" && (
        <p className="mt-0.5 text-xs text-ink-500">
          Next check: {new Date(data.next_change_at).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })}
        </p>
      )}
      {data.suggestions.length > 0 && (
        <div className="mt-4">
          <div className="mb-1.5 text-[11px] uppercase tracking-wide text-ink-500">Looks like a trip</div>
          <ul className="space-y-2">
            {data.suggestions.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-ink-700 bg-ink-800/60 px-3 py-2 text-sm text-ink-200">
                <span className="w-full sm:w-auto sm:min-w-0 sm:flex-1 sm:truncate">{suggestionText(s)}</span>
                {(["WORK_TRAVEL", "VACATION"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    disabled={set.isPending}
                    onClick={() => {
                      setPulse(s.id + m);
                      set.mutate({ mode: m, until: "date", date: s.through }, { onSuccess: onClose });
                    }}
                    className={`h-10 rounded-lg border px-3 text-xs ${m === s.mode ? "border-accent/50 bg-accent/10 text-accent" : "border-ink-700 bg-ink-900/60 text-ink-300 hover:bg-ink-700"} ${pulse === s.id + m ? "confirm-pulse" : ""}`}
                  >
                    {MODE_LABEL[m]}
                  </button>
                ))}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-ink-500">
            Untagged events never switch the mode on their own. Add #worktrip or #vacation to the event to make it automatic.
          </p>
        </div>
      )}
      <div className="mt-4">
        <div className="mb-1.5 text-[11px] uppercase tracking-wide text-ink-500">For how long</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Override expiry">
          {EXPIRY_OPTIONS.map((o) => {
            const active = (until ?? "4h") === o.key;
            return (
              <button
                key={o.key}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setUntil(o.key)}
                className={`h-10 rounded-lg border px-2 text-sm ${active ? "border-accent/50 bg-accent/10 text-accent" : "border-ink-700 bg-ink-800/60 text-ink-300 hover:bg-ink-700"}`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
        {until === "date" && (
          <label className="mt-2 block text-xs text-ink-400">
            Through
            <input
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
              className="ml-2 h-10 rounded-lg border border-ink-700 bg-ink-800 px-2 text-sm text-ink-200"
              aria-label="Override end date"
            />
          </label>
        )}
        <p className="mt-1 text-[11px] text-ink-500">Sick runs to the end of the day unless you pick otherwise.</p>
      </div>
      <div className="mt-4">
        <div className="mb-1.5 text-[11px] uppercase tracking-wide text-ink-500">Set the mode</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {data.modes.map((m) => {
            const Icon = MODE_ICON[m];
            const current = data.mode === m;
            return (
              <button
                key={m}
                type="button"
                disabled={needsDate || set.isPending}
                onClick={() => choose(m)}
                className={`flex h-12 items-center gap-2 rounded-lg border px-3 text-left text-sm disabled:opacity-50 ${current ? "border-accent/50 bg-accent/10 text-accent" : "border-ink-700 bg-ink-800/60 text-ink-200 hover:bg-ink-700"} ${pulse === m ? "confirm-pulse" : ""}`}
                aria-pressed={current}
              >
                <Icon size={16} aria-hidden />
                <span>{MODE_LABEL[m]}</span>
              </button>
            );
          })}
        </div>
      </div>
      {data.override && (
        <button
          type="button"
          onClick={() => {
            setPulse("auto");
            clear.mutate(undefined, { onSuccess: onClose });
          }}
          className={`mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-ink-600 bg-ink-800 text-sm text-ink-200 hover:bg-ink-700 ${pulse === "auto" ? "confirm-pulse" : ""}`}
        >
          <Undo2 size={16} aria-hidden /> Back to automatic
        </button>
      )}
      <Link to="/modes" onClick={onClose} className="mt-3 flex h-10 items-center justify-center gap-2 rounded-lg text-xs text-ink-400 hover:text-ink-200">
        <History size={14} aria-hidden /> History, simulator and settings
      </Link>
      {(set.isError || clear.isError) && (
        <p className="mt-2 text-xs text-red-300">{String((set.error ?? clear.error)?.message ?? "Could not change the mode")}</p>
      )}
    </Modal>
  );
}
