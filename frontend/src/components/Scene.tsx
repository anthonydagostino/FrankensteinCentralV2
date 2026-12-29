import { formatInTimeZone } from "date-fns-tz";
import { useId, type ReactNode, type Ref } from "react";
import type { CharacterData, WeatherCurrent } from "../api/types";
import { TZ } from "../lib/format";

type Time = "night" | "dawn" | "day" | "dusk";
const SKY: Record<Time, [string, string]> = {
  night: ["#0b1026", "#27325c"],
  dawn: ["#40518c", "#f0a57c"],
  day: ["#3f86c9", "#b7dcf2"],
  dusk: ["#3a2f63", "#e27a55"],
};
const GROUND: Record<Time, string> = { night: "#1b2a24", dawn: "#41563c", day: "#4f7a45", dusk: "#38452f" };

function timeOf(hour: number): Time {
  return hour < 6 || hour >= 20 ? "night" : hour < 8 ? "dawn" : hour < 17 ? "day" : "dusk";
}

/** The hour, month and day in New York, wherever the browser is. */
function clock(): { hour: number; month: number; day: number } {
  const [hour, month, day] = formatInTimeZone(new Date(), TZ, "H M d").split(" ").map(Number) as [number, number, number];
  return { hour, month, day };
}

const Bloom = ({ at, color }: { at: number[][]; color: string }) => (
  <>
    {at.map(([x, y]) => (
      <g key={`${x}`} transform={`translate(${x} ${y})`}>
        <path d="M0 0 v12" stroke="#2f6b33" strokeWidth="2" />
        {[0, 72, 144, 216, 288].map((a) => (
          <circle key={a} cx={4 * Math.cos((a * Math.PI) / 180)} cy={4 * Math.sin((a * Math.PI) / 180)} r="3" fill={color} />
        ))}
        <circle r="2.4" fill="#fff3b0" />
      </g>
    ))}
  </>
);

/** What the season leaves on the lawn, and fireworks on the two nights that have them. */
function Season({ month, day, night }: { month: number; day: number; night: boolean }) {
  const party = night && ((month === 7 && day === 4) || (month === 1 && day === 1) || (month === 12 && day === 31));
  return (
    <>
      {(month <= 2 || month === 12) && <path d="M0 264 Q170 248 340 264 V272 Q250 262 170 266 Q80 264 0 274 Z" fill="#eef4fb" opacity="0.8" />}
      {party &&
        [
          [60, 60, "#ff7a8a"],
          [170, 36, "#ffd36b"],
          [250, 84, "#7fd4ff"],
        ].map(([x, y, c]) => (
          <g key={`${x}`} className="glimmer" transform={`translate(${x} ${y})`} stroke={`${c}`} strokeWidth="2.5" strokeLinecap="round">
            {Array.from({ length: 12 }, (_, i) => (
              <path key={i} d="M0 -10 V-26" transform={`rotate(${i * 30})`} />
            ))}
          </g>
        ))}
      {month === 12 && (
        <g transform="translate(52 -20) scale(0.88)">
          <path d="M307 248 L322 276 H292 Z M307 264 L328 302 H286 Z" fill="#2c7a4b" />
          <path d="M303 300 h8 v8 h-8 Z" fill="#6b4329" />
          <path d="M307 246 l2 5 5 .5 -4 3.500 1.500 5 -4.500 -3 -4.500 3 1.500 -5 -4 -3.500 5 -.5 Z" fill="#ffd36b" />
          {[
            [302, 292, "#e2574c"],
            [312, 294, "#7fd4ff"],
            [305, 280, "#ffd36b"],
            [311, 272, "#e2574c"],
            [322, 296, "#ffd36b"],
          ].map(([x, y, c]) => (
            <circle key={`${x}${y}`} cx={x} cy={y} r="2.6" fill={`${c}`} className="glimmer" />
          ))}
        </g>
      )}
      {month === 10 &&
        [
          [314, 300, 1],
          [292, 310, 0.7],
        ].map(([x, y, k]) => (
          <g key={x} transform={`translate(${x} ${y}) scale(${k})`}>
            <path d="M0 -13 q-1 -7 5 -8" stroke="#5f8a3c" strokeWidth="3.500" fill="none" />
            <ellipse rx="17" ry="13" fill="#e8792b" />
            <path d="M-9 -3 l4 -6 4 6 Z M1 -3 l4 -6 4 6 Z M-9 3 l4 3 5 -3 5 3 4 -3 q-3 8 -9 8 q-6 0 -9 -8 Z" fill="#ffe27a" />
          </g>
        ))}
      {month >= 3 && month <= 5 && (
        <Bloom
          color="#f29ac0"
          at={[
            [20, 296],
            [44, 312],
            [300, 300],
            [322, 288],
            [282, 314],
          ]}
        />
      )}
      {month >= 6 && month <= 8 && (
        <Bloom
          color="#ffc93c"
          at={[
            [18, 300],
            [50, 310],
            [304, 296],
            [326, 308],
          ]}
        />
      )}
      {(month === 9 || month === 11) &&
        [
          [24, 300, 20],
          [60, 312, 80],
          [90, 296, 140],
          [290, 306, 40],
          [320, 294, 200],
          [270, 316, 300],
        ].map(([x, y, a]) => (
          <path key={x} d="M0 -5 Q6 0 0 6 Q-6 0 0 -5 Z" transform={`translate(${x} ${y}) rotate(${a})`} fill={x! % 4 ? "#d9782d" : "#c2452d"} />
        ))}
    </>
  );
}

