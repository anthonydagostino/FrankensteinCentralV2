import type { AttentionItem, BriefItem } from "../../api/types";

export type NeedLevel = "urgent" | "warning" | "info";

export interface Need {
  key: string;
  level: NeedLevel;
  title: string;
  detail: string | null;
  action: { label: string; to: string; external?: boolean } | null;
}

const LEVEL_RANK: Record<NeedLevel, number> = { urgent: 0, warning: 1, info: 2 };

/** Where each source's "one clear action" goes, in the new interface. */
const SOURCE_ACTION: Record<string, { label: string; to: string }> = {
  containers: { label: "Open systems", to: "/systems" },
  vault: { label: "Open systems", to: "/systems" },
  probes: { label: "Open systems", to: "/systems" },
  benefits: { label: "Open benefits", to: "/benefits" },
  recurring: { label: "See charges", to: "/money" },
  finance: { label: "Open money", to: "/money" },
  lockin: { label: "Open health", to: "/health" },
  oura: { label: "Open health", to: "/health" },
  withings: { label: "Open health", to: "/health" },
  weather: { label: "Open life", to: "/life" },
  calendar: { label: "Open life", to: "/life" },
  subway: { label: "Open life", to: "/life" },
  transit: { label: "Open life", to: "/life" },
};

/** "Platinum: $5.01 A and $35.00 B and $300.00 C left, 9 days" becomes a count with the list as the detail. */
export function creditsLine(title: string): { title: string; detail: string } | null {
  const m = /^(.+?): (.+) left, (\d+) days?$/.exec(title);
  if (!m) return null;
  const parts = m[2].split(/ and /);
  const days = Number(m[3]);
  const when = days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
  return { title: `${parts.length} ${m[1]} credit${parts.length === 1 ? "" : "s"} expire${parts.length === 1 ? "s" : ""} ${when}`, detail: parts.join(", ") };
}

/** "Exited (1) 40 minutes ago" becomes "40 minutes ago, exit code 1"; "(unhealthy)" goes, the title already says so. */
export function plainDetail(detail: string | null): string | null {
  if (!detail) return null;
  return detail
    .replace(/^Exited \((\d+)\) (.*)$/, "$2, exit code $1")
    .replace(/\s*\(unhealthy\)/, "")
    .replace(/\s*\(healthy\)/, "");
}

/** Plain words for the things the backend says in its own dialect. */
export function plainTitle(title: string): string {
  return title
    .replace(/\bis exited\b/i, "stopped")
    .replace(/\bexited\b/i, "stopped")
    .replace(/\bis unhealthy\b/i, "is failing its health check")
    .replace(/\bis restarting\b/i, "keeps restarting")
    .replace(/^pihole\b/i, "Pi-hole")
    .replace(/^tautulli\b/i, "Tautulli")
    .replace(/^vaultwarden\b/i, "Vaultwarden")
    .replace(/\bNETFLIX\.COM\b/, "Netflix")
    .replace(/\.COM\b/g, "");
}

/** The three things that need you most, from the attention items and the brief's actions. Everything else waits on its page. */
export function pickNeeds(attention: AttentionItem[] | undefined, actions: BriefItem[] | undefined, limit = 3): Need[] {
  const out: Need[] = [];
  for (const it of attention ?? []) {
    const level: NeedLevel = it.severity === "critical" ? "urgent" : it.severity === "warning" ? "warning" : "info";
    const action = it.link ? { label: "Open", to: it.link, external: /^https?:/.test(it.link) } : (SOURCE_ACTION[it.source] ?? null);
    const credits = it.source === "benefits" ? creditsLine(it.title) : null;
    out.push({
      key: `a:${it.source}:${it.title}`,
      level,
      title: credits?.title ?? plainTitle(it.title),
      detail: credits?.detail ?? plainDetail(it.detail),
      action,
    });
  }
  for (const it of actions ?? []) {
    // The commute action is the day line's sentence; it never repeats here.
    if (it.key === "commute") continue;
    const level: NeedLevel = it.tone === "bad" ? "urgent" : it.tone === "warn" ? "warning" : "info";
    const source = it.sources[0] ?? "";
    out.push({ key: `b:${it.key}`, level, title: plainTitle(it.title), detail: plainDetail(it.detail), action: SOURCE_ACTION[source] ?? null });
  }
  // Benefit chips list every credit in one line; keep them but let real failures come first.
  out.sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]);
  const seen = new Set<string>();
  return out
    .filter((n) => {
      const k = n.title.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, limit);
}
