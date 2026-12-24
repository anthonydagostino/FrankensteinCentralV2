import { formatInTimeZone } from "date-fns-tz";
import type { ContainerRow, ContainersData, Envelope, HomelabData, HomelabLink, HomelabLinkKind, HomelabNode, HomelabNodeKind, ProbesData } from "../api/types";
import { TZ } from "./format";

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
  console: "Console",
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
  console: "#a78bfa",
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

/** Cut a chip's second line at a word, never mid-number: "container ollama, port 11434, CPU only" to "container ollama". */
export function shortLine(text: string, max = 26): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const comma = cut.lastIndexOf(", ");
  const at = comma > 8 ? comma : cut.lastIndexOf(" ");
  return (at > 8 ? cut.slice(0, at) : cut).replace(/[,:;]$/, "");
}

/** Is a monitor on a sleep schedule dark right now (America/New_York)? Windows may cross midnight (23:00 to 07:00). */
export function screenOff(now: Date, sleep: string | null, wake: string | null): boolean {
  if (!sleep || !wake) return false;
  const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const cur = minutes(formatInTimeZone(now, TZ, "HH:mm"));
  const off = minutes(sleep);
  const on = minutes(wake);
  return off < on ? cur >= off && cur < on : cur >= off || cur < on;
}

/** "7:00 AM" for "07:00". */
export function clockWords(t: string): string {
  const h = Number(t.slice(0, 2));
  const m = t.slice(3, 5);
  return `${((h + 11) % 12) + 1}:${m} ${h < 12 ? "AM" : "PM"}`;
}

const dayWords = (seconds: number | null) => {
  if (seconds === null) return "";
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86400)} d`;
};

export function allContainers(containers: Envelope<ContainersData> | undefined): ContainerRow[] {
  return (containers?.data?.groups ?? []).flatMap((g) => g.containers).filter((c) => !c.hidden);
}

/** A container row by the name the yaml gives (with or without a leading slash, or the compose service). */
export function findContainer(name: string, containers: Envelope<ContainersData> | undefined): ContainerRow | undefined {
  const want = name.replace(/^\//, "");
  return allContainers(containers).find((c) => c.name.replace(/^\//, "") === want || c.display_name === want || c.service === want);
}

/** What the live checks say about a node: containers for the box, its container for a service, a probe, or a monitor's schedule. */
export function liveFor(
  node: HomelabNode,
  containers: Envelope<ContainersData> | undefined,
  probes: Envelope<ProbesData> | undefined,
  now: Date = new Date(),
): Live {
  if (node.kind === "server" && containers?.data) {
    const s = containers.data.summary;
    return { dot: s.unhealthy || s.restarting ? "bad" : "ok", line: `${s.running} of ${s.total} containers running` };
  }
  if (node.container) {
    const c = findContainer(node.container, containers);
    if (c) {
      const fine = c.state === "running" && c.health !== "unhealthy";
      const up = c.uptime_seconds !== null ? `up ${dayWords(c.uptime_seconds)}` : c.status;
      return {
        dot: fine ? "ok" : "bad",
        line: fine ? `${up}${c.restart_increased ? ", restarted" : ""}` : `${c.state}${c.health === "unhealthy" ? ", unhealthy" : ""}`,
      };
    }
  }
  if (node.probe && probes?.data) {
    const p = probes.data.probes.find((x) => x.name === node.probe);
    if (p) return { dot: p.ok ? "ok" : "bad", line: p.ok ? `up${p.latency_ms !== null ? `, ${p.latency_ms} ms` : ""}` : p.error || "down" };
  }
  if (node.sleep && node.wake) {
    const off = screenOff(now, node.sleep, node.wake);
    return { dot: null, line: off ? `screen off until ${clockWords(node.wake)}` : `screen on, off at ${clockWords(node.sleep)}` };
  }
  return { dot: null, line: null };
}

/** Containers on the box that no yaml node names, as nodes of their own, so every container is one click away. */
export function extraContainers(data: HomelabData, containers: Envelope<ContainersData> | undefined): HomelabNode[] {
  const named = new Set(
    data.nodes
      .map((n) => n.container)
      .filter((c): c is string => !!c)
      .map((c) => c.replace(/^\//, "")),
  );
  return allContainers(containers)
    .filter((c) => !named.has(c.name.replace(/^\//, "")) && !named.has(c.display_name) && !(c.service && named.has(c.service)))
    .map((c) => ({
      id: `container:${c.name}`,
      kind: "service",
      name: c.display_name || c.name.replace(/^\//, ""),
      model: c.image ? `image ${c.image}` : "container",
      group: null,
      pos: [0, 0],
      ip: null,
      hostname: null,
      port: null,
      probe: null,
      container: c.name,
      sleep: null,
      wake: null,
      notes: [c.project ? `Compose project ${c.project}.` : "", c.status, c.restart_count ? `Restarted ${c.restart_count} times.` : ""]
        .filter(Boolean)
        .join(" "),
      ports: c.ports,
      plugs: [],
      specs: {},
    }));
}

/** The one line above the picture: the box, its containers, the probes and the kiosk screen. */
export function rightNow(data: HomelabData, containers: Envelope<ContainersData> | undefined, probes: Envelope<ProbesData> | undefined, now: Date): string[] {
  const out: string[] = [];
  const s = containers?.data?.summary;
  if (s)
    out.push(
      `${s.running} of ${s.total} containers running${s.unhealthy ? `, ${s.unhealthy} unhealthy` : ""}${s.restarting ? `, ${s.restarting} restarting` : ""}`,
    );
  const pr = probes?.data?.probes;
  if (pr && pr.length) {
    const down = pr.filter((p) => !p.ok);
    out.push(down.length ? `${down.map((p) => p.name).join(", ")} not answering` : `all ${pr.length} services answering`);
  }
  const kiosk = data.nodes.find((n) => n.sleep && n.wake);
  if (kiosk)
    out.push(`kiosk ${screenOff(now, kiosk.sleep, kiosk.wake) ? `asleep until ${clockWords(kiosk.wake!)}` : `awake until ${clockWords(kiosk.sleep!)}`}`);
  return out;
}

/** Render an SVG element to a PNG download (2x), for the homelab documentation folder. */
export async function downloadSvgAsPng(svg: SVGSVGElement, filename: string): Promise<void> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.querySelectorAll("foreignObject").forEach((f) => f.remove());
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("font-family", "Inter, system-ui, sans-serif");
  const [, , vw, vh] = (clone.getAttribute("viewBox") ?? "0 0 1400 720").split(/\s+/).map(Number);
  clone.setAttribute("width", String(vw));
  clone.setAttribute("height", String(vh));
  const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("could not draw the picture"));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = vw * 2;
    canvas.height = vh * 2;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.fillStyle = "#0f141d";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = filename;
    a.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export type HomelabView = "setup" | "photo" | "map";
const VIEW_KEY = "fc.homelab.view";
export function readView(): HomelabView {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return v === "map" || v === "photo" ? v : "setup";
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
    node.plugs.length +
    (node.container ? 5 : 0) +
    (node.sleep ? 1 : 0) +
    Object.keys(node.specs).length +
    connectionCount;
  return Math.min(CANVAS.h - 8, 64 + lines * 18);
}
