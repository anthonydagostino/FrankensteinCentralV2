import { useCallback, useRef, useState } from "react";
import { downloadSvgAsPng } from "./homelab";
import type { PointerEvent } from "react";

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

  /** Where the drawing really is: full screen leaves bars beside it, and those are part of the element. */
  const drawn = useCallback(
    (el: SVGSVGElement) => {
      const r = el.getBoundingClientRect();
      const k = Math.min(r.width / base.w, r.height / base.h);
      const [width, height] = [base.w * k, base.h * k];
      return { left: r.left + (r.width - width) / 2, top: r.top + (r.height - height) / 2, width, height };
    },
    [base.w, base.h],
  );

  /** Zoom by a factor around a point given as shares of the visible part (the middle by default). */
  const zoomAt = useCallback(
    (factor: number, fx = 0.5, fy = 0.5) => {
      setVb((cur) => {
        const w = cur.w / factor;
        const h = cur.h / factor;
        const cx = cur.x + fx * cur.w;
        const cy = cur.y + fy * cur.h;
        return clamp({ x: cx - (cx - cur.x) / factor, y: cy - (cy - cur.y) / factor, w, h });
      });
    },
    [clamp],
  );

  // attached by hand: React listens for the wheel passively, and then the browser zooms the whole page as well
  const onWheel = useCallback(
    (e: WheelEvent) => {
      const el = svgRef.current;
      if (!el || (!e.ctrlKey && !e.metaKey)) return;
      e.preventDefault();
      const r = drawn(el);
      zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    },
    [drawn, zoomAt],
  );
  const attach = useCallback(
    (el: SVGSVGElement | null) => {
      svgRef.current?.removeEventListener("wheel", onWheel);
      svgRef.current = el;
      el?.addEventListener("wheel", onWheel, { passive: false });
    },
    [onWheel],
  );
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
    const r = drawn(el);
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
    // one finger left after a pinch: the drag goes on from where that finger is, not from where the first one began
    last.current = pointers.current.size === 1 ? [...pointers.current.values()][0] : null;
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
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onPointerLeave: onPointerUp },
    cursor: scale > 1 ? "grab" : "default",
  };
}
