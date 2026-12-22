import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { useLocationToken, useMode } from "../api/hooks";
import { Chip } from "./Bars";
import { formatTime, relativeTime } from "../lib/format";
import { lastEventText, locationUrl, shortcutSteps } from "../lib/location";
import { PANEL_CLASS } from "../lib/ui";

/**
 * Settings panel for the phone's location feed: make, rotate or revoke the token, see the last event, and the
 * iPhone Shortcuts steps. The token is shown once, right after it is made; the server keeps only its hash.
 */
export function LocationPanel({ origin = typeof window === "undefined" ? "" : window.location.origin }: { origin?: string }) {
  const mode = useMode();
  const { create, revoke } = useLocationToken();
  const [copied, setCopied] = useState(false);
  const status = mode.data?.data?.location;
  if (!status) return null;
  const url = locationUrl(origin);
  const fresh = create.data;
  const copy = async () => {
    if (!fresh) return;
    try {
      await navigator.clipboard.writeText(fresh.token);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  const btn = "inline-flex h-10 items-center rounded-lg border border-ink-700 px-3 text-sm text-ink-300 hover:bg-ink-700";
  return (
    <section className={`${PANEL_CLASS} p-4`} aria-label="Phone location">
      <h2 className="text-base font-semibold text-ink-200">Phone location</h2>
      <p className="mt-1 text-xs text-ink-400">
        The phone tells the dashboard when it arrives at or leaves {status.zones.join(", ")}. Zone names only, never coordinates. Events are deleted after{" "}
        {status.retention_days} days.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        {status.token_set ? (
          <>
            <Chip tone="good">token set</Chip>
            <span className="text-ink-400">since {relativeTime(status.token_since)}</span>
          </>
        ) : (
          <Chip>no token</Chip>
        )}
        <button type="button" className={`${btn} ${create.isSuccess ? "confirm-pulse" : ""}`} disabled={create.isPending} onClick={() => create.mutate()}>
          {status.token_set ? "Rotate token" : "Create token"}
        </button>
        {status.token_set && (
          <button type="button" className={`${btn} hover:border-red-400/50 hover:text-red-200`} disabled={revoke.isPending} onClick={() => revoke.mutate()}>
            Revoke
          </button>
        )}
      </div>
      <p className="mt-2 text-sm text-ink-300">{lastEventText(status, (iso) => `${relativeTime(iso)} (${formatTime(iso)})`)}</p>
      {fresh && (
        <div className="mt-3 rounded-lg border border-accent/40 bg-accent/5 p-3 text-sm">
          <div className="text-xs uppercase tracking-wide text-accent">Your token, shown once</div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded bg-ink-900 px-2 py-1 font-mono text-xs text-ink-200" aria-label="Location token">
              {fresh.token}
            </code>
            <button type="button" className={`${btn} h-10 w-10 justify-center px-0`} aria-label="Copy token" onClick={() => void copy()}>
              <span key={String(copied)} className="icon-in inline-flex">
                {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
              </span>
            </button>
          </div>
          <p className="mt-2 text-xs text-ink-400">
            Paste it into the Shortcuts automation now. It is not stored here and cannot be shown again; Rotate makes a new one and kills this one.
          </p>
        </div>
      )}
      <details className="mt-3 text-sm" open={Boolean(fresh)}>
        <summary className="cursor-pointer text-ink-300">iPhone Shortcuts setup</summary>
        <p className="mt-2 text-xs text-ink-400">
          Post to <code className="rounded bg-ink-900 px-1.5 py-0.5 font-mono text-xs text-accent">{url}</code> from the Tailscale network.
        </p>
        <ol className="mt-2 list-decimal space-y-2 pl-5 text-ink-300">
          {shortcutSteps(url, status.zones).map((step) => (
            <li key={step.title}>
              <span className="font-medium text-ink-200">{step.title}.</span> <span className="text-ink-400">{step.detail}</span>
            </li>
          ))}
        </ol>
      </details>
      {(create.isError || revoke.isError) && (
        <p className="mt-2 text-xs text-red-300">{String((create.error ?? revoke.error)?.message ?? "Something went wrong")}</p>
      )}
    </section>
  );
}