const LIT = "#ffd36b";
/** Home by level: a tent first, the palace of the gods last (services/loot.py HOMES). */
const HOMES: ReactNode[] = [
  <g key="tent">
    <path d="M14 262 L62 188 L110 262 Z" fill="#b5653a" />
    <path d="M62 188 L48 262 H78 Z" fill="#5a2d18" />
    <path d="M62 188 l-5 -9 M62 188 l5 -9" stroke="#7a5234" strokeWidth="3" />
    <path className="glimmer" d="M128 262 q-10 -14 2 -26 q0 8 6 8 q8 10 0 18 Z" fill="#ff9d3c" />
    <path d="M120 264 l22 -4 M120 260 l22 4" stroke="#5b4326" strokeWidth="4" />
  </g>,
  <g key="wagon">
    <path d="M12 236 V200 Q14 172 62 172 Q110 172 112 200 V236 Z" fill="#e9dfc6" />
    <path d="M36 236 V182 M62 236 V173 M88 236 V182" stroke="#b9a981" strokeWidth="2.5" fill="none" />
    <path d="M8 232 H116 V246 H8 Z" fill="#7a5234" />
    {[34, 92].map((x) => (
      <g key={x} stroke="#3d2918" strokeWidth="3.5" fill="none">
        <circle cx={x} cy="250" r="14" fill="#a97a4a" />
        <path d={`M${x} 236 V264 M${x - 14} 250 H${x + 14}`} />
      </g>
    ))}
    <path d="M48 228 q14 -34 28 0 Z" fill="#5a3b22" />
  </g>,
  <g key="cabin">
    <rect x="18" y="204" width="92" height="60" fill="#6e4a2e" />
    <path d="M18 216 H110 M18 228 H110 M18 240 H110 M18 252 H110" stroke="#4d3220" strokeWidth="2" />
    <path d="M8 206 L64 160 L120 206 Z" fill="#43392f" />
    <rect x="86" y="160" width="12" height="26" fill="#5c5650" />
    <rect x="30" y="218" width="22" height="20" fill={LIT} />
    <rect x="72" y="222" width="22" height="42" fill="#37230f" />
  </g>,
  <g key="tower">
    <path d="M34 264 L42 104 H94 L102 264 Z" fill="#5d6170" />
    <path d="M36 104 L68 58 L100 104 Z" fill="#39324f" />
    <path d="M68 58 V30" stroke="#aeb3bb" strokeWidth="3" />
    <circle cx="68" cy="28" r="5" fill="#9fe0ff" className="glimmer" />
    <path d="M56 142 q12 -18 24 0 v18 h-24 Z M58 196 h20 v18 h-20 Z" fill="#8fe39a" />
    <path d="M56 264 q12 -34 24 0 Z" fill="#262934" />
  </g>,
  <g key="windmill">
    <path d="M38 264 L48 128 H80 L90 264 Z" fill="#d8cdb8" />
    <path d="M44 130 Q64 92 84 130 Z" fill="#8a3f33" />
    <path d="M56 264 V238 q8 -12 16 0 V264 Z" fill="#4b3322" />
    <rect x="57" y="168" width="14" height="18" fill={LIT} />
    {[20, 110, 200, 290].map((a) => (
      <g key={a} transform={`rotate(${a} 64 126)`}>
        <path d="M64 126 V58" stroke="#5b4326" strokeWidth="4" />
        <path d="M66 62 h15 v48 h-15 Z" fill="#f2ead9" stroke="#5b4326" strokeWidth="1.5" />
        <path d="M66 78 h15 M66 94 h15" stroke="#5b4326" strokeWidth="1.5" />
      </g>
    ))}
    <circle cx="64" cy="126" r="6" fill="#5b4326" />
  </g>,
  <g key="castle">
    <path d="M4 264 V150 h12 v10 h10 v-10 h12 v10 h50 v-10 h12 v10 h10 v-10 h12 V264 Z" fill="#676d80" />
    <path d="M12 150 V108 h28 V150 M86 150 V108 h28 V150 M46 160 V84 h34 V160" fill="#596072" />
    <path d="M8 108 L26 76 L44 108 Z M82 108 L100 76 L118 108 Z M42 84 L63 44 L84 84 Z" fill="#7a3350" />
    <path d="M20 122 h10 v14 h-10 Z M94 122 h10 v14 h-10 Z M57 104 h12 v18 h-12 Z M20 188 h12 v16 h-12 Z M92 188 h12 v16 h-12 Z" fill={LIT} />
    <path d="M46 264 V218 q16 -20 32 0 V264 Z" fill="#2a2433" />
  </g>,
  <g key="ice">
    <path d="M4 264 L10 176 L26 140 L40 176 L52 84 L64 48 L78 84 L88 170 L104 128 L116 172 L124 264 Z" fill="#a9d8f0" />
    <path d="M64 48 L78 84 L82 264 H64 Z M104 128 L116 172 L124 264 H104 Z M26 140 L40 176 L42 264 H26 Z" fill="#74b3d8" />
    <path d="M48 264 V226 L64 206 L80 226 V264 Z" fill="#23506f" />
    <path className="glimmer" d="M60 104 h8 v18 h-8 Z M20 190 h8 v14 h-8 Z M100 186 h8 v14 h-8 Z" fill="#f4fdff" />
  </g>,
  <g key="volcano">
    <path d="M0 266 L44 112 H86 L130 266 Z" fill="#4a3638" />
    <path d="M44 112 H86 L82 126 L74 118 L68 152 L60 120 L52 132 Z" fill="#ff7a2f" className="glimmer" />
    <path d="M65 108 q-26 -10 -16 -34 q-16 -22 12 -30 q22 -16 34 8 q20 10 4 28 q0 22 -34 28 Z" fill="#6e6470" opacity="0.7" />
    <path d="M36 266 V222 h8 v-8 h8 v8 h26 v-8 h8 v8 h8 V266 Z" fill="#241a1f" />
    <path d="M44 234 h8 v10 h-8 Z M78 234 h8 v10 h-8 Z M58 266 v-20 q7 -10 14 0 v20 Z" fill="#ffb347" />
  </g>,
  <g key="airship" className="bob">
    <ellipse cx="66" cy="104" rx="60" ry="32" fill="#b5503d" />
    <path d="M6 104 Q66 84 126 104 M10 92 Q66 58 122 92 M10 116 Q66 150 122 116" stroke="#e3b94f" strokeWidth="2.5" fill="none" />
    <path d="M8 104 L-4 82 V126 Z" fill="#7d3127" />
    <path d="M36 132 L44 162 M96 132 L88 162" stroke="#5b4326" strokeWidth="2.5" />
    <path d="M30 162 H102 L92 188 H42 Z" fill="#7a5234" />
    <path d="M46 168 h9 v8 h-9 Z M62 168 h9 v8 h-9 Z M78 168 h9 v8 h-9 Z" fill={LIT} />
    <path d="M66 188 V262" stroke="#5b4326" strokeWidth="1.5" strokeDasharray="4 3" />
  </g>,
  <g key="sea">
    <path d="M6 264 Q4 128 66 124 Q128 128 126 264 Z" fill="#8be9ff" opacity="0.28" stroke="#c8f6ff" strokeWidth="2.5" />
    <path d="M22 264 V196 q8 -18 16 0 V264 Z M46 264 V162 q10 -24 20 0 V264 Z M74 264 V182 q9 -20 18 0 V264 Z M98 264 V212 q7 -14 14 0 V264 Z" fill="#3f7f9e" />
    <path d="M27 206 h6 v8 h-6 Z M53 178 h6 v10 h-6 Z M53 202 h6 v10 h-6 Z M80 198 h6 v8 h-6 Z M80 220 h6 v8 h-6 Z M102 224 h6 v8 h-6 Z" fill={LIT} />
    <path d="M24 150 q14 -16 32 -18" stroke="#fff" strokeWidth="3" opacity="0.6" fill="none" strokeLinecap="round" />
  </g>,
  <g key="pyramid">
    <path d="M-6 266 L64 122 L134 266 Z" fill="#e3b94f" />
    <path d="M64 122 L134 266 H78 Z" fill="#b0812a" />
    <path d="M52 146 L64 122 L76 146 Z" fill="#fff3b0" className="glimmer" />
    <path d="M36 180 H92 M22 210 H106 M8 240 H120" stroke="#9a6f22" strokeWidth="1.8" />
    <path d="M54 266 V240 h20 V266 Z" fill="#3d2a10" />
    <circle cx="64" cy="204" r="7" fill="#7fe0e6" stroke="#9a6f22" strokeWidth="2" />
  </g>,
  <g key="clouds" className="bob">
    <path d="M22 146 V84 h10 v8 h12 v-8 h36 v8 h12 v-8 h10 V146 Z" fill="#dfe4f5" />
    <path d="M20 84 L32 52 L44 84 Z M80 84 L92 52 L104 84 Z M46 84 L62 28 L78 84 Z" fill="#e3b94f" />
    <path d="M30 104 h8 v12 h-8 Z M86 104 h8 v12 h-8 Z M56 98 h12 v18 h-12 Z" fill="#7fb8f0" />
    <path d="M6 158 q-8 -20 16 -22 q12 -16 34 -6 q24 -12 38 6 q26 0 22 20 q-6 14 -56 14 q-46 0 -54 -12 Z" fill="#f5f7ff" />
  </g>,
  <g key="island" className="bob">
    <path d="M6 150 H124 Q112 182 90 188 Q84 218 66 226 Q50 214 44 192 Q16 184 6 150 Z" fill="#7a5a40" />
    <path d="M2 150 Q64 130 128 150 Q122 162 100 158 Q64 168 30 158 Q8 162 2 150 Z" fill="#5da353" />
    <path d="M92 158 q4 40 -1 84" stroke="#bfe9ff" strokeWidth="7" fill="none" opacity="0.85" />
    <path d="M34 146 V104 h12 v-22 h26 v22 h12 v42 Z" fill="#e8e2d2" />
    <path d="M30 104 L40 80 L50 104 Z M44 82 L59 48 L74 82 Z M68 104 L78 80 L88 104 Z" fill="#3f6fc4" />
    <path d="M54 92 h9 v14 h-9 Z M52 146 v-16 q7 -10 14 0 v16 Z" fill="#33405e" />
    <circle cx="108" cy="126" r="13" fill="#4a8f43" />
    <path d="M108 136 v14" stroke="#5b4326" strokeWidth="4" />
  </g>,
  <g key="moon">
    <circle cx="112" cy="58" r="20" fill="#3f86c9" />
    <path d="M100 48 q10 -6 16 2 q-2 8 -10 6 Z M112 66 q10 -4 14 2 q-6 8 -14 4 Z" fill="#6fbf73" />
    <path d="M10 264 Q12 206 46 204 Q80 206 82 264 Z" fill="#dfe4ee" />
    <path d="M22 238 Q28 216 46 214 Q64 216 70 238 Z" fill="#7fd4ff" />
    <path d="M82 248 h16 v16 h-16 Z" fill="#aab3c2" />
    <path d="M94 264 Q96 234 112 232 Q128 234 130 264 Z" fill="#c7ceda" />
    <path d="M46 204 V176" stroke="#aab3c2" strokeWidth="3" />
    <path d="M34 170 Q46 184 58 170 Z" fill="#e6ebf3" />
    <circle cx="46" cy="166" r="3" fill="#ff7a8a" className="glimmer" />
    <path d="M106 246 h12 v8 h-12 Z" fill={LIT} />
  </g>,
  <g key="station" className="bob">
    <g transform="rotate(-16 66 130)">
      <ellipse cx="66" cy="130" rx="60" ry="22" fill="none" stroke="#aab3c2" strokeWidth="11" />
      <ellipse cx="66" cy="130" rx="60" ry="22" fill="none" stroke={LIT} strokeWidth="3" strokeDasharray="5 7" />
      <path d="M58 78 h16 v104 h-16 Z" fill="#dfe4ee" />
      <path d="M58 96 h16 v8 h-16 Z M58 156 h16 v8 h-16 Z" fill="#7fd4ff" />
      <path d="M66 78 V50" stroke="#dfe4ee" strokeWidth="3" />
      <circle cx="66" cy="48" r="4" fill="#ff7a8a" className="glimmer" />
      <path d="M22 60 h30 v14 h-30 Z M80 60 h30 v14 h-30 Z" fill="#3a5fb8" stroke="#8fb0ff" strokeWidth="1.5" />
      <path d="M52 67 H80" stroke="#dfe4ee" strokeWidth="3" />
    </g>
  </g>,
  <g key="gods">
    <circle cx="66" cy="110" r="72" fill="#fff3b0" opacity="0.35" className="glimmer" />
    <path d="M2 142 L66 88 L130 142 Z" fill="#fff7de" stroke="#e3b94f" strokeWidth="3" />
    <circle cx="66" cy="122" r="9" fill="#e3b94f" />
    <path d="M4 142 H128 V152 H4 Z M0 246 H132 V256 H0 Z M-6 256 H138 V268 H-6 Z" fill="#e3b94f" />
    {[12, 34, 86, 108].map((x) => (
      <path key={x} d={`M${x} 152 h12 v94 h-12 Z`} fill="#fffaf0" stroke="#d8c48a" strokeWidth="1.5" />
    ))}
    <path d="M52 246 V178 q14 -20 28 0 V246 Z" fill="#8be9ff" className="glimmer" />
    <path d="M66 54 l-10 18 h8 l-6 16 17 -21 h-9 l7 -13 Z" fill="#ffd36b" />
  </g>,
];

