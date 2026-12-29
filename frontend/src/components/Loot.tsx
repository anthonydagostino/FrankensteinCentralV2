import type { GearItem } from "../api/types";

/* Everything the character can wear, drawn on the figure's own grid (its center line is x = 100, its feet y = 302), so the
   wardrobe shows the very same drawing cropped. Keys come from backend/app/services/loot.py. */
const INK = "#0a0a0c";
const GOLD = "#e3b94f";
type Item = string | null | undefined;
const SIDES = [-1, 1] as const;
const o = { stroke: INK, strokeWidth: 1.5, strokeLinejoin: "round" } as const;

export function Head({ item }: { item: Item }) {
  switch (item) {
    case "headband":
      return (
        <g {...o}>
          <rect x="77" y="26" width="46" height="8" rx="2" fill="#e2574c" />
          <path d="M77 30h46" stroke="#fff" strokeWidth="1.5" />
        </g>
      );
    case "nightcap":
      return (
        <g {...o}>
          <path d="M77 26 Q84 -4 116 2 Q138 8 136 34 Q126 16 122 26 Z" fill="#6f7fd6" />
          <rect x="75" y="21" width="50" height="9" rx="4.5" fill="#eef0f5" />
          <circle cx="136" cy="37" r="5.5" fill="#eef0f5" />
        </g>
      );
    case "tophat":
      return (
        <g {...o}>
          <path d="M83 20 L80 -16 H120 L117 20 Z" fill="#3a3d48" />
          <path d="M82.5 12 H117.6 L117 20 H83 Z" fill="#a63a4a" />
          <rect x="70" y="17" width="60" height="7" rx="3.5" fill="#3a3d48" />
        </g>
      );
    case "horned":
      return (
        <g {...o}>
          {SIDES.map((s) => (
            <path key={s} d={`M${100 + s * 19} 14 Q${100 + s * 42} 14 ${100 + s * 40} -12 Q${100 + s * 34} 0 ${100 + s * 17} 2 Z`} fill="#efe6cf" />
          ))}
          <path d="M76 30 Q74 -4 100 -5 Q126 -4 124 30 Z" fill="#9aa1ac" />
          <path d="M96 -5 h8 V38 h-8 Z M76 24 H124 V31 H76 Z" fill="#6f7681" />
        </g>
      );
    case "wizard":
      return (
        <g {...o}>
          <path d="M80 20 L104 -24 Q112 -20 108 -12 L122 20 Z" fill="#5a49b5" />
          <ellipse cx="100" cy="21" rx="34" ry="6.5" fill="#6b59cf" />
          <path d="M97 3 l1.6 3.4 3.7.4 -2.7 2.6 .7 3.7 -3.3 -1.8 -3.3 1.8 .7 -3.7 -2.7 -2.6 3.7 -.4 Z" fill={GOLD} strokeWidth="0" />
        </g>
      );
    case "crown":
      return (
        <g {...o}>
          <path d="M78 22 L75 -6 L88 7 L100 -12 L112 7 L125 -6 L122 22 Z" fill={GOLD} />
          <circle cx="100" cy="12" r="4" fill="#d5455a" />
          <circle cx="86" cy="14" r="2.6" fill="#5aa9e6" />
          <circle cx="114" cy="14" r="2.6" fill="#5aa9e6" />
        </g>
      );
    case "laurel":
      return (
        <g {...o} strokeWidth="1" fill={GOLD}>
          {SIDES.map((s) =>
            [0, 1, 2, 3, 4].map((i) => (
              <ellipse
                key={`${s}${i}`}
                cx={100 + s * (25 - i * 4.4)}
                cy={32 - i * 7}
                rx="3.6"
                ry="7.5"
                transform={`rotate(${s * (28 - i * 24)} ${100 + s * (25 - i * 4.4)} ${32 - i * 7})`}
              />
            )),
          )}
        </g>
      );
    case "halo":
      return (
        <g fill="none" className="glimmer">
          <ellipse cx="100" cy="-6" rx="28" ry="7" stroke="#ffe9a8" strokeWidth="9" opacity="0.4" />
          <ellipse cx="100" cy="-6" rx="28" ry="7" stroke={GOLD} strokeWidth="4" />
        </g>
      );
    default:
      return null;
  }
}

