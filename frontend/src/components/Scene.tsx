import { formatInTimeZone } from "date-fns-tz";
import type { ReactNode, Ref } from "react";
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
        <g>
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
/** Home by level: a tent first, a castle in the clouds last (services/loot.py HOMES). */
const HOMES: ReactNode[] = [
  <g key="tent">
    <path d="M14 262 L62 188 L110 262 Z" fill="#b5653a" />
    <path d="M62 188 L48 262 H78 Z" fill="#5a2d18" />
    <path d="M62 188 l-5 -9 M62 188 l5 -9" stroke="#7a5234" strokeWidth="3" />
    <path className="glimmer" d="M128 262 q-10 -14 2 -26 q0 8 6 8 q8 10 0 18 Z" fill="#ff9d3c" />
    <path d="M120 264 l22 -4 M120 260 l22 4" stroke="#5b4326" strokeWidth="4" />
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
  <g key="castle">
    <path d="M4 264 V150 h12 v10 h10 v-10 h12 v10 h50 v-10 h12 v10 h10 v-10 h12 V264 Z" fill="#676d80" />
    <path d="M12 150 V108 h28 V150 M86 150 V108 h28 V150 M46 160 V84 h34 V160" fill="#596072" />
    <path d="M8 108 L26 76 L44 108 Z M82 108 L100 76 L118 108 Z M42 84 L63 44 L84 84 Z" fill="#7a3350" />
    <path d="M20 122 h10 v14 h-10 Z M94 122 h10 v14 h-10 Z M57 104 h12 v18 h-12 Z M20 188 h12 v16 h-12 Z M92 188 h12 v16 h-12 Z" fill={LIT} />
    <path d="M46 264 V218 q16 -20 32 0 V264 Z" fill="#2a2433" />
  </g>,
  <g key="clouds" className="bob">
    <path d="M22 146 V84 h10 v8 h12 v-8 h36 v8 h12 v-8 h10 V146 Z" fill="#dfe4f5" />
    <path d="M20 84 L32 52 L44 84 Z M80 84 L92 52 L104 84 Z M46 84 L62 28 L78 84 Z" fill="#e3b94f" />
    <path d="M30 104 h8 v12 h-8 Z M86 104 h8 v12 h-8 Z M56 98 h12 v18 h-12 Z" fill="#7fb8f0" />
    <path d="M6 158 q-8 -20 16 -22 q12 -16 34 -6 q24 -12 38 6 q26 0 22 20 q-6 14 -56 14 q-46 0 -54 -12 Z" fill="#f5f7ff" />
  </g>,
];

/** The character at home, under the real sky: the hour here and the weather outside. */
export function Scene({
  home,
  weather,
  at,
  children,
  className = "",
  pictureRef,
}: {
  home: CharacterData["home"];
  weather?: WeatherCurrent;
  /** For a fixed moment; the clock in New York otherwise. */
  at?: { hour: number; month: number; day: number };
  children: ReactNode;
  className?: string;
  pictureRef?: Ref<SVGSVGElement>;
}) {
  const now = at ?? clock();
  const time = timeOf(now.hour);
  const label = (weather?.label ?? "").toLowerCase();
  const snow = label.includes("snow");
  const rain = !snow && /rain|drizzle|shower|thunder/.test(label);
  const gray = rain || snow || /overcast|cloud|fog/.test(label);
  const [top, bottom] = SKY[time];
  return (
    <svg ref={pictureRef} viewBox="0 0 340 330" className={className} preserveAspectRatio="xMidYMax slice">
      <defs>
        <linearGradient id="scene-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={top} />
          <stop offset="1" stopColor={bottom} />
        </linearGradient>
      </defs>
      <rect width="340" height="330" fill="url(#scene-sky)" />
      {time === "night" && !gray && (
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
      {time === "night" ? (
        <path d="M296 24 a24 24 0 1 0 20 36 a19 19 0 0 1 -20 -36 Z" fill="#f4eebf" opacity={gray ? 0.35 : 1} />
      ) : (
        <circle cx="288" cy={time === "day" ? 46 : 170} r="22" fill="#ffe39a" opacity={gray ? 0.35 : 1} />
      )}
      {gray && (
        <g fill={time === "night" ? "#4a5270" : "#dfe5ee"} opacity="0.8">
          <path d="M196 66 q-14 0 -12 -14 q6 -12 20 -6 q10 -16 28 -4 q18 -4 18 12 q0 12 -16 12 Z" />
          <path d="M20 44 q-12 0 -10 -12 q6 -10 18 -4 q8 -14 24 -4 q16 -2 14 10 q-2 10 -14 10 Z" />
        </g>
      )}
      <path d="M0 236 Q70 196 150 230 T340 214 V330 H0 Z" fill={GROUND[time]} opacity="0.6" />
      {home.tier === 4 ? HOMES[4] : HOMES[home.tier]}
      <path d="M0 262 Q170 246 340 262 V330 H0 Z" fill={GROUND[time]} />
      <Season month={now.month} day={now.day} night={time === "night"} />
      {children}
      {rain && (
        <g className="sky-rain" stroke="#bcd9f2" strokeWidth="1.6" opacity="0.6">
          {Array.from({ length: 40 }, (_, i) => (
            <path key={i} d={`M${(i * 53) % 350} ${((i * 37) % 340) - 30} l-3 14`} />
          ))}
        </g>
      )}
      {snow && (
        <g className="sky-snow" fill="#fff" opacity="0.85">
          {Array.from({ length: 40 }, (_, i) => (
            <circle key={i} cx={(i * 53) % 350} cy={((i * 37) % 350) - 35} r={1.4 + (i % 3) * 0.6} />
          ))}
        </g>
      )}
    </svg>
  );
}
