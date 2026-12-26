import { useEffect } from "react";
import { reloadOnce } from "./reload";

/** The version this bundle was built from (empty in tests, where nothing is baked in). */
export const BUILT_VERSION: string = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "";

/** True when the server reports a different product version from the one this bundle was built from:
 * the page is an old build talking to a new API, and its next payload may not fit. */
export function bundleIsStale(served: string | null | undefined, built: string = BUILT_VERSION): boolean {
  return !!served && !!built && served !== built;
}

/** Reload once (at most once a minute) when the server moved on since this bundle was built, so a phone that kept
 * the old app open does not crash on a payload shape it never knew. */
export function useFreshBundle(served: string | null | undefined) {
  useEffect(() => {
    if (bundleIsStale(served)) reloadOnce();
  }, [served]);
}
