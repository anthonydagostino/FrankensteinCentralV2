/** Shared Recharts tooltip styling so every chart matches the card theme. */
export const TOOLTIP_STYLE = { background: "#171e1a", border: "1px solid #2f3a33", fontSize: 12 } as const;

/** Border, background, and radius shared by every card and page panel. */
export const PANEL_CLASS = "rounded-xl border border-ink-700 bg-ink-900/80";

/**
 * Attention items are colored by where they come from, so a strip of warnings is not a wall of one color: the box and
 * the icon take the source's hue and the title stays light for reading. Critical items are red whatever the source.
 */
const SOURCE_HUE: Record<string, { box: string; icon: string }> = {
  weather: { box: "border-sky-500/40 bg-sky-500/10", icon: "text-sky-300" },
  subway: { box: "border-orange-500/40 bg-orange-500/10", icon: "text-orange-300" },
  transit: { box: "border-orange-500/40 bg-orange-500/10", icon: "text-orange-300" },
  finance: { box: "border-teal-500/40 bg-teal-500/10", icon: "text-teal-300" },
  recurring: { box: "border-pink-500/40 bg-pink-500/10", icon: "text-pink-300" },
  benefits: { box: "border-indigo-500/40 bg-indigo-500/10", icon: "text-indigo-300" },
  vault: { box: "border-violet-500/40 bg-violet-500/10", icon: "text-violet-300" },
  containers: { box: "border-zinc-500/40 bg-zinc-500/10", icon: "text-zinc-300" },
  lockin: { box: "border-lime-500/40 bg-lime-500/10", icon: "text-lime-300" },
  oura: { box: "border-purple-500/40 bg-purple-500/10", icon: "text-purple-300" },
  calendar: { box: "border-cyan-500/40 bg-cyan-500/10", icon: "text-cyan-300" },
};
const CRITICAL_HUE = { box: "border-red-500/60 bg-red-500/15", icon: "text-red-300" };
const UNKNOWN_HUE = { box: "border-ink-600 bg-ink-800/60", icon: "text-ink-300" };

/** Box and icon classes for an attention item: its source's hue, or red when critical. The title is always `text-ink-100`. */
export function attentionClass(item: { severity: string; source: string }): { box: string; icon: string } {
  if (item.severity === "critical") return CRITICAL_HUE;
  return SOURCE_HUE[item.source] ?? UNKNOWN_HUE;
}

/** Severity to color classes, used by the weather alert banners. */
export const SEVERITY_CLASS = {
  critical: "border-red-500/50 bg-red-500/10 text-red-100",
  warning: "border-amber-500/50 bg-amber-500/10 text-amber-100",
  info: "border-sky-500/40 bg-sky-500/10 text-sky-100",
} as const;
