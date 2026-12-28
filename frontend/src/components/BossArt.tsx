import type { ReactNode } from "react";
import type { BossFight } from "../api/types";

const INK = "#0a0a0c";

/** Two eyes that glare while it stands and turn to crosses when it falls. */
function Eyes({
  x = 60,
  y = 52,
  gap = 12,
  r = 5,
  color = "#ffd84d",
  down,
}: {
  x?: number;
  y?: number;
  gap?: number;
  r?: number;
  color?: string;
  down: boolean;
}) {
  return (
    <>
      {[-1, 1].map((s) => {
        const cx = x + s * gap;
        return down ? (
          <path
            key={s}
            d={`M${cx - r} ${y - r} l${2 * r} ${2 * r} m0 ${-2 * r} l${-2 * r} ${2 * r}`}
            stroke="#f1f3f6"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        ) : (
          <g key={s}>
            <circle cx={cx} cy={y} r={r} fill={color} />
            <circle cx={cx} cy={y + 0.8} r={r * 0.45} fill={INK} />
            <path d={`M${cx - s * (r + 1)} ${y - r + 1} L${cx + s * (r + 2)} ${y - r - 4}`} stroke={INK} strokeWidth="2.6" strokeLinecap="round" />
          </g>
        );
      })}
    </>
  );
}
const Teeth = ({ x = 44, y = 70, n = 5, w = 6.4 }: { x?: number; y?: number; n?: number; w?: number }) => (
  <path d={`M${x} ${y} ${Array.from({ length: n }, () => `l${w / 2} 6 l${w / 2} -6`).join(" ")} Z`} fill="#f4f1e6" />
);

