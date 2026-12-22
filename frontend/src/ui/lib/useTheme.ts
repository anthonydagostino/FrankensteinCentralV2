import { useCallback, useEffect, useState } from "react";
import { applyTheme, readTheme, type Theme, writeTheme } from "./prefs";

/** The saved theme and a setter that applies it to the document at once. */
export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setThemeState] = useState<Theme>(readTheme);
  useEffect(() => {
    applyTheme(theme);
    if (theme !== "auto" || typeof matchMedia !== "function") return;
    // In automatic mode the theme-color meta follows the system when it flips.
    const mq = matchMedia("(prefers-color-scheme: light)");
    const onChange = () => applyTheme("auto");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);
  const setTheme = useCallback((t: Theme) => {
    writeTheme(t);
    setThemeState(t);
  }, []);
  return [theme, setTheme];
}
