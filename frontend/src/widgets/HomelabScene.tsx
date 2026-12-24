import { useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { useContainers, useProbes } from "../api/hooks";
import type { HomelabData, HomelabNode } from "../api/types";
import { KIND_COLOR, liveFor, type Box } from "../lib/homelab";
import { HomelabDetail } from "./HomelabDetail";

/** The desk as it stands, front on: the rack on the left under the kiosk monitor, three monitors, the tower on the floor.
 *  Every part is keyed by a node id from config/homelab.yaml; a part whose node is gone is not drawn, and a node with no
 *  part is offered as a chip under the picture, so the yaml stays the one source. */
const SCENE = { w: 1400, h: 720 };

const BEZEL = "#1b2130";
const BODY = "#111827";
const EDGE = "#2b3446";

function Monitor({ x, y, w, h, label, children }: { x: number; y: number; w: number; h: number; label: string; children: ReactNode }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={6} fill={BEZEL} stroke={EDGE} />
      <rect x={x + 8} y={y + 8} width={w - 16} height={h - 26} rx={2} fill="#0b1020" />
      <g clipPath={`url(#clip-${label.replace(/\s/g, "")})`}>
        <clipPath id={`clip-${label.replace(/\s/g, "")}`}>
          <rect x={x + 8} y={y + 8} width={w - 16} height={h - 26} rx={2} />
        </clipPath>
        {children}
      </g>
      <text x={x + w / 2} y={y + h - 6} textAnchor="middle" fill="#64748b" fontSize={10} letterSpacing={0.6}>
        {label.toUpperCase()}
      </text>
    </g>
  );
}

