import type { ReactNode } from "react";
import type { BodyRegion, CharacterData, CharacterLook, Worn } from "../api/types";
import { usePrivacy } from "../lib/privacyContext";
import { Aura, Back, Face, Hand, Head, Neck, Pet } from "./Loot";

const SKIN = "#9dc08b";
const SHADE = "#7da06c";
const HAIR = "#23262b";
const LINE = "#0a0a0c";
/** Top, trousers, shoes and how far the sleeve comes down, by outfit. */
interface Wear {
  top: string;
  legs: string;
  shoes: string;
  sleeve: "none" | "short" | "long";
  shorts?: boolean;
  /** Jackets: the lapels, and what is worn at the neck. */
  lapel?: string;
  tie?: string;
  bow?: string;
  buttons?: string;
  /** A coat that reaches the knee. */
  coat?: boolean;
  /** Plate: its bright and its dark side. */
  plate?: [string, string];
}
/** One a step of the net worth ladder (backend/app/services/avatar.py OUTFITS). */
const WEAR: Wear[] = [
  { top: "#8b8f96", legs: "#4a4e56", shoes: "#6b7078", sleeve: "none", shorts: true },
  { top: "#e4e6ea", legs: "#3f5f8f", shoes: "#d7dade", sleeve: "short" },
  { top: "#a9c6ea", legs: "#b59b72", shoes: "#7a5234", sleeve: "long" },
  { top: "#2f4a78", legs: "#8d929b", shoes: "#6b4329", sleeve: "long", lapel: "#3b5a90" },
  { top: "#4a4f5a", legs: "#4a4f5a", shoes: "#54331f", sleeve: "long", lapel: "#5b616e", tie: "#a63a4a" },
  { top: "#363a47", legs: "#363a47", shoes: "#5b5f6b", sleeve: "long", lapel: "#15161b", bow: "#0f1013", buttons: "#d9b45b" },
  { top: "#eceef3", legs: "#2b2e38", shoes: "#4b4f5b", sleeve: "long", lapel: "#cfd4de", bow: "#0f1013", buttons: "#2b2e38" },
  { top: "#8a2342", legs: "#2b2e38", shoes: "#4b4f5b", sleeve: "long", lapel: "#1c1d24", bow: "#0f1013", buttons: "#d9b45b" },
  { top: "#26337a", legs: "#26337a", shoes: "#6b4329", sleeve: "long", lapel: "#3a4aa3", tie: "#d9b45b", buttons: "#f0c95a" },
  { top: "#b02a35", legs: "#ece7d8", shoes: "#3a3d48", sleeve: "long", coat: true, buttons: "#f0c95a" },
  { top: "#5a3696", legs: "#3a2566", shoes: "#d9b45b", sleeve: "long", coat: true, buttons: "#f0c95a" },
  { top: "#b9c1cf", legs: "#7f899b", shoes: "#a3acbc", sleeve: "none", plate: ["#e6ebf3", "#6d7687"] },
  { top: "#e3b341", legs: "#b0812a", shoes: "#d9a63a", sleeve: "none", plate: ["#ffe39a", "#8a6119"] },
];
const ROYAL = 9;
const EMPEROR = 10;

const X = 100;
const GOLD = "#f0c95a";

