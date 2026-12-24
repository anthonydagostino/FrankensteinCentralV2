import {
  Cpu,
  Globe,
  HardDrive,
  Keyboard,
  Laptop,
  Layers,
  Map as MapIcon,
  Monitor,
  Network,
  Pencil,
  Plug,
  Router,
  Server,
  Smartphone,
  Speaker,
  Image as ImageIcon,
  Camera,
  Gamepad2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import type { KeyboardEvent } from "react";
import { useContainers, useHomelab, useProbes } from "../api/hooks";
import type { HomelabData, HomelabNodeKind } from "../api/types";
import { Card } from "../components/Card";
import {
  CANVAS,
  KIND_COLOR,
  KIND_WORD,
  LINK_STYLE,
  extraContainers,
  groupBox,
  linkPath,
  liveFor,
  nodeBox,
  readView,
  rightNow,
  shortLine,
  storeView,
  type HomelabView,
} from "../lib/homelab";
import { useNow } from "../lib/useNow";
import { useFullscreen } from "../lib/useFullscreen";
import { usePanZoom } from "../lib/usePanZoom";
import { HomelabDetail } from "./HomelabDetail";
import { HomelabPhotoView } from "./HomelabPhoto";
import { HomelabScene } from "./HomelabScene";
import { HomelabZoomBar } from "./HomelabZoomBar";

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
  console: Gamepad2,
  service: HardDrive,
};

export function HomelabMap({ data, now = new Date() }: { data: HomelabData; now?: Date }) {
  const containers = useContainers();
  const probes = useProbes();
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [pulsed, setPulsed] = useState<string | null>(null);
  const { attach, viewBox, handlers, cursor, scale, zoomIn, zoomOut, reset, dragged, download } = usePanZoom(CANVAS);
  const { attach: attachRoot, on: full, toggle: toggleFull, rootClass, pictureClass } = useFullscreen();
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const focus = selected ?? hover;
  const touches = (id: string) =>
    focus ? data.links.some((l) => (l.from === focus && l.to === id) || (l.to === focus && l.from === id)) || id === focus : false;
  const pick = (id: string) => {
    if (dragged()) return;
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
    <div ref={attachRoot} className={rootClass} data-fullscreen={full ? "on" : undefined}>
      <svg
        ref={attach}
        viewBox={viewBox}
        {...handlers}
        style={{ touchAction: "pan-y", cursor }}
        className={pictureClass}
        role="group"
        aria-label="Hardware and network map"
        onClick={() => !dragged() && setSelected(null)}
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
          const d = linkPath(nodeBox(a), nodeBox(b));
          return (
            <g key={i}>
              <path
                d={d}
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
              {lit && (
                <path d={d} fill="none" stroke="#ffffff" strokeWidth={1.5} strokeDasharray="6 14" strokeLinecap="round" className="homelab-flow" aria-hidden />
              )}
            </g>
          );
        })}
        {data.nodes.map((n) => {
          const b = nodeBox(n);
          const Icon = ICON[n.kind];
          const live = liveFor(n, containers.data, probes.data, now);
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
                {shortLine(live.line ?? n.model, 34)}
              </text>
              {live.dot && <circle cx={b.x + b.w - 12} cy={b.y + 12} r={4} fill={live.dot === "ok" ? "#4ade80" : "#f87171"} />}
            </g>
          );
        })}
        {sel && (
          <HomelabDetail node={sel} data={data} live={liveFor(sel, containers.data, probes.data, now)} at={nodeBox(sel)} onClose={() => setSelected(null)} />
        )}
      </svg>
      <HomelabZoomBar
        scale={scale}
        onIn={zoomIn}
        onOut={zoomOut}
        onReset={reset}
        onDownload={() => download("homelab-map.png")}
        full={full}
        onFull={toggleFull}
      />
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

/** One toggle: the desk as it stands, the real photo, or the wiring map. All three open the same details on a click. */
function Views({ data }: { data: HomelabData }) {
  const [view, setView] = useState<HomelabView>(readView);
  const [pulsed, setPulsed] = useState(false);
  const now = useNow(30_000);
  const containers = useContainers();
  const probes = useProbes();
  const status = rightNow(data, containers.data, probes.data, now);
  const extras = extraContainers(data, containers.data);
  const swap = (v: HomelabView) => {
    setView(v);
    storeView(v);
    setPulsed(true);
  };
  const tab = (v: HomelabView, label: string, Icon: typeof MapIcon) => (
    <button
      type="button"
      onClick={() => swap(v)}
      aria-pressed={view === v}
      className={`inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-xs ${view === v ? "bg-ink-800 text-ink-100" : "text-ink-400 hover:text-ink-200"}`}
    >
      <Icon size={14} className={view === v ? "icon-in" : undefined} key={`${v}-${view === v}`} /> {label}
    </button>
  );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={`flex gap-1 ${pulsed ? "confirm-pulse" : ""}`} onAnimationEnd={() => setPulsed(false)} role="tablist" aria-label="View">
          {tab("setup", "The setup", ImageIcon)}
          {data.photos.length > 0 && tab("photo", "Photo", Camera)}
          {tab("map", "Wiring map", MapIcon)}
        </div>
        {status.length > 0 && (
          <p className="text-[11px] text-ink-400" aria-label="Right now">
            {status.join(" · ")}
          </p>
        )}
      </div>
      {view === "setup" ? (
        <HomelabScene data={data} now={now} extras={extras} />
      ) : view === "photo" ? (
        <HomelabPhotoView data={data} now={now} />
      ) : (
        <HomelabMap data={data} now={now} />
      )}
    </div>
  );
}

export function HomelabWidget() {
  const q = useHomelab();
  return (
    <Card title="Hardware and network" icon={<Network size={16} />} query={q}>
      {(d) => <Views data={d} />}
    </Card>
  );
}