/** Each part: where it is, how it is drawn. Boxes are the click targets, kept at least 40 px tall. */
const PARTS: { id: string; box: Box; draw: (live: { dot: "ok" | "bad" | null }) => ReactNode }[] = [
  {
    id: "mon-kiosk",
    box: { x: 150, y: 36, w: 262, h: 160 },
    draw: () => (
      <g>
        <rect x={274} y={150} width={14} height={70} fill="#0f172a" stroke={EDGE} />
        <rect x={248} y={30} width={66} height={10} rx={3} fill="#0f172a" stroke={EDGE} />
        <Monitor x={150} y={40} w={262} h={152} label="Kiosk, OptiPlex">
          <rect x={158} y={48} width={246} height={118} fill="#0a0f1a" />
          <rect x={166} y={56} width={110} height={16} rx={3} fill="#162033" />
          <rect x={166} y={78} width={54} height={40} rx={3} fill="#162033" />
          <rect x={226} y={78} width={54} height={40} rx={3} fill="#162033" />
          <rect x={286} y={56} width={110} height={62} rx={3} fill="#162033" />
          <rect x={166} y={124} width={230} height={36} rx={3} fill="#162033" />
          <circle cx={178} cy={64} r={3} fill="#4ade80" />
          <rect x={186} y={61} width={60} height={5} rx={2} fill="#4ade80" opacity={0.7} />
          <rect x={172} y={86} width={36} height={5} rx={2} fill="#94a3b8" opacity={0.6} />
          <rect x={232} y={86} width={36} height={5} rx={2} fill="#94a3b8" opacity={0.6} />
          <polyline points="292,110 312,98 332,104 352,86 372,92 392,78" fill="none" stroke="#4ade80" strokeWidth={1.5} />
        </Monitor>
      </g>
    ),
  },
  {
    id: "mon-left",
    box: { x: 440, y: 110, w: 300, h: 184 },
    draw: () => (
      <Monitor x={440} y={114} w={300} h={176} label="Monitor 1">
        <rect x={448} y={122} width={284} height={142} fill="url(#sky)" />
        <rect x={448} y={218} width={284} height={46} fill="url(#sand)" />
        <rect x={560} y={150} width={150} height={84} rx={2} fill="#0b0b0b" stroke="#334155" />
        <rect x={566} y={156} width={120} height={3} fill="#cbd5e1" />
        <rect x={566} y={163} width={90} height={3} fill="#cbd5e1" opacity={0.7} />
        <rect x={566} y={170} width={130} height={3} fill="#cbd5e1" opacity={0.7} />
        <rect x={566} y={177} width={70} height={3} fill="#cbd5e1" opacity={0.7} />
        <rect x={566} y={184} width={100} height={3} fill="#cbd5e1" opacity={0.7} />
        <rect x={566} y={196} width={120} height={3} fill="#86efac" />
        <rect x={690} y={195} width={5} height={5} fill="#86efac" />
      </Monitor>
    ),
  },
  {
    id: "mon-mid",
    box: { x: 760, y: 110, w: 300, h: 184 },
    draw: () => (
      <Monitor x={760} y={114} w={300} h={176} label="Monitor 2">
        <rect x={768} y={122} width={284} height={142} fill="#15171c" />
        <rect x={768} y={122} width={60} height={142} fill="#1c1f26" />
        <rect x={774} y={130} width={40} height={4} rx={1} fill="#64748b" />
        <rect x={774} y={140} width={46} height={3} rx={1} fill="#475569" />
        <rect x={774} y={148} width={34} height={3} rx={1} fill="#475569" />
        <rect x={774} y={156} width={44} height={3} rx={1} fill="#475569" />
        <rect x={840} y={134} width={190} height={4} rx={1} fill="#94a3b8" />
        <rect x={840} y={144} width={160} height={3} rx={1} fill="#64748b" />
        <rect x={840} y={152} width={200} height={3} rx={1} fill="#64748b" />
        <rect x={840} y={160} width={120} height={3} rx={1} fill="#64748b" />
        <rect x={840} y={176} width={200} height={28} rx={4} fill="#1f2937" />
        <rect x={848} y={186} width={100} height={3} rx={1} fill="#cbd5e1" />
        <rect x={840} y={214} width={190} height={3} rx={1} fill="#64748b" />
        <rect x={840} y={222} width={150} height={3} rx={1} fill="#64748b" />
        <rect x={840} y={246} width={200} height={12} rx={6} fill="#1f2937" stroke="#334155" />
      </Monitor>
    ),
  },
  {
    id: "mon-right",
    box: { x: 1080, y: 110, w: 300, h: 184 },
    draw: () => (
      <Monitor x={1080} y={114} w={300} h={176} label="Monitor 3">
        <rect x={1088} y={122} width={284} height={142} fill="#0a0a0a" />
        <rect x={1088} y={146} width={284} height={94} fill="#2a2f3a" />
        <rect x={1150} y={160} width={160} height={60} rx={3} fill="#e5e7eb" opacity={0.85} />
        <rect x={1170} y={190} width={120} height={14} rx={7} fill="#9ca3af" />
        <rect x={1300} y={150} width={60} height={80} fill="#1f2937" />
      </Monitor>
    ),
  },
  {
    id: "patch",
    box: { x: 186, y: 196, w: 188, h: 40 },
    draw: () => (
      <g>
        <rect x={186} y={200} width={188} height={34} rx={2} fill={BODY} stroke={EDGE} />
        <text x={192} y={212} fill="#64748b" fontSize={7} letterSpacing={0.5}>
          ENMANE
        </text>
        {Array.from({ length: 8 }, (_, i) => (
          <g key={i}>
            <text x={229 + i * 18 + 6} y={210} textAnchor="middle" fill="#cbd5e1" fontSize={7}>
              {i + 1}
            </text>
            <rect x={229 + i * 18} y={214} width={13} height={14} rx={1.5} fill="#0b1020" stroke="#475569" />
            <rect x={232} y={218} width={7} height={6} fill="#60a5fa" opacity={0} />
            <path
              d={`M ${235 + i * 18} 228 C ${235 + i * 18} 246, ${237 + i * 18} 250, ${237 + i * 18} 262`}
              fill="none"
              stroke="#60a5fa"
              strokeWidth={2.5}
              strokeLinecap="round"
            />
          </g>
        ))}
      </g>
    ),
  },
  {
    id: "switch",
    box: { x: 186, y: 256, w: 188, h: 40 },
    draw: () => (
      <g>
        <rect x={186} y={262} width={188} height={30} rx={2} fill="#1a2030" stroke={EDGE} />
        <text x={192} y={274} fill="#94a3b8" fontSize={7} fontWeight={700}>
          tp-link
        </text>
        <text x={192} y={284} fill="#64748b" fontSize={6}>
          TL-SG108
        </text>
        {Array.from({ length: 8 }, (_, i) => (
          <g key={i}>
            <rect x={230 + i * 18} y={272} width={14} height={12} rx={1.5} fill="#0b1020" stroke="#475569" />
            <circle cx={233 + i * 18} cy={270} r={1.6} fill={i === 0 || i === 7 ? "#4ade80" : "#1f2937"} />
          </g>
        ))}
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
        <circle cx={204} cy={324} r={2} fill={live.dot === "bad" ? "#f87171" : "#4ade80"} />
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
        <circle cx={422} cy={416} r={2} fill="#60a5fa" />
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
        <circle cx={1140} cy={498} r={8} fill="none" stroke="#f8fafc" strokeWidth={2.5} />
        <circle cx={1140} cy={498} r={3} fill="#f8fafc" />
        <rect x={1160} y={494} width={30} height={5} rx={2} fill="#1f2937" />
        <rect x={1160} y={503} width={30} height={5} rx={2} fill="#1f2937" />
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
    id: "router",
    box: { x: 20, y: 560, w: 110, h: 90 },
    draw: () => (
      <g>
        <path d="M 60 602 C 60 500, 60 300, 186 212" fill="none" stroke="#9ca3af" strokeWidth={2.5} strokeLinecap="round" opacity={0.8} />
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
        <line x1={75} y1={498} x2={75} y2={566} stroke="#9ca3af" strokeWidth={2} opacity={0.6} />
        <rect x={52} y={448} width={46} height={46} rx={4} fill="#e5e7eb" />
        <rect x={66} y={464} width={18} height={14} rx={1} fill="#334155" />
        <text x={75} y={486} textAnchor="middle" fill="#64748b" fontSize={6}>
          WALL
        </text>
      </g>
    ),
  },
];

/** The services on the box: chips on the wall above monitor 1, not furniture. */
const SERVICE_IDS = ["dash", "lockin", "ollama", "firefly"];

export function HomelabScene({ data }: { data: HomelabData }) {
  const containers = useContainers();
  const probes = useProbes();
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [pulsed, setPulsed] = useState<string | null>(null);
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const drawn = new Set<string>();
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
    return (
      <g
        key={node.id}
        role="button"
        tabIndex={0}
        aria-label={`${node.name}`}
        aria-expanded={selected === node.id}
        className={`cursor-pointer outline-none ${pulsed === node.id ? "confirm-pulse" : ""}`}
        onAnimationEnd={() => setPulsed(null)}
        onClick={(e) => {
          e.stopPropagation();
          pick(node.id);
        }}
        onKeyDown={(e) => onKey(e, node.id)}
        onMouseEnter={() => setHover(node.id)}
        onMouseLeave={() => setHover(null)}
        onFocus={() => setHover(node.id)}
        onBlur={() => setHover(null)}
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
  const selBox = sel ? (PARTS.find((p) => p.id === sel.id)?.box ?? { x: 440 + services.indexOf(sel) * 160, y: 60, w: 150, h: 40 }) : null;
  return (
    <div className="space-y-2">
      <svg
        viewBox={`0 0 ${SCENE.w} ${SCENE.h}`}
        className="h-auto w-full select-none"
        role="group"
        aria-label="The desk, front on"
        onClick={() => setSelected(null)}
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
          <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#3b82f6" />
            <stop offset="1" stopColor="#93c5fd" />
          </linearGradient>
          <linearGradient id="sand" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#d6b98c" />
            <stop offset="1" stopColor="#b08a5a" />
          </linearGradient>
          <pattern id="mesh" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="8" height="8" fill="#0b0e14" />
            <rect x="1" y="1" width="6" height="6" fill="none" stroke="#1f2937" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width={SCENE.w} height={520} fill="url(#wall)" />
        <rect y={520} width={SCENE.w} height={200} fill="url(#floor)" />
        <line x1={0} y1={520} x2={SCENE.w} y2={520} stroke="#0a0d12" strokeWidth={2} />
        {/* cables behind the desk: display from the tower to each monitor, audio to the speaker, ethernet to the tower */}
        <g opacity={0.55}>
          <path d="M 1175 470 C 1175 400, 590 420, 590 294" fill="none" stroke="#c084fc" strokeWidth={2} />
          <path d="M 1175 470 C 1175 400, 910 420, 910 294" fill="none" stroke="#c084fc" strokeWidth={2} />
          <path d="M 1175 470 C 1175 400, 1230 420, 1230 294" fill="none" stroke="#c084fc" strokeWidth={2} />
          <path d="M 1175 470 C 1175 440, 422 480, 422 430" fill="none" stroke="#f472b6" strokeWidth={2} />
          <path d="M 1200 470 C 1200 440, 374 470, 374 280" fill="none" stroke="#60a5fa" strokeWidth={2} />
          <path d="M 374 196 C 330 160, 300 170, 282 196" fill="none" stroke="#c084fc" strokeWidth={2} />
          <path d="M 374 282 C 380 300, 380 300, 374 322" fill="none" stroke="#60a5fa" strokeWidth={2} />
        </g>
        {/* the rack frame */}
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
        {/* the desk */}
        <rect x={100} y={430} width={1290} height={22} rx={4} fill="#d8d4cb" />
        <rect x={100} y={448} width={1290} height={6} fill="#b9b3a7" />
        <rect x={130} y={454} width={22} height={200} fill="#2a2f3a" />
        <rect x={1338} y={454} width={22} height={200} fill="#2a2f3a" />
        {PARTS.map((p) => {
          const node = byId.get(p.id);
          if (!node) return null;
          drawn.add(p.id);
          return hotspot(node, p.box, p.draw(liveFor(node, containers.data, probes.data)));
        })}
        {services.length > 0 && (
          <g>
            <text x={440} y={54} fill="#64748b" fontSize={10} letterSpacing={0.6}>
              RUNNING ON THE OPTIPLEX
            </text>
            {services.map((n, i) => {
              drawn.add(n.id);
              const live = liveFor(n, containers.data, probes.data);
              const box = { x: 440 + i * 160, y: 60, w: 150, h: 40 };
              return hotspot(
                n,
                box,
                <g>
                  <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={8} fill={BODY} stroke={KIND_COLOR.service} />
                  <text x={box.x + 12} y={box.y + 17} fill="#e2e8f0" fontSize={12} fontWeight={600}>
                    {n.name}
                  </text>
                  <text x={box.x + 12} y={box.y + 31} fill="#94a3b8" fontSize={9.5}>
                    {(live.line ?? n.model).slice(0, 26)}
                  </text>
                  {live.dot && <circle cx={box.x + box.w - 12} cy={box.y + 12} r={4} fill={live.dot === "ok" ? "#4ade80" : "#f87171"} />}
                </g>,
              );
            })}
          </g>
        )}
        {sel && selBox && (
          <HomelabDetail
            node={sel}
            data={data}
            live={liveFor(sel, containers.data, probes.data)}
            at={selBox}
            canvas={SCENE}
            onClose={() => setSelected(null)}
          />
        )}
      </svg>
      {data.nodes.some((n) => !drawn.has(n.id)) && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-500">
          <span>Not in the picture:</span>
          {data.nodes
            .filter((n) => !drawn.has(n.id))
            .map((n) => (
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
  );
}
