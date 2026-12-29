import { Maximize, Minus, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { IconButton } from "../../components/IconButton";
import { blockAt, CELL, fit, grow, nothing, zoomAt, type Box, type Streets, type View } from "../../lib/city";

const COLOR = {
  water: "#05070b",
  land: "#0c1017",
  dark: "#273142",
  chosen: "#5b6b85",
  lit: "#f59e0b",
  fresh: "#fff1c2",
  glow: "rgba(245,158,11,0.28)",
  label: "#94a3b8",
};

/** One path per square of the city, so a close view only draws the squares on screen. A block belongs to the square its first point is in. */
function squares(s: Streets, blocks: Iterable<number>) {
  const out = new Map<string, { cx: number; cy: number; path: Path2D }>();
  for (const b of blocks) {
    const cx = Math.floor(s.lines[b][0][0] / CELL);
    const cy = Math.floor(s.lines[b][0][1] / CELL);
    let square = out.get(`${cx},${cy}`);
    if (!square) out.set(`${cx},${cy}`, (square = { cx, cy, path: new Path2D() }));
    trace(square.path, s, b);
  }
  return [...out.values()];
}
function trace(path: Path2D, s: Streets, block: number) {
  for (const p of s.lines[block]) {
    path.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) path.lineTo(p[i], p[i + 1]);
  }
}
const every = function* (n: number) {
  for (let i = 0; i < n; i++) yield i;
};

interface Props {
  streets: Streets;
  /** block -> the day it lit up */
  lit: Map<number, string>;
  /** blocks lit on or after this day are drawn brighter */
  freshSince: string;
  hoodNames: string[];
  hood: number | null;
  picked: number | null;
  onPick: (block: number | null) => void;
}

