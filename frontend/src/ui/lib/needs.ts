import type { AttentionItem, BriefItem } from "../../api/types";

export type NeedLevel = "urgent" | "warning" | "info";

export interface Need {
  key: string;
  level: NeedLevel;
  title: string;
  detail: string | null;
  action: { label: string; to: string; external?: boolean } | null;
  /** The attention item to dismiss with "got it", when the need is a chip that may be waved away. */
  dismissId: string | null;
  /** Amounts in it are a card's terms, not private. */
  open: boolean;
}

const LEVEL_RANK: Record<NeedLevel, number> = { urgent: 0, warning: 1, info: 2 };

/** Where each source's "one clear action" goes, in the new interface. */
const SOURCE_ACTION: Record<string, { label: string; to: string }> = {
  containers: { label: "Open systems", to: "/systems" },
  vault: { label: "Open systems", to: "/systems" },
  probes: { label: "Open systems", to: "/systems" },
  benefits: { label: "Open benefits", to: "/benefits" },
  recurring: { label: "See charges", to: "/money" },
  tasks: { label: "Open tasks", to: "/tasks" },
  finance: { label: "Open money", to: "/money" },
  lockin: { label: "Open health", to: "/health" },
  oura: { label: "Open health", to: "/health" },
  smarthome: { label: "Open smart home", to: "/smart-home" },
  withings: { label: "Open health", to: "/health" },
  weather: { label: "Open life", to: "/life" },
  calendar: { label: "Open life", to: "/life" },
  subway: { label: "Open life", to: "/life" },
  transit: { label: "Open life", to: "/life" },
};

/** The benefits chip title, reordered so the count leads; the credits themselves stay in the detail. */
export function creditsLine(title: string): string | null {
  // "Platinum: 3 credits expire in 9 days, $400.00 left" reads better as "3 Platinum credits expire in 9 days"
  const m = /^(.+?): (\d+ credits? expires? .+?), \$[\d,.]+ left$/.exec(title);
  if (!m) return null;
  const [count, ...rest] = m[2].split(" ");
  return `${count} ${m[1]} ${rest.join(" ")}`;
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
    const action = it.link
      ? { label: it.link === "/tasks" ? "Open tasks" : "Open", to: it.link, external: /^https?:/.test(it.link) }
      : (SOURCE_ACTION[it.source] ?? null);
    const credits = it.source === "benefits" ? creditsLine(it.title) : null;
    out.push({
      key: `a:${it.source}:${it.title}`,
      level,
      title: credits ?? plainTitle(it.title),
      detail: plainDetail(it.detail),
      action,
      dismissId: it.dismissable ? it.id : null,
      open: it.source === "benefits",
    });
  }
  for (const it of actions ?? []) {
    // The commute action is the day line's sentence; it never repeats here.
    if (it.key === "commute") continue;
    // Tasks come with the attention item, which can be waved away; the brief's copy would bring it straight back.
    if (it.key === "tasks") continue;
    const level: NeedLevel = it.tone === "bad" ? "urgent" : it.tone === "warn" ? "warning" : "info";
    const source = it.sources[0] ?? "";
    out.push({
      key: `b:${it.key}`,
      level,
      title: plainTitle(it.title),
      detail: plainDetail(it.detail),
      action: SOURCE_ACTION[source] ?? null,
      dismissId: null,
      open: source === "benefits",
    });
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
