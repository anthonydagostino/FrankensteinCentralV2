import { useEffect, useState } from "react";
import type { KeyboardEvent } from "react";
import { useContainers, useProbes } from "../api/hooks";
import type { HomelabData, HomelabPhoto as Photo } from "../api/types";
import { KIND_COLOR, liveFor } from "../lib/homelab";
import { useFullscreen } from "../lib/useFullscreen";
import { HomelabDetail } from "./HomelabDetail";
import { FullscreenButton } from "./HomelabZoomBar";

const W = 1400;

/** The real photo with hotspots from the yaml: the same click, the same details card, on the thing itself. */
export function HomelabPhotoView({ data, now }: { data: HomelabData; now: Date }) {
  const containers = useContainers();
  const probes = useProbes();
  const [which, setWhich] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [ratio, setRatio] = useState(0.75);
  const { attach: attachRoot, on: full, toggle: toggleFull, rootClass, pictureClass } = useFullscreen();
  const photo: Photo | undefined = data.photos[which];
  const src = photo?.src;
  useEffect(() => {
    // an SVG image has no natural size to read, so measure the file once through a plain Image
    if (!src) return;
    let live = true;
    const probe = new Image();
    probe.onload = () => live && probe.naturalWidth && setRatio(probe.naturalHeight / probe.naturalWidth);
    probe.src = src;
    return () => {
      live = false;
    };
  }, [src]);
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  if (!photo) return <p className="text-xs text-ink-500">No photos yet. Add one under photos: in {data.edit} with hotspots as fractions of the picture.</p>;
  const H = Math.round(W * ratio);
  const pick = (id: string) => setSelected((cur) => (cur === id ? null : id));
  const onKey = (e: KeyboardEvent, id: string) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(id);
    }
    if (e.key === "Escape") setSelected(null);
  };
  const box = (b: [number, number, number, number]) => ({ x: b[0] * W, y: b[1] * H, w: b[2] * W, h: b[3] * H });
  const sel = selected ? byId.get(selected) : undefined;
  const selSpot = sel ? photo.hotspots.find((s) => s.node === sel.id) : undefined;
  return (
    <div ref={attachRoot} className={rootClass} data-fullscreen={full ? "on" : undefined}>
      {data.photos.length > 1 && (
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Photo">
          {data.photos.map((p, i) => (
            <button
              key={p.src}
              type="button"
              role="tab"
              aria-selected={i === which}
              onClick={() => (setWhich(i), setSelected(null))}
              className={`h-10 rounded-lg px-3 text-xs ${i === which ? "bg-ink-800 text-ink-100" : "text-ink-400 hover:text-ink-200"}`}
            >
              {p.title}
            </button>
          ))}
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className={pictureClass} role="group" aria-label={`Photo: ${photo.title}`} onClick={() => setSelected(null)}>
        <image href={photo.src} x={0} y={0} width={W} height={H} preserveAspectRatio="xMidYMid slice" />
        {photo.hotspots.map((spot, i) => {
          const node = byId.get(spot.node);
          if (!node) return null;
          const b = box(spot.box);
          const on = hover === node.id || selected === node.id;
          const live = liveFor(node, containers.data, probes.data, now);
          return (
            <g
              key={`${i}-${spot.node}`}
              role="button"
              tabIndex={0}
              aria-label={node.name}
              aria-expanded={selected === node.id}
              className="cursor-pointer outline-none"
              onClick={(e) => {
                e.stopPropagation();
                pick(node.id);
              }}
              onKeyDown={(e) => onKey(e, node.id)}
              onMouseEnter={() => setHover(node.id)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(node.id)}
              onBlur={() => setHover(null)}
            >
              <rect
                x={b.x}
                y={b.y}
                width={b.w}
                height={b.h}
                rx={10}
                fill={KIND_COLOR[node.kind]}
                fillOpacity={on ? 0.18 : 0.06}
                stroke={KIND_COLOR[node.kind]}
                strokeWidth={on ? 3 : 1.5}
                strokeDasharray={on ? undefined : "6 5"}
              />
              <g transform={`translate(${b.x + 8}, ${b.y + 8})`}>
                <rect width={node.name.length * 7.2 + (live.dot ? 28 : 16)} height={22} rx={6} fill="#0b1020" fillOpacity={0.85} />
                {live.dot && <circle cx={11} cy={11} r={4} fill={live.dot === "ok" ? "#4ade80" : "#f87171"} />}
                <text x={live.dot ? 20 : 8} y={15} fill="#e2e8f0" fontSize={12} fontWeight={600}>
                  {node.name}
                </text>
              </g>
              <title>{node.name}</title>
            </g>
          );
        })}
        {sel && (
          <HomelabDetail
            node={sel}
            data={data}
            live={liveFor(sel, containers.data, probes.data, now)}
            at={selSpot ? box(selSpot.box) : { x: 20, y: 20, w: 10, h: 10 }}
            canvas={{ w: W, h: H }}
            onClose={() => setSelected(null)}
          />
        )}
      </svg>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {photo.caption && <p className="text-[11px] text-ink-500">{photo.caption}</p>}
        <div className="flex items-center gap-2 text-[11px] text-ink-500">
          {full && <span className="hidden sm:inline">Esc leaves full screen</span>}
          <FullscreenButton full={full} onFull={toggleFull} />
        </div>
      </div>
    </div>
  );
}
