import { Camera, Pause, Play } from "lucide-react";
import { useEffect, useState } from "react";
import type { CameraView, HomeDevice } from "../../api/types";
import { formatTime } from "../../lib/format";
import { usePrivacy } from "../../lib/privacyContext";
import { viewsFor, zoomStyle } from "../../lib/smarthome";
import { PANEL_CLASS } from "../../lib/ui";

const NEXT_MS = 2_000;
const RETRY_MS = 10_000;

/** The newest frame, loaded out of sight and swapped in whole so the picture never blinks. Rests while the tab is hidden. */
function useFrames(id: string, preview: boolean, playing: boolean) {
  const [frame, setFrame] = useState<{ id: string; src: string; at: Date } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!playing) return;
    let live = true;
    let timer = 0;
    const next = () => {
      if (document.hidden) {
        timer = window.setTimeout(next, NEXT_MS);
        return;
      }
      const src = `/api/smart-home/camera/${encodeURIComponent(id)}?t=${Date.now()}${preview ? "&preview=1" : ""}`;
      const img = new Image();
      const done = (ok: boolean) => {
        if (!live) return;
        setFailed(!ok);
        if (ok) setFrame({ id, src, at: new Date() });
        timer = window.setTimeout(next, ok ? NEXT_MS : RETRY_MS);
      };
      img.onload = () => done(true);
      img.onerror = () => done(false);
      img.src = src;
    };
    next();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [id, preview, playing]);
  return { frame: frame?.id === id ? frame : null, failed };
}

/** One camera with its close-ups. The picture is the inside of the apartment, so the privacy eye blurs it too. */
export function CameraPanel({ cameras, views, preview, order }: { cameras: HomeDevice[]; views: CameraView[]; preview: boolean; order: number }) {
  const { blurred } = usePrivacy();
  const [chosen, setChosen] = useState<{ camera: string; view: string | null }>({ camera: cameras[0].id, view: null });
  const [playing, setPlaying] = useState(true);
  const camera = cameras.find((c) => c.id === chosen.camera) ?? cameras[0];
  const { frame, failed } = useFrames(camera.id, preview, playing);
  const view = viewsFor(camera.id, cameras, views).find((v) => v.name === chosen.view) ?? null;
  const tabs = cameras.flatMap((c) => [
    { key: c.id, label: c.name, camera: c.id, view: null as string | null },
    ...viewsFor(c.id, cameras, views).map((v) => ({ key: `${c.id}:${v.name}`, label: v.name, camera: c.id, view: v.name })),
  ]);
  const Toggle = playing ? Pause : Play;
  return (
    <section className={`${PANEL_CLASS} rise-in overflow-hidden`} style={{ animationDelay: `${order * 60}ms` }} aria-label="Camera">
      <div className="relative aspect-video overflow-hidden bg-black">
        {frame ? (
          <div className={`money absolute inset-0 ${blurred ? "privacy-blur-strong" : ""}`}>
            <img
              src={frame.src}
              alt={view ? `${camera.name}, ${view.name}` : camera.name}
              className="absolute max-w-none object-cover"
              style={zoomStyle(view)}
            />
          </div>
        ) : (
          <div className="absolute inset-0 grid place-items-center text-sm text-ink-300">
            <span className="flex items-center gap-2">
              <Camera size={16} aria-hidden /> {failed ? "No picture. Trying again every 10 seconds." : "Getting the picture"}
            </span>
          </div>
        )}
        {frame && (
          <span className="absolute left-3 top-3 flex items-center gap-2 rounded-lg bg-black/70 px-2.5 py-1.5 text-xs text-ink-100">
            <span className={`h-2 w-2 rounded-full ${failed ? "bg-amber-400" : playing ? "bg-red-500" : "bg-ink-400"}`} aria-hidden />
            {failed ? "Lost it at" : playing ? "Live" : "Paused at"} {formatTime(frame.at.toISOString(), "h:mm:ss a")}
          </span>
        )}
      </div>
      <div className="flex items-center gap-1 p-2">
        <div className="scrollbar-thin flex min-w-0 flex-1 gap-1 overflow-x-auto" role="group" aria-label="Camera view">
          {tabs.map((t) => {
            const active = t.camera === camera.id && t.view === (view?.name ?? null);
            return (
              <button
                key={t.key}
                type="button"
                aria-pressed={active}
                onClick={() => setChosen({ camera: t.camera, view: t.view })}
                className={`h-10 shrink-0 rounded-lg px-3 text-sm ${active ? "bg-ink-700 font-semibold text-ink-100" : "text-ink-300 hover:bg-ink-800"}`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? "Pause the camera" : "Resume the camera"}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-ink-200 hover:bg-ink-800"
        >
          <Toggle key={String(playing)} size={18} className="icon-in" aria-hidden />
        </button>
      </div>
    </section>
  );
}