/** Manhattan in the dark, with every walked block lit. Drag to move, scroll or pinch to zoom, tap a block to pick it. */
export function CityMap({ streets, lit, freshSince, hoodNames, hood, picked, onPick }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [moved, setMoved] = useState<View | null>(null);
  const whole = useMemo(() => (size.w ? fit(streets.bounds, size.w, size.h) : null), [streets, size]);
  // until it is moved the map shows what is lit, or the whole city while nothing is
  const start = useMemo(() => {
    if (!size.w) return null;
    const box = nothing();
    for (const b of lit.keys()) for (const l of streets.lines[b]) grow(box, l);
    return box[0] === Infinity ? whole : fit([box[0] - 500, box[1] - 500, box[2] + 500, box[3] + 500], size.w, size.h);
  }, [streets, lit, size, whole]);
  const view = moved ?? start;
  const min = (whole?.k ?? 0.005) * 0.8;
  /** the last full drawing: where the whole city is slow to draw, a drag slides this and the streets are redrawn when it rests */
  const still = useRef<{ view: View; image: HTMLCanvasElement; ms: number } | null>(null);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // picking a neighborhood in the list goes there
  const [wentTo, setWentTo] = useState<number | null>(null);
  if (hood !== wentTo && size.w) {
    setWentTo(hood);
    if (hood !== null) setMoved(fit(streets.hoodBox[hood] as Box, size.w, size.h, 40));
  }

  const dark = useMemo(() => squares(streets, every(streets.count)), [streets]);
  const land = useMemo(() => {
    const p = new Path2D();
    for (const l of streets.land) {
      p.moveTo(l[0], l[1]);
      for (let i = 2; i < l.length; i += 2) p.lineTo(l[i], l[i + 1]);
      p.closePath();
    }
    return p;
  }, [streets]);
  const glowing = useMemo(() => {
    const old: number[] = [];
    const fresh: number[] = [];
    for (const [b, day] of lit) (day >= freshSince ? fresh : old).push(b);
    return { old: squares(streets, old), fresh: squares(streets, fresh) };
  }, [streets, lit, freshSince]);
  const chosen = useMemo(() => {
    const p = new Path2D();
    if (hood !== null) for (let b = 0; b < streets.count; b++) if (streets.hood[b] === hood) trace(p, streets, b);
    return p;
  }, [streets, hood]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx || !view || !size.w) return;
    const dpr = window.devicePixelRatio || 1;
    const slide = () => {
      const last = still.current;
      if (!last) return;
      const f = view.k / last.view.k;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = COLOR.water;
      ctx.fillRect(0, 0, size.w, size.h);
      const left = size.w / 2 + (last.view.x - view.x) * view.k - (size.w / 2) * f;
      const top = size.h / 2 + (last.view.y - view.y) * view.k - (size.h / 2) * f;
      ctx.drawImage(last.image, left, top, size.w * f, size.h * f);
    };
    const draw = () => {
      const began = performance.now();
      if (el.width !== Math.round(size.w * dpr) || el.height !== Math.round(size.h * dpr)) {
        el.width = Math.round(size.w * dpr);
        el.height = Math.round(size.h * dpr);
      }
      const { x, y, k } = view;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = COLOR.water;
      ctx.fillRect(0, 0, size.w, size.h);
      ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (size.w / 2 - x * k), dpr * (size.h / 2 - y * k));
      ctx.fillStyle = COLOR.land;
      ctx.fill(land);
      const left = (x - size.w / 2 / k) / CELL - 1;
      const right = (x + size.w / 2 / k) / CELL;
      const top = (y - size.h / 2 / k) / CELL - 1;
      const bottom = (y + size.h / 2 / k) / CELL;
      const stroke = (list: { cx: number; cy: number; path: Path2D }[], color: string, px: number) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = px / k;
        for (const s of list) if (s.cx >= left - 1 && s.cx <= right + 1 && s.cy >= top - 1 && s.cy <= bottom + 1) ctx.stroke(s.path);
      };
      const near = Math.min(1, Math.max(0, (Math.log10(k) + 2.2) / 2)); // 0 for the whole city, 1 on a street corner
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      stroke(dark, COLOR.dark, 0.35 + near * 2.2);
      if (hood !== null) {
        ctx.strokeStyle = COLOR.chosen;
        ctx.lineWidth = (0.6 + near * 2.2) / k;
        ctx.stroke(chosen);
      }
      for (const list of [glowing.old, glowing.fresh]) stroke(list, COLOR.glow, 3 + near * 11);
      stroke(glowing.old, COLOR.lit, 1 + near * 3);
      stroke(glowing.fresh, COLOR.fresh, 1.2 + near * 3);
      if (picked !== null) {
        const p = new Path2D();
        trace(p, streets, picked);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = (4 + near * 5) / k;
        ctx.stroke(p);
        ctx.strokeStyle = lit.has(picked) ? COLOR.lit : COLOR.dark;
        ctx.lineWidth = (1.5 + near * 2.5) / k;
        ctx.stroke(p);
      }
      // neighborhood names, once there is room for them
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = "600 12px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 4;
      ctx.strokeStyle = COLOR.water;
      const placed: Box[] = [];
      hoodNames.forEach((name, i) => {
        if (k < 0.014 && i !== hood) return;
        const b = streets.hoodBox[i];
        const cx = ((b[0] + b[2]) / 2 - x) * k + size.w / 2;
        const cy = ((b[1] + b[3]) / 2 - y) * k + size.h / 2;
        const half = ctx.measureText(name).width / 2;
        if ((b[2] - b[0]) * k < half * 2 || cx < -half || cx > size.w + half || cy < 0 || cy > size.h) return;
        const mine: Box = [cx - half - 6, cy - 12, cx + half + 6, cy + 12];
        if (placed.some((o) => mine[0] < o[2] && mine[2] > o[0] && mine[1] < o[3] && mine[3] > o[1])) return;
        placed.push(mine);
        ctx.strokeText(name, cx, cy);
        ctx.fillStyle = i === hood ? "#ffffff" : COLOR.label;
        ctx.fillText(name, cx, cy);
      });
      const image = still.current?.image ?? document.createElement("canvas");
      image.width = el.width;
      image.height = el.height;
      image.getContext("2d")?.drawImage(el, 0, 0);
      still.current = { view, image, ms: performance.now() - began };
    };
    const last = still.current;
    const sliding = last !== null && last.ms > 20 && last.view !== view && last.image.width === el.width && el.width === Math.round(size.w * dpr);
    const frame = requestAnimationFrame(sliding ? slide : draw);
    const rest = sliding ? setTimeout(() => requestAnimationFrame(draw), 110) : undefined;
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(rest);
    };
  }, [view, size, dark, land, glowing, chosen, hood, picked, streets, lit, hoodNames]);

  const zoom = useCallback(
    (factor: number, px = size.w / 2, py = size.h / 2) => setMoved((v) => (v ?? start) && zoomAt((v ?? start)!, factor, px, py, size.w, size.h, min)),
    [size, start, min],
  );
  // React's own wheel listener cannot stop the page from scrolling
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoom]);

  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const travel = useRef(0);
  const at = (e: PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    if (fingers.current.size === 0) travel.current = 0;
    fingers.current.set(e.pointerId, at(e));
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const was = fingers.current.get(e.pointerId);
    if (!was || !view) return;
    const now = at(e);
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    travel.current += Math.hypot(now.x - was.x, now.y - was.y);
    fingers.current.set(e.pointerId, now);
    if (travel.current < 5) return; // a tap, not a drag
    if (other) {
      const before = Math.hypot(was.x - other.x, was.y - other.y);
      const after = Math.hypot(now.x - other.x, now.y - other.y);
      if (before > 0) zoom(after / before, (now.x + other.x) / 2, (now.y + other.y) / 2);
    }
    const part = other ? 2 : 1; // two fingers each move the middle by half
    setMoved(
      (v) =>
        (v ?? start) && {
          ...(v ?? start)!,
          x: (v ?? start)!.x - (now.x - was.x) / (v ?? start)!.k / part,
          y: (v ?? start)!.y - (now.y - was.y) / (v ?? start)!.k / part,
        },
    );
  };
  const up = (e: PointerEvent<HTMLCanvasElement>) => {
    const was = fingers.current.get(e.pointerId);
    fingers.current.delete(e.pointerId);
    if (!was || !view || e.type !== "pointerup" || travel.current >= 5 || fingers.current.size > 0) return;
    pick(was.x, was.y);
  };
  const pick = (px: number, py: number) => {
    if (!view) return;
    onPick(blockAt(streets, view.x + (px - size.w / 2) / view.k, view.y + (py - size.h / 2) / view.k, 18 / view.k));
    // hold the view, or lighting a block would fit the map to it again
    setMoved(view);
  };
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (step && view) setMoved({ ...view, x: view.x + (step[0] * 60) / view.k, y: view.y + (step[1] * 60) / view.k });
    else if (e.key === "+" || e.key === "=") zoom(1.5);
    else if (e.key === "-") zoom(1 / 1.5);
    else if (e.key === "Enter") pick(size.w / 2, size.h / 2);
    else return;
    e.preventDefault();
  };
  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-ink-700">
      <canvas
        ref={canvas}
        tabIndex={0}
        role="application"
        aria-label="Map of Manhattan. Arrow keys move, plus and minus zoom, Enter picks the block in the middle."
        className="block h-full w-full cursor-grab touch-none active:cursor-grabbing"
        style={{ background: COLOR.water }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={keys}
      />
      <div className="absolute right-2 top-2 flex flex-col gap-1 rounded-lg bg-black/70">
        <IconButton label="Zoom in" className="text-ink-200 hover:bg-ink-700" onClick={() => zoom(1.8)}>
          <Plus size={18} aria-hidden />
        </IconButton>
        <IconButton label="Zoom out" className="text-ink-200 hover:bg-ink-700" onClick={() => zoom(1 / 1.8)}>
          <Minus size={18} aria-hidden />
        </IconButton>
        <IconButton label="Whole city" className="text-ink-200 hover:bg-ink-700" onClick={() => whole && setMoved(whole)}>
          <Maximize size={18} aria-hidden />
        </IconButton>
      </div>
    </div>
  );
}