export function Face({ item }: { item: Item }) {
  switch (item) {
    case "shades":
      return (
        <g>
          <path d="M80 41 H120" stroke={INK} strokeWidth="2.5" />
          <path d="M83 41 h15 v5 q-2 7 -8 7 q-6 0 -7 -7 Z M102 41 h15 v5 q-1 7 -7 7 q-6 0 -8 -7 Z" fill="#17181d" stroke="#5b5f6b" />
          <path d="M87 44 l5 0 M106 44 l5 0" stroke="#8fb7e8" strokeWidth="1.8" strokeLinecap="round" />
        </g>
      );
    case "monocle":
      return (
        <g fill="none" stroke={GOLD}>
          <circle cx="108.5" cy="46" r="7.5" strokeWidth="2.2" fill="#dff1ff" fillOpacity="0.25" />
          <path d="M115 50 Q124 62 116 76" strokeWidth="1.3" />
        </g>
      );
    case "glasses":
      return (
        <g fill="#dff1ff" fillOpacity="0.2" stroke="#2b2e37" strokeWidth="2.4">
          <rect x="83" y="39" width="15" height="13" rx="4" />
          <rect x="102" y="39" width="15" height="13" rx="4" />
          <path d="M98 44h4M83 43l-4-1M117 43l4-1" />
        </g>
      );
    case "eyepatch":
      return (
        <g>
          <path d="M79 36 L121 52" stroke={INK} strokeWidth="2" />
          <path d="M84 39 h15 v7 q-2 8 -8 8 q-7 -1 -7 -9 Z" fill="#17181d" />
        </g>
      );
    case "visor":
      return (
        <g {...o}>
          <path d="M77 40 H123 L119 53 H104 L100 49 L96 53 H81 Z" fill="#1d3b55" />
          <path className="glimmer" d="M82 46 H118" stroke="#8be9ff" strokeWidth="3" />
        </g>
      );
    default:
      return null;
  }
}

export function Neck({ item, neck = 9 }: { item: Item; neck?: number }) {
  const w = neck + 6;
  switch (item) {
    case "scarf":
      return (
        <g {...o} fill="#cf3f4c">
          <path d="M108 82 L122 128 L108 132 L101 84 Z" />
          <path d={`M${100 - w} 74 Q100 90 ${100 + w} 74 V84 Q100 100 ${100 - w} 84 Z`} />
          <path d="M107 122 l12 -4" stroke="#fff" strokeWidth="2.5" />
        </g>
      );
    case "chain":
      return (
        <g>
          <path d={`M${100 - w} 78 Q100 126 ${100 + w} 78`} fill="none" stroke={GOLD} strokeWidth="3.6" strokeDasharray="4.5 1.6" />
          <circle cx="100" cy="106" r="7" fill={GOLD} stroke="#8a6a1f" />
          <path d="M101.5 101.5 l-4.5 5 h3 l-1.5 4.5 4.5 -5.5 h-3 Z" fill="#8a6a1f" />
        </g>
      );
    case "medal":
      return (
        <g>
          <path d={`M${100 - w} 78 L100 112 L${100 + w} 78`} fill="none" stroke="#c0394b" strokeWidth="5" />
          <circle cx="100" cy="118" r="9" fill={GOLD} stroke="#8a6a1f" strokeWidth="1.5" />
          <path d="M100 112 l1.9 3.8 4.1 .5 -3 2.9 .7 4.2 -3.7 -2 -3.7 2 .7 -4.2 -3 -2.9 4.1 -.5 Z" fill="#fff3cf" />
        </g>
      );
    case "amulet":
      return (
        <g {...o}>
          <path d="M88 76 Q90 104 100 110 Q110 104 112 76" fill="none" stroke="#c9ccd2" strokeWidth="2.5" />
          <path d="M100 104 L110 116 L100 131 L90 116 Z" fill="#7b4bd1" />
          <path d="M100 109 L105 116 L100 124 L95 116 Z" fill="#cdb2ff" strokeWidth="0" className="glimmer" />
        </g>
      );
    default:
      return null;
  }
}

