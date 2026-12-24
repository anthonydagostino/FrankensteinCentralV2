import type { ContainersData, Envelope, HomelabLink, HomelabLinkKind, HomelabNode, HomelabNodeKind, ProbesData } from "../api/types";

/** The drawing grid: 14 columns and 9 rows of cells; a node box spans most of two columns. */
export const CELL_W = 100;
export const CELL_H = 72;
export const COLS = 14;
export const ROWS = 9;
export const NODE_W = 176;
export const NODE_H = 52;
export const PAD = 12;
export const CANVAS = { w: COLS * CELL_W, h: ROWS * CELL_H };

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function nodeBox(n: HomelabNode): Box {
  return { x: n.pos[0] * CELL_W + PAD, y: n.pos[1] * CELL_H + (CELL_H - NODE_H) / 2, w: NODE_W, h: NODE_H };
}

export function groupBox(cells: [number, number, number, number]): Box {
  const [c, r, w, h] = cells;
  return { x: c * CELL_W + 4, y: r * CELL_H + 4, w: w * CELL_W - 8, h: h * CELL_H - 8 };
}

const center = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** A smooth path between two boxes, leaving from the facing sides so lines never cross a box they belong to. */
export function linkPath(a: Box, b: Box): string {
  const ca = center(a);
  const cb = center(b);
  const dx = cb.x - ca.x;
  const dy = cb.y - ca.y;
  if (Math.abs(dx) > Math.abs(dy) + a.w / 2) {
    // side to side
    const x1 = dx > 0 ? a.x + a.w : a.x;
    const x2 = dx > 0 ? b.x : b.x + b.w;
    const mx = (x1 + x2) / 2;
    return `M ${x1} ${ca.y} C ${mx} ${ca.y}, ${mx} ${cb.y}, ${x2} ${cb.y}`;
  }
  // top to bottom
  const y1 = dy > 0 ? a.y + a.h : a.y;
  const y2 = dy > 0 ? b.y : b.y + b.h;
  const my = (y1 + y2) / 2;
  return `M ${ca.x} ${y1} C ${ca.x} ${my}, ${cb.x} ${my}, ${cb.x} ${y2}`;
}

export const LINK_STYLE: Record<HomelabLinkKind, { color: string; dash?: string; label: string }> = {
  ethernet: { color: "#60a5fa", label: "Ethernet" },
  display: { color: "#c084fc", label: "Display" },
  usb: { color: "#94a3b8", label: "USB or Docker" },
  audio: { color: "#f472b6", label: "Audio" },
  wifi: { color: "#34d399", dash: "4 4", label: "Wi-Fi" },
  tailscale: { color: "#34d399", dash: "6 4", label: "Tailscale or SSH" },
  power: { color: "#fbbf24", dash: "2 3", label: "Power" },
};

export const KIND_WORD: Record<HomelabNodeKind, string> = {
  internet: "Internet",
  router: "Router",
  patch: "Patch panel",
  switch: "Switch",
  server: "Server",
  pc: "PC",
  laptop: "Laptop",
  phone: "Phone",
  monitor: "Monitor",
  adapter: "Adapter",
  audio: "Speakers",
  input: "Input",
  service: "Service",
};

export const KIND_COLOR: Record<HomelabNodeKind, string> = {
  internet: "#64748b",
  router: "#818cf8",
  patch: "#818cf8",
  switch: "#818cf8",
  server: "#4ade80",
  pc: "#cbd5e1",
  laptop: "#cbd5e1",
  phone: "#fbbf24",
  monitor: "#c084fc",
  adapter: "#94a3b8",
  audio: "#f472b6",
  input: "#94a3b8",
  service: "#38bdf8",
};

/** The links that touch a node, each with the node at the other end. */
export function connections(node: HomelabNode, links: HomelabLink[], nodes: HomelabNode[]): { link: HomelabLink; other: HomelabNode; port: string }[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out: { link: HomelabLink; other: HomelabNode; port: string }[] = [];
  for (const link of links) {
    if (link.from === node.id && byId.has(link.to)) out.push({ link, other: byId.get(link.to)!, port: link.from_port });
    else if (link.to === node.id && byId.has(link.from)) out.push({ link, other: byId.get(link.from)!, port: link.to_port });
  }
  return out;
}

/** "Ethernet to Switch, blue Cat6" for one row of the detail list. */
export function connectionWords(c: { link: HomelabLink; other: HomelabNode; port: string }): string {
  const parts = [`${LINK_STYLE[c.link.kind].label} to ${c.other.name}`];
  if (c.link.label) parts.push(c.link.label);
  if (c.port) parts.push(`port ${c.port}`);
  return parts.join(", ");
}

/** Where the expanded card goes so it stays inside the canvas: right of the box when there is room, else left; above when near the bottom. */
export function cardBox(b: Box, w: number, h: number, canvas: { w: number; h: number } = CANVAS): Box {
  const x = b.x + w <= canvas.w - 4 ? b.x : Math.max(4, b.x + b.w - w);
  const y = b.y + h <= canvas.h - 4 ? b.y : Math.max(4, b.y + b.h - h);
  return { x, y, w, h };
}

export interface Live {
  dot: "ok" | "bad" | null;
  line: string | null;
}

/** What the live checks say about a node: containers for the box, a probe for a service. */
export function liveFor(node: HomelabNode, containers: Envelope<ContainersData> | undefined, probes: Envelope<ProbesData> | undefined): Live {
  if (node.kind === "server" && containers?.data) {
    const s = containers.data.summary;
    return { dot: s.unhealthy || s.restarting ? "bad" : "ok", line: `${s.running} of ${s.total} containers running` };
  }
  if (node.probe && probes?.data) {
    const p = probes.data.probes.find((x) => x.name === node.probe);
    if (p) return { dot: p.ok ? "ok" : "bad", line: p.ok ? `up${p.latency_ms !== null ? `, ${p.latency_ms} ms` : ""}` : p.error || "down" };
  }
  return { dot: null, line: null };
}

export type HomelabView = "setup" | "map";
const VIEW_KEY = "fc.homelab.view";
export function readView(): HomelabView {
  try {
    return localStorage.getItem(VIEW_KEY) === "map" ? "map" : "setup";
  } catch {
    return "setup";
  }
}
export function storeView(v: HomelabView): void {
  try {
    localStorage.setItem(VIEW_KEY, v);
  } catch {
    /* private mode */
  }
}

/** The height a card needs for its lines, so the box fits the text instead of guessing. */
export function cardHeight(node: HomelabNode, connectionCount: number): number {
  const lines =
    2 +
    (node.ip || node.hostname || node.port ? 1 : 0) +
    (node.notes ? Math.ceil(node.notes.length / 48) : 0) +
    node.ports.length +
    Object.keys(node.specs).length +
    connectionCount;
  return Math.min(CANVAS.h - 8, 64 + lines * 18);
}
