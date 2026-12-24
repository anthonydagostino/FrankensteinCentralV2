import { X } from "lucide-react";
import type { HomelabData, HomelabNode } from "../api/types";
import { CANVAS, KIND_COLOR, KIND_WORD, LINK_STYLE, cardBox, cardHeight, connectionWords, connections, type Box, type Live } from "../lib/homelab";

/** The card a clicked part opens into, drawn inside the SVG over the part itself and kept inside the canvas. */
export function HomelabDetail({
  node,
  data,
  live,
  at,
  canvas = CANVAS,
  onClose,
}: {
  node: HomelabNode;
  data: HomelabData;
  live: Live;
  at: Box;
  canvas?: { w: number; h: number };
  onClose: () => void;
}) {
  const conns = connections(node, data.links, data.nodes);
  const b = cardBox(at, 320, cardHeight(node, conns.length), canvas);
  return (
    <foreignObject x={b.x} y={b.y} width={b.w} height={b.h} className="overflow-visible">
      <div
        className="rise-in h-full overflow-y-auto rounded-xl border border-ink-600 bg-ink-900 p-3 text-xs text-ink-300 shadow-xl"
        style={{ borderColor: KIND_COLOR[node.kind] }}
        role="dialog"
        aria-label={`${node.name} details`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-sm font-semibold text-ink-100">{node.name}</div>
            <div className="text-ink-400">
              {KIND_WORD[node.kind]}
              {node.model ? `, ${node.model}` : ""}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="-mr-1 -mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-ink-400 hover:text-ink-100"
          >
            <X size={16} />
          </button>
        </div>
        {(node.ip || node.hostname || node.port) && (
          <div className="mt-1 font-mono text-ink-200">{[node.hostname, node.ip, node.port ? `port ${node.port}` : null].filter(Boolean).join(" · ")}</div>
        )}
        {live.line && <div className={`mt-1 ${live.dot === "bad" ? "text-rose-300" : "text-emerald-300"}`}>{live.line}</div>}
        {node.notes && <p className="mt-2 text-ink-300">{node.notes}</p>}
        {node.ports.length > 0 && (
          <ul className="mt-2 list-disc space-y-0.5 pl-4">
            {node.ports.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        {Object.keys(node.specs).length > 0 && (
          <dl className="mt-2 space-y-0.5">
            {Object.entries(node.specs).map(([k, v]) => (
              <div key={k} className="flex gap-2">
                <dt className="shrink-0 text-ink-500">{k}</dt>
                <dd className="min-w-0">{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {conns.length > 0 && (
          <ul className="mt-2 space-y-0.5 border-t border-ink-800 pt-2">
            {conns.map((c, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="inline-block h-0.5 w-4 shrink-0" style={{ backgroundColor: LINK_STYLE[c.link.kind].color }} aria-hidden />
                {connectionWords(c)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </foreignObject>
  );
}
