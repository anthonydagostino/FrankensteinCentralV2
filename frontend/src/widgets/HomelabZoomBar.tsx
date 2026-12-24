import { Download, Expand, Maximize2, Minus, Plus, Shrink } from "lucide-react";
import { useState } from "react";

/** The small bar under a picture: zoom in, out, fit, and a PNG download. Wheel zoom needs Ctrl or Cmd so the page still scrolls. */
export function HomelabZoomBar({
  scale,
  onIn,
  onOut,
  onReset,
  onDownload,
  full,
  onFull,
}: {
  scale: number;
  onIn: () => void;
  onOut: () => void;
  onReset: () => void;
  onDownload?: () => void;
  full?: boolean;
  onFull?: () => void;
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
      {onFull && <FullscreenButton full={full} onFull={onFull} />}
      <span className="ml-2 hidden sm:inline">{full ? "Esc leaves full screen. " : ""}Ctrl + wheel or pinch to zoom, drag to pan</span>
    </div>
  );
}

const BTN = "inline-flex h-10 w-10 items-center justify-center rounded-lg border border-ink-700 text-ink-300 hover:border-accent/50 hover:text-ink-100";

/** Full screen on, full screen off. The icon crossfades and the button beats once on press. */
export function FullscreenButton({ full, onFull }: { full?: boolean; onFull: () => void }) {
  const [pulsed, setPulsed] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        setPulsed(true);
        onFull();
      }}
      onAnimationEnd={() => setPulsed(false)}
      aria-label={full ? "Exit full screen" : "Full screen"}
      title={full ? "Exit full screen (Esc)" : "Full screen"}
      aria-pressed={!!full}
      className={`${BTN} ${pulsed ? "confirm-pulse" : ""}`}
    >
      {full ? <Shrink size={14} className="icon-in" key="shrink" /> : <Expand size={14} className="icon-in" key="expand" />}
    </button>
  );
}