/** Held in the figure's left hand (the viewer's right), at height 179. */
export function Hand({ item, x }: { item: Item; x: number }) {
  const held = (() => {
    switch (item) {
      case "coffee":
        return (
          <g {...o}>
            <path d="M-7 -10 H9 L7 12 H-5 Z" fill="#f1ede4" />
            <path d="M-6.2 -3 H8.2 L7.6 5 H-5.5 Z" fill="#8a5a33" />
            <rect x="-9" y="-14" width="20" height="5" rx="2" fill="#3b2a1e" />
            <path d="M-1 -20 q3 -4 0 -8 M5 -20 q3 -4 0 -8" fill="none" stroke="#d6dae2" className="glimmer" />
          </g>
        );
      case "dumbbell":
        return (
          <g {...o}>
            <rect x="-15" y="-3" width="30" height="6" fill="#c9ccd2" />
            <rect x="-20" y="-11" width="8" height="22" rx="2" fill="#4b505c" />
            <rect x="12" y="-11" width="8" height="22" rx="2" fill="#4b505c" />
          </g>
        );
      case "lantern":
        return (
          <g {...o}>
            <circle cx="0" cy="22" r="20" fill="#ffd36b" opacity="0.22" strokeWidth="0" className="glimmer" />
            <path d="M-7 8 Q0 -6 7 8" fill="none" />
            <rect x="-9" y="8" width="18" height="5" fill="#5b4326" />
            <rect x="-8" y="13" width="16" height="18" fill="#ffd36b" />
            <rect x="-10" y="31" width="20" height="5" fill="#5b4326" />
          </g>
        );
      case "sword":
        return (
          <g {...o}>
            <path d="M-4 -8 L-3.5 -92 L0 -102 L3.5 -92 L4 -8 Z" fill="#d9dfe8" />
            <path d="M0 -94 V-10" stroke="#8d95a3" strokeWidth="1.3" />
            <rect x="-14" y="-10" width="28" height="6" rx="3" fill={GOLD} />
            <rect x="-3" y="-4" width="6" height="16" fill="#6b4329" />
            <circle cy="14" r="4" fill={GOLD} />
          </g>
        );
      case "staff":
        return (
          <g {...o}>
            <rect x="-3" y="-108" width="6" height="228" rx="3" fill="#7a5234" />
            <circle cy="-116" r="17" fill="#7fd4ff" opacity="0.25" strokeWidth="0" className="glimmer" />
            <circle cy="-116" r="10" fill="#9fe0ff" />
            <path d="M2 -124 l-6 9 h5 l-3 8 7 -10 h-5 Z" fill="#fff" strokeWidth="0" />
          </g>
        );
      case "trident":
        return (
          <g {...o}>
            <rect x="-3" y="-90" width="6" height="210" rx="3" fill="#3d8f9e" />
            <path d="M-16 -124 L-12 -96 Q0 -84 12 -96 L16 -124 L8 -106 L4 -102 V-118 L0 -134 L-4 -118 V-102 L-8 -106 Z" fill="#7fe0e6" />
          </g>
        );
      case "hammer":
        return (
          <g {...o}>
            <rect x="-3.5" y="-48" width="7" height="72" rx="3" fill="#6b4329" />
            <path d="M-28 -78 H12 L20 -70 V-54 L12 -46 H-28 Z" fill="#aab3c2" />
            <path d="M-20 -78 v32 M5 -78 v32" stroke="#6d7687" />
            <path className="glimmer" d="M-4 -74 l-8 13 h6 l-3 11 11 -14 h-6 l3 -10 Z" fill="#8be9ff" strokeWidth="0" />
          </g>
        );
      case "tome":
        return (
          <g {...o}>
            <path d="M-17 -16 H15 V22 H-17 Z" fill="#6b2f4a" />
            <path d="M-13 18 H15 V25 H-13 Q-17 25 -17 21.500 Q-17 18 -13 18 Z" fill="#f1ead8" />
            <path d="M-12 -16 V18" stroke="#3d1828" />
            <path d="M3 -9 l-6 10 h5 l-3 8 9 -11 h-5 l3 -7 Z" fill={GOLD} strokeWidth="0" />
          </g>
        );
      default:
        return null;
    }
  })();
  return held && <g transform={`translate(${x} 179)`}>{held}</g>;
}

