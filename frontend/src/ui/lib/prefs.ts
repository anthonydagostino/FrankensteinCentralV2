/** Which interface to show and which theme, kept in localStorage so the choice survives a reload and a redeploy. */

export type UiChoice = "new" | "classic";
export type Theme = "light" | "dark" | "auto";

const UI_KEY = "fc.ui";
const THEME_KEY = "fc.theme";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private mode: the choice lasts for the page only */
  }
}

/** `?ui=new` or `?ui=classic` on any URL switches and remembers; otherwise the saved choice; classic until chosen. */
export function readUiChoice(search: string = typeof window === "undefined" ? "" : window.location.search): UiChoice {
  const param = new URLSearchParams(search).get("ui");
  if (param === "new" || param === "classic") {
    write(UI_KEY, param);
    return param;
  }
  return read(UI_KEY) === "new" ? "new" : "classic";
}

export function writeUiChoice(choice: UiChoice): void {
  write(UI_KEY, choice);
}

export function readTheme(): Theme {
  const v = read(THEME_KEY);
  return v === "light" || v === "dark" ? v : "auto";
}

export function writeTheme(theme: Theme): void {
  write(THEME_KEY, theme);
  applyTheme(theme);
}

/** Sets `data-theme` on the document so the token sheet picks the palette; "auto" follows the system. */
export function applyTheme(theme: Theme = readTheme()): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  const dark = theme === "dark" || (theme === "auto" && !(typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches));
  if (meta) meta.setAttribute("content", dark ? "#10182B" : "#EEF3FB");
}

/** The resolved theme right now (auto reads the system), for the few places that need to know, like the sky. */
export function resolvedTheme(theme: Theme = readTheme()): "light" | "dark" {
  if (theme !== "auto") return theme;
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}