/** One drawing a month, January first; the names live in backend/app/services/character.py. */
const ART: ((down: boolean) => ReactNode)[] = [
  // The Resolution Reaper
  (d) => (
    <>
      <path d="M92 12 L98 116" stroke="#7a5234" strokeWidth="5" />
      <path d="M92 14 Q58 0 40 26 Q66 14 94 26 Z" fill="#c9d0da" />
      <path d="M22 116 Q22 34 58 24 Q94 34 90 116 Z" fill="#3b3550" />
      <path d="M38 62 Q38 38 58 38 Q78 38 78 62 Q76 78 58 78 Q40 78 38 62 Z" fill="#e9e4d4" />
      <Eyes x={58} y={57} gap={9} r={4.5} color="#ff6a5a" down={d} />
      <path d="M50 70 h16 M54 67 v6 M58 67 v6 M62 67 v6" stroke={INK} strokeWidth="1.6" />
    </>
  ),
  // Lord Frostbite
  (d) => (
    <>
      <path d="M28 34 L36 6 L46 24 L60 2 L74 24 L84 6 L92 34 Z" fill="#bfe8ff" />
      <path d="M22 116 L30 40 H90 L98 116 Z" fill="#5d9fd6" />
      <path d="M32 34 H88 V74 Q60 92 32 74 Z" fill="#9ad3f5" />
      <Eyes y={52} color="#fff" down={d} />
      <path d="M36 74 L42 100 L48 80 L56 110 L62 82 L70 104 L76 80 L84 98 L86 72 Q60 84 36 74 Z" fill="#eefaff" />
    </>
  ),
  // The Mud Golem
  (d) => (
    <>
      <path d="M10 112 Q2 78 20 64 Q18 26 58 22 Q98 24 100 62 Q120 78 110 112 Z" fill="#7b5a3c" />
      <path d="M20 66 Q30 78 26 110 M100 64 Q90 80 94 110" stroke="#533a25" strokeWidth="4" fill="none" />
      <path d="M40 24 q4 -14 12 -12 q-2 6 2 10 M72 24 l10 -14" stroke="#7fae5a" strokeWidth="4" fill="none" />
      <Eyes down={d} />
      <path d="M40 76 Q60 66 80 76 Q74 90 60 88 Q46 90 40 76 Z" fill="#33220f" />
    </>
  ),
  // The Tax Wraith
  (d) => (
    <>
      <path d="M24 116 Q18 20 60 14 Q102 20 96 116 L84 102 L72 116 L60 102 L48 116 L36 102 Z" fill="#cfd8cf" />
      <path d="M36 14 H84 V24 H36 Z" fill="#6aa37a" />
      <Eyes y={50} color="#6aa37a" down={d} />
      <ellipse cx="60" cy="74" rx="9" ry="11" fill={INK} />
      <path d="M78 70 l26 -8 6 32 -26 6 Z" fill="#fff" stroke={INK} />
      <path d="M84 76 l16 -5 M86 84 l16 -5 M88 91 l8 -2" stroke="#8a93a0" strokeWidth="2" />
    </>
  ),
  // The Pollen Hydra
  (d) => (
    <>
      <path d="M40 116 Q46 84 24 62 M60 116 V48 M80 116 Q74 84 96 62" stroke="#5f9c4c" strokeWidth="13" fill="none" />
      {[
        [24, 50],
        [96, 50],
        [60, 34],
      ].map(([x, y]) => (
        <g key={x}>
          {[0, 60, 120, 180, 240, 300].map((a) => (
            <ellipse key={a} cx={x} cy={y! - 15} rx="7" ry="10" fill="#ffd24a" transform={`rotate(${a} ${x} ${y})`} />
          ))}
          <circle cx={x} cy={y} r="13" fill="#c97f2e" />
          <Eyes x={x} y={y! - 1} gap={5} r={3} color="#fff" down={d} />
        </g>
      ))}
      <path d="M26 116 Q60 92 94 116 Z" fill="#477a38" />
    </>
  ),
  // The Rooftop Siren
  (d) => (
    <>
      <path d="M20 112 Q6 40 60 14 Q114 40 100 112 Z" fill="#d2547f" />
      <path d="M36 112 Q34 92 50 88 L60 96 L70 88 Q86 92 84 112 Z" fill="#6a3fa0" />
      <ellipse cx="60" cy="58" rx="24" ry="28" fill="#f2c4a8" />
      <path d="M34 52 Q44 24 62 32 Q82 26 88 52 Q74 40 60 42 Q46 40 34 52 Z" fill="#d2547f" />
      <Eyes y={56} gap={10} r={4.5} color="#7fe0d2" down={d} />
      <ellipse cx="60" cy="74" rx="5" ry="6" fill="#8a1f3d" />
      <path d="M90 66 l20 0 -10 14 Z M100 80 v14 m-6 0 h12" fill="#9fe6ff" stroke="#e9f7ff" strokeWidth="2" />
    </>
  ),
  // The Heat Dragon
  (d) => (
    <>
      <path d="M24 40 L10 10 L44 26 Z M96 40 L110 10 L76 26 Z" fill="#f3d9a0" />
      <path d="M18 72 Q16 24 60 22 Q104 24 102 72 Q100 112 60 114 Q20 112 18 72 Z" fill="#d9482f" />
      <path d="M36 82 Q60 70 84 82 Q86 108 60 110 Q34 108 36 82 Z" fill="#f08a4b" />
      <Eyes y={54} gap={18} r={7} down={d} />
      <path d="M50 84 q3 -4 6 0 M64 84 q3 -4 6 0" stroke={INK} strokeWidth="3" fill="none" />
      <Teeth x={42} y={94} n={6} w={6} />
      {!d && <path d="M4 100 q10 -14 14 -2 q8 -8 6 6 q-8 12 -20 -4 Z M116 100 q-10 -14 -14 -2 q-8 -8 -6 6 q8 12 20 -4 Z" fill="#ffc34d" />}
    </>
  ),
  // The Humidity Kraken
  (d) => (
    <>
      <path
        d="M28 70 Q0 80 8 112 M40 80 Q24 98 30 116 M60 82 V116 M80 80 Q96 98 90 116 M92 70 Q120 80 112 112"
        stroke="#3d8f8c"
        strokeWidth="11"
        fill="none"
        strokeLinecap="round"
      />
      <path d="M22 66 Q20 8 60 8 Q100 8 98 66 Q96 88 60 88 Q24 88 22 66 Z" fill="#4db3ad" />
      <Eyes gap={16} y={54} r={7} down={d} />
      <path d="M50 74 q10 -7 20 0" stroke={INK} strokeWidth="3" fill="none" />
      <path d="M44 22 q-4 8 0 12 q5 -4 0 -12 M78 26 q-4 8 0 12 q5 -4 0 -12" fill="#d3f4ff" />
    </>
  ),
  // The Calendar Lich
  (d) => (
    <>
      <path d="M20 116 Q24 64 60 60 Q96 64 100 116 Z" fill="#4a3f7a" />
      <path d="M32 30 L28 8 L44 20 L60 4 L76 20 L92 8 L88 30 Z" fill="#e3b94f" />
      <path d="M32 46 Q32 26 60 26 Q88 26 88 46 Q88 64 76 68 V80 H44 V68 Q32 64 32 46 Z" fill="#e9e4d4" />
      <Eyes y={48} color="#7dff9a" down={d} />
      <path d="M50 72 v8 M56 72 v8 M64 72 v8 M70 72 v8" stroke={INK} strokeWidth="2" />
      <rect x="42" y="88" width="36" height="26" fill="#fff" stroke={INK} />
      <path d="M42 88 h36 v7 h-36 Z" fill="#d5455a" />
      <path d="M48 101 h4 m5 0 h4 m5 0 h4 M48 108 h4 m5 0 h4" stroke="#8a93a0" strokeWidth="3" />
    </>
  ),
  // Hollow Jack
  (d) => (
    <>
      <path d="M60 24 Q58 8 72 6" stroke="#5f8a3c" strokeWidth="7" fill="none" strokeLinecap="round" />
      <ellipse cx="60" cy="66" rx="50" ry="44" fill="#e8792b" />
      <path d="M60 24 Q36 66 60 110 Q84 66 60 24 M34 32 Q8 66 34 102 M86 32 Q112 66 86 102" stroke="#b8561a" strokeWidth="3" fill="none" />
      {d ? <Eyes y={54} gap={18} r={8} down /> : <path d="M30 60 L42 42 L52 60 Z M68 60 L78 42 L90 60 Z" fill="#ffe27a" />}
      <path d="M28 76 L38 82 L46 76 L54 84 L62 77 L70 84 L78 76 L84 82 L92 76 Q82 102 60 102 Q38 102 28 76 Z" fill={d ? "#5a2a0c" : "#ffe27a"} />
    </>
  ),
  // The Gravy Titan
  (d) => (
    <>
      <path d="M12 116 Q10 40 60 32 Q110 40 108 116 Z" fill="#9a5a2c" />
      <path
        d="M18 52 Q14 20 60 18 Q106 20 102 52 Q98 70 92 54 Q88 46 82 60 Q78 82 70 60 Q64 48 56 58 Q50 76 42 58 Q36 48 30 62 Q22 72 18 52 Z"
        fill="#6b3712"
      />
      <ellipse cx="60" cy="18" rx="22" ry="8" fill="#f7efd9" />
      <Eyes y={74} gap={16} r={6} down={d} />
      <path d="M36 92 H84 Q80 110 60 110 Q40 110 36 92 Z" fill="#33170a" />
      <Teeth x={40} y={92} n={6} w={6.6} />
    </>
  ),
  // The Gift Goblin King
  (d) => (
    <>
      <path d="M34 58 L2 40 L30 78 Z M86 58 L118 40 L90 78 Z" fill="#6fae4e" />
      <path d="M36 32 L32 6 L48 20 L60 2 L72 20 L88 6 L84 32 Z" fill="#e3b94f" />
      <path d="M30 58 Q30 28 60 28 Q90 28 90 58 Q88 90 60 92 Q32 90 30 58 Z" fill="#7fc25b" />
      <Eyes y={52} r={6} down={d} />
      <path d="M56 58 L52 72 H66 Z" fill="#5d9a40" />
      <path d="M42 78 Q60 88 78 78" stroke={INK} strokeWidth="2.5" fill="none" />
      <path d="M48 79 l3 6 3 -5 M66 80 l3 5 3 -6" fill="#f4f1e6" />
      <rect x="26" y="92" width="68" height="26" fill="#c9374c" />
      <path d="M54 92 h12 v26 h-12 Z M60 92 q-18 -12 -14 0 M60 92 q18 -12 14 0" fill="#f3e3a6" stroke="#f3e3a6" strokeWidth="3" />
    </>
  ),
];

