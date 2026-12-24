import { Download, Maximize2, Minus, Plus } from "lucide-react";

/** The small bar under a picture: zoom in, out, fit, and a PNG download. Wheel zoom needs Ctrl or Cmd so the page still scrolls. */
export function HomelabZoomBar({
  scale,
  onIn,
  onOut,
  onReset,
  onDownload,
}: {
  scale: number;
  onIn: () => void;
  onOut: () => void;
  onReset: () => void;
  onDownload?: () => void;
}) {
  const btn =
    "inline-flex h-10 w-10 items-center justify-center rounded-lg border border-ink-700 text-ink-300 hover:border-accent/50 hover:text-ink-100 disabled:opacity-40";
  return (
    <div className="flex items-center gap-1 text-[11px] text-ink-500">
      <button type="button" onClick={onOut} disabled={scale <= 1} aria-label="Zoom out" className={btn}>
        <Minus size={14} />
      </button>
      <span className="w-10 text-center tabular-nums">{Math.round(scale * 100)}%</span>
      <button type="button" onClick={onIn} disabled={scale >= 6} aria-label="Zoom in" className={btn}>
        <Plus size={14} />
      </button>
      <button type="button" onClick={onReset} disabled={scale <= 1} aria-label="Fit the whole picture" className={btn}>
        <Maximize2 size={14} />
      </button>
      {onDownload && (
        <button type="button" onClick={onDownload} aria-label="Download as PNG" title="Download as PNG" className={btn}>
          <Download size={14} />
        </button>
      )}
      <span className="ml-2 hidden sm:inline">Ctrl + wheel or pinch to zoom, drag to pan</span>
    </div>
  );
}
