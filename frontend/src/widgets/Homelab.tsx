import { Cpu, Globe, HardDrive, Laptop, Layers, Monitor, Network, Pencil, Plug, Router, Server, Smartphone, Speaker, Keyboard, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import type { KeyboardEvent } from "react";
import { useContainers, useHomelab, useProbes } from "../api/hooks";
import type { HomelabData, HomelabNode, HomelabNodeKind } from "../api/types";
import { Card } from "../components/Card";
import { CANVAS, KIND_COLOR, KIND_WORD, LINK_STYLE, cardBox, cardHeight, connectionWords, connections, groupBox, linkPath, nodeBox } from "../lib/homelab";

const ICON: Record<HomelabNodeKind, LucideIcon> = {
  internet: Globe,
  router: Router,
  patch: Layers,
  switch: Network,
  server: Server,
  pc: Cpu,
  laptop: Laptop,
  phone: Smartphone,
  monitor: Monitor,
  adapter: Plug,
  audio: Speaker,
  input: Keyboard,
  service: HardDrive,
};

type Live = { dot: "ok" | "bad" | null; line: string | null };

/** What the live checks say about a node: containers for the box, a probe for a service. */
function liveFor(node: HomelabNode, containers: ReturnType<typeof useContainers>["data"], probes: ReturnType<typeof useProbes>["data"]): Live {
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

function Detail({ node, data, live, onClose }: { node: HomelabNode; data: HomelabData; live: Live; onClose: () => void }) {
  const conns = connections(node, data.links, data.nodes);
  const b = cardBox(nodeBox(node), 320, cardHeight(node, conns.length));
  return (
    <foreignObject x={b.x} y={b.y} width={b.w} height={b.h} className="overflow-visible">
      <div
        className="rise-in h-full overflow-y-auto rounded-xl border border-ink-600 bg-ink-900 p-3 text-xs text-ink-300 shadow-xl"
        style={{ borderColor: KIND_COLOR[node.kind] }}
        role="dialog"
        aria-label={`${node.name} details`}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-sm font-semibold text-ink-100">{node.name}</div>
            <div className="text-ink-400">
              {KIND_WORD[node.kind]}
              {node.model ? `, ${node.model}` : ""}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="-mr-1 -mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-ink-400 hover:text-ink-100"
          >
            <X size={16} />
          </button>
        </div>
        {(node.ip || node.hostname || node.port) && (
          <div className="mt-1 font-mono text-ink-200">{[node.hostname, node.ip, node.port ? `port ${node.port}` : null].filter(Boolean).join(" · ")}</div>
        )}
        {live.line && <div className={`mt-1 ${live.dot === "bad" ? "text-rose-300" : "text-emerald-300"}`}>{live.line}</div>}
        {node.notes && <p className="mt-2 text-ink-300">{node.notes}</p>}
        {node.ports.length > 0 && (
          <ul className="mt-2 list-disc space-y-0.5 pl-4">
            {node.ports.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        {Object.keys(node.specs).length > 0 && (
          <dl className="mt-2 space-y-0.5">
            {Object.entries(node.specs).map(([k, v]) => (
              <div key={k} className="flex gap-2">
                <dt className="shrink-0 text-ink-500">{k}</dt>
                <dd className="min-w-0">{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {conns.length > 0 && (
          <ul className="mt-2 space-y-0.5 border-t border-ink-800 pt-2">
            {conns.map((c, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="inline-block h-0.5 w-4 shrink-0" style={{ backgroundColor: LINK_STYLE[c.link.kind].color }} aria-hidden />
                {connectionWords(c)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </foreignObject>
  );
}

export function HomelabMap({ data }: { data: HomelabData }) {
  const containers = useContainers();
  const probes = useProbes();
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [pulsed, setPulsed] = useState<string | null>(null);
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const focus = selected ?? hover;
  const touches = (id: string) =>
    focus ? data.links.some((l) => (l.from === focus && l.to === id) || (l.to === focus && l.from === id)) || id === focus : false;
  const pick = (id: string) => {
    setPulsed(id);
    setSelected((cur) => (cur === id ? null : id));
  };
  const onKey = (e: KeyboardEvent, id: string) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(id);
    }
    if (e.key === "Escape") setSelected(null);
  };
  const sel = selected ? byId.get(selected) : undefined;
  return (
    <div className="space-y-2">
      <svg
        viewBox={`0 0 ${CANVAS.w} ${CANVAS.h}`}
        className="h-auto w-full select-none"
        role="group"
        aria-label="Hardware and network map"
        onClick={() => setSelected(null)}
      >
        {data.groups.map((g) => {
          const b = groupBox(g.cells);
          return (
            <g key={g.id}>
              <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={12} fill="#ffffff" fillOpacity={0.025} stroke="#334155" strokeDasharray="4 4" />
              <text x={b.x + 10} y={b.y + 16} fill="#64748b" fontSize={11} fontWeight={600} letterSpacing={0.5}>
                {g.name.toUpperCase()}
              </text>
            </g>
          );
        })}
        {data.links.map((l, i) => {
          const a = byId.get(l.from);
          const b = byId.get(l.to);
          if (!a || !b) return null;
          const style = LINK_STYLE[l.kind];
          const lit = focus ? l.from === focus || l.to === focus : false;
          return (
            <path
              key={i}
              d={linkPath(nodeBox(a), nodeBox(b))}
              fill="none"
              stroke={style.color}
              strokeWidth={lit ? 3 : 1.5}
              strokeDasharray={style.dash}
              strokeOpacity={focus && !lit ? 0.2 : 0.85}
              strokeLinecap="round"
              className="homelab-link"
            >
              <title>{[style.label, l.label, `${a.name} to ${b.name}`].filter(Boolean).join(": ")}</title>
            </path>
          );
        })}
        {data.nodes.map((n) => {
          const b = nodeBox(n);
          const Icon = ICON[n.kind];
          const live = liveFor(n, containers.data, probes.data);
          const dim = focus ? !touches(n.id) : false;
          const color = KIND_COLOR[n.kind];
          return (
            <g
              key={n.id}
              role="button"
              tabIndex={0}
              aria-label={`${n.name}, ${KIND_WORD[n.kind]}`}
              aria-expanded={selected === n.id}
              className={`cursor-pointer outline-none focus-visible:[&>rect]:stroke-white ${pulsed === n.id ? "confirm-pulse" : ""}`}
              onAnimationEnd={() => setPulsed(null)}
              onClick={(e) => {
                e.stopPropagation();
                pick(n.id);
              }}
              onKeyDown={(e) => onKey(e, n.id)}
              onMouseEnter={() => setHover(n.id)}
              onMouseLeave={() => setHover(null)}
              opacity={dim ? 0.35 : 1}
            >
              <rect
                x={b.x}
                y={b.y}
                width={b.w}
                height={b.h}
                rx={10}
                fill="#0f172a"
                stroke={selected === n.id ? "#ffffff" : color}
                strokeWidth={selected === n.id ? 2 : 1.25}
              />
              <rect x={b.x} y={b.y} width={4} height={b.h} rx={2} fill={color} />
              <Icon x={b.x + 12} y={b.y + 10} width={16} height={16} color={color} aria-hidden />
              <text x={b.x + 34} y={b.y + 22} fill="#e2e8f0" fontSize={13} fontWeight={600}>
                {n.name}
              </text>
              <text x={b.x + 34} y={b.y + 39} fill="#94a3b8" fontSize={10.5}>
                {(live.line ?? n.model).slice(0, 34)}
                {(live.line ?? n.model).length > 34 ? "…" : ""}
              </text>
              {live.dot && <circle cx={b.x + b.w - 12} cy={b.y + 12} r={4} fill={live.dot === "ok" ? "#4ade80" : "#f87171"} />}
            </g>
          );
        })}
        {sel && <Detail node={sel} data={data} live={liveFor(sel, containers.data, probes.data)} onClose={() => setSelected(null)} />}
      </svg>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-500">
        {Object.entries(LINK_STYLE).map(([k, s]) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <svg width="22" height="6" aria-hidden>
              <line x1="1" y1="3" x2="21" y2="3" stroke={s.color} strokeWidth="2" strokeDasharray={s.dash} strokeLinecap="round" />
            </svg>
            {s.label}
          </span>
        ))}
        <span className="ml-auto inline-flex items-center gap-1">
          <Pencil size={11} /> Click a box for details; edit {data.edit} to change the map
        </span>
      </div>
    </div>
  );
}

export function HomelabWidget() {
  const q = useHomelab();
  return (
    <Card title="Hardware and network" icon={<Network size={16} />} query={q}>
      {(d) => <HomelabMap data={d} />}
    </Card>
  );
}
