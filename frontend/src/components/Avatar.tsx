import type { ReactNode } from "react";
import type { BodyRegion, CharacterData, CharacterLook, Worn } from "../api/types";
import { usePrivacy } from "../lib/privacyContext";
import { Aura, Back, Face, Hand, Head, Neck, Pet } from "./Loot";

const SKIN = "#9dc08b";
const SHADE = "#7da06c";
const HAIR = "#23262b";
const LINE = "#0a0a0c";
const NAMES = ["Old gym clothes", "Tee and jeans", "Oxford shirt and chinos", "Blazer", "Tailored suit", "Black tie"];
/** Top, trousers, shoes and how far the sleeve comes down, by outfit. */
const WEAR = [
  { top: "#8b8f96", legs: "#4a4e56", shoes: "#6b7078", sleeve: "none", shorts: true },
  { top: "#e4e6ea", legs: "#3f5f8f", shoes: "#d7dade", sleeve: "short", shorts: false },
  { top: "#a9c6ea", legs: "#b59b72", shoes: "#7a5234", sleeve: "long", shorts: false },
  { top: "#2f4a78", legs: "#8d929b", shoes: "#6b4329", sleeve: "long", shorts: false },
  { top: "#4a4f5a", legs: "#4a4f5a", shoes: "#54331f", sleeve: "long", shorts: false },
  { top: "#363a47", legs: "#363a47", shoes: "#5b5f6b", sleeve: "long", shorts: false },
] as const;

const X = 100;
const BEST: Worn = { title: null, head: "crown", face: null, neck: "medal", hand: "staff", back: "cape", pet: "dragon", aura: "storm" };

/** Shirt front, lapels, tie and pocket square: what the jacket leaves open. */
function Front({ tier }: { tier: number }) {
  if (tier === 2)
    return (
      <>
        <path d={`M${X - 9} 80 L${X} 90 L${X + 9} 80 L${X + 13} 87 L${X + 4} 97 L${X} 91 L${X - 4} 97 L${X - 13} 87 Z`} fill="#c6dbf5" />
        <path d={`M${X} 94 V166`} stroke="#7f9fc6" strokeWidth="1.5" strokeDasharray="1.5 11" strokeLinecap="round" />
      </>
    );
  if (tier < 3) return null;
  const lapel = tier === 3 ? "#3b5a90" : tier === 4 ? "#5b616e" : "#15161b";
  return (
    <>
      <path d={`M${X - 11} 79 L${X} 132 L${X + 11} 79 Z`} fill="#f1f3f6" />
      {tier === 4 && <path d={`M${X - 4} 86 H${X + 4} L${X + 2.5} 92 L${X + 5} 114 L${X} 124 L${X - 5} 114 L${X - 2.5} 92 Z`} fill="#a63a4a" />}
      {tier === 5 && <path d={`M${X} 88 L${X - 11} 82 V94 Z M${X} 88 L${X + 11} 82 V94 Z`} fill="#0f1013" stroke="#565b66" strokeWidth="1" />}
      <path
        d={`M${X - 11} 78 L${X} 134 L${X - 20} 106 L${X - 15} 101 L${X - 20} 97 Z M${X + 11} 78 L${X} 134 L${X + 20} 106 L${X + 15} 101 L${X + 20} 97 Z`}
        fill={lapel}
      />
      <circle cx={X} cy="144" r="1.8" fill={tier === 5 ? "#d9b45b" : "#c9ccd2"} />
      <path d={`M${X} 134 V168`} stroke={LINE} strokeOpacity="0.5" strokeWidth="1.2" />
      {tier > 3 && <path d={`M${X + 17} 113 l3 -5 l3 3 l3 -3 l1 5 Z`} fill="#f1f3f6" />}
    </>
  );
}

/**
 * The house monster as Anthony is now. Each region widens with its muscle score, so arms can outgrow legs if that is
 * how he trains; the outfit goes by net worth and is not drawn while amounts are hidden.
 */
