const KEY = "fc.reloaded_at";
const GAP_MS = 60_000;

/** Reload the page, at most once a minute so a server that is down never causes a reload loop. False when it held back. */
export function reloadOnce(now: number = Date.now(), reload: () => void = () => window.location.reload()): boolean {
  try {
    if (now - Number(sessionStorage.getItem(KEY) ?? 0) < GAP_MS) return false;
    sessionStorage.setItem(KEY, String(now));
  } catch {
    return false; // no storage means no way to tell a loop, so leave it to the error card
  }
  reload();
  return true;
}
