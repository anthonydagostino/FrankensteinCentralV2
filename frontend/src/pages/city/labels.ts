import { PIN, type Box, type Place, type Streets, type View } from "../../lib/city";

/** In the order of the map file's groups. */
export const GROUP_COLORS: [name: string, color: string][] = [
  ["Food", "#fb7185"],
  ["Coffee and sweets", "#d6a77a"],
  ["Bars", "#c084fc"],
  ["Shops, gyms, hotels", "#60a5fa"],
  ["Sights and parks", "#34d399"],
];
const HALO = "#05070b";
const FONT = "system-ui, sans-serif";
// pixels per meter from which each kind of label shows
const HOODS = 0.014;
const LANDMARKS = 0.06;
const LONG_STREETS = 0.1;
const STREETS = 0.28;
const PLACES = 0.5;
const EVERY_DOT = 1.4; // closer than this a place gets its dot even when its name has no room
const LONG = 2500; // meters

/** What was drawn where, so a tap on a name finds its place. */
export interface Shown {
  place: Place;
  box: Box;
}
interface Scene {
  view: View;
  w: number;
  h: number;
  streets: Streets;
  places: Place[];
  hoodNames: string[];
  hood: number | null;
  place: Place | null;
}

/** The screen in 8 pixel squares, to keep names off each other. */
class Room {
  private taken = new Set<number>();
  private each(b: Box, visit: (key: number) => boolean | void): boolean {
    for (let x = Math.floor(b[0] / 8); x <= Math.floor(b[2] / 8); x++)
      for (let y = Math.floor(b[1] / 8); y <= Math.floor(b[3] / 8); y++) if (visit(y * 4096 + x)) return true;
    return false;
  }
  take(boxes: Box[]): boolean {
    if (boxes.some((b) => this.each(b, (k) => this.taken.has(k)))) return false;
    this.hold(boxes);
    return true;
  }
  hold(boxes: Box[]) {
    for (const b of boxes) this.each(b, (k) => void this.taken.add(k));
  }
}

const clip = (name: string) => (name.length > 26 ? `${name.slice(0, 25).trimEnd()}…` : name);

export function drawLabels(ctx: CanvasRenderingContext2D, s: Scene): Shown[] {
  const { view, w, h } = s;
  const { k } = view;
  const room = new Room();
  room.hold([[w - 56, 0, w, 144]]); // the zoom buttons
  const shown: Shown[] = [];
  const sx = (x: number) => (x - view.x) * k + w / 2;
  const sy = (y: number) => (y - view.y) * k + h / 2;
  const write = (text: string, x: number, y: number, color: string) => {
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  };
  ctx.lineJoin = "round";
  ctx.textBaseline = "middle";
  ctx.strokeStyle = HALO;
  ctx.lineWidth = 3.5;

  /** A dot with its name beside it. `must` draws it whatever is there; `dot` keeps the dot when the name has no room. */
  const spot = (p: Place, size: number, must: boolean, dot: boolean, bold: boolean) => {
    const x = sx(p.x);
    const y = sy(p.y);
    if (x < -10 || x > w + 10 || y < -10 || y > h + 10) return;
    const color = p.group === PIN ? "#ffffff" : (GROUP_COLORS[p.group]?.[1] ?? "#ffffff");
    ctx.font = `${bold ? 700 : 500} ${p.group === PIN ? 13 : 11}px ${FONT}`;
    const text = clip(p.name);
    const long = ctx.measureText(text).width;
    const self: Box = [x - size - 1, y - size - 1, x + size + 1, y + size + 1];
    const right: Box = [x - size - 1, y - 7, x + size + 5 + long, y + 7];
    const left: Box = [x - size - 5 - long, y - 7, x + size + 1, y + 7];
    const side = x + size + 5 + long < w && room.take([right]) ? right : room.take([left]) ? left : must ? right : null;
    if (!side && !(dot && room.take([self]))) return;
    if (side && must) room.hold([side]);
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fillStyle = p.group === PIN ? "#2563eb" : color;
    ctx.fill();
    if (p.group === PIN || p === s.place) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.strokeStyle = HALO;
      ctx.lineWidth = 3.5;
    }
    if (side) {
      ctx.textAlign = side === right ? "left" : "right";
      write(text, side === right ? x + size + 4 : x - size - 4, y, color);
    }
    const hit = side ?? self;
    shown.push({ place: p, box: [Math.min(hit[0], x - 12), y - 12, Math.max(hit[2], x + 12), y + 12] });
  };

  for (const p of s.places) {
    if (p.group !== PIN) break; // pins come first in the file
    spot(p, 6, true, true, true);
  }
  if (s.place && s.place.group !== PIN) spot(s.place, 5, true, true, true);

  ctx.textAlign = "center";
  s.hoodNames.forEach((name, i) => {
    if (k < HOODS && i !== s.hood) return;
    ctx.font = `600 12px ${FONT}`;
    const b = s.streets.hoodBox[i];
    const x = sx((b[0] + b[2]) / 2);
    const y = sy((b[1] + b[3]) / 2);
    const half = ctx.measureText(name).width / 2;
    if ((b[2] - b[0]) * k < half * 2 || x < -half || x > w + half || y < 0 || y > h) return;
    if (room.take([[x - half - 6, y - 10, x + half + 6, y + 10]])) write(name, x, y, i === s.hood ? "#ffffff" : "#94a3b8");
  });

  if (k >= LANDMARKS)
    for (const p of s.places) {
      if (p.landmark && p !== s.place) spot(p, 3.5, false, false, true);
    }
  if (k >= LONG_STREETS) drawStreets(ctx, s, room, sx, sy, write);
  if (k >= PLACES) {
    const dot = k >= EVERY_DOT;
    const across = w / 2 / k + 20;
    const down = h / 2 / k + 20;
    for (const p of s.places)
      if (p.group !== PIN && !p.landmark && p !== s.place && Math.abs(p.x - view.x) < across && Math.abs(p.y - view.y) < down) spot(p, 3, false, dot, false);
  }
  return shown;
}

