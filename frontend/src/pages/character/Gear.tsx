import { Axe, Castle, Footprints, Hammer, Lock, Shield, Sword, Swords, Target, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useWear } from "../../api/hooks";
import type { BodyRegion, CharacterData, GearItem, GearSlot, Worn } from "../../api/types";
import { Avatar } from "../../components/Avatar";
import { ProgressBar } from "../../components/Bars";
import { LootArt } from "../../components/Loot";
import { Money } from "../../components/Money";
import { usePrivacy } from "../../lib/privacyContext";
import { num } from "../../lib/progress";
import { Panel } from "../smarthome/Panel";

const SLOT: Record<GearSlot, string> = { title: "Titles", head: "Head", face: "Face", neck: "Neck", hand: "Hand", back: "Back", pet: "Pets", aura: "Auras" };
const ORDER: GearSlot[] = ["head", "face", "neck", "hand", "back", "pet", "aura", "title"];

function Item({ item, on, trying, onPick }: { item: GearItem; on: boolean; trying: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on || trying}
      onClick={onPick}
      className={`flex min-h-10 min-w-0 flex-col items-center rounded-lg border p-2 text-center ${on ? "border-accent bg-accent/15" : trying ? "border-dashed border-amber-300 bg-amber-300/10" : "border-ink-600 bg-ink-900/50 hover:border-ink-400"}`}
    >
      {item.slot !== "title" && <LootArt item={item} className={`h-20 w-full rounded-md bg-slate-500/40 p-1 ${item.owned ? "" : "opacity-50 grayscale"}`} />}
      <span className={`mt-1 text-xs font-medium ${item.owned ? "text-ink-100" : "text-ink-300"}`}>{item.name}</span>
      {item.owned ? (
        <span className="text-[11px] text-ink-300">{on ? "Wearing it" : item.line}</span>
      ) : (
        <>
          <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-ink-300">
            <Lock size={11} className="shrink-0" aria-hidden />
            {num(item.have)} of {num(item.need)} {item.words}
          </span>
          <ProgressBar className="mt-1.5" value={item.have} max={item.need} height="h-1" label={`${item.name}, progress`} />
        </>
      )}
    </button>
  );
}

