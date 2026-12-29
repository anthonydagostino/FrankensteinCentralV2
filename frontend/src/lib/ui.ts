import type { ChipTone } from "../components/Bars";

/** Shared Recharts tooltip styling so every chart matches the card theme. */
/**
 * Every chart tooltip: charcoal panel, light label and light item text. Recharts colors an item by its series fill
 * and falls back to black when a bar is colored per cell, so the item color is set here on purpose.
 */
export const TOOLTIP_STYLE = { background: "#1a1b1e", border: "1px solid #35383d", borderRadius: 8, fontSize: 12, color: "#cfd2d7" } as const;
export const TOOLTIP_PROPS = {
  contentStyle: TOOLTIP_STYLE,
  labelStyle: { color: "#cfd2d7", fontWeight: 600 },
  itemStyle: { color: "#cfd2d7" },
} as const;
/** An axis with small grey ticks and no lines: spread onto an XAxis or YAxis. (Recharts 2 finds its axes by component
 * type, so they cannot be wrapped in a component of our own.) */
export const AXIS = { tick: { fill: "#97a69c", fontSize: 10 }, axisLine: false, tickLine: false } as const;

/** The hover band behind a bar chart's column. */
export const TOOLTIP_CURSOR = { fill: "rgba(255, 255, 255, 0.06)" } as const;

/** Apply the saved backdrop to the document: the CSS keys on `data-backdrop`, so the kiosk and the dashboard both follow it. */
export function applyBackdrop(backdrop: "smoke" | "black" | undefined): void {
  if (typeof document === "undefined") return;
  if (backdrop) document.documentElement.dataset.backdrop = backdrop;
}

/** Border, background, and radius shared by every card and page panel. */
export const PANEL_CLASS = "panel-surface rounded-xl border border-ink-700 bg-ink-900/80";

/**
 * Attention items are colored by where they come from, so a strip of warnings is not a wall of one color: the box and
 * the icon take the source's hue and the title stays light for reading. Critical items are red whatever the source.
 */
export interface Hue {
  box: string; // border and fill of a chip or row
  icon: string; // the icon's color
  disc: string; // the filled disc behind an icon on the brief card
}
const SOURCE_HUE: Record<string, Hue> = {
  weather: { box: "border-sky-500/40 bg-sky-500/10", icon: "text-sky-300", disc: "bg-sky-500/20 text-sky-200" },
  subway: { box: "border-orange-500/40 bg-orange-500/10", icon: "text-orange-300", disc: "bg-orange-500/20 text-orange-200" },
  transit: { box: "border-orange-500/40 bg-orange-500/10", icon: "text-orange-300", disc: "bg-orange-500/20 text-orange-200" },
  finance: { box: "border-teal-500/40 bg-teal-500/10", icon: "text-teal-300", disc: "bg-teal-500/20 text-teal-200" },
  recurring: { box: "border-pink-500/40 bg-pink-500/10", icon: "text-pink-300", disc: "bg-pink-500/20 text-pink-200" },
  restock: { box: "border-rose-500/40 bg-rose-500/10", icon: "text-rose-300", disc: "bg-rose-500/20 text-rose-200" },
  renewals: { box: "border-amber-500/40 bg-amber-500/10", icon: "text-amber-300", disc: "bg-amber-500/20 text-amber-200" },
  subscriptions: { box: "border-fuchsia-500/40 bg-fuchsia-500/10", icon: "text-fuchsia-300", disc: "bg-fuchsia-500/20 text-fuchsia-200" },
  benefits: { box: "border-indigo-500/40 bg-indigo-500/10", icon: "text-indigo-300", disc: "bg-indigo-500/20 text-indigo-200" },
  vault: { box: "border-violet-500/40 bg-violet-500/10", icon: "text-violet-300", disc: "bg-violet-500/20 text-violet-200" },
  containers: { box: "border-zinc-500/40 bg-zinc-500/10", icon: "text-zinc-300", disc: "bg-zinc-500/20 text-zinc-200" },
  lockin: { box: "border-lime-500/40 bg-lime-500/10", icon: "text-lime-300", disc: "bg-lime-500/20 text-lime-200" },
  oura: { box: "border-purple-500/40 bg-purple-500/10", icon: "text-purple-300", disc: "bg-purple-500/20 text-purple-200" },
  withings: { box: "border-emerald-500/40 bg-emerald-500/10", icon: "text-emerald-300", disc: "bg-emerald-500/20 text-emerald-200" },
  tasks: { box: "border-fuchsia-500/40 bg-fuchsia-500/10", icon: "text-fuchsia-300", disc: "bg-fuchsia-500/20 text-fuchsia-200" },
  smarthome: { box: "border-amber-500/40 bg-amber-500/10", icon: "text-amber-300", disc: "bg-amber-500/20 text-amber-200" },
  calendar: { box: "border-cyan-500/40 bg-cyan-500/10", icon: "text-cyan-300", disc: "bg-cyan-500/20 text-cyan-200" },
};
const CRITICAL_HUE: Hue = { box: "border-red-500/60 bg-red-500/15", icon: "text-red-300", disc: "bg-red-500/20 text-red-200" };
const UNKNOWN_HUE: Hue = { box: "border-ink-600 bg-ink-800/60", icon: "text-ink-300", disc: "bg-ink-700 text-ink-200" };

/** The hue of a source, or neutral for one the map does not know. */
export function sourceHue(source: string | undefined): Hue {
  return (source && SOURCE_HUE[source]) || UNKNOWN_HUE;
}

/** Box and icon classes for an attention item: its source's hue, or red when critical. The title is always `text-ink-100`. */
export function attentionClass(item: { severity: string; source: string }): Hue {
  if (item.severity === "critical") return CRITICAL_HUE;
  return sourceHue(item.source);
}

/**
 * The hue of a brief item: red when its tone is bad, else the hue of the source that decides it. The brief lists sources
 * alphabetically, so the one to color by is the most specific: the first that is not the calendar or the ring, which
 * ride along with almost everything, then whatever is first.
 */
export function briefHue(item: { tone: string; sources: string[] }): Hue {
  if (item.tone === "bad") return CRITICAL_HUE;
  const lead = item.sources.find((s) => s !== "calendar" && s !== "oura") ?? item.sources[0];
  return sourceHue(lead);
}

/** Border, fill and text of a chip by tone. */
export const CHIP_TONES: Record<ChipTone, string> = {
  neutral: "border-ink-600 bg-ink-800 text-ink-300",
  good: "border-accent/40 bg-accent/10 text-accent",
  warn: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  bad: "border-red-500/40 bg-red-500/10 text-red-300",
  info: "border-sky-500/40 bg-sky-500/10 text-sky-300",
};

/** Severity to color classes, used by the weather alert banners. */
export const SEVERITY_CLASS = {
  critical: "border-red-500/50 bg-red-500/10 text-red-100",
  warning: "border-amber-500/50 bg-amber-500/10 text-amber-100",
  info: "border-sky-500/40 bg-sky-500/10 text-sky-100",
} as const;
