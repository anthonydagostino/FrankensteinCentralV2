import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { sendJson } from "../api/client";
import { KioskContext } from "../lib/kioskContext";

const IDLE_MS = 5000;

/**
 * Wraps the kiosk page: after five idle seconds the cursor is hidden (the .kiosk-idle rule) until the mouse,
 * keyboard or touch wakes it, and the page can be blacked out with the moon button (a click or key wakes it; a
 * nudged mouse does not). The same press asks the box to put the monitor into DPMS sleep through /api/kiosk/screen.
 */
export function KioskFrame({ children }: { children: ReactNode }) {
  const [idle, setIdle] = useState(false);
  const [dark, setDark] = useState(false);
  // The monitor itself: the backend writes the request to data/kiosk-screen and the box's path unit runs DPMS.
  // Fire and forget, so the page goes black on the click (Doherty) whether or not the box is wired for it.
  const monitor = useCallback((state: "off" | "on") => {
    sendJson("/api/kiosk/screen", "POST", { state }).catch(() => {});
  }, []);
  const screenOff = useCallback(() => {
    setDark(true);
    monitor("off");
  }, [monitor]);
  const wake = useCallback(() => {
    setDark(false);
    monitor("on");
  }, [monitor]);
  // the periodic reload that picks up new builds lives in KioskGate (App.tsx) so it also runs while locked
  useEffect(() => {
    let timer = window.setTimeout(() => setIdle(true), IDLE_MS);
    const wake = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), IDLE_MS);
    };
    window.addEventListener("mousemove", wake);
    window.addEventListener("keydown", wake);
    window.addEventListener("touchstart", wake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("mousemove", wake);
      window.removeEventListener("keydown", wake);
      window.removeEventListener("touchstart", wake);
    };
  }, []);
  useEffect(() => {
    if (!dark) return;
    window.addEventListener("keydown", wake);
    return () => window.removeEventListener("keydown", wake);
  }, [dark, wake]);
  return (
    <KioskContext.Provider value={{ screenOff }}>
      <div className={idle ? "kiosk-idle" : ""}>{children}</div>
      {dark && (
        <button
          type="button"
          onClick={wake}
          className="screen-off fixed inset-0 z-50 h-screen w-screen bg-black"
          aria-label="Screen off, click to wake"
          title="Click to wake"
        />
      )}
    </KioskContext.Provider>
  );
}