export function Back({ item, sh = 34 }: { item: Item; sh?: number }) {
  switch (item) {
    case "backpack":
      return (
        <g {...o}>
          <rect x={100 - sh * 0.8} y="80" width={sh * 1.6} height="78" rx="14" fill="#a8622f" />
          <path d={`M${100 - sh * 0.8} 108 Q100 124 ${100 + sh * 0.8} 108`} fill="none" />
          <rect x={100 - sh * 0.45} y="126" width={sh * 0.9} height="24" rx="6" fill="#8a4e24" />
        </g>
      );
    case "cape":
      return (
        <g {...o}>
          <path
            d={`M${100 - sh + 4} 82 H${100 + sh - 4} L${100 + sh + 24} 276 Q${100 + sh} 266 ${100 + sh * 0.5} 279 Q100 266 ${100 - sh * 0.5} 279 Q${100 - sh} 266 ${100 - sh - 24} 276 Z`}
            fill="#8f2436"
          />
          <path d={`M${100 - sh * 0.7} 100 L${100 - sh - 6} 268 M${100 + sh * 0.7} 100 L${100 + sh + 6} 268`} stroke="#651526" strokeWidth="3" />
        </g>
      );
    case "wings":
      return (
        <g {...o} fill="#e9ecff">
          {SIDES.map((s) => (
            <path
              key={s}
              d={`M${100 + s * 14} 96 Q${100 + s * 50} 40 ${100 + s * 92} 44 Q${100 + s * 94} 74 ${100 + s * 80} 90 Q${100 + s * 84} 112 ${100 + s * 66} 122 Q${100 + s * 66} 144 ${100 + s * 44} 146 Q${100 + s * 30} 150 ${100 + s * 14} 134 Z`}
            />
          ))}
          {SIDES.map((s) => (
            <path
              key={s}
              d={`M${100 + s * 26} 104 Q${100 + s * 54} 72 ${100 + s * 82} 62 M${100 + s * 28} 120 Q${100 + s * 52} 100 ${100 + s * 74} 94`}
              fill="none"
              stroke="#b4bbe6"
            />
          ))}
        </g>
      );
    case "jetpack":
      return (
        <g {...o}>
          {SIDES.map((s) => (
            <g key={s}>
              <path
                d={`M${100 + s * (sh - 4) - 9} 150 L${100 + s * (sh - 4)} 192 L${100 + s * (sh - 4) + 9} 150 Z`}
                fill="#ff9d3c"
                strokeWidth="0"
                className="glimmer"
              />
              <rect x={100 + s * (sh - 4) - 13} y="68" width="26" height="78" rx="12" fill="#c7ccd6" />
              <rect x={100 + s * (sh - 4) - 13} y="88" width="26" height="8" fill="#d5455a" />
              <rect x={100 + s * (sh - 4) - 9} y="144" width="18" height="8" fill="#5b5f6b" />
            </g>
          ))}
        </g>
      );
    case "phoenix":
      return (
        <g {...o}>
          {SIDES.map((s) => (
            <g key={s}>
              <path
                d={`M${100 + s * 12} 96 Q${100 + s * 40} 20 ${100 + s * 94} -8 Q${100 + s * 84} 18 ${100 + s * 95} 34 Q${100 + s * 82} 48 ${100 + s * 92} 74 Q${100 + s * 74} 80 ${100 + s * 80} 110 Q${100 + s * 60} 108 ${100 + s * 60} 138 Q${100 + s * 30} 142 ${100 + s * 12} 130 Z`}
                fill="#e2572b"
              />
              <path
                className="glimmer"
                d={`M${100 + s * 16} 104 Q${100 + s * 44} 44 ${100 + s * 82} 18 Q${100 + s * 70} 46 ${100 + s * 76} 64 Q${100 + s * 56} 76 ${100 + s * 58} 100 Q${100 + s * 36} 106 ${100 + s * 16} 122 Z`}
                fill="#ffc34d"
                strokeWidth="0"
              />
            </g>
          ))}
        </g>
      );
    case "banner":
      return (
        <g {...o}>
          <rect x="146" y="-20" width="5" height="190" rx="2" fill="#7a5234" />
          <circle cx="148.500" cy="-22" r="5" fill={GOLD} />
          <path d="M151 -14 H192 V62 L171.500 50 L151 62 Z" fill="#7b4bd1" />
          <path d="M156 -9 H187 M171.500 -4 V40" stroke={GOLD} strokeWidth="2" />
          <path d="M171.500 4 l5 9 9 1 -7 7 2 10 -9 -5 -9 5 2 -10 -7 -7 9 -1 Z" fill={GOLD} strokeWidth="0" />
        </g>
      );
    default:
      return null;
  }
}

