import { ExternalLink, X } from "lucide-react";
import { useContainers } from "../api/hooks";
import type { HomelabData, HomelabNode } from "../api/types";
import {
  CANVAS,
  KIND_COLOR,
  KIND_WORD,
  LINK_STYLE,
  cardBox,
  cardHeight,
  clockWords,
  connectionWords,
  connections,
  findContainer,
  type Box,
  type Live,
} from "../lib/homelab";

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
  const containers = useContainers();
  const conns = connections(node, data.links, data.nodes);
  const b = cardBox(at, 320, cardHeight(node, conns.length), canvas);
  const c = node.container ? findContainer(node.container, containers.data) : undefined;
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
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
        {live.line && (
          <div className={`mt-1 ${live.dot === "bad" ? "text-rose-300" : live.dot === "ok" ? "text-emerald-300" : "text-ink-400"}`}>{live.line}</div>
        )}
        {node.sleep && node.wake && (
          <div className="mt-1 text-ink-400">
            Screen schedule: off at {clockWords(node.sleep)}, on at {clockWords(node.wake)}
          </div>
        )}
        {c && (
          <dl className="mt-2 space-y-0.5 rounded-lg bg-ink-950/60 p-2 font-mono text-[11px]">
            <div className="flex gap-2">
              <dt className="shrink-0 text-ink-500">container</dt>
              <dd className="min-w-0 truncate">{c.name.replace(/^\//, "")}</dd>
            </div>
            {c.image && (
              <div className="flex gap-2">
                <dt className="shrink-0 text-ink-500">image</dt>
                <dd className="min-w-0 break-all">{c.image}</dd>
              </div>
            )}
            <div className="flex gap-2">
              <dt className="shrink-0 text-ink-500">state</dt>
              <dd className="min-w-0">
                {c.status}
                {c.health && c.health !== "none" ? `, ${c.health}` : ""}
              </dd>
            </div>
            {c.restart_count !== null && c.restart_count > 0 && (
              <div className="flex gap-2">
                <dt className="shrink-0 text-ink-500">restarts</dt>
                <dd className="min-w-0">{c.restart_count}</dd>
              </div>
            )}
            {c.ports.length > 0 && (
              <div className="flex gap-2">
                <dt className="shrink-0 text-ink-500">ports</dt>
                <dd className="min-w-0 break-all">{c.ports.join(", ")}</dd>
              </div>
            )}
            {c.url && (
              <a href={c.url} target="_blank" rel="noreferrer" className="mt-1 inline-flex h-10 items-center gap-1 text-accent hover:underline">
                <ExternalLink size={12} /> Open
              </a>
            )}
          </dl>
        )}
        {node.notes && <p className="mt-2 text-ink-300">{node.notes}</p>}
        {node.ports.length > 0 && (
          <ul className="mt-2 list-disc space-y-0.5 pl-4">
            {node.ports.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        {node.plugs.length > 0 && (
          <table className="mt-2 w-full text-left text-[11px]">
            <caption className="sr-only">Ports</caption>
            <tbody>
              {node.plugs.map((p) => (
                <tr key={`${p.port}-${p.to ?? ""}`} className="border-t border-ink-800/60">
                  <th scope="row" className="w-8 py-0.5 pr-2 font-mono font-normal text-ink-400">
                    {p.port}
                  </th>
                  <td className="py-0.5 text-ink-200">{p.to ? (byId.get(p.to)?.name ?? p.to) : "empty"}</td>
                  <td className="py-0.5 pl-2 text-ink-500">{p.label}</td>
                </tr>
              ))}
            </tbody>
          </table>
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