/** Homes that are somewhere else entirely, with their own sky and no weather from here. */
const ELSEWHERE: Record<number, { sky: [string, string]; ground: string; sea?: boolean }> = {
  9: { sky: ["#0b3a5c", "#1f86a0"], ground: "#b59a63", sea: true },
  13: { sky: ["#05060f", "#1a1d38"], ground: "#9298a6" },
  14: { sky: ["#070518", "#3a1d5c"], ground: "#566074" },
  15: { sky: ["#7a5bd1", "#ffd9a0"], ground: "#f3ecd9" },
};

/** What is parked outside, by net worth (services/avatar.py RIDES). Drawn around its own middle, wheels at 0. */
const wheel = (x: number, r = 9) => (
  <g key={x}>
    <circle cx={x} cy={-r} r={r} fill="#23262e" stroke="#0a0a0c" />
    <circle cx={x} cy={-r} r={r * 0.45} fill="#c9ccd2" />
  </g>
);
const RIDES: ReactNode[] = [
  <g key="skateboard">
    <path d="M-26 -14 Q-22 -8 -14 -8 H14 Q22 -8 26 -14" stroke="#e2574c" strokeWidth="5" fill="none" strokeLinecap="round" />
    {wheel(-13, 4)}
    {wheel(13, 4)}
  </g>,
  <g key="bicycle" fill="none" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="-19" cy="-13" r="12.5" stroke="#c9ccd2" strokeWidth="3" />
    <circle cx="19" cy="-13" r="12.5" stroke="#c9ccd2" strokeWidth="3" />
    <path d="M-19 -13 L-8 -34 H12 L-2 -13 H-19 M-2 -13 L-10 -38 M12 -34 L19 -13 M12 -34 L10 -42 H18 M-15 -39 H-5" stroke="#3fa7c9" strokeWidth="3" />
  </g>,
  <g key="scooter">
    <path d="M-28 -16 Q-28 -30 -12 -30 H2 V-14 H16 L24 -48 L16 -50" fill="none" stroke="#6fc3b0" strokeWidth="7" strokeLinejoin="round" strokeLinecap="round" />
    <path d="M-28 -12 Q-30 -32 -14 -32 H2 V-12 Z" fill="#6fc3b0" />
    <rect x="-24" y="-38" width="24" height="6" rx="3" fill="#4b3322" />
    {wheel(-17)}
    {wheel(21)}
  </g>,
  <g key="motorcycle">
    <path d="M-24 -13 L-8 -30 H12 L26 -13" stroke="#8d95a3" strokeWidth="5" fill="none" />
    <path d="M-10 -34 Q2 -44 16 -34 L12 -24 H-6 Z" fill="#c2323f" />
    <path d="M-34 -34 Q-18 -30 -8 -34 L-10 -28 H-28 Z" fill="#2b2e38" />
    <path d="M14 -34 L20 -46 L12 -48" stroke="#c9ccd2" strokeWidth="3" fill="none" />
    <path d="M-8 -22 h16 v10 h-16 Z" fill="#aab3c2" />
    {wheel(-25, 13)}
    {wheel(27, 13)}
  </g>,
  <g key="sports">
    <path d="M-44 -10 Q-46 -22 -30 -24 L-14 -36 H8 L22 -24 Q42 -22 44 -10 Z" fill="#d92e3a" stroke="#0a0a0c" />
    <path d="M-20 -25 L-10 -33 H-2 V-25 Z M2 -33 H7 L16 -25 H2 Z" fill="#b7dcf2" />
    <path d="M38 -19 h6 v4 h-6 Z" fill="#ffe39a" />
    {wheel(-25, 9)}
    {wheel(26, 9)}
  </g>,
  <g key="vintage">
    <path d="M-46 -12 Q-44 -26 -26 -26 H-12 V-30 H6 L10 -26 H34 Q46 -24 44 -12 Z" fill="#2f7d6b" stroke="#0a0a0c" />
    <path d="M8 -28 L16 -42" stroke="#c9ccd2" strokeWidth="3" />
    <path d="M-14 -34 q8 -6 12 2 v5 h-12 Z" fill="#a8643a" />
    <path d="M-44 -15 H42" stroke="#f0c95a" strokeWidth="2" />
    <circle cx="42" cy="-20" r="4" fill="#ffe39a" />
    {wheel(-28, 10)}
    {wheel(28, 10)}
  </g>,
  <g key="speedboat">
    <path d="M-46 4 q12 -7 23 0 t23 0 t23 0 t23 0 V14 H-46 Z" fill="#3f86c9" />
    <path d="M-42 -20 H44 Q34 4 12 5 H-30 Q-40 0 -42 -20 Z" fill="#f4f6fa" stroke="#0a0a0c" />
    <path d="M-40 -12 H41" stroke="#d92e3a" strokeWidth="4" />
    <path d="M-10 -21 L2 -34 H20 L12 -21 Z" fill="#7fd4ff" stroke="#0a0a0c" />
  </g>,
  <g key="jet" transform="translate(-8 -12)">
    <path d="M-46 -30 L-54 -56 H-42 L-28 -34 Z" fill="#c2323f" stroke="#0a0a0c" />
    <path d="M-48 -26 Q-44 -38 -20 -38 H24 Q44 -36 50 -24 Q40 -16 10 -16 H-30 Q-46 -18 -48 -26 Z" fill="#f4f6fa" stroke="#0a0a0c" />
    <path d="M-8 -24 L-30 -4 H-14 L18 -22 Z" fill="#c9ccd2" stroke="#0a0a0c" />
    <path d="M36 -33 q8 2 10 7 h-12 Z M-10 -32 h5 v5 h-5 Z M0 -32 h5 v5 h-5 Z M10 -32 h5 v5 h-5 Z M20 -32 h5 v5 h-5 Z" fill="#3f86c9" />
    {wheel(-20, 5)}
    {wheel(30, 5)}
  </g>,
  <g key="rocket">
    <path className="glimmer" d="M-10 -8 L0 14 L10 -8 Z" fill="#ff9d3c" />
    <path d="M-16 -34 L-32 -4 L-14 -12 Z M16 -34 L32 -4 L14 -12 Z" fill="#c2323f" stroke="#0a0a0c" />
    <path d="M-16 -10 V-72 Q-14 -106 0 -124 Q14 -106 16 -72 V-10 Z" fill="#f4f6fa" stroke="#0a0a0c" />
    <path d="M-13 -94 Q-8 -112 0 -124 Q8 -112 13 -94 Z" fill="#c2323f" />
    <circle cy="-70" r="8" fill="#7fd4ff" stroke="#8d95a3" strokeWidth="3" />
    <path d="M-16 -34 H16 M-16 -28 H16" stroke="#f0c95a" strokeWidth="3" />
  </g>,
];