/** Sits by the right foot, or flies by the shoulder. */
export function Pet({ item }: { item: Item }) {
  switch (item) {
    case "rat":
      return (
        <g {...o}>
          <path d="M42 298 q18 6 20 -8" fill="none" stroke="#d99aa5" strokeWidth="2.5" />
          <path d="M12 300 Q8 288 22 284 Q40 280 44 300 Z" fill="#a9adb8" />
          <circle cx="24" cy="282" r="5" fill="#d99aa5" />
          <circle cx="16" cy="291" r="1.6" fill={INK} />
          <circle cx="10" cy="297" r="2" fill="#d99aa5" />
        </g>
      );
    case "cat":
      return (
        <g {...o} stroke="#565b68">
          <path d="M42 296 Q58 290 50 268" fill="none" stroke="#22242b" strokeWidth="6" strokeLinecap="round" />
          <path d="M16 302 Q14 274 29 272 Q46 274 44 302 Z" fill="#22242b" />
          <path d="M15 266 L14 248 L23 254 H33 L42 248 L41 266 Q38 276 28 276 Q18 276 15 266 Z" fill="#22242b" />
          <ellipse cx="22.5" cy="264" rx="2.6" ry="3.4" fill="#f3d34a" strokeWidth="0" />
          <ellipse cx="33.5" cy="264" rx="2.6" ry="3.4" fill="#f3d34a" strokeWidth="0" />
        </g>
      );
    case "bat":
      return (
        <g className="bob">
          <g {...o} stroke="#7d7396" fill="#4c4463">
            <path d="M32 62 Q18 44 6 52 Q12 58 10 68 Q18 64 22 72 Q27 66 32 72 Q37 66 42 72 Q46 64 54 68 Q52 58 58 52 Q46 44 32 62 Z" />
            <path d="M26 56 l2 -8 4 4 4 -4 2 8 q2 14 -6 16 q-8 -2 -6 -16 Z" />
          </g>
          <circle cx="29.5" cy="59" r="1.7" fill="#ffd36b" />
          <circle cx="34.5" cy="59" r="1.7" fill="#ffd36b" />
        </g>
      );
    case "raven":
      return (
        <g {...o} stroke="#59607a">
          <path d="M14 288 L4 300 L22 296 Z" fill="#23283a" />
          <path d="M12 292 Q10 264 32 262 Q46 262 44 276 Q42 296 24 298 Z" fill="#23283a" />
          <path d="M44 268 L56 272 L44 276 Z" fill="#e0a13a" />
          <circle cx="37" cy="270" r="2" fill="#fff" />
          <path d="M26 297 v6 M32 296 v7" stroke="#e0a13a" strokeWidth="2" />
        </g>
      );
    case "ghost":
      return (
        <g className="bob" opacity="0.88">
          <path d="M12 128 V92 Q12 74 30 74 Q48 74 48 92 V128 l-6 -6 -6 6 -6 -6 -6 6 -6 -6 Z" fill="#eef2ff" {...o} />
          <circle cx="24" cy="94" r="3" fill={INK} />
          <circle cx="37" cy="94" r="3" fill={INK} />
          <path d="M27 103 q3.500 4 7 0" fill="none" stroke={INK} strokeWidth="1.8" />
        </g>
      );
    case "dragon":
      return (
        <g {...o}>
          <path d="M40 294 Q62 298 60 280 L66 276 L56 274" fill="none" stroke="#4fa36a" strokeWidth="5" />
          <path d="M36 276 L58 252 L54 280 Z" fill="#e08a4f" />
          <path d="M14 302 Q12 272 28 270 Q46 272 44 302 Z" fill="#5dbb7b" />
          <path d="M22 302 Q20 284 28 282 Q36 284 35 302 Z" fill="#f3e3a6" strokeWidth="0" />
          <path d="M12 262 Q12 244 28 244 Q44 244 44 260 Q42 274 26 274 Q12 274 12 262 Z" fill="#5dbb7b" />
          <path d="M18 246 l-3 -9 8 6 M38 246 l3 -9 -8 6" fill="#f3e3a6" />
          <circle cx="22" cy="257" r="2.6" fill={INK} />
          <circle cx="35" cy="257" r="2.6" fill={INK} />
          <path d="M22 266 q6 4 12 0" fill="none" />
        </g>
      );
    case "wolf":
      return (
        <g {...o}>
          <path d="M50 286 Q66 284 64 264 Q56 270 46 276 Z" fill="#7c879b" />
          <path d="M12 302 Q8 268 28 264 Q52 264 52 302 Z" fill="#8f9aae" />
          <path d="M22 302 Q22 282 30 280 Q38 282 38 302 Z" fill="#dfe4ec" strokeWidth="0" />
          <path d="M10 240 L14 254 Q8 262 16 270 L27 280 L38 270 Q46 262 40 254 L44 240 L33 248 H21 Z" fill="#8f9aae" />
          <path d="M19 262 l8 14 8 -14 -8 5 Z" fill="#dfe4ec" strokeWidth="0" />
          <circle cx="20.500" cy="258" r="2.200" fill="#8be9ff" />
          <circle cx="33.500" cy="258" r="2.200" fill="#8be9ff" />
          <path d="M24.500 274 h5 l-2.500 3 Z" fill={INK} />
        </g>
      );
    case "golem":
      return (
        <g {...o}>
          <path d="M14 280 h32 v14 h-8 v8 h-6 v-8 h-4 v8 h-6 v-8 h-8 Z" fill="#8a8172" />
          <path d="M4 276 h10 v18 h-10 Z M46 276 h10 v18 h-10 Z" fill="#756d60" />
          <path d="M16 256 h28 v24 h-28 Z" fill="#9c9383" />
          <path d="M16 262 h8 M38 256 v6 M44 272 h-7" stroke="#5f584d" />
          <path className="glimmer" d="M21 265 h6 v4 h-6 Z M33 265 h6 v4 h-6 Z" fill="#ffb347" strokeWidth="0" />
          <path d="M30 256 q-2 -9 6 -10 q1 7 -6 10 Z" fill="#5dbb7b" />
        </g>
      );
    default:
      return null;
  }
}

