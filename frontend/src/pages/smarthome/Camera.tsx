import { Camera, Pause, Play } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { CameraView, SmartHomeData } from "../../api/types";
import { formatTime } from "../../lib/format";
import { playLive } from "../../lib/liveVideo";
import { usePrivacy } from "../../lib/privacyContext";
import { viewsFor, zoomStyle } from "../../lib/smarthome";
import { PANEL_CLASS } from "../../lib/ui";

const NEXT_MS = 2_000;
const RETRY_MS = 10_000;
const LIVE_RETRY_MS = 2_000;
/** This long without a picture and the video counts as lost. */
const LIVE_QUIET_MS = 6_000;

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

/**
 * Real video, for the webcam on the box, drawn on a canvas. Stops while the tab is hidden, which also turns the webcam
 * off. `broken` means the video never started, so the panel falls back to single frames.
 */
function useLive(id: string, playing: boolean) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const worked = useRef(false);
  const [at, setAt] = useState<Date | null>(null);
  const [failed, setFailed] = useState(false);
  const [broken, setBroken] = useState(false);
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => {
    const change = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);
  const on = playing && visible && !broken;
  const draw = useCallback((picture: ImageBitmap) => {
    const c = canvas.current;
    if (!c) return;
    if (c.width !== picture.width || c.height !== picture.height) {
      c.width = picture.width;
      c.height = picture.height;
    }
    c.getContext("2d")?.drawImage(picture, 0, 0);
  }, []);
  useEffect(() => {
    if (!on) return;
    let live = true;
    let timer = 0;
    let quiet = 0;
    let abort = new AbortController();
    const start = () => {
      abort = new AbortController();
      const mine = abort;
      let shown = 0;
      const watch = () => {
        window.clearTimeout(quiet);
        quiet = window.setTimeout(() => mine.abort(), shown ? LIVE_QUIET_MS : LIVE_QUIET_MS * 2);
      };
      watch();
      const ended = () => {
        window.clearTimeout(quiet);
        if (!live) return;
        if (!worked.current) {
          setBroken(true);
          return;
        }
        setFailed(true);
        timer = window.setTimeout(start, LIVE_RETRY_MS);
      };
      playLive(`/api/smart-home/camera/${encodeURIComponent(id)}/live`, mine.signal, (picture) => {
        draw(picture);
        watch();
        const now = Date.now();
        // the clock changes once a second; the picture itself never goes through React
        if (Math.floor(now / 1000) !== Math.floor(shown / 1000)) {
          setAt(new Date(now));
          setFailed(false);
        }
        shown = now;
        worked.current = true;
      }).then(ended, ended);
    };
    start();
    return () => {
      live = false;
      window.clearTimeout(timer);
      window.clearTimeout(quiet);
      abort.abort();
    };
  }, [id, on, draw]);
  return { canvas, at, failed, broken };
}

type HomeCamera = SmartHomeData["cameras"][number];

/** The picture area: the video or the newest frame, with what it is and when it is from. */
function Screen({ at, failed, playing, children }: { at: Date | null; failed: boolean; playing: boolean; children: ReactNode }) {
  const { blurred } = usePrivacy();
  return (
    <div className="relative aspect-video overflow-hidden bg-black">
      <div className={`money absolute inset-0 ${blurred ? "privacy-blur-strong" : ""}`}>{children}</div>
      {!at && (
        <div className="absolute inset-0 grid place-items-center text-sm text-ink-300">
          <span className="flex items-center gap-2">
            <Camera size={16} aria-hidden /> {failed ? "No picture. Trying again every 10 seconds." : "Getting the picture"}
          </span>
        </div>
      )}
      {at && (
        <span className="absolute left-3 top-3 flex items-center gap-2 rounded-lg bg-black/70 px-2.5 py-1.5 text-xs text-ink-100">
          <span className={`h-2 w-2 rounded-full ${failed ? "bg-amber-400" : playing ? "bg-red-500" : "bg-ink-400"}`} aria-hidden />
          {failed ? "Lost it at" : playing ? "Live" : "Paused at"} {formatTime(at.toISOString(), "h:mm:ss a")}
        </span>
      )}
    </div>
  );
}

interface PictureProps {
  camera: HomeCamera;
  view: CameraView | null;
  preview: boolean;
  playing: boolean;
}

function Stills({ camera, view, preview, playing }: PictureProps) {
  const { frame, failed } = useFrames(camera.id, preview, playing);
  return (
    <Screen at={frame?.at ?? null} failed={failed} playing={playing}>
      {frame && (
        <img src={frame.src} alt={view ? `${camera.name}, ${view.name}` : camera.name} className="absolute max-w-none object-cover" style={zoomStyle(view)} />
      )}
    </Screen>
  );
}

function Video({ camera, view, preview, playing }: PictureProps) {
  const { canvas, at, failed, broken } = useLive(camera.id, playing);
  if (broken) return <Stills camera={camera} view={view} preview={preview} playing={playing} />;
  return (
    <Screen at={at} failed={failed} playing={playing}>
      <canvas
        ref={canvas}
        role="img"
        aria-label={view ? `${camera.name}, ${view.name}` : camera.name}
        className="absolute max-w-none object-cover"
        style={zoomStyle(view)}
      />
    </Screen>
  );
}

/** One camera with its close-ups. The picture is the inside of the apartment, so the privacy eye blurs it too. */
export function CameraPanel({ cameras, views, preview, order }: { cameras: HomeCamera[]; views: CameraView[]; preview: boolean; order: number }) {
  const [chosen, setChosen] = useState<{ camera: string; view: string | null }>({ camera: cameras[0].id, view: null });
  const [playing, setPlaying] = useState(true);
  const camera = cameras.find((c) => c.id === chosen.camera) ?? cameras[0];
  const view = viewsFor(camera.id, cameras, views).find((v) => v.name === chosen.view) ?? null;
  const tabs = cameras.flatMap((c) => [
    { key: c.id, label: c.name, camera: c.id, view: null as string | null },
    ...viewsFor(c.id, cameras, views).map((v) => ({ key: `${c.id}:${v.name}`, label: v.name, camera: c.id, view: v.name })),
  ]);
  const Toggle = playing ? Pause : Play;
  const Picture = camera.live && !preview ? Video : Stills;
  return (
    <section className={`${PANEL_CLASS} rise-in overflow-hidden`} style={{ animationDelay: `${order * 60}ms` }} aria-label="Camera">
      <Picture key={camera.id} camera={camera} view={view} preview={preview} playing={playing} />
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