/** What the clothes show at the front: collar, lapels, tie, braid, fur or plate. */
function Front({ tier, wear, rib, sh }: { tier: number; wear: Wear; rib: number; sh: number }) {
  if (tier === 2)
    return (
      <>
        <path d={`M${X - 9} 80 L${X} 90 L${X + 9} 80 L${X + 13} 87 L${X + 4} 97 L${X} 91 L${X - 4} 97 L${X - 13} 87 Z`} fill="#c6dbf5" />
        <path d={`M${X} 94 V166`} stroke="#7f9fc6" strokeWidth="1.5" strokeDasharray="1.5 11" strokeLinecap="round" />
      </>
    );
  if (wear.lapel)
    return (
      <>
        <path d={`M${X - 11} 79 L${X} 132 L${X + 11} 79 Z`} fill="#f1f3f6" />
        {wear.tie && <path d={`M${X - 4} 86 H${X + 4} L${X + 2.5} 92 L${X + 5} 114 L${X} 124 L${X - 5} 114 L${X - 2.5} 92 Z`} fill={wear.tie} />}
        {wear.bow && <path d={`M${X} 88 L${X - 11} 82 V94 Z M${X} 88 L${X + 11} 82 V94 Z`} fill={wear.bow} stroke="#565b66" strokeWidth="1" />}
        <path
          d={`M${X - 11} 78 L${X} 134 L${X - 20} 106 L${X - 15} 101 L${X - 20} 97 Z M${X + 11} 78 L${X} 134 L${X + 20} 106 L${X + 15} 101 L${X + 20} 97 Z`}
          fill={wear.lapel}
        />
        <circle cx={X} cy="144" r="1.8" fill={wear.buttons ?? "#c9ccd2"} />
        {tier === 8 && [138, 150, 162].map((y) => [-9, 9].map((x) => <circle key={`${x}${y}`} cx={X + x} cy={y} r="2.2" fill={wear.buttons} />))}
        <path d={`M${X} 134 V168`} stroke={LINE} strokeOpacity="0.5" strokeWidth="1.2" />
        {tier > 3 && <path d={`M${X + 17} 113 l3 -5 l3 3 l3 -3 l1 5 Z`} fill={tier === 7 ? "#f0c95a" : "#f1f3f6"} />}
      </>
    );
  if (tier === ROYAL)
    return (
      <>
        <path d={`M${X - 12} 78 L${X} 88 L${X + 12} 78 L${X + 10} 70 H${X - 10} Z`} fill="#7d1c26" stroke={GOLD} strokeWidth="1.5" />
        {[100, 114, 128, 142, 156].map((y, i) => (
          <path key={y} d={`M${X - 16 + i} ${y} H${X + 16 - i}`} stroke={GOLD} strokeWidth="3" strokeLinecap="round" />
        ))}
        <path d={`M${X - rib * 0.9} 92 L${X + rib * 0.7} 166 l9 -3 L${X - rib * 0.9 + 12} 88 Z`} fill="#3f6fc4" stroke={LINE} strokeWidth="1" />
      </>
    );
  if (tier === EMPEROR)
    return (
      <>
        <path d={`M${X} 96 V170`} stroke={GOLD} strokeWidth="4" />
        <path
          d={`M${X - 10} 72 Q${X - sh - 8} 76 ${X - sh - 8} 100 Q${X - sh + 8} 112 ${X - 14} 104 L${X} 118 L${X + 14} 104 Q${X + sh - 8} 112 ${X + sh + 8} 100 Q${X + sh + 8} 76 ${X + 10} 72 Q${X} 92 ${X - 10} 72 Z`}
          fill="#f4f1e8"
          stroke={LINE}
          strokeWidth="1.2"
        />
        {[-0.85, -0.5, 0.5, 0.85].map((k) => (
          <path key={k} d={`M${X + k * sh} 92 l2.500 5 h-5 Z`} fill="#2b2b33" />
        ))}
        <circle cx={X} cy="116" r="5" fill="#e2574c" stroke={GOLD} strokeWidth="2" />
      </>
    );
  if (wear.plate) {
    const [bright, dark] = wear.plate;
    return (
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d={`M${X - rib * 0.85} 92 Q${X - rib * 0.5} 86 ${X - 4} 94`} stroke={bright} strokeWidth="3" />
        <path d={`M${X + rib * 0.85} 92 Q${X + rib * 0.5} 86 ${X + 4} 94`} stroke={bright} strokeWidth="3" />
        <path
          d={`M${X} 90 V170 M${X - rib * 0.9} 112 Q${X - rib * 0.4} 126 ${X} 116 Q${X + rib * 0.4} 126 ${X + rib * 0.9} 112 M${X - 13} 134 H${X + 13} M${X - 12} 147 H${X + 12} M${X - 11} 160 H${X + 11}`}
          stroke={dark}
          strokeWidth="2.2"
        />
        <circle cx={X} cy="103" r="5.500" fill="#8be9ff" stroke={dark} strokeWidth="1.500" className="glimmer" />
      </g>
    );
  }
  return null;
}