const BOLT = "l-9 15 h7 l-5 14 14 -18 h-8 l6 -11 Z";
export function Aura({ item }: { item: Item }) {
  switch (item) {
    case "sparks":
      return (
        <g className="glimmer" fill="#ffe27a">
          {["M34 60", "M168 52", "M24 164", "M180 150", "M44 236"].map((m) => (
            <path key={m} d={`${m} ${BOLT}`} />
          ))}
        </g>
      );
    case "embers":
      return (
        <g className="glimmer">
          <path
            d="M40 304 Q20 230 46 176 Q50 206 60 196 Q56 130 84 96 Q100 60 116 96 Q144 130 140 196 Q150 206 154 176 Q180 230 160 304 Z"
            fill="#ff7a2f"
            opacity="0.4"
          />
          <path d="M54 304 Q42 246 62 210 Q80 150 100 120 Q120 150 138 210 Q158 246 146 304 Z" fill="#ffc34d" opacity="0.45" />
        </g>
      );
    case "coins":
      return (
        <g className="glimmer" fill={GOLD} stroke="#8a6a1f" strokeWidth="1.5">
          {[
            [26, 58],
            [172, 40],
            [14, 130],
            [184, 118],
            [30, 214],
            [174, 208],
            [160, 266],
          ].map(([x, y]) => (
            <ellipse key={`${x}`} cx={x} cy={y} rx={5 + (x! % 3)} ry="7.5" />
          ))}
        </g>
      );
    case "moons":
      return (
        <g>
          <circle cx="100" cy="60" r="74" fill="#b9c6ff" opacity="0.16" />
          <circle cx="100" cy="60" r="56" fill="#dfe5ff" opacity="0.18" />
          <path
            className="glimmer"
            d="M30 70 a13 13 0 1 0 12 18 a10.500 10.500 0 0 1 -12 -18 Z M172 100 a10 10 0 1 0 9 14 a8 8 0 0 1 -9 -14 Z"
            fill="#f4eebf"
          />
        </g>
      );
    case "storm":
      return (
        <g>
          <path d="M44 18 q-22 0 -20 -16 q4 -14 20 -10 q8 -16 28 -12 h58 q22 -4 26 12 q18 -2 18 12 q0 14 -20 14 Z" fill="#59617a" opacity="0.9" />
          <path className="glimmer" d={`M40 26 ${BOLT} M164 22 ${BOLT} M30 90 ${BOLT} M176 96 ${BOLT}`} fill="#ffe27a" />
        </g>
      );
    case "galaxy":
      return (
        <g>
          <g fill="none" transform="rotate(-18 100 150)">
            <ellipse cx="100" cy="150" rx="98" ry="30" stroke="#8f7bff" strokeWidth="12" opacity="0.28" />
            <ellipse cx="100" cy="150" rx="84" ry="22" stroke="#8be9ff" strokeWidth="5" opacity="0.4" />
          </g>
          <g className="glimmer" fill="#fff">
            {["22 60", "176 44", "12 176", "188 128", "40 250", "166 246", "60 14", "150 4"].map((m) => (
              <path key={m} d={`M${m} m0 -5 l1.500 3.500 3.500 1.500 -3.500 1.500 -1.500 3.500 -1.500 -3.500 -3.500 -1.500 3.500 -1.500 Z`} />
            ))}
          </g>
          <circle cx="24" cy="112" r="8" fill="#ff9d6b" />
          <circle cx="180" cy="186" r="6" fill="#7fd4ff" />
        </g>
      );
    case "sun":
      return (
        <g>
          <circle cx="100" cy="70" r="80" fill="#ffd36b" opacity="0.2" />
          <circle cx="100" cy="70" r="58" fill="#ffe9a8" opacity="0.3" />
          <g className="glimmer" fill="#ffd36b">
            {Array.from({ length: 12 }, (_, i) => (
              <path key={i} d="M96 -14 L100 -32 L104 -14 Z" transform={`rotate(${i * 30} 100 70)`} />
            ))}
          </g>
        </g>
      );
    default:
      return null;
  }
}

