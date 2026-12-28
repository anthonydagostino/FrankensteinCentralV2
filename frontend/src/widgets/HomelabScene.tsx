import { useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { useContainers, useProbes } from "../api/hooks";
import type { HomelabData, HomelabNode } from "../api/types";
import { KIND_COLOR, LINK_STYLE, clockWords, liveFor, screenOff, shortLine, type Box, type Live } from "../lib/homelab";
import { useFullscreen } from "../lib/useFullscreen";
import { usePanZoom } from "../lib/usePanZoom";
import { HomelabDetail } from "./HomelabDetail";
import { HomelabZoomBar } from "./HomelabZoomBar";

/** The desk as it stands, front on: the kiosk monitor on its arm at the far left, the rack under monitor 1, monitors 2
 *  and 3, the tower on the floor, the router at the wall. Every part is keyed by a node id from config/homelab.yaml;
 *  a part whose node is gone is not drawn, and a node with no part is offered as a chip under the picture. */
const SCENE = { w: 1600, h: 720 };
const SHIFT = 200; // the desk drawing was laid out from x=0; the kiosk monitor hangs left of it

const BEZEL = "#1b2130";
const BODY = "#111827";
const EDGE = "#2b3446";

function Monitor({ x, y, w, h, label, off, children }: { x: number; y: number; w: number; h: number; label: string; off?: boolean; children: ReactNode }) {
  const id = `clip-${label.replace(/[^a-z0-9]/gi, "")}`;
  return (
    <g>
      <rect x={x + 6} y={y + 6} width={w} height={h} rx={6} fill="#000" opacity={0.35} />
      <rect x={x} y={y} width={w} height={h} rx={6} fill={BEZEL} stroke={EDGE} />
      <rect x={x + 8} y={y + 8} width={w - 16} height={h - 26} rx={2} fill="#0b1020" />
      <clipPath id={id}>
        <rect x={x + 8} y={y + 8} width={w - 16} height={h - 26} rx={2} />
      </clipPath>
      <g clipPath={`url(#${id})`} opacity={off ? 0.08 : 1}>
        {children}
      </g>
      {!off && <rect x={x + 8} y={y + 8} width={w - 16} height={h - 26} rx={2} fill="url(#glass)" />}
      <text x={x + w / 2} y={y + h - 6} textAnchor="middle" fill="#64748b" fontSize={10} letterSpacing={0.6}>
        {label.toUpperCase()}
      </text>
    </g>
  );
}

type Part = { id: string; box: Box; draw: (live: Live, now: Date, node: HomelabNode, hoverPort: (id: string | null) => void) => ReactNode };

/** Each part: where it is, how it is drawn. Boxes are the click targets, kept at least 40 px tall. Coordinates are in
 *  the desk's own frame, shifted right by SHIFT when drawn; the kiosk monitor sits at negative x on purpose. */
const PARTS: Part[] = [
  {
    id: "mon-kiosk",
    box: { x: -190, y: 56, w: 240, h: 150 },
    draw: (_live, now, node) => {
      const off = screenOff(now, node.sleep, node.wake);
      return (
        <g>
          <rect x={-40} y={110} width={60} height={10} rx={3} fill="#0f172a" stroke={EDGE} />
          <rect x={10} y={100} width={10} height={100} rx={3} fill="#0f172a" stroke={EDGE} />
          <Monitor x={-190} y={60} w={240} h={142} label={off ? `Kiosk, asleep until ${node.wake ? clockWords(node.wake) : ""}` : "Kiosk, OptiPlex"} off={off}>
            <rect x={-182} y={68} width={224} height={108} fill="#0a0f1a" />
            <rect x={-174} y={76} width={100} height={14} rx={3} fill="#162033" />
            <rect x={-174} y={96} width={48} height={36} rx={3} fill="#162033" />
            <rect x={-120} y={96} width={48} height={36} rx={3} fill="#162033" />
            <rect x={-66} y={76} width={100} height={56} rx={3} fill="#162033" />
            <rect x={-174} y={138} width={208} height={30} rx={3} fill="#162033" />
            <circle cx={-164} cy={83} r={3} fill="#4ade80" filter="url(#glow)" />
            <rect x={-156} y={80} width={56} height={5} rx={2} fill="#4ade80" opacity={0.7} />
            <polyline points="-60,126 -42,114 -24,120 -6,104 12,110 28,96" fill="none" stroke="#4ade80" strokeWidth={1.5} />
          </Monitor>
        </g>
      );
    },
  },
  {
    id: "mon-left",
    box: { x: 150, y: 36, w: 262, h: 160 },
    draw: () => (
      <g>
        <rect x={274} y={150} width={14} height={70} fill="#0f172a" stroke={EDGE} />
        <Monitor x={150} y={40} w={262} h={152} label="Monitor 1, over the rack">
          <rect x={158} y={48} width={246} height={118} fill="#15171c" />
          <rect x={158} y={48} width={246} height={10} fill="#1c1f26" />
          <rect x={158} y={58} width={52} height={108} fill="#1c1f26" />
          <rect x={164} y={64} width={36} height={3} rx={1} fill="#64748b" />
          <rect x={164} y={72} width={40} height={2.5} rx={1} fill="#475569" />
          <rect x={164} y={79} width={30} height={2.5} rx={1} fill="#475569" />
          <rect x={164} y={86} width={38} height={2.5} rx={1} fill="#475569" />
          <rect x={220} y={66} width={120} height={3} rx={1} fill="#94a3b8" />
          <rect x={220} y={74} width={150} height={2.5} rx={1} fill="#86efac" />
          <rect x={220} y={80} width={110} height={2.5} rx={1} fill="#86efac" opacity={0.7} />
          <rect x={220} y={86} width={140} height={2.5} rx={1} fill="#86efac" opacity={0.7} />
          <rect x={220} y={96} width={160} height={40} rx={3} fill="#0b0b0b" stroke="#334155" />
          <rect x={226} y={102} width={100} height={2.5} fill="#cbd5e1" />
          <rect x={226} y={108} width={130} height={2.5} fill="#cbd5e1" opacity={0.7} />
          <rect x={226} y={114} width={80} height={2.5} fill="#cbd5e1" opacity={0.7} />
          <rect x={226} y={120} width={120} height={2.5} fill="#cbd5e1" opacity={0.7} />
          <rect x={226} y={126} width={60} height={2.5} fill="#cbd5e1" opacity={0.7} />
          <rect x={220} y={146} width={160} height={10} rx={5} fill="#1f2937" stroke="#334155" />
        </Monitor>
      </g>
    ),
  },
  {
    id: "mon-mid",
    box: { x: 440, y: 110, w: 300, h: 184 },
    draw: () => (
      <Monitor x={440} y={114} w={300} h={176} label="Monitor 2">
        <rect x={448} y={122} width={284} height={142} fill="url(#league)" />
        <rect x={448} y={122} width={284} height={14} fill="#0b1020" opacity={0.6} />
        <rect x={456} y={127} width={60} height={4} rx={1} fill="#94a3b8" />
        {Array.from({ length: 10 }, (_, i) => {
          const col = i % 5;
          const row = Math.floor(i / 5);
          const tint = ["#7c3aed", "#2563eb", "#db2777", "#f59e0b", "#0ea5e9", "#ef4444", "#22c55e", "#a855f7", "#f97316", "#14b8a6"][i];
          return (
            <g key={i}>
              <rect x={458 + col * 54} y={142 + row * 58} width={46} height={46} rx={3} fill={tint} opacity={0.75} />
              <rect x={458 + col * 54} y={174 + row * 58} width={46} height={14} fill="#0b1020" opacity={0.7} />
              <rect x={464 + col * 54} y={179 + row * 58} width={30} height={3} rx={1} fill="#e2e8f0" opacity={0.8} />
            </g>
          );
        })}
      </Monitor>
    ),
  },
  {
    id: "mon-right",
    box: { x: 760, y: 110, w: 300, h: 184 },
    draw: () => (
      <Monitor x={760} y={114} w={300} h={176} label="Monitor 3">
        <rect x={768} y={122} width={284} height={142} fill="#0a0a0a" />
        <rect x={768} y={146} width={284} height={94} fill="#2a2f3a" />
        <rect x={830} y={160} width={160} height={60} rx={3} fill="#e5e7eb" opacity={0.85} />
        <rect x={850} y={190} width={120} height={14} rx={7} fill="#9ca3af" />
        <rect x={980} y={150} width={60} height={80} fill="#1f2937" />
      </Monitor>
    ),
  },
  {
    id: "patch",
    box: { x: 186, y: 196, w: 188, h: 40 },
    draw: (_l, _n, node, hoverPort) => (
      <g>
        <rect x={186} y={200} width={188} height={34} rx={2} fill={BODY} stroke={EDGE} />
        <text x={192} y={212} fill="#64748b" fontSize={7} letterSpacing={0.5}>
          ENMANE
        </text>
        {Array.from({ length: 8 }, (_, i) => {
          const plug = node.plugs.find((p) => p.port === String(i + 1));
          return (
            <g key={i} onMouseEnter={() => hoverPort(plug?.to ?? null)} onMouseLeave={() => hoverPort(null)}>
              <text x={229 + i * 18 + 6} y={210} textAnchor="middle" fill="#cbd5e1" fontSize={7}>
                {i + 1}
              </text>
              <rect x={229 + i * 18} y={214} width={13} height={14} rx={1.5} fill="#0b1020" stroke={plug ? "#60a5fa" : "#475569"} />
              <path
                d={`M ${235 + i * 18} 228 C ${235 + i * 18} 246, ${237 + i * 18} 250, ${237 + i * 18} 262`}
                fill="none"
                stroke="#60a5fa"
                strokeWidth={2.5}
                strokeLinecap="round"
              />
              <title>{plug ? `Panel port ${plug.port}: ${plug.label || plug.to}` : `Panel port ${i + 1}: jumper to switch port ${i + 1}`}</title>
            </g>
          );
        })}
      </g>
    ),
  },
  {
    id: "switch",
    box: { x: 186, y: 256, w: 188, h: 40 },
    draw: (_l, _n, node, hoverPort) => (
      <g>
        <rect x={186} y={262} width={188} height={30} rx={2} fill="#1a2030" stroke={EDGE} />
        <text x={192} y={274} fill="#94a3b8" fontSize={7} fontWeight={700}>
          tp-link
        </text>
        <text x={192} y={284} fill="#64748b" fontSize={6}>
          TL-SG108
        </text>
        {Array.from({ length: 8 }, (_, i) => {
          const plug = node.plugs.find((p) => p.port === String(i + 1));
          const lit = !!plug && /light on|lit|live/i.test(plug.label);
          return (
            <g key={i} onMouseEnter={() => hoverPort(plug?.to ?? null)} onMouseLeave={() => hoverPort(null)}>
              <rect x={230 + i * 18} y={272} width={14} height={12} rx={1.5} fill="#0b1020" stroke={plug ? "#60a5fa" : "#475569"} />
              <circle cx={233 + i * 18} cy={270} r={1.6} fill={lit ? "#4ade80" : "#1f2937"} filter={lit ? "url(#glow)" : undefined} />
              <title>{plug ? `Switch port ${plug.port}: ${plug.label || plug.to}` : `Switch port ${i + 1}: empty`}</title>
            </g>
          );
        })}
      </g>
    ),
  },
  {
    id: "optiplex",
    box: { x: 186, y: 300, w: 188, h: 46 },
    draw: (live) => (
      <g>
        <rect x={186} y={302} width={188} height={44} rx={3} fill="#0b0e14" stroke={EDGE} />
        <rect x={262} y={304} width={110} height={40} fill="url(#mesh)" />
        <circle cx={204} cy={324} r={5} fill="#0b0e14" stroke="#475569" />
        <circle cx={204} cy={324} r={2} fill={live.dot === "bad" ? "#f87171" : "#4ade80"} filter="url(#glow)" />
        <rect x={218} y={320} width={10} height={6} rx={1} fill="#0b1020" stroke="#475569" />
        <rect x={234} y={320} width={10} height={6} rx={1} fill="#0b1020" stroke="#60a5fa" />
        <circle cx={300} cy={324} r={10} fill="#0b0e14" stroke="#94a3b8" />
        <text x={300} y={327} textAnchor="middle" fill="#cbd5e1" fontSize={7} fontWeight={700}>
          DELL
        </text>
      </g>
    ),
  },
  {
    id: "shelf",
    box: { x: 186, y: 362, w: 188, h: 60 },
    draw: () => (
      <g>
        <rect x={182} y={366} width={196} height={6} fill="#1f2937" stroke={EDGE} />
        <ellipse cx={262} cy={398} rx={46} ry={16} fill="none" stroke="#9ca3af" strokeWidth={3} />
        <ellipse cx={266} cy={402} rx={40} ry={13} fill="none" stroke="#9ca3af" strokeWidth={3} opacity={0.8} />
        <rect x={322} y={404} width={40} height={6} rx={3} fill="#e5e7eb" />
        <rect x={360} y={405} width={10} height={4} fill="#e5e7eb" />
      </g>
    ),
  },
  {
    id: "speakers",
    box: { x: 400, y: 330, w: 44, h: 100 },
    draw: () => (
      <g>
        <rect x={404} y={334} width={36} height={96} rx={4} fill="#0b0e14" stroke={EDGE} />
        <circle cx={422} cy={360} r={11} fill="#111827" stroke="#334155" />
        <circle cx={422} cy={396} r={8} fill="#111827" stroke="#334155" />
        <circle cx={422} cy={416} r={2} fill="#60a5fa" filter="url(#glow)" />
        <text x={422} y={345} textAnchor="middle" fill="#475569" fontSize={5}>
          INSIGNIA
        </text>
      </g>
    ),
  },
  {
    id: "tower",
    box: { x: 1110, y: 466, w: 130, h: 230 },
    draw: () => (
      <g>
        <rect x={1114} y={470} width={122} height={222} rx={6} fill="#0b0e14" stroke={EDGE} />
        <rect x={1122} y={478} width={106} height={206} rx={4} fill="#0e121a" />
        <circle cx={1140} cy={498} r={8} fill="none" stroke="#f8fafc" strokeWidth={2.5} filter="url(#glow)" />
        <circle cx={1140} cy={498} r={3} fill="#f8fafc" />
        <rect x={1160} y={494} width={30} height={5} rx={2} fill="#1f2937" />
        <rect x={1160} y={503} width={30} height={5} rx={2} fill="#1f2937" />
        <text x={1175} y={676} textAnchor="middle" fill="#64748b" fontSize={9} letterSpacing={1}>
          ASUS
        </text>
        <rect x={1240} y={600} width={60} height={92} rx={3} fill="#0a0a0a" stroke="#1f2937" />
        <text x={1270} y={640} textAnchor="middle" fill="#4ade80" fontSize={6} fontWeight={700}>
          GEFORCE
        </text>
        <text x={1270} y={650} textAnchor="middle" fill="#4ade80" fontSize={6}>
          GTX 1060
        </text>
        {Array.from({ length: 6 }, (_, i) => (
          <rect key={i} x={1130} y={540 + i * 20} width={90} height={2} fill="#1f2937" />
        ))}
      </g>
    ),
  },
  {
    id: "keyboard",
    box: { x: 700, y: 388, w: 300, h: 44 },
    draw: () => (
      <g>
        <rect x={704} y={398} width={292} height={30} rx={8} fill="#0b0e14" stroke={EDGE} />
        {Array.from({ length: 3 }, (_, r) =>
          Array.from({ length: 22 }, (_, c) => <rect key={`${r}-${c}`} x={714 + c * 12.4} y={403 + r * 7.5} width={9} height={5} rx={1} fill="#1f2937" />),
        )}
      </g>
    ),
  },
  {
    id: "usbc",
    box: { x: 452, y: 384, w: 70, h: 46 },
    draw: () => (
      <g>
        <path d="M 486 400 C 486 330, 420 270, 374 232" fill="none" stroke="#60a5fa" strokeWidth={2.5} strokeLinecap="round" />
        <rect x={470} y={402} width={34} height={14} rx={3} fill="#0b0e14" stroke="#475569" />
        <path d="M 470 409 C 456 409, 456 424, 466 426" fill="none" stroke="#0b0e14" strokeWidth={3} strokeLinecap="round" />
        <rect x={462} y={422} width={8} height={5} rx={1} fill="#334155" />
      </g>
    ),
  },
  {
    id: "laptop",
    box: { x: 530, y: 392, w: 160, h: 40 },
    draw: () => (
      <g>
        <path d="M 540 426 L 548 404 L 682 404 L 686 426 Z" fill="#1f2937" stroke={EDGE} />
        <rect x={536} y={424} width={154} height={6} rx={2} fill="#111827" stroke={EDGE} />
        <text x={614} y={417} textAnchor="middle" fill="#64748b" fontSize={7}>
          LAPTOP, WHEN DOCKED
        </text>
      </g>
    ),
  },
  {
    id: "phone",
    box: { x: 1266, y: 372, w: 44, h: 60 },
    draw: () => (
      <g>
        <rect x={1276} y={376} width={26} height={52} rx={5} fill="#0b0e14" stroke="#fbbf24" />
        <rect x={1280} y={382} width={18} height={40} rx={2} fill="#162033" />
        <circle cx={1289} cy={388} r={1.5} fill="#4ade80" />
      </g>
    ),
  },
  {
    id: "gamecube",
    box: { x: -150, y: 372, w: 90, h: 58 },
    draw: () => (
      <g>
        <rect x={-140} y={386} width={64} height={44} rx={5} fill="#9ca3af" stroke="#6b7280" />
        <rect x={-134} y={380} width={52} height={8} rx={3} fill="#a1a1aa" stroke="#6b7280" />
        <circle cx={-108} cy={394} r={7} fill="#71717a" stroke="#52525b" />
        {Array.from({ length: 4 }, (_, i) => (
          <circle key={i} cx={-130 + i * 14} cy={420} r={3} fill="#3f3f46" />
        ))}
        <path d="M -76 414 C -70 420, -68 426, -66 430" fill="none" stroke="#52525b" strokeWidth={1.5} />
        <rect x={-66} y={416} width={16} height={12} rx={4} fill="#7c3aed" />
      </g>
    ),
  },
  {
    id: "router",
    box: { x: 20, y: 560, w: 110, h: 90 },
    draw: () => (
      <g>
        <line x1={50} y1={566} x2={46} y2={596} stroke="#475569" strokeWidth={3} strokeLinecap="round" />
        <line x1={100} y1={566} x2={104} y2={596} stroke="#475569" strokeWidth={3} strokeLinecap="round" />
        <rect x={30} y={596} width={90} height={34} rx={5} fill="#0b0e14" stroke={EDGE} />
        {Array.from({ length: 5 }, (_, i) => (
          <circle key={i} cx={46 + i * 14} cy={614} r={2} fill={i < 4 ? "#4ade80" : "#1f2937"} />
        ))}
      </g>
    ),
  },
  {
    id: "isp",
    box: { x: 20, y: 440, w: 110, h: 60 },
    draw: () => (
      <g>
        <rect x={52} y={448} width={46} height={46} rx={4} fill="#e5e7eb" />
        <rect x={66} y={464} width={18} height={14} rx={1} fill="#334155" />
        <text x={75} y={486} textAnchor="middle" fill="#64748b" fontSize={6}>
          WALL
        </text>
      </g>
    ),
  },
];

/** Cables behind the desk, keyed by the link they stand for, so hovering either end lights the cable. */
const CABLES: { from: string; to: string; d: string; kind: keyof typeof LINK_STYLE }[] = [
  { from: "tower", to: "mon-left", kind: "display", d: "M 1175 470 C 1175 400, 282 440, 282 192" },
  { from: "tower", to: "mon-mid", kind: "display", d: "M 1175 470 C 1175 400, 590 420, 590 294" },
  { from: "tower", to: "mon-right", kind: "display", d: "M 1175 470 C 1175 400, 910 420, 910 294" },
  { from: "tower", to: "speakers", kind: "audio", d: "M 1175 470 C 1175 440, 422 480, 422 430" },
  { from: "tower", to: "keyboard", kind: "usb", d: "M 1175 470 C 1175 445, 850 460, 850 428" },
  { from: "tower", to: "patch", kind: "ethernet", d: "M 1200 470 C 1200 440, 380 470, 376 226" },
  { from: "optiplex", to: "mon-kiosk", kind: "display", d: "M 186 324 C 100 324, 40 300, 10 202" },
  { from: "optiplex", to: "patch", kind: "ethernet", d: "M 374 322 C 384 300, 384 250, 374 226" },
  { from: "router", to: "patch", kind: "ethernet", d: "M 60 602 C 60 500, 60 300, 186 212" },
  { from: "isp", to: "router", kind: "ethernet", d: "M 75 498 L 75 566" },
];

/** The services on the box: chips on the wall above monitors 2 and 3, not furniture. */
const SERVICE_IDS = ["dash", "lockin", "ollama", "firefly"];

export function HomelabScene({ data, now, extras }: { data: HomelabData; now: Date; extras: HomelabNode[] }) {
  const containers = useContainers();
  const probes = useProbes();
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [pulsed, setPulsed] = useState<string | null>(null);
  const { attach, viewBox, handlers, cursor, scale, zoomIn, zoomOut, reset, dragged, download } = usePanZoom(SCENE);
  const { attach: attachRoot, on: full, toggle: toggleFull, rootClass, pictureClass } = useFullscreen();
  const byId = new Map([...data.nodes, ...extras].map((n) => [n.id, n]));
  const drawn = new Set<string>();
  const focus = selected ?? hover;
  const linked = (id: string) => data.links.some((l) => (l.from === focus && l.to === id) || (l.to === focus && l.from === id));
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
  const hotspot = (node: HomelabNode, box: Box, children: ReactNode) => {
    const on = selected === node.id || hover === node.id;
    const dim = focus !== null && focus !== node.id && !linked(node.id);
    return (
      <g
        key={node.id}
        role="button"
        tabIndex={0}
        aria-label={node.name}
        aria-expanded={selected === node.id}
        className={`cursor-pointer outline-none ${pulsed === node.id ? "confirm-pulse" : ""}`}
        onAnimationEnd={() => setPulsed(null)}
        onClick={(e) => {
          e.stopPropagation();
          if (!dragged()) pick(node.id); // only here: the chips under the picture are not what was dragged
        }}
        onKeyDown={(e) => onKey(e, node.id)}
        onMouseEnter={() => setHover(node.id)}
        onMouseLeave={() => setHover(null)}
        onFocus={() => setHover(node.id)}
        onBlur={() => setHover(null)}
        opacity={dim ? 0.45 : 1}
      >
        {children}
        <rect
          x={box.x - 4}
          y={box.y - 4}
          width={box.w + 8}
          height={box.h + 8}
          rx={10}
          fill={KIND_COLOR[node.kind]}
          fillOpacity={on ? 0.08 : 0}
          stroke={KIND_COLOR[node.kind]}
          strokeWidth={on ? 2 : 0}
        />
        <title>{node.name}</title>
      </g>
    );
  };
  const services = SERVICE_IDS.map((id) => byId.get(id)).filter((n): n is HomelabNode => !!n);
  const sel = selected ? byId.get(selected) : undefined;
  const chipBox = (i: number) => ({ x: 440 + i * 160, y: 60, w: 150, h: 40 });
  const extraBox = (i: number) => ({ x: 440 + (i % 6) * 160, y: 660, w: 150, h: 40 });
  const selBox = sel
    ? (PARTS.find((p) => p.id === sel.id)?.box ??
      (services.includes(sel) ? chipBox(services.indexOf(sel)) : extras.includes(sel) ? extraBox(extras.indexOf(sel)) : { x: 440, y: 60, w: 150, h: 40 }))
    : null;
  const cable = (c: (typeof CABLES)[number], i: number) => {
    const lit = focus !== null && (c.from === focus || c.to === focus);
    const style = LINK_STYLE[c.kind];
    return (
      <g key={i}>
        <path
          d={c.d}
          fill="none"
          stroke={style.color}
          strokeWidth={lit ? 3.5 : 2}
          strokeDasharray={style.dash}
          strokeOpacity={focus === null ? 0.5 : lit ? 1 : 0.12}
          strokeLinecap="round"
        />
        {lit && <path d={c.d} fill="none" stroke="#ffffff" strokeWidth={1.5} strokeDasharray="6 14" strokeLinecap="round" className="homelab-flow" />}
      </g>
    );
  };
  return (
    <div ref={attachRoot} className={rootClass} data-fullscreen={full ? "on" : undefined}>
      <svg
        ref={attach}
        viewBox={viewBox}
        {...handlers}
        style={{ touchAction: "pan-y", cursor }}
        className={pictureClass}
        role="group"
        aria-label="The desk, front on"
        onClick={() => !dragged() && setSelected(null)}
      >
        <defs>
          <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#141a26" />
            <stop offset="1" stopColor="#0f141d" />
          </linearGradient>
          <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#3b2a1a" />
            <stop offset="1" stopColor="#2a1d12" />
          </linearGradient>
          <linearGradient id="league" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#1e3a8a" />
            <stop offset="1" stopColor="#0f172a" />
          </linearGradient>
          <linearGradient id="glass" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffffff" stopOpacity={0.08} />
            <stop offset="0.5" stopColor="#ffffff" stopOpacity={0} />
          </linearGradient>
          <pattern id="mesh" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="8" height="8" fill="#0b0e14" />
            <rect x="1" y="1" width="6" height="6" fill="none" stroke="#1f2937" strokeWidth="1" />
          </pattern>
          <filter id="glow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="1.6" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <rect width={SCENE.w} height={520} fill="url(#wall)" />
        <path d="M 0 30 Q 200 70, 400 36 T 800 40 T 1200 34 T 1600 44" fill="none" stroke="#1f2937" strokeWidth={1.5} />
        {Array.from({ length: 14 }, (_, i) => {
          const x = 60 + i * 112;
          const y = 36 + 12 * Math.sin(i * 1.3) + 14;
          const tint = ["#f87171", "#fbbf24", "#4ade80", "#60a5fa", "#f472b6"][i % 5];
          return <circle key={i} cx={x} cy={y} r={3.5} fill={tint} filter="url(#glow)" opacity={0.9} />;
        })}
        <rect y={520} width={SCENE.w} height={200} fill="url(#floor)" />
        <line x1={0} y1={520} x2={SCENE.w} y2={520} stroke="#0a0d12" strokeWidth={2} />
        <g transform={`translate(${SHIFT}, 0)`}>
          <g>{CABLES.map(cable)}</g>
          <g>
            <rect x={168} y={184} width={14} height={246} fill="#0b0e14" stroke={EDGE} />
            <rect x={376} y={184} width={14} height={246} fill="#0b0e14" stroke={EDGE} />
            <rect x={168} y={184} width={222} height={12} fill="#0b0e14" stroke={EDGE} />
            {Array.from({ length: 14 }, (_, i) => (
              <g key={i}>
                <circle cx={175} cy={204 + i * 16} r={2} fill="#1f2937" />
                <circle cx={383} cy={204 + i * 16} r={2} fill="#1f2937" />
              </g>
            ))}
          </g>
          <rect x={-200} y={452} width={1590} height={14} fill="#000" opacity={0.3} />
          <rect x={-200} y={430} width={1590} height={22} rx={4} fill="#d8d4cb" />
          <rect x={-200} y={448} width={1590} height={6} fill="#b9b3a7" />
          <rect x={-170} y={454} width={22} height={200} fill="#2a2f3a" />
          <rect x={1338} y={454} width={22} height={200} fill="#2a2f3a" />
          {PARTS.map((p) => {
            const node = byId.get(p.id);
            if (!node) return null;
            drawn.add(p.id);
            return hotspot(
              node,
              p.box,
              p.draw(liveFor(node, containers.data, probes.data, now), now, node, (to) => setHover(to ?? node.id)),
            );
          })}
          {services.length > 0 && (
            <g>
              <text x={440} y={54} fill="#64748b" fontSize={10} letterSpacing={0.6}>
                RUNNING ON THE OPTIPLEX
              </text>
              {services.map((n, i) => {
                drawn.add(n.id);
                const live = liveFor(n, containers.data, probes.data, now);
                const box = chipBox(i);
                return hotspot(
                  n,
                  box,
                  <g>
                    <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={8} fill={BODY} stroke={KIND_COLOR.service} />
                    <text x={box.x + 12} y={box.y + 17} fill="#e2e8f0" fontSize={12} fontWeight={600}>
                      {n.name}
                    </text>
                    <text x={box.x + 12} y={box.y + 31} fill="#94a3b8" fontSize={9.5}>
                      {shortLine(live.line ?? n.model)}
                    </text>
                    {live.dot && <circle cx={box.x + box.w - 12} cy={box.y + 12} r={4} fill={live.dot === "ok" ? "#4ade80" : "#f87171"} filter="url(#glow)" />}
                  </g>,
                );
              })}
            </g>
          )}
          {extras.length > 0 && (
            <g>
              <text x={440} y={652} fill="#64748b" fontSize={10} letterSpacing={0.6}>
                ALSO ON THE BOX
              </text>
              {extras.slice(0, 6).map((n, i) => {
                const live = liveFor(n, containers.data, probes.data, now);
                const box = extraBox(i);
                return hotspot(
                  n,
                  box,
                  <g>
                    <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={8} fill={BODY} stroke="#334155" />
                    <text x={box.x + 12} y={box.y + 17} fill="#cbd5e1" fontSize={12} fontWeight={600}>
                      {n.name.slice(0, 18)}
                    </text>
                    <text x={box.x + 12} y={box.y + 31} fill="#94a3b8" fontSize={9.5}>
                      {shortLine(live.line ?? n.model)}
                    </text>
                    {live.dot && <circle cx={box.x + box.w - 12} cy={box.y + 12} r={4} fill={live.dot === "ok" ? "#4ade80" : "#f87171"} filter="url(#glow)" />}
                  </g>,
                );
              })}
            </g>
          )}
          {sel && selBox && (
            <HomelabDetail
              node={sel}
              data={data}
              live={liveFor(sel, containers.data, probes.data, now)}
              at={selBox}
              canvas={{ w: SCENE.w - SHIFT, h: SCENE.h }}
              onClose={() => setSelected(null)}
            />
          )}
        </g>
      </svg>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <HomelabZoomBar
          scale={scale}
          onIn={zoomIn}
          onOut={zoomOut}
          onReset={reset}
          onDownload={() => download("homelab-setup.png")}
          full={full}
          onFull={toggleFull}
        />
        {(data.nodes.some((n) => !drawn.has(n.id)) || extras.length > 6) && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-500">
            <span>Not in the picture:</span>
            {[...data.nodes.filter((n) => !drawn.has(n.id)), ...extras.slice(6)].map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => pick(n.id)}
                className="h-10 rounded-lg border border-ink-700 px-3 text-ink-300 hover:border-accent/50"
              >
                {n.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