const clamp = (n: number) => Math.max(0, Math.min(1, n));

/**
 * The house monster as Anthony is now. Each region widens with its muscle score, the whole frame with the size the scale
 * measured, and body fat decides between a soft middle and hard lines. The outfit goes by net worth and is not drawn
 * while amounts are hidden, unless it is only a preview of a later form.
 */
export function Avatar({
  data,
  look = data.look,
  worn = data.gear.worn,
  form = data.climb.form,
  preview = false,
  className = "",
  frame,
}: {
  data: CharacterData;
  look?: CharacterLook;
  worn?: Partial<Worn>;
  form?: number;
  preview?: boolean;
  className?: string;
  /** Where it stands when it is drawn inside another picture. */
  frame?: { x: number; y: number; width: number; height: number };
}) {
  const { blurred } = usePrivacy();
  const gear = worn;
  const { size: mass, lean } = look.build;
  const size = (key: BodyRegion) => {
    const region = (look.body.find((r) => r.key === key)?.score ?? 0) / 100;
    return mass === null ? region : 0.65 * region + 0.35 * (mass / 100);
  };
  const hidden = blurred && !preview;
  const tier = hidden || !look.outfit ? 1 : Math.min(look.outfit.tier, WEAR.length - 1);
  const wear = WEAR[tier]!;
  const [shoulders, chest, back, arms, core, legs] = [size("shoulders"), size("chest"), size("back"), size("arms"), size("core"), size("legs")];
  const soft = lean === null ? 0.25 : clamp(1 - lean / 70);
  const cut = lean === null ? 0.3 : clamp((lean - 40) / 60);
  const tired = look.tired;
  const stat = (key: string) => data.stats.find((s) => s.key === key)?.level ?? 1;

  const sh = 29 + 22 * shoulders + 4 * back; // half the width at the shoulders
  const rib = 24 + 10 * chest + 12 * back + 2 * soft;
  const waist = 21 + 2 * core + 11 * soft;
  const upper = 11 + 21 * arms + 2 * soft;
  const fore = 9 + 11 * arms;
  const thigh = 17 + 15 * legs + 2 * soft;
  const calf = 12 + 11 * legs;
  const stance = 11 + 8 * legs;
  const elbow = sh + 6 + 9 * arms;
  const hand = sh + 5 + 10 * arms;
  const neck = 8 + 7 * back;
  const trap = 80 - 8 * back;

  const sides = [-1, 1] as const;
  const both = (draw: (s: number) => ReactNode) => sides.map((s) => <g key={s}>{draw(s)}</g>);
  const torso = `M${X - neck} 74 C${X - neck - 4} ${trap} ${X - sh + 6} 80 ${X - sh} 88 C${X - rib - 3} 104 ${X - rib} 122 ${X - waist} 150 L${X - waist - 1} 176 H${X + waist + 1} L${X + waist} 150 C${X + rib} 122 ${X + rib + 3} 104 ${X + sh} 88 C${X + sh - 6} 80 ${X + neck + 4} ${trap} ${X + neck} 74 Z`;
  const bare = wear.sleeve === "none";
  const biggest = [...look.body].sort((a, b) => b.score - a.score)[0];
  const wearing = hidden || !look.outfit ? "" : `, wearing ${look.outfit.name}`;
  const words = preview
    ? `Your character in form ${form}, ${data.climb.forms[form - 1]}${wearing}`
    : `Your character: ${biggest && biggest.score > 0 ? `${biggest.key} the most built` : "not built yet"}${wearing}${tired ? ", tired" : ""}`;
  const seams = form >= 4;
  const lit = form >= 6;

  return (
    <svg viewBox="4 -26 192 338" className={className} {...frame} role="img" aria-label={words}>
      <ellipse cx={X} cy="303" rx={stance + 32} ry="6" fill="#000" opacity="0.4" />
      {form >= 8 && (
        <g className="glimmer">
          <circle cx={X} cy="120" r="94" fill="#ffd36b" opacity="0.1" />
          <circle cx={X} cy="120" r="66" fill="#ffe9a8" opacity="0.14" />
        </g>
      )}
      <Aura item={gear.aura} />
      <Back item={gear.back} sh={sh} />

      {wear.coat && (
        <path
          d={`M${X - waist - 2} 168 L${X - stance - thigh / 2 - 12} 252 H${X + stance + thigh / 2 + 12} L${X + waist + 2} 168 Z`}
          fill={wear.top}
          stroke={GOLD}
          strokeWidth="2.500"
          strokeLinejoin="round"
        />
      )}
      {both((s) => (
        <g fill="none" strokeLinecap="round">
          <path d={`M${X + s * stance} 184 L${X + s * (stance + 2)} 236`} stroke={wear.shorts ? SKIN : wear.legs} strokeWidth={thigh} />
          <path d={`M${X + s * (stance + 2)} 236 L${X + s * (stance + 2)} 288`} stroke={wear.shorts ? SKIN : wear.legs} strokeWidth={calf} />
          {wear.shorts && <path d={`M${X + s * stance} 184 L${X + s * (stance + 1)} 214`} stroke={wear.legs} strokeWidth={thigh + 3} strokeLinecap="butt" />}
          {wear.plate && (
            <>
              <path d={`M${X + s * (stance + 2)} 246 V286`} stroke={wear.plate[1]} strokeWidth="2" />
              <ellipse cx={X + s * (stance + 2)} cy="238" rx={calf / 2 + 2} ry="8" fill={wear.plate[0]} stroke={LINE} strokeWidth="1.200" />
            </>
          )}
          {wear.shorts && legs > 0.25 && <path d={`M${X + s * (stance + 1)} 220 q${s * 5} 8 ${s * 1} 14`} stroke={SHADE} strokeWidth="2" opacity={legs} />}
        </g>
      ))}
      <path d={`M${X - stance - thigh / 2} 172 H${X + stance + thigh / 2} V186 Q${X} 204 ${X - stance - thigh / 2} 186 Z`} fill={wear.legs} />
      <path d={`M${X} 192 V236`} stroke={LINE} strokeOpacity="0.45" strokeWidth="1.5" />
      {both((s) => (
        <>
          <path
            d={`M${X + s * (stance - 6)} 302 V291 q${s * 7} -5 ${s * 13} 0 l${s * 9} 6 q${s * 3} 5 ${s * -2} 5 Z`}
            fill={stat("stamina") >= 5 && tier < 2 ? "#e2574c" : wear.shoes}
            stroke={LINE}
            strokeWidth="1"
          />
          {tier < 2 && <path d={`M${X + s * (stance - 6)} 301 h${s * 22}`} stroke="#f1f3f6" strokeWidth="2.5" />}
        </>
      ))}

      <path d={torso} fill={wear.top} stroke={LINE} strokeWidth="1.5" strokeLinejoin="round" />
      {tier >= 1 && <path d={`M${X - waist} 174 H${X + waist}`} stroke={tier === 1 ? wear.legs : "#3a2a1e"} strokeWidth="5" />}
      {tier <= 1 && (
        <path d={`M${X - neck - (bare ? 5 : 1)} 77 Q${X} ${bare ? 106 : 92} ${X + neck + (bare ? 5 : 1)} 77 L${X + neck} 72 H${X - neck} Z`} fill={SKIN} />
      )}
      {tier <= 2 && chest > 0.15 && (
        <path
          d={`M${X - rib * 0.8} 113 Q${X - rib * 0.4} ${117 + 6 * chest} ${X} 113 Q${X + rib * 0.4} ${117 + 6 * chest} ${X + rib * 0.8} 113`}
          fill="none"
          stroke={LINE}
          strokeWidth="2"
          strokeLinecap="round"
          opacity={(0.12 + 0.4 * chest) * (0.6 + 0.8 * cut)}
        />
      )}
      {tier <= 1 && cut > 0.15 && core > 0.05 && (
        <path
          d={`M${X} 122 V166 M${X - 11} 132 H${X + 11} M${X - 11} 144 H${X + 11} M${X - 10} 156 H${X + 10}`}
          stroke={LINE}
          strokeWidth="1.8"
          strokeLinecap="round"
          opacity={(0.2 + 0.5 * core) * cut}
        />
      )}
      {soft > 0.35 && tier < 9 && (
        <path
          d={`M${X - waist * 0.75} 160 Q${X} ${166 + 8 * soft} ${X + waist * 0.75} 160`}
          fill="none"
          stroke={LINE}
          strokeWidth="1.800"
          strokeLinecap="round"
          opacity={0.35 * soft}
        />
      )}
      <Front tier={tier} wear={wear} rib={rib} sh={sh} />
      {gear.back === "backpack" &&
        both((s) => <path d={`M${X + s * sh * 0.58} 82 Q${X + s * sh * 0.72} 104 ${X + s * rib * 0.85} 128`} fill="none" stroke="#8a4e24" strokeWidth="5" />)}

      {both((s) => {
        const shoulder = `${X + s * (sh - 1)} ${93 + shoulders * 3}`;
        const bend = `${X + s * elbow} 136`;
        const wrist = `${X + s * hand} 172`;
        const cloth = wear.sleeve === "long";
        return (
          <g fill="none" strokeLinecap="round">
            <circle cx={X + s * hand} cy="179" r={6.5 + 1.5 * arms} fill={SKIN} />
            <path d={`M${bend} L${wrist}`} stroke={LINE} strokeWidth={fore + 2.5} />
            <path d={`M${shoulder} L${bend}`} stroke={LINE} strokeWidth={upper + 2.5} />
            <path d={`M${bend} L${wrist}`} stroke={cloth ? wear.top : SKIN} strokeWidth={fore} />
            <path d={`M${shoulder} L${bend}`} stroke={cloth ? wear.top : SKIN} strokeWidth={upper} />
            {cloth && tier >= 3 && !wear.coat && (
              <path d={`M${X + s * hand - 5 - 3 * arms} 175 h${10 + 6 * arms}`} stroke="#f1f3f6" strokeWidth="3" strokeLinecap="butt" />
            )}
            {wear.coat && <path d={`M${X + s * hand - 6 - 4 * arms} 170 h${12 + 8 * arms}`} stroke={GOLD} strokeWidth="5" strokeLinecap="butt" />}
            {tier >= 5 && tier <= 8 && s === 1 && (
              <path d={`M${X + s * hand - 5 - 3 * arms} 178 h${10 + 6 * arms}`} stroke="#d9b45b" strokeWidth="3" strokeLinecap="butt" />
            )}
            {wear.sleeve === "short" && <path d={`M${shoulder} L${X + s * (sh + 3 + 3 * arms)} 112`} stroke={wear.top} strokeWidth={upper + 3} />}
            <circle
              cx={X + s * (sh - 2)}
              cy={94 + shoulders * 2}
              r={upper / 2 + 1 + 4 * shoulders}
              fill={bare ? SKIN : wear.top}
              stroke={shoulders > 0.5 ? LINE : undefined}
              strokeOpacity="0.25"
            />
            {wear.plate && (
              <>
                <path
                  d={`M${X + s * (sh - 18)} 84 Q${X + s * (sh + 4)} 66 ${X + s * (sh + 8 + upper / 2)} 96 Q${X + s * (sh + 2)} 112 ${X + s * (sh - 14)} 104 Z`}
                  fill={wear.top}
                  stroke={LINE}
                  strokeWidth="1.500"
                />
                <path d={`M${X + s * (sh - 12)} 86 Q${X + s * (sh + 3)} 74 ${X + s * (sh + 4 + upper / 2)} 94`} stroke={wear.plate[0]} strokeWidth="3" />
                <path d={`M${bend} L${wrist}`} stroke={wear.top} strokeWidth={fore * 0.9} strokeDasharray="0 14 16 40" strokeLinecap="butt" />
              </>
            )}
            {tier === ROYAL && (
              <path
                d={`M${X + s * (sh - 14)} 84 Q${X + s * sh} 74 ${X + s * (sh + 12)} 90 v7 M${X + s * (sh + 4)} 88 v9 M${X + s * (sh - 4)} 86 v9`}
                stroke={GOLD}
                strokeWidth="4"
              />
            )}
            {seams && !cloth && (
              <path
                d={`M${X + s * (elbow + upper * 0.15)} 120 l${s * -4} 6 l${s * 6} 4 l${s * -4} 8`}
                stroke="#8be9ff"
                strokeWidth="1.800"
                className="glimmer"
              />
            )}
            {!cloth && cut > 0.6 && arms > 0.35 && (
              <path d={`M${X + s * (elbow + 1)} 144 q${s * 3} 7 ${s * -1} 13 t${s * 1} 10`} stroke={SHADE} strokeWidth="1.600" opacity={cut} />
            )}
            {!cloth && arms > 0.2 && (
              <path d={`M${X + s * (elbow - upper * 0.3)} 116 q${s * upper * 0.32} 8 0 15`} stroke={SHADE} strokeWidth="2.2" opacity={0.4 + 0.6 * arms} />
            )}
          </g>
        );
      })}

      <Neck item={gear.neck} neck={neck} />
      <Hand item={gear.hand} x={X + hand} />

      {/* the head */}
      <path d={`M${X - neck} 80 V58 H${X + neck} V80 Q${X} 88 ${X - neck} 80 Z`} fill={SHADE} />
      <path d={`M${X - neck - 6} 70 h7 M${X + neck - 1} 70 h7`} stroke="#aeb3bb" strokeWidth="6" strokeLinecap="round" />
      <path d={`M${X - 21} 24 H${X + 21} V50 Q${X + 20} 68 ${X + 9} 70 H${X - 9} Q${X - 20} 68 ${X - 21} 50 Z`} fill={SKIN} stroke={LINE} strokeWidth="1.5" />
      <path
        d={`M${X - 23} 17 Q${X} 10 ${X + 23} 17 L${X + 22} 32 L${X + 15} 27 L${X + 9} 33 L${X + 2} 27 L${X - 5} 33 L${X - 12} 27 L${X - 22} 33 Z`}
        fill={HAIR}
      />
      <path d={`M${X + 8} 36 l8 -4 M${X + 10} 32 l2 5 M${X + 13} 30.5 l2 5`} stroke="#4f6b43" strokeWidth="1.4" strokeLinecap="round" />
      {both((s) => (
        <g className="blink">
          <circle cx={X + s * 8.5} cy="46" r="4.6" fill="#f4f6f8" />
          <circle cx={X + s * 8.5} cy="46.6" r="2.3" fill={lit ? "#19b7e6" : LINE} />
          {lit && <circle cx={X + s * 8.5} cy="46" r="7.500" fill="#8be9ff" opacity="0.35" />}
          {tired && <path d={`M${X + s * 8.5 - 5.4} 46 a5.4 5.4 0 0 1 10.8 0 Z`} fill={SHADE} />}
          {tired && <path d={`M${X + s * 8.5 - 4} 53 q4 2.5 8 0`} fill="none" stroke="#5c7a68" strokeWidth="1.6" strokeLinecap="round" />}
        </g>
      ))}
      <path d={tired ? `M${X - 6} 62 H${X + 6}` : `M${X - 8} 59 Q${X} 66 ${X + 8} 59`} fill="none" stroke="#33472b" strokeWidth="2.2" strokeLinecap="round" />

      <Face item={gear.face} />
      <Head item={gear.head} />
      <Pet item={gear.pet} />
    </svg>
  );
}