/** The month's boss. It picks up cracks and bandages as its health goes, and falls gray at zero. */
export function BossArt({ boss, className = "" }: { boss: Pick<BossFight, "month" | "hp" | "hp_max" | "name">; className?: string }) {
  const down = boss.hp === 0;
  const hurt = 1 - boss.hp / boss.hp_max;
  return (
    <svg
      viewBox="0 0 120 120"
      className={className}
      role="img"
      aria-label={`${boss.name}${down ? ", defeated" : hurt > 0.66 ? ", badly hurt" : hurt > 0.33 ? ", hurt" : ""}`}
    >
      <g style={down ? { filter: "grayscale(0.85) brightness(0.75)" } : undefined}>{ART[Number(boss.month.slice(5)) - 1]?.(down)}</g>
      {!down && hurt > 0.33 && <path d="M80 34 l-7 8 6 4 -8 9" stroke={INK} strokeWidth="2.4" fill="none" strokeLinejoin="round" />}
      {!down && hurt > 0.66 && (
        <g>
          <path d="M32 84 L58 98 M34 98 L56 84" stroke="#f3e3c4" strokeWidth="7" strokeLinecap="round" />
          <path d="M34 36 l7 6 -6 6 8 6" stroke={INK} strokeWidth="2.4" fill="none" />
        </g>
      )}
    </svg>
  );
}
