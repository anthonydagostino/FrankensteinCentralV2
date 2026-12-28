import { useState } from "react";
import { useTrackerToken } from "../../api/hooks";
import type { CityData } from "../../api/types";
import { ownTracksLink, trackUrl } from "../../lib/city";
import { relativeTime } from "../../lib/format";
import { PANEL_CLASS } from "../../lib/ui";

const BUTTON = "tap-ack inline-flex h-10 items-center rounded-lg border border-ink-700 px-3 text-sm text-ink-200 hover:bg-ink-700";

/** Connects the phone. The token is shown once, inside the link that sets the app up. */
export function PhoneSetup({ tracker, origin = window.location.origin }: { tracker: CityData["tracker"]; origin?: string }) {
  const { create, revoke } = useTrackerToken();
  const [sure, setSure] = useState(false);
  const token = create.data?.token;
  return (
    <details className={`${PANEL_CLASS} p-4 text-sm text-ink-300`} open={!tracker.token_set || Boolean(token) || undefined}>
      <summary className="min-h-10 cursor-pointer content-center text-base font-semibold text-ink-200">
        Your phone{" "}
        <span className="ml-2 text-sm font-normal text-ink-300">
          {!tracker.token_set
            ? "not connected"
            : tracker.last_heard
              ? `last heard ${relativeTime(tracker.last_heard)}`
              : "connected, nothing heard since the last restart"}
        </span>
      </summary>
      <p className="mt-2 max-w-3xl">
        A free app on the phone sends where it is while you move. The dashboard works out which block that is and throws the position away: it keeps which
        blocks are lit and the day each one lit up, never a trail. Rides are left out by their speed. The phone has to reach this dashboard, so keep Tailscale
        on.
      </p>
      <ol className="mt-3 max-w-3xl list-decimal space-y-3 pl-5">
        <li>
          On the iPhone, install{" "}
          <a className="text-accent underline" href="https://apps.apple.com/app/owntracks/id692424691" target="_blank" rel="noreferrer">
            OwnTracks
          </a>{" "}
          and allow location Always, with Precise on.
        </li>
        <li>In the app's settings, allow external configuration. Since July 2026 it ignores setup links until you do.</li>
        <li>
          Open this page on the iPhone and make the setup link.
          <div className="mt-2 flex flex-wrap gap-2">
            {tracker.token_set && !token && !sure ? (
              <button type="button" className={BUTTON} onClick={() => setSure(true)}>
                Make a new setup link
              </button>
            ) : (
              <button
                type="button"
                className={`${BUTTON} ${create.isSuccess ? "confirm-pulse" : ""}`}
                disabled={create.isPending}
                onClick={() => create.mutate()}
              >
                {tracker.token_set && !token ? "Yes, replace the old one" : "Make the setup link"}
              </button>
            )}
            {tracker.token_set && (
              <button
                type="button"
                className={BUTTON}
                disabled={revoke.isPending}
                onClick={() => revoke.mutate(undefined, { onSuccess: () => create.reset() })}
              >
                Disconnect
              </button>
            )}
          </div>
          {sure && !token && <p className="mt-2 text-amber-200">The phone stops sending until it is set up with the new link.</p>}
          {token && (
            <div className="mt-3 rounded-lg border border-accent/40 bg-accent/5 p-3">
              <a href={ownTracksLink(origin, token)} className={BUTTON}>
                Set up OwnTracks
              </a>
              <p className="mt-2">Shown once. If the app does not open, enter these in its settings: HTTP mode, authentication on, any user name.</p>
              <dl className="mt-2 space-y-1">
                {[
                  ["URL", trackUrl(origin)],
                  ["Password", token],
                ].map(([k, v]) => (
                  <div key={k} className="flex gap-2">
                    <dt className="w-20 shrink-0">{k}</dt>
                    <dd className="min-w-0 select-all break-all font-mono text-xs leading-5 text-ink-100">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </li>
        <li>
          Check that OwnTracks is in Move mode (the setup link asks for it), and do not swipe the app away. Move mode uses more battery than the others, and it
          is the one that sees every block.
        </li>
      </ol>
      {(create.isError || revoke.isError) && <p className="mt-2 text-red-300">That did not work. Try again.</p>}
    </details>
  );
}
