import { Check, CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useAttention, useDismissAttention } from "../api/hooks";
import type { AttentionItem } from "../api/types";
import { attentionClass } from "../lib/ui";
import { DynamicIcon } from "../lib/icons";
import { usePrivacy } from "../lib/privacyContext";

/** Sources whose titles and details carry dollar amounts, so the privacy blur must cover them. */
// benefit credits are the card's terms, not a balance, so they stay readable with privacy on
const MONEY_SOURCES = new Set(["recurring", "finance"]);

function Item({ item, onGotIt }: { item: AttentionItem; onGotIt?: () => void }) {
  const { blurred } = usePrivacy();
  const blur = blurred && MONEY_SOURCES.has(item.source) ? "privacy-blur" : "";
  const hue = attentionClass(item);
  const inner = (
    <>
      <DynamicIcon name={item.icon} size={16} className={`shrink-0 ${hue.icon}`} />
      <span className="min-w-0">
        <span className={`block truncate font-medium text-ink-100 text-sm ${blur}`}>{item.title}</span>
        {item.detail && <span className={`block truncate text-ink-300 text-[11px] ${blur}`}>{item.detail}</span>}
      </span>
    </>
  );
  const cls = `flex min-w-0 max-w-full items-center gap-2 rounded-lg border px-3 py-1.5 ${hue.box} ${item.dismissable && onGotIt ? "rounded-r-none border-r-0" : ""}`;
  if (item.link && item.link.startsWith("/")) {
    return (
      <Link to={item.link} className={`${cls} hover:brightness-110`}>
        {inner}
      </Link>
    );
  }
  if (item.link) {
    return (
      <a href={item.link} target="_blank" rel="noreferrer" className={`${cls} hover:brightness-110`}>
        {inner}
      </a>
    );
  }
  return <div className={cls}>{inner}</div>;
}

/** The "got it" button beside a chip: one tap hides the chip for good, with a beat to confirm, never a spinner. */
function GotIt({ item, hue, onClick }: { item: AttentionItem; hue: ReturnType<typeof attentionClass>; onClick: () => void }) {
  const [pulsed, setPulsed] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        setPulsed(true);
        onClick();
      }}
      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-r-lg border ${hue.box} text-ink-300 hover:text-ink-100 hover:brightness-110 ${pulsed ? "confirm-pulse" : ""}`}
      title="Got it, hide this"
      aria-label={`Got it, hide: ${item.title}`}
    >
      <Check size={15} />
    </button>
  );
}

/**
 * The strip of things that need attention. With `saidBy` (the sources the brief used), items the brief already
 * speaks for are left out, so the Today section says each thing once; when nothing is left the strip is simply gone.
 * Unless `readOnly`, each chip that is not critical carries a "got it" that hides it until it says something new.
 */
export function AttentionStrip({ location, saidBy, readOnly = true }: { location?: string; saidBy?: string[]; readOnly?: boolean }) {
  const q = useAttention(location);
  const dismiss = useDismissAttention();
  const [gone, setGone] = useState<Set<string>>(() => new Set());
  const all = (q.data?.data?.items ?? []).filter((item) => !gone.has(item.id));
  const said = new Set(saidBy ?? []);
  const items = all.filter((item) => !said.has(item.source));
  const gotIt = (item: AttentionItem) => {
    // the chip goes on the click; the request follows and the next poll agrees
    setGone((prev) => new Set(prev).add(item.id));
    dismiss.mutate({ id: item.id, location }, { onError: () => setGone((prev) => new Set([...prev].filter((id) => id !== item.id))) });
  };
  if (q.isLoading) {
    return <div className="h-9 animate-pulse-soft rounded-lg bg-ink-800/70" />;
  }
  if (!q.data?.data) {
    return (
      <p className="inline-flex items-center gap-2 rounded-full border border-ink-700 pl-3 text-sm text-ink-300">
        Could not check what needs attention
        <button type="button" onClick={() => void q.refetch()} className="min-h-10 px-3 underline">
          Retry
        </button>
      </p>
    );
  }
  if (items.length === 0 && all.length > 0) return null;
  if (items.length === 0) {
    return (
      <div className="inline-flex items-center gap-2 rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-sm text-accent">
        <CheckCircle2 size={15} /> All clear
      </div>
    );
  }
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Attention">
      {items.map((item) => (
        <li key={item.id} className="flex min-w-0 max-w-full items-stretch">
          <Item item={item} onGotIt={!readOnly && item.dismissable ? () => gotIt(item) : undefined} />
          {!readOnly && item.dismissable && <GotIt item={item} hue={attentionClass(item)} onClick={() => gotIt(item)} />}
        </li>
      ))}
    </ul>
  );
}