/** One ride or one home by itself, for the ladders. */
export function RideArt({ tier, className = "" }: { tier: number; className?: string }) {
  return (
    <svg viewBox={tier === RIDES.length - 1 ? "-70 -128 140 146" : "-58 -72 116 90"} className={className} aria-hidden>
      {RIDES[tier]}
    </svg>
  );
}
export function HomeArt({ tier, className = "" }: { tier: number; className?: string }) {
  const [top, bottom] = ELSEWHERE[tier]?.sky ?? ["#33427a", "#7d8fbf"];
  return (
    <svg viewBox="-14 24 160 252" className={className} aria-hidden>
      <rect x="-200" y="-100" width="600" height="400" fill={top} />
      <rect x="-200" y="150" width="600" height="200" fill={bottom} opacity="0.6" />
      <path d="M-200 262 H400 V330 H-200 Z" fill={ELSEWHERE[tier]?.ground ?? "#3a5536"} />
      {HOMES[tier]}
    </svg>
  );
}

/** The character at home, under the real sky: the hour here and the weather outside. */
export function Scene({
  home,
  ride,
  weather,
  at,
  children,
  className = "",
  pictureRef,
}: {
  home: CharacterData["home"];
  /** What is parked outside, or null to leave the spot empty. */
  ride?: number | null;
  weather?: WeatherCurrent;
  /** For a fixed moment; the clock in New York otherwise. */
  at?: { hour: number; month: number; day: number };
  children: ReactNode;
  className?: string;
  pictureRef?: Ref<SVGSVGElement>;
}) {
  const sky = useId();
  const now = at ?? clock();
  const time = timeOf(now.hour);
  const label = (weather?.label ?? "").toLowerCase();
  const snow = label.includes("snow");
  const rain = !snow && /rain|drizzle|shower|thunder/.test(label);
  const gray = rain || snow || /overcast|cloud|fog/.test(label);
  const away = ELSEWHERE[home.tier];
  const [top, bottom] = away?.sky ?? SKY[time];
  const ground = away?.ground ?? GROUND[time];
  const starry = away ? !away.sea && home.tier < 15 : time === "night" && !gray;
  return (
    <svg ref={pictureRef} viewBox="0 0 340 330" className={className} preserveAspectRatio="xMidYMax slice">
      <defs>
        <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={top} />
          <stop offset="1" stopColor={bottom} />
        </linearGradient>
      </defs>
      <rect width="340" height="330" fill={`url(#${sky})`} />
      {starry && (
        <g fill="#fff">
          {[
            [20, 30],
            [150, 18],
            [196, 44],
            [232, 20],
            [318, 60],
            [128, 60],
            [262, 96],
            [300, 130],
            [140, 110],
            [214, 84],
          ].map(([x, y], i) => (
            <circle key={x} cx={x} cy={y} r={1 + (i % 3) * 0.5} className={i % 2 ? "glimmer" : undefined} />
          ))}
        </g>
      )}
      {away ? null : time === "night" ? (
        <path d="M296 24 a24 24 0 1 0 20 36 a19 19 0 0 1 -20 -36 Z" fill="#f4eebf" opacity={gray ? 0.35 : 1} />
      ) : (
        <circle cx="288" cy={time === "day" ? 46 : 170} r="22" fill="#ffe39a" opacity={gray ? 0.35 : 1} />
      )}
      {away?.sea && (
        <g fill="none" stroke="#c8f6ff" strokeWidth="1.500" opacity="0.6" className="bob">
          {[
            [150, 60, 4],
            [172, 110, 6],
            [250, 40, 5],
            [300, 90, 7],
            [322, 170, 4],
            [140, 180, 5],
          ].map(([x, y, r]) => (
            <circle key={x} cx={x} cy={y} r={r} />
          ))}
        </g>
      )}
      {gray && !away && (
        <g fill={time === "night" ? "#4a5270" : "#dfe5ee"} opacity="0.8">
          <path d="M196 66 q-14 0 -12 -14 q6 -12 20 -6 q10 -16 28 -4 q18 -4 18 12 q0 12 -16 12 Z" />
          <path d="M20 44 q-12 0 -10 -12 q6 -10 18 -4 q8 -14 24 -4 q16 -2 14 10 q-2 10 -14 10 Z" />
        </g>
      )}
      <path d="M0 236 Q70 196 150 230 T340 214 V330 H0 Z" fill={ground} opacity="0.6" />
      {HOMES[home.tier]}
      <path d="M0 262 Q170 246 340 262 V330 H0 Z" fill={ground} />
      {!away && <Season month={now.month} day={now.day} night={time === "night"} />}
      {ride !== undefined && ride !== null && <g transform={ride === RIDES.length - 1 ? "translate(300 314)" : "translate(292 322)"}>{RIDES[ride]}</g>}
      {children}
      {rain && !away && (
        <g className="sky-rain" stroke="#bcd9f2" strokeWidth="1.6" opacity="0.6">
          {Array.from({ length: 40 }, (_, i) => (
            <path key={i} d={`M${(i * 53) % 350} ${((i * 37) % 340) - 30} l-3 14`} />
          ))}
        </g>
      )}
      {snow && !away && (
        <g className="sky-snow" fill="#fff" opacity="0.85">
          {Array.from({ length: 40 }, (_, i) => (
            <circle key={i} cx={(i * 53) % 350} cy={((i * 37) % 350) - 35} r={1.4 + (i % 3) * 0.6} />
          ))}
        </g>
      )}
    </svg>
  );
}
