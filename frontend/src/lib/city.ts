import type { CityData } from "../api/types";

/** The street map as the server builds it (scripts/build-city-map.py): whole meters from the southwest corner, y up. */
export interface StreetFile {
  hoods: string[];
  names: string[];
  /** street name, neighborhood, then its lines: the first point, then the step to each next one */
  blocks: (number | number[])[][];
  land: number[][];
  source: string;
}
export type Box = [x0: number, y0: number, x1: number, y1: number];
export interface Streets {
  count: number;
  /** block -> its lines as points with y down, ready to draw */
  lines: Int32Array[][];
  street: (block: number) => string;
  hood: Uint16Array;
  land: Int32Array[];
  bounds: Box;
  hoodBox: Box[];
  /** cell -> the blocks that touch it */
  cells: Map<number, number[]>;
  source: string;
  /** every street by name, the longest first */
  signs: Sign[];
}
export interface Sign {
  name: string;
  /** meters, all its blocks together */
  long: number;
  blocks: number[];
}

/** Restaurants, shops and sights, best known first, and the pinned spots. */
export interface PlaceFile {
  groups: string[];
  kinds: string[];
  places: [x: number, y: number, group: number, kind: number, name: string][];
  pins: [x: number, y: number, name: string, note: string][];
}
export interface Place {
  x: number;
  y: number;
  name: string;
  /** "Food: Spanish", "Museum", or a pin's address */
  note: string;
  /** which color it gets; PIN for a pinned spot */
  group: number;
  landmark: boolean;
}
export const PIN = -1;
export const readPlaces = (file: PlaceFile): Place[] => [
  ...file.pins.map(([x, y, name, note]) => ({ x, y: HEIGHT - y, name, note, group: PIN, landmark: false })),
  ...file.places.map(([x, y, group, kind, name]) => {
    const label = file.kinds[kind];
    return {
      x,
      y: HEIGHT - y,
      name,
      note: group === 0 && label !== "Restaurant" ? `${file.groups[0]}: ${label}` : label,
      group,
      landmark: label === "Landmark",
    };
  }),
];

export const CELL = 1500;
export const cellKey = (cx: number, cy: number) => cy * 1000 + cx;
const HEIGHT = 48_000;

function unpack(flat: number[]): Int32Array {
  const out = new Int32Array(flat.length);
  let x = 0;
  let y = 0;
  for (let i = 0; i < flat.length; i += 2) {
    x += flat[i];
    y += flat[i + 1];
    out[i] = x;
    out[i + 1] = HEIGHT - y;
  }
  return out;
}

export const nothing = (): Box => [Infinity, Infinity, -Infinity, -Infinity];
export function grow(b: Box, points: Int32Array) {
  for (let i = 0; i < points.length; i += 2) {
    b[0] = Math.min(b[0], points[i]);
    b[1] = Math.min(b[1], points[i + 1]);
    b[2] = Math.max(b[2], points[i]);
    b[3] = Math.max(b[3], points[i + 1]);
  }
}

const SHORT: Record<string, string> = {
  Street: "St",
  Avenue: "Ave",
  Boulevard: "Blvd",
  Place: "Pl",
  Road: "Rd",
  Square: "Sq",
  Drive: "Dr",
  Lane: "Ln",
  Terrace: "Ter",
};
/** "West 18th Street" -> "W 18th St", as on a street sign. */
export const shortStreet = (name: string) =>
  name
    .replace(/^(West|East|North|South) (?=\S+ )/, (_, side: string) => `${side[0]} `)
    .replace(/ (\w+)( (?:North|South|East|West))?$/, (all, last: string, side = "") => (SHORT[last] ? ` ${SHORT[last]}${side}` : all));