export function Avatar({
  data,
  look = data.look,
  worn = data.gear.worn,
  final = false,
  className = "",
  frame,
}: {
  data: CharacterData;
  look?: CharacterLook;
  worn?: Partial<Worn>;
  final?: boolean;
  className?: string;
  /** Where it stands when it is drawn inside another picture. */
  frame?: { x: number; y: number; width: number; height: number };
}) {
  const { blurred } = usePrivacy();
  const gear = final ? BEST : worn;
  const size = (key: BodyRegion) => (final ? 1 : (look.body.find((r) => r.key === key)?.score ?? 0) / 100);
  const hidden = blurred && !final;
  const tier = final ? 5 : hidden || !look.outfit ? 1 : look.outfit.tier;
  const wear = WEAR[tier] ?? WEAR[1];
  const [shoulders, chest, back, arms, core, legs] = [size("shoulders"), size("chest"), size("back"), size("arms"), size("core"), size("legs")];
  const tired = look.tired && !final;
  const stat = (key: string) => (final ? 99 : (data.stats.find((s) => s.key === key)?.level ?? 1));

  const sh = 29 + 14 * shoulders + 3 * back; // half the width at the shoulders
  const rib = 24 + 7 * chest + 9 * back;
  const waist = 21 + 1.5 * core;
  const upper = 11 + 15 * arms;
  const fore = 9 + 8 * arms;
  const thigh = 17 + 13 * legs;
  const calf = 12 + 9 * legs;
  const stance = 11 + 6 * legs;
  const elbow = sh + 7 + 7 * arms;
  const hand = sh + 6 + 7 * arms;
  const neck = 8 + 5 * back;

  const sides = [-1, 1] as const;
  const both = (draw: (s: number) => ReactNode) => sides.map((s) => <g key={s}>{draw(s)}</g>);
  const torso = `M${X - neck} 74 C${X - neck - 4} 80 ${X - sh + 6} 80 ${X - sh} 88 C${X - rib - 3} 104 ${X - rib} 122 ${X - waist} 150 L${X - waist - 1} 176 H${X + waist + 1} L${X + waist} 150 C${X + rib} 122 ${X + rib + 3} 104 ${X + sh} 88 C${X + sh - 6} 80 ${X + neck + 4} 80 ${X + neck} 74 Z`;
  const bare = wear.sleeve === "none";
  const biggest = [...look.body].sort((a, b) => b.score - a.score)[0];
  const words = final
    ? "Your character in its final form: fully built, in Black tie"
    : `Your character: ${biggest && biggest.score > 0 ? `${biggest.key} the most built` : "not built yet"}${hidden || !look.outfit ? "" : `, wearing ${NAMES[tier]}`}${tired ? ", tired" : ""}`;

  return (
    <svg viewBox="4 -26 192 338" className={className} {...frame} role="img" aria-label={words}>
      <ellipse cx={X} cy="303" rx={stance + 32} ry="6" fill="#000" opacity="0.4" />
      <Aura item={gear.aura} />
      <Back item={gear.back} sh={sh} />

      {both((s) => (
        <g fill="none" strokeLinecap="round">
          <path d={`M${X + s * stance} 184 L${X + s * (stance + 2)} 236`} stroke={wear.shorts ? SKIN : wear.legs} strokeWidth={thigh} />
          <path d={`M${X + s * (stance + 2)} 236 L${X + s * (stance + 2)} 288`} stroke={wear.shorts ? SKIN : wear.legs} strokeWidth={calf} />
          {wear.shorts && <path d={`M${X + s * stance} 184 L${X + s * (stance + 1)} 214`} stroke={wear.legs} strokeWidth={thigh + 3} strokeLinecap="butt" />}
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
          opacity={0.12 + 0.35 * chest}
        />
      )}
      {tier <= 1 && core > 0.15 && (
        <path
          d={`M${X} 122 V162 M${X - 10} 132 H${X + 10} M${X - 10} 146 H${X + 10}`}
          stroke={LINE}
          strokeWidth="1.8"
          strokeLinecap="round"
          opacity={0.1 + 0.3 * core}
        />
      )}
      <Front tier={tier} />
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
            {cloth && tier >= 3 && <path d={`M${X + s * hand - 5 - 3 * arms} 175 h${10 + 6 * arms}`} stroke="#f1f3f6" strokeWidth="3" strokeLinecap="butt" />}
            {tier === 5 && s === 1 && (
              <path d={`M${X + s * hand - 5 - 3 * arms} 178 h${10 + 6 * arms}`} stroke="#d9b45b" strokeWidth="3" strokeLinecap="butt" />
            )}
            {wear.sleeve === "short" && <path d={`M${shoulder} L${X + s * (sh + 3 + 3 * arms)} 112`} stroke={wear.top} strokeWidth={upper + 3} />}
            <circle cx={X + s * (sh - 2)} cy={94 + shoulders * 2} r={upper / 2 + 1 + 4 * shoulders} fill={bare ? SKIN : wear.top} />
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
          <circle cx={X + s * 8.5} cy="46.6" r="2.3" fill={LINE} />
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
