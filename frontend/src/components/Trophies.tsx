import {
  Anvil,
  BedDouble,
  Cable,
  CircleDot,
  Coins,
  Crown,
  DoorOpen,
  Drum,
  Fish,
  Gem,
  Hammer,
  KeyRound,
  Lamp,
  Mountain,
  Music,
  Ruler,
  Sandwich,
  ScrollText,
  Shield,
  Sparkle,
  Swords,
  Utensils,
  Zap,
  type LucideIcon,
} from "lucide-react";

/** Bronze, Silver, Gold, Diamond, Mythic: the metal and its shadow (services/saga.py CUPS). */
const METAL: [string, string][] = [
  ["#c98a54", "#8a5528"],
  ["#d5dbe5", "#8b94a3"],
  ["#f0c95a", "#a87b1e"],
  ["#9fe8ff", "#3f93b8"],
  ["#ff9dc0", "#a83a6d"],
];
const MARK: Record<string, string> = {
  // a snowflake, a leaf, a sun, a falling leaf
  Winter: "M50 24 V52 M38 31 L62 45 M62 31 L38 45",
  Spring: "M50 52 V34 M50 40 Q38 40 38 28 Q50 28 50 40 Q62 40 62 28 Q50 28 50 40",
  Summer: "M50 31 a7 7 0 1 0 .1 0 M50 22 V26 M50 50 V54 M34 38 H38 M62 38 H66 M39 27 l3 3 M61 27 l-3 3 M39 49 l3 -3 M61 49 l-3 -3",
  Fall: "M50 54 V34 M50 24 Q64 34 58 44 Q52 50 50 46 Q48 50 42 44 Q36 34 50 24",
};

/** A season's cup. Without one won yet it is only an outline. */
export function CupArt({ season, cup, className = "" }: { season: string; cup: number; className?: string }) {
  const [bright, dark] = METAL[cup - 1] ?? ["#2a2e37", "#4b505c"];
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      {cup === METAL.length && <circle cx="50" cy="40" r="38" fill={bright} opacity="0.18" className="glimmer" />}
      <path d="M26 20 H12 Q10 46 32 50 M74 20 H88 Q90 46 68 50" fill="none" stroke={dark} strokeWidth="5" strokeLinecap="round" />
      <path d="M24 14 H76 Q76 56 56 64 V74 H44 V64 Q24 56 24 14 Z" fill={bright} stroke={dark} strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M30 18 Q31 44 42 56" fill="none" stroke="#fff" strokeWidth="3" opacity={cup ? 0.5 : 0.1} strokeLinecap="round" />
      <path d="M34 74 H66 L70 86 H30 Z" fill={dark} />
      <path d="M26 86 H74 V93 H26 Z" fill="#3a2a1e" />
      <path d={MARK[season] ?? ""} fill="none" stroke={dark} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** One a chapter, in order (services/saga.py CHAPTERS). */
const RELICS: LucideIcon[] = [
  Zap, Utensils, Hammer, CircleDot,
  Sandwich, Coins, KeyRound, Music,
  Cable, BedDouble, Gem, Crown,
  Fish, Lamp, Sparkle, Swords,
  Shield, ScrollText, Ruler, Drum,
  Mountain, DoorOpen, Anvil, Zap,
]; // prettier-ignore
const BOOK = ["text-amber-300", "text-emerald-300", "text-slate-200", "text-cyan-300", "text-orange-300", "text-violet-300"];

export function Relic({ chapter, size = 26 }: { chapter: number; size?: number }) {
  const Icon = RELICS[chapter - 1] ?? Zap;
  return <Icon size={size} className={BOOK[Math.floor((chapter - 1) / 4)] ?? "text-ink-200"} aria-hidden />;
}