const CROP = {
  head: "64 -28 80 72",
  face: "76 30 48 32",
  neck: "72 66 56 70",
  hand: "-34 -40 68 80",
  back: "4 -12 192 290",
  pet: "0 236 70 70",
  aura: "0 -34 200 338",
  title: "0 0 1 1",
};
const HAND_CROP: Record<string, string> = {
  sword: "-60 -106 120 130",
  staff: "-130 -136 260 262",
  lantern: "-30 -12 60 58",
  trident: "-130 -140 260 262",
  hammer: "-60 -86 120 116",
};

/** One item on its own, for the wardrobe. */
export function LootArt({ item, className = "" }: { item: Pick<GearItem, "key" | "slot">; className?: string }) {
  const { key, slot } = item;
  const flying = key === "bat" ? "0 36 64 44" : key === "ghost" ? "0 66 60 68" : null;
  return (
    <svg viewBox={slot === "hand" ? (HAND_CROP[key] ?? CROP.hand) : (flying ?? CROP[slot])} className={className} aria-hidden>
      {slot === "head" && <Head item={key} />}
      {slot === "face" && <Face item={key} />}
      {slot === "neck" && <Neck item={key} />}
      {slot === "hand" && (
        <g transform="translate(0 -179)">
          <Hand item={key} x={0} />
        </g>
      )}
      {slot === "back" && <Back item={key} />}
      {slot === "pet" && <Pet item={key} />}
      {slot === "aura" && <Aura item={key} />}
    </svg>
  );
}
