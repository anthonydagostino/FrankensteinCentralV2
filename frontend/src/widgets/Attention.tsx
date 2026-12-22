import { CheckCircle2 } from "lucide-react";
import { Link } from "react-router-dom";
import { useAttention } from "../api/hooks";
import type { AttentionItem } from "../api/types";
import { attentionClass } from "../lib/ui";
import { DynamicIcon } from "../lib/icons";
import { usePrivacy } from "../lib/privacyContext";

/** Sources whose titles and details carry dollar amounts, so the privacy blur must cover them. */
// benefit credits are the card's terms, not a balance, so they stay readable with privacy on
const MONEY_SOURCES = new Set(["recurring", "finance"]);

function Item({ item }: { item: AttentionItem }) {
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
  const cls = `flex min-w-0 max-w-full items-center gap-2 rounded-lg border px-3 py-1.5 ${hue.box}`;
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

/**
 * The strip of things that need attention. With `saidBy` (the sources the brief used), items the brief already
 * speaks for are left out, so the Today section says each thing once; when nothing is left the strip is simply gone.
 */
export function AttentionStrip({ location, saidBy }: { location?: string; saidBy?: string[] }) {
  const q = useAttention(location);
  const all = q.data?.data?.items ?? [];
  const said = new Set(saidBy ?? []);
  const items = all.filter((item) => !said.has(item.source));
  if (q.isLoading) {
    return <div className="h-9 animate-pulse-soft rounded-lg bg-ink-800/70" />;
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
        <li key={`${item.source}:${item.title}`} className="min-w-0 max-w-full">
          <Item item={item} />
        </li>
      ))}
    </ul>
  );
}
