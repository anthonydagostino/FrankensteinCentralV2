import { useCallback, useEffect, useRef, useState } from "react";

/** Full screen for a picture: the browser's Fullscreen API where it exists (the whole monitor), a fixed overlay where it
 *  does not (iPhone Safari). Escape leaves either way. The returned classes lay the picture out as a column that fills
 *  the screen, with the toolbar under it. */
export function useFullscreen() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<"api" | "overlay" | null>(null);
  const on = mode !== null;

  useEffect(() => {
    if (mode !== "api") return;
    const onChange = () => {
      if (!document.fullscreenElement) setMode(null);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [mode]);

  useEffect(() => {
    if (mode === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.fullscreenElement) void document.exitFullscreen();
      setMode(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode]);

  const attach = useCallback((el: HTMLDivElement | null) => {
    ref.current = el;
  }, []);

  const enter = async () => {
    const el = ref.current;
    if (!el) return;
    if (typeof el.requestFullscreen === "function") {
      try {
        await el.requestFullscreen();
        setMode("api");
        return;
      } catch {
        // refused (not a user gesture, or an iframe without allowfullscreen): fall through to the overlay
      }
    }
    setMode("overlay");
  };
  const exit = () => {
    if (mode === "api" && document.fullscreenElement) void document.exitFullscreen();
    setMode(null);
  };
  return {
    attach,
    on,
    toggle: () => (on ? exit() : void enter()),
    rootClass: on ? "fixed inset-0 z-50 flex flex-col gap-2 overflow-hidden bg-ink-950 p-4" : "space-y-2",
    pictureClass: on ? "min-h-0 w-full flex-1 select-none rounded-lg" : "h-auto w-full select-none rounded-lg",
  };
}
