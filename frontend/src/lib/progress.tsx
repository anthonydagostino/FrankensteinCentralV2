import { Coins, Compass, Dumbbell, Footprints, ListChecks, Moon, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { BossFight, CharacterData, Decision, DecisionKind, StatKey } from "../api/types";
import { Money } from "../components/Money";

export const STATS: Record<StatKey, { label: string; icon: LucideIcon; from: string; text: string; bar: string }> = {
  strength: { label: "Strength", icon: Dumbbell, from: "Workouts and new bests", text: "text-rose-300", bar: "bg-rose-400" },
  recovery: { label: "Recovery", icon: Moon, from: "Nights of 7 hours, good sleep scores", text: "text-violet-300", bar: "bg-violet-400" },
  stamina: { label: "Stamina", icon: Footprints, from: "Days of 8,000 steps or more", text: "text-sky-300", bar: "bg-sky-400" },
  gold: { label: "Gold", icon: Coins, from: "Moving money to savings, days with nothing spent", text: "text-amber-300", bar: "bg-amber-400" },
  discipline: { label: "Discipline", icon: ListChecks, from: "Tasks, weekly decisions kept, bosses beaten", text: "text-emerald-300", bar: "bg-emerald-400" },
  adventure: { label: "Adventure", icon: Compass, from: "Places visited, bucket list wins", text: "text-orange-300", bar: "bg-orange-400" },
};

export const num = (n: number) => n.toLocaleString("en-US");

/** "Level 11 Seasoned Barbarian, the Untempted" */
export function characterName(data: CharacterData): string {
  const title = data.gear.items.find((i) => i.key === data.gear.worn.title)?.name;
  return `Level ${data.level.level} ${data.rank} ${data.class.name}${title ? `, ${title}` : ""}`;
}

const SEEN = "character-seen";
interface Seen {
  xp: number;
  level: number;
  owned: string[];
}
export function readSeen(): Seen | null {
  try {
    const s = JSON.parse(localStorage.getItem(SEEN) ?? "null") as Seen | null;
    return s && typeof s.xp === "number" && Array.isArray(s.owned) ? s : null;
  } catch {
    return null;
  }
}
export function writeSeen(data: CharacterData): void {
  const seen: Seen = { xp: data.level.xp, level: data.level.level, owned: data.gear.items.filter((i) => i.owned).map((i) => i.key) };
  try {
    localStorage.setItem(SEEN, JSON.stringify(seen));
  } catch {
    // private windows may refuse; the news line then stays away
  }
}
/** The news since then in one line, or null when there is none. */
export function sinceSeen(seen: Seen | null, data: CharacterData): string | null {
  if (!seen || data.level.xp <= seen.xp) return null;
  const found = data.gear.items.filter((i) => i.owned && !seen.owned.includes(i.key)).map((i) => i.name);
  const parts = [`+${num(data.level.xp - seen.xp)} XP`];
  if (data.level.level > seen.level) parts.push(`now level ${data.level.level}`);
  if (found.length) parts.push(`found ${found.slice(0, 3).join(", ")}${found.length > 3 ? ` and ${found.length - 3} more` : ""}`);
  return parts.join(", ");
}

/** What the figure says, most pressing first. Tapping it moves down the list. */
export function linesOf(data: CharacterData): string[] {
  const has = (key: string) => data.effects.some((e) => e.key === key);
  const { boss, level, quests, gear, look } = data;
  const open = quests.filter((q) => !q.done && !q.failed);
  const legs = look.body.find((r) => r.key === "legs")?.score ?? 0;
  const arms = look.body.find((r) => r.key === "arms")?.score ?? 0;
  const near = gear.items.find((i) => i.key === gear.next[0]);
  const lines: (string | false | undefined)[] = [
    has("debt") && "I was assembled from spare parts and I still sleep more than you.",
    has("hex") && "Something on that list is past due. I can smell it.",
    has("rust") && "The bar misses us. It told me.",
    has("bleed") && "The purse is light. Let us admire things without buying them.",
    boss.hp === 0
      ? `${boss.name} is down. Do not celebrate with a shopping trip.`
      : boss.hp < boss.hp_max / 3
        ? `${boss.name} is limping. Finish it.`
        : `${boss.name} is weak to ${boss.weak_to}. Pass it on.`,
    level.needs - level.into <= 60 && `${level.needs - level.into} XP to level ${level.level + 1}. I can taste it. It tastes like chalk.`,
    open.length === 0
      ? "Every quest done. Who are you and what did you do with yesterday?"
      : open[0]?.key === "rest"
        ? "Today we rest. Muscle grows on the couch. It is science."
        : `Next up: ${open[0]?.words.toLowerCase()}. I will wait here.`,
    has("fire") && "The gym has started saving us a parking spot.",
    has("rested") && "Seven hours. I feel almost human.",
    arms - legs > 12 && "Nice arms. Your legs filed a complaint.",
    legs - arms > 12 && "With these legs we could outrun the whole village.",
    data.climb.form < 10 && `Form ${data.climb.form} of 10. Rome also started with one brick, and it did not even lift.`,
    data.campaign.now !== null && `Chapter ${data.campaign.now.number}, "${data.campaign.now.title}". I would read that.`,
    near && `${near.name}: ${near.have} of ${near.need}. I already cleared a shelf.`,
    gear.worn.pet === "cat" && "The cat says you may continue.",
    gear.worn.pet === "dragon" && "Do not leave receipts near the dragon.",
    "Lightning is overrated. Consistency brought me to life.",
    "They came with pitchforks. They stayed for the squat form tips.",
  ];
  return lines.filter((l): l is string => Boolean(l));
}

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** Where the fight stands, in one sentence. */
export function fightWords(b: BossFight): string {
  if (b.status === "won") return `Beaten in ${b.month_name}.`;
  if (b.status === "lost") return b.hp > 0 ? `Got away with ${b.hp} health left.` : "The boss fell, but the budget fell first.";
  if (b.status === "knocked_out") return "You are over the month's budget. A refund can still bring you back.";
  if (b.status === "boss_down")
    return b.shield ? `Boss down. Keep the budget standing for ${days(b.days_left)} more.` : "Boss down. The win counts when the month ends.";
  return b.days_left === 0 ? "Last day of the fight." : `${days(b.days_left)} left to bring it down.`;
}

/** The decision as a promise. Money stays behind the privacy blur. */
export function decisionWords(d: { kind: DecisionKind; target: string | null; text?: string }): ReactNode {
  const n = Number(d.target);
  switch (d.kind) {
    case "workouts":
      return `Do ${n} ${n === 1 ? "workout" : "workouts"}`;
    case "sleep":
      return `Sleep 7 hours on ${n} ${n === 1 ? "night" : "nights"}`;
    case "steps":
      return `Walk 8,000 steps on ${days(n)}`;
    case "tasks":
      return `Finish ${n} ${n === 1 ? "task" : "tasks"}`;
    case "spend":
      return (
        <>
          Spend under <Money value={d.target} whole /> outside the bills
        </>
      );
    default:
      return d.text ?? "";
  }
}

/** How a counted decision is going: "2 of 4 so far". */
export function progressWords(d: Decision): ReactNode {
  if (d.done === null) return d.status === "upcoming" ? "Starts Monday" : null;
  if (d.kind === "spend")
    return (
      <>
        <Money value={d.done} whole /> of <Money value={d.target} whole /> spent
      </>
    );
  return `${d.done} of ${d.target}${d.status === "going" ? " so far" : ""}`;
}
