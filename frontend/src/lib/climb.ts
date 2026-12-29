import type { CharacterData, CharacterLook, Worn } from "../api/types";

export const FORMS = 10;
const NOTHING: Worn = { title: null, head: null, face: null, neck: null, hand: null, back: null, pet: null, aura: null };
/** What a form wears in the preview, from the first one that has it. */
const DRESS: [number, Partial<Worn>][] = [
  [2, { pet: "rat", neck: "scarf" }],
  [3, { pet: "cat", hand: "dumbbell" }],
  [4, { neck: "chain", hand: "sword", aura: "sparks" }],
  [5, { back: "cape", head: "horned" }],
  [6, { hand: "staff", pet: "wolf", aura: "storm", neck: null }],
  [7, { head: null, neck: "medal", back: "wings" }],
  [8, { head: "laurel", hand: "trident", neck: null, back: "cape" }],
  [9, { back: "phoenix", aura: "galaxy", head: "crown" }],
  [10, { hand: "hammer", head: "halo", pet: "dragon" }],
];

/** How a form could look, with every ladder about as far along as the form. A picture to work toward, not a promise. */
export function formLook(data: CharacterData, form: number): { look: CharacterLook; worn: Worn; home: CharacterData["home"]; ride: number } {
  const part = (form - 1) / (FORMS - 1);
  const { homes, outfits, rides } = data.climb;
  const step = (list: unknown[]) => Math.round(part * (list.length - 1));
  const outfit = step(outfits);
  const home = step(homes);
  return {
    look: {
      ...data.look,
      body: data.look.body.map((r) => ({ ...r, score: 100 * part })),
      build: { fat_pct: null, ffmi: null, size: 100 * part, lean: 25 + 75 * part },
      outfit: { tier: outfit, name: outfits[outfit]?.name ?? "", part: 0, next: null, to_next: null },
      tired: false,
    },
    worn: DRESS.filter(([from]) => form >= from).reduce((all, [, w]) => ({ ...all, ...w }), NOTHING),
    home: { ...data.home, tier: home, name: homes[home]?.name ?? "" },
    ride: step(rides),
  };
}