export function readStreets(file: StreetFile): Streets {
  const lines: Int32Array[][] = [];
  const hood = new Uint16Array(file.blocks.length);
  const nameOf = new Uint32Array(file.blocks.length);
  const hoodBox = file.hoods.map(nothing);
  const cells = new Map<number, number[]>();
  file.blocks.forEach((b, i) => {
    nameOf[i] = b[0] as number;
    hood[i] = b[1] as number;
    const mine = (b.slice(2) as number[][]).map(unpack);
    lines.push(mine);
    const box = nothing();
    for (const l of mine) {
      grow(box, l);
      grow(hoodBox[hood[i]], l);
    }
    for (let cx = Math.floor(box[0] / CELL); cx <= Math.floor(box[2] / CELL); cx++)
      for (let cy = Math.floor(box[1] / CELL); cy <= Math.floor(box[3] / CELL); cy++) {
        const list = cells.get(cellKey(cx, cy));
        if (list) list.push(i);
        else cells.set(cellKey(cx, cy), [i]);
      }
  });
  const land = file.land.map(unpack);
  const byName = new Map<string, Sign>();
  lines.forEach((mine, i) => {
    const name = shortStreet(file.names[nameOf[i]]);
    if (!name) return;
    let sign = byName.get(name);
    if (!sign) byName.set(name, (sign = { name, long: 0, blocks: [] }));
    sign.blocks.push(i);
    const p = mine[0];
    for (let k = 2; k < p.length; k += 2) sign.long += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
  });
  const bounds = nothing();
  for (const l of land) grow(bounds, l);
  return {
    count: file.blocks.length,
    lines,
    street: (i) => file.names[nameOf[i]] || "Unnamed street",
    hood,
    land,
    bounds,
    hoodBox,
    cells,
    source: file.source,
    signs: [...byName.values()].sort((a, b) => b.long - a.long),
  };
}

/** The block nearest a point, within `reach` meters. */
export function blockAt(s: Streets, x: number, y: number, reach: number): number | null {
  let best = reach * reach;
  let found: number | null = null;
  for (let cx = Math.floor((x - reach) / CELL); cx <= Math.floor((x + reach) / CELL); cx++)
    for (let cy = Math.floor((y - reach) / CELL); cy <= Math.floor((y + reach) / CELL); cy++)
      for (const i of s.cells.get(cellKey(cx, cy)) ?? [])
        for (const p of s.lines[i])
          for (let k = 2; k < p.length; k += 2) {
            const dx = p[k] - p[k - 2];
            const dy = p[k + 1] - p[k - 1];
            const square = dx * dx + dy * dy;
            const t = square ? Math.min(1, Math.max(0, ((x - p[k - 2]) * dx + (y - p[k - 1]) * dy) / square)) : 0;
            const away = (x - p[k - 2] - t * dx) ** 2 + (y - p[k - 1] - t * dy) ** 2;
            if (away < best) {
              best = away;
              found = i;
            }
          }
  return found;
}

/** The day each block lit up. */
export function litDays(data: CityData): Map<number, string> {
  const out = new Map<number, string>();
  for (const [day, blocks] of Object.entries(data.lit)) for (const b of blocks) out.set(b, day);
  return out;
}

/** "0.4%", "37%": one decimal while the number is small, and never 0% or 100% unless it is exactly that. */
export function share(lit: number, all: number): string {
  if (all === 0 || lit === 0) return "0%";
  if (lit === all) return "100%";
  const p = (lit / all) * 100;
  return p < 0.1 ? "under 0.1%" : p < 10 ? `${p.toFixed(1)}%` : `${Math.floor(p)}%`;
}

/** The point of the city in the middle of the screen, and pixels per meter. */
export interface View {
  x: number;
  y: number;
  k: number;
}
export const fit = (box: Box, w: number, h: number, margin = 24): View => ({
  x: (box[0] + box[2]) / 2,
  y: (box[1] + box[3]) / 2,
  k: Math.min(1, Math.max(0.001, Math.min((w - margin * 2) / Math.max(1, box[2] - box[0]), (h - margin * 2) / Math.max(1, box[3] - box[1])))),
});
/** Zoom by a factor and keep the point under (px, py) where it is. */
export function zoomAt(v: View, factor: number, px: number, py: number, w: number, h: number, min: number): View {
  const k = Math.min(6, Math.max(min, v.k * factor));
  return { k, x: v.x + (px - w / 2) * (1 / v.k - 1 / k), y: v.y + (py - h / 2) * (1 / v.k - 1 / k) };
}

export const trackUrl = (origin: string) => `${origin.replace(/\/$/, "")}/api/city/track`;
/** The link that sets up OwnTracks in one tap: HTTP mode, move monitoring, a position every 25 meters. */
export function ownTracksLink(origin: string, token: string): string {
  const config = {
    _type: "configuration",
    mode: 3,
    url: trackUrl(origin),
    auth: true,
    username: "me",
    password: token,
    monitoring: 2,
    locatorDisplacement: 25,
    locatorInterval: 60,
  };
  return `owntracks:///config?inline=${encodeURIComponent(btoa(JSON.stringify(config)))}`;
}