function Wardrobe({ data }: { data: CharacterData }) {
  const wear = useWear();
  const [slot, setSlot] = useState<GearSlot>("head");
  const [trying, setTrying] = useState<GearItem | null>(null);
  const { items, worn } = data.gear;
  const shown: Worn = trying ? { ...worn, [trying.slot]: trying.key } : worn;
  const pick = (item: GearItem) => {
    if (!item.owned) return setTrying((t) => (t?.key === item.key ? null : item));
    setTrying(null);
    wear.mutate({ slot: item.slot, item: worn[item.slot] === item.key ? null : item.key });
  };
  return (
    <Panel title="Wardrobe" note={`${items.filter((i) => i.owned).length} of ${items.length} found`} order={1}>
      <div className="grid gap-4 sm:grid-cols-[220px_minmax(0,1fr)]">
        <div className="text-center">
          <Avatar data={data} worn={shown} className="mx-auto h-72 w-52" />
          <p className="min-h-10 text-xs text-ink-300">
            {trying
              ? `Trying on: ${trying.name}. Not yours yet.`
              : wear.isError
                ? "Could not change it. Try again."
                : "Tap to wear it, tap again to take it off. Locked things can be tried on."}
          </p>
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Kind of item">
            {ORDER.map((s) => {
              const mine = items.filter((i) => i.slot === s && i.owned).length;
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={s === slot}
                  onClick={() => setSlot(s)}
                  className={`min-h-10 rounded-lg px-3 text-sm ${s === slot ? "bg-ink-600 font-medium text-ink-100" : "text-ink-300 hover:bg-ink-800"}`}
                >
                  {SLOT[s]} <span className="tabular text-xs text-ink-300">{mine}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3">
            {items
              .filter((i) => i.slot === slot)
              .map((i) => (
                <Item key={i.key} item={i} on={worn[i.slot] === i.key} trying={trying?.key === i.key} onPick={() => pick(i)} />
              ))}
          </div>
        </div>
      </div>
      {data.gear.next.length > 0 && (
        <div className="mt-5">
          <h3 className="text-sm font-semibold text-ink-200">Closest finds</h3>
          <ul className="mt-2 grid gap-3 sm:grid-cols-3">
            {data.gear.next.map((key) => {
              const i = items.find((x) => x.key === key)!;
              return (
                <li key={key}>
                  <p className="text-sm font-medium text-ink-100">{i.slot === "title" ? `Title: ${i.name}` : i.name}</p>
                  <ProgressBar className="mt-1" value={i.have} max={i.need} color="bg-amber-300" height="h-1.5" label={`${i.name}, progress`} />
                  <p className="tabular mt-1 text-xs text-ink-300">
                    {num(i.have)} of {num(i.need)} {i.words}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Panel>
  );
}

const WEAPON: Record<string, LucideIcon> = {
  Warhammer: Hammer,
  "Battle axe": Axe,
  "Twin daggers": Swords,
  "Tower shield": Shield,
  "Siege ram": Castle,
  Catapult: Target,
  "Winged boots": Footprints,
};
const RARE = ["text-stone-300", "text-slate-100", "text-emerald-300", "text-violet-300", "text-amber-300", "text-rose-300", "text-cyan-200", "text-yellow-100"];

function Arsenal({ data }: { data: CharacterData }) {
  if (data.arsenal.length === 0) return null;
  return (
    <Panel title="Arsenal" note="Forged from your lifts" order={2}>
      <ul className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
        {data.arsenal.map((w) => {
          const Icon = WEAPON[w.weapon] ?? Sword;
          return (
            <li key={w.key} className="flex gap-3">
              <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-ink-900/60 ${RARE[w.tier]}`}>
                <Icon size={24} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-semibold ${RARE[w.tier]}`}>
                  {w.rarity} {w.weapon.toLowerCase()}
                </p>
                <p className="text-sm text-ink-200">{w.lift}</p>
                <p className="tabular text-xs text-ink-300">
                  {w.best_lb} lb estimated max{w.gain_pct > 0 ? `, ${w.gain_pct}% stronger` : ""}
                </p>
                {w.next_lb !== null && (
                  <p className="tabular text-xs text-ink-300">
                    {w.next} at {w.next_lb} lb
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

const REGION: Record<BodyRegion, string> = { shoulders: "Shoulders", chest: "Chest", back: "Back", arms: "Arms", core: "Core", legs: "Legs" };

function Build({ data }: { data: CharacterData }) {
  const { look } = data;
  const { blurred } = usePrivacy();
  return (
    <Panel title="Body and clothes" order={3}>
      <h3 className="text-sm font-semibold text-ink-200">Muscle, from your lifts</h3>
      <ul className="mt-2 space-y-2.5">
        {look.body.map((r) => (
          <li key={r.key}>
            <p className="flex justify-between gap-2 text-sm">
              <span className="text-ink-200">{REGION[r.key]}</span>
              <span className="tabular text-ink-300">
                {num(r.sets)} sets{r.gain_pct !== null && r.gain_pct > 0 ? `, ${r.gain_pct}% stronger` : ""}
              </span>
            </p>
            <ProgressBar className="mt-1" value={r.score} color="bg-lime-400" height="h-1.5" label={`${REGION[r.key]} size`} />
          </li>
        ))}
      </ul>
      <h3 className="mt-5 text-sm font-semibold text-ink-200">Frame, from the smart scale</h3>
      <p className="tabular mt-1 text-sm text-ink-300">
        {look.build.fat_pct === null ? "Weigh in to shape the middle." : `${look.build.fat_pct}% body fat over the last 4 weeks.`}
        {look.build.ffmi !== null && ` Muscle index ${look.build.ffmi}, where 25 is about as much as a natural body holds.`}
      </p>
      <h3 className="mt-5 text-sm font-semibold text-ink-200">Clothes and ride, from your net worth</h3>
      <p className="mt-1 text-sm text-ink-300">
        {!look.outfit ? (
          "Waiting for the bank data."
        ) : blurred ? (
          "Hidden while your amounts are hidden."
        ) : (
          <>
            {look.outfit.name}.{" "}
            {look.outfit.next && (
              <>
                {look.outfit.next} in <Money value={look.outfit.to_next} whole />.
              </>
            )}
            {look.ride && (
              <span className="mt-1 block">
                {look.ride.name}.{" "}
                {look.ride.next && (
                  <>
                    {look.ride.next} in <Money value={look.ride.to_next} whole />.
                  </>
                )}
              </span>
            )}
          </>
        )}
      </p>
    </Panel>
  );
}

export function GearTab({ data }: { data: CharacterData }) {
  return (
    <div className="space-y-4">
      <Wardrobe data={data} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
        <Arsenal data={data} />
        <Build data={data} />
      </div>
    </div>
  );
}
