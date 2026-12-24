import { useCallback, useRef, useState } from "react";
import { downloadSvgAsPng } from "./homelab";
import type { PointerEvent, WheelEvent } from "react";

export interface ViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MAX_SCALE = 6;

/** Pan and zoom for an SVG by moving its viewBox. Wheel zooms only with Ctrl or Cmd held (plain wheel scrolls the page),
 *  a drag pans once zoomed in, two fingers pinch, and the buttons do the rest. `dragged` tells a click handler the pointer
 *  moved, so a pan never opens a part. */
export function usePanZoom(base: { w: number; h: number }) {
  const [vb, setVb] = useState<ViewBox>({ x: 0, y: 0, w: base.w, h: base.h });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; vb: ViewBox } | null>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef(0);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const attach = useCallback((el: SVGSVGElement | null) => {
    svgRef.current = el;
  }, []);
  const scale = base.w / vb.w;

  const clamp = useCallback(
    (next: ViewBox): ViewBox => {
      const w = Math.min(base.w, Math.max(base.w / MAX_SCALE, next.w));
      const h = (w * base.h) / base.w;
      const x = Math.min(Math.max(next.x, 0), base.w - w);
      const y = Math.min(Math.max(next.y, 0), base.h - h);
      return { x, y, w, h };
    },
    [base.w, base.h],
  );

  /** Zoom by a factor around a point given in SVG units. */
  const zoomAt = useCallback(
    (factor: number, at?: { x: number; y: number }) => {
      setVb((cur) => {
        const w = cur.w / factor;
        const h = cur.h / factor;
        const cx = at?.x ?? cur.x + cur.w / 2;
        const cy = at?.y ?? cur.y + cur.h / 2;
        return clamp({ x: cx - (cx - cur.x) / factor, y: cy - (cy - cur.y) / factor, w, h });
      });
    },
    [clamp],
  );

  /** Client pixels to SVG units through the current viewBox. */
  const toSvg = useCallback(
    (clientX: number, clientY: number) => {
      const el = svgRef.current;
      if (!el) return { x: 0, y: 0 };
      const r = el.getBoundingClientRect();
      return { x: vb.x + ((clientX - r.left) / r.width) * vb.w, y: vb.y + ((clientY - r.top) / r.height) * vb.h };
    },
    [vb],
  );

  const onWheel = (e: WheelEvent<SVGSVGElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, toSvg(e.clientX, e.clientY));
  };
  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved.current = 0;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), vb };
    } else if (scale > 1) {
      // no pointer capture: with it Chrome delivers the click to the SVG itself, so a part would never open
      last.current = { x: e.clientX, y: e.clientY };
    }
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const el = svgRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const factor = dist / pinch.current.dist;
      const start = pinch.current.vb;
      const mid = { x: start.x + (((a.x + b.x) / 2 - r.left) / r.width) * start.w, y: start.y + (((a.y + b.y) / 2 - r.top) / r.height) * start.h };
      moved.current = 10;
      setVb(clamp({ x: mid.x - (mid.x - start.x) / factor, y: mid.y - (mid.y - start.y) / factor, w: start.w / factor, h: start.h / factor }));
      return;
    }
    if (last.current && scale > 1) {
      const dx = ((e.clientX - last.current.x) / r.width) * vb.w;
      const dy = ((e.clientY - last.current.y) / r.height) * vb.h;
      moved.current += Math.abs(e.clientX - last.current.x) + Math.abs(e.clientY - last.current.y);
      last.current = { x: e.clientX, y: e.clientY };
      setVb((cur) => clamp({ ...cur, x: cur.x - dx, y: cur.y - dy }));
    }
  };
  const onPointerUp = (e: PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) last.current = null;
  };
  const reset = () => setVb({ x: 0, y: 0, w: base.w, h: base.h });
  const download = (filename: string) => {
    const el = svgRef.current;
    if (el) void downloadSvgAsPng(el, filename);
  };
  return {
    attach,
    download,
    viewBox: `${vb.x} ${vb.y} ${vb.w} ${vb.h}`,
    scale,
    zoomIn: () => zoomAt(1.5),
    zoomOut: () => zoomAt(1 / 1.5),
    reset,
    dragged: () => moved.current > 4,
    handlers: { onWheel, onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onPointerLeave: onPointerUp },
    cursor: scale > 1 ? "grab" : "default",
  };
}