/** Names along their streets: only where the street runs straight for as long as its name, and a good way from the last one. */
function drawStreets(
  ctx: CanvasRenderingContext2D,
  { view, w, h, streets }: Scene,
  room: Room,
  sx: (x: number) => number,
  sy: (y: number) => number,
  write: (text: string, x: number, y: number, color: string) => void,
) {
  ctx.textAlign = "center";
  for (const sign of streets.signs) {
    const main = sign.long >= LONG;
    if (!main && view.k < STREETS) break; // longest first
    // its pieces near the screen, in screen pixels
    const pieces: [number, number, number, number][] = [];
    for (const b of sign.blocks)
      for (const p of streets.lines[b])
        for (let i = 2; i < p.length; i += 2) {
          const piece: [number, number, number, number] = [sx(p[i - 2]), sy(p[i - 1]), sx(p[i]), sy(p[i + 1])];
          if (
            Math.max(piece[0], piece[2]) > -80 &&
            Math.min(piece[0], piece[2]) < w + 80 &&
            Math.max(piece[1], piece[3]) > -80 &&
            Math.min(piece[1], piece[3]) < h + 80
          )
            pieces.push(piece);
        }
    if (!pieces.length) continue;
    ctx.font = `${main ? 600 : 500} ${main ? 12 : 11}px ${FONT}`;
    const half = ctx.measureText(sign.name).width / 2;
    const on = (x: number, y: number) => pieces.some((q) => away(q, x, y) < 25);
    const done: [number, number][] = [];
    for (const [x0, y0, x1, y1] of pieces) {
      const x = (x0 + x1) / 2;
      const y = (y0 + y1) / 2;
      const long = Math.hypot(x1 - x0, y1 - y0);
      if (long < 4 || x < 0 || x > w || y < 0 || y > h || done.some(([a, b]) => Math.hypot(a - x, b - y) < 340)) continue;
      const ux = (x1 - x0) / long;
      const uy = (y1 - y0) / long;
      if (!on(x - ux * half, y - uy * half) || !on(x + ux * half, y + uy * half)) continue;
      const boxes: Box[] = [];
      for (let d = -half; d <= half; d += 10) boxes.push([x + ux * d - 6, y + uy * d - 6, x + ux * d + 6, y + uy * d + 6]);
      if (!room.take(boxes)) continue;
      done.push([x, y]);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan(uy / (ux || 1e-9))); // never upside down
      write(sign.name, 0, 0, main ? "#cbd5e1" : "#a3b1c6");
      ctx.restore();
    }
  }
}
/** The square of the distance from a point to a piece of street. */
function away([x0, y0, x1, y1]: [number, number, number, number], x: number, y: number): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const square = dx * dx + dy * dy;
  const t = square ? Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / square)) : 0;
  return (x - x0 - t * dx) ** 2 + (y - y0 - t * dy) ** 2;
}
