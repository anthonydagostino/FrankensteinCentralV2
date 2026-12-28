import {
  useAttention,
  useDisconnect,
  useProviderAuth,
  usePublicConfig,
  useRestoreAttention,
  useSaveSettings,
  useSettings,
  useStatus,
  type Provider,
} from "../api/hooks";
import { useSearchParams } from "react-router-dom";
import { Chip } from "../components/Bars";
import { ErrorState, StatusDot } from "../components/Card";
import { LocationPanel } from "../components/LocationPanel";
import { PANEL_CLASS } from "../lib/ui";
import { formatDateOnly, relativeTime } from "../lib/format";
import { usePrivacy } from "../lib/privacyContext";

/** Connect or disconnect one service. `steps` and `device` are the words that differ between them. */
function ProviderSection(props: { provider: Provider; label: string; title: string; device: string; steps: string }) {
  const { provider, label } = props;
  const auth = useProviderAuth(provider).data;
  const disconnect = useDisconnect(provider);
  const result = useSearchParams()[0].get(provider);
  const env = provider.toUpperCase();
  return (
    <section className={`${PANEL_CLASS} p-4`} aria-label={label}>
      <h2 className="text-base font-semibold text-ink-200">{props.title}</h2>
      {auth?.mocked ? (
        <p className="mt-2 text-sm text-ink-400">
          Mock data. Set {env}_CLIENT_ID and {env}_CLIENT_SECRET and turn MOCK_{env} off to connect {props.device}.
        </p>
      ) : !auth?.configured ? (
        <p className="mt-2 text-sm text-ink-400">
          {props.steps}{" "}
          <code className="rounded bg-ink-900 px-1.5 py-0.5 font-mono text-xs text-accent">{auth?.redirect_uri ?? `/api/${provider}/callback`}</code>, then set{" "}
          {env}_CLIENT_ID and {env}_CLIENT_SECRET in .env and restart.
        </p>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
          {auth.connected ? (
            <>
              <Chip tone="good">connected</Chip>
              <span className="text-ink-400">since {relativeTime(auth.connected_at)}</span>
              <button
                type="button"
                onClick={() => disconnect.mutate()}
                className="inline-flex h-10 items-center rounded-lg border border-ink-700 px-3 text-sm text-ink-300 hover:border-red-400/50 hover:text-red-200"
              >
                Disconnect
              </button>
              {disconnect.error && <span className="text-red-300">Not disconnected: {disconnect.error.message}</span>}
            </>
          ) : (
            <>
              <Chip>not connected</Chip>
              <a
                href={`/api/${provider}/auth/start`}
                className="inline-flex h-10 items-center rounded-lg bg-accent/20 px-4 text-sm font-medium text-accent hover:bg-accent/30"
              >
                Connect {label}
              </a>
              <span className="text-ink-400">You will sign in at {label} once; the dashboard keeps the token and refreshes it itself.</span>
            </>
          )}
          {result === "connected" && <Chip tone="good">{label} connected</Chip>}
          {result === "denied" && <Chip tone="warn">{label} sign-in was canceled</Chip>}
        </div>
      )}
    </section>
  );
}

/** The chips the user said "got it" to, with one button that brings every one of them back. */
function HiddenChips() {
  const attention = useAttention();
  const restore = useRestoreAttention();
  const count = attention.data?.data?.dismissed ?? 0;
  return (
    <div className="text-xs text-ink-400">
      Hidden alerts
      <p className="mt-1 text-sm text-ink-200">
        {count === 0 ? 'None. A chip\'s "got it" hides it until it says something new.' : `${count} hidden with "got it".`}
      </p>
      {count > 0 && (
        <button
          type="button"
          onClick={() => restore.mutate()}
          className={`mt-2 h-10 rounded-lg border border-ink-700 bg-ink-900/60 px-3 text-xs text-ink-300 hover:bg-ink-700 ${restore.isSuccess ? "confirm-pulse" : ""}`}
        >
          Show them again
        </button>
      )}
    </div>
  );
}

export function SettingsPage() {
  const settings = useSettings();
  const status = useStatus();
  const config = usePublicConfig();
  const save = useSaveSettings();
  const { blurred, setBlurred } = usePrivacy();
  const s = settings.data;
  const cfg = config.data;
  return (
    <main className="mx-auto max-w-[1100px] space-y-4 px-4 py-4">
      <h1 className="text-xl font-semibold text-ink-200">Settings</h1>
      {save.error && <ErrorState message={`That change was not saved: ${save.error.message}`} />}

      <section className={`${PANEL_CLASS} p-4`}>
        <h2 className="text-base font-semibold text-ink-200">Amex card accounts</h2>
        <p className="mb-3 text-xs text-ink-400">Each card resolves to a Firefly III account by name. Pin a different account if the match is wrong.</p>
        {!s ? (
          settings.error ? (
            <ErrorState message={settings.error.message} onRetry={() => void settings.refetch()} />
          ) : (
            <p className="text-sm text-ink-500">Loading</p>
          )
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {cfg?.cards.map((card) => {
              const resolved = s.card_accounts[card.id];
              return (
                <div key={card.id} className="rounded-lg bg-ink-800/50 p-3">
                  <div className="text-sm font-semibold text-ink-200">{card.label}</div>
                  <div className="text-xs text-ink-400">
                    Resolved: {resolved ? `${resolved.name} (id ${resolved.id}${resolved.pinned ? ", pinned" : ", matched by name"})` : "no account matched"}
                  </div>
                  <select
                    className="mt-2 h-10 w-full rounded border border-ink-700 bg-ink-900 px-2 text-sm text-ink-200"
                    value={s.values[`card_account:${card.id}`] ?? ""}
                    onChange={(e) => save.mutate({ [`card_account:${card.id}`]: e.target.value || null })}
                  >
                    <option value="">Automatic (match by name)</option>
                    {s.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.type}
                        {a.role ? `, ${a.role}` : ""})
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className={`${PANEL_CLASS} p-4`}>
        <h2 className="text-base font-semibold text-ink-200">Preferences</h2>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <label className="block text-xs text-ink-400">
            Default weather location
            <select
              className="mt-1 h-10 w-full rounded border border-ink-700 bg-ink-900 px-2 text-sm text-ink-200"
              value={cfg?.selected_location ?? ""}
              onChange={(e) => save.mutate({ weather_location: e.target.value })}
            >
              {cfg?.locations.map((l) => (
                <option key={l.name} value={l.name}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-ink-400">
            Backdrop
            <select
              className="mt-1 h-10 w-full rounded border border-ink-700 bg-ink-900 px-2 text-sm text-ink-200"
              value={cfg?.ui.backdrop ?? "smoke"}
              onChange={(e) => save.mutate({ backdrop: e.target.value })}
            >
              <option value="smoke">Smoke (charcoal with gray haze)</option>
              <option value="black">True black (as dark as the screen goes)</option>
            </select>
            <span className="mt-1 block">Applies to the dashboard and the kiosk.</span>
          </label>
          <div className="text-xs text-ink-400">
            Privacy
            <label className="mt-1 flex min-h-10 items-center gap-2 text-sm text-ink-200">
              <input type="checkbox" checked={blurred} onChange={(e) => setBlurred(e.target.checked)} className="accent-[#dfe3e8]" /> Blur dollar amounts on the
              dashboard
            </label>
            <p className="mt-1">
              Kiosk amounts are {cfg?.privacy.kiosk_hide_amounts ? "blurred" : "visible"} (config/dashboard.yaml, finance.kiosk_hide_amounts).
            </p>
          </div>
          <HiddenChips />
        </div>
      </section>

      <ProviderSection
        provider="oura"
        label="Oura"
        title="Oura ring"
        device="a real ring"
        steps="Create an application at cloud.ouraring.com (My Applications) with the redirect URI"
      />
      <ProviderSection
        provider="withings"
        label="Withings"
        title="Withings scale"
        device="the real scale"
        steps="Create a Public API application at developer.withings.com with the callback URL"
      />

      <LocationPanel />

      <section className={`${PANEL_CLASS} p-4`}>
        <div className="flex items-baseline justify-between">
          <h2 className="text-base font-semibold text-ink-200">Integrations</h2>
          {status.data && <Chip tone={status.data.mock_mode ? "warn" : "good"}>{status.data.mock_mode ? "MOCK_MODE on" : "live mode"}</Chip>}
        </div>
        <table className="mt-3 w-full text-xs">
          <thead className="text-left text-ink-400">
            <tr>
              <th className="py-1 font-medium">Module</th>
              <th className="py-1 font-medium">Status</th>
              <th className="py-1 font-medium">Source</th>
              <th className="py-1 font-medium">Last fetch</th>
              <th className="py-1 font-medium">Interval</th>
              <th className="py-1 font-medium">Last error / setup</th>
            </tr>
          </thead>
          <tbody>
            {status.data?.integrations.map((r) => (
              <tr key={r.module} className="border-t border-ink-800">
                <td className="py-1.5 text-ink-200">{r.module}</td>
                <td className="py-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    <StatusDot status={r.status} stale={r.stale} /> {r.status}
                    {r.stale ? " (stale)" : ""}
                  </span>
                </td>
                <td className="py-1.5">
                  {r.mocked ? <Chip tone="warn">mock</Chip> : r.configured ? <Chip tone="good">live</Chip> : <Chip>not configured</Chip>}
                </td>
                <td className="py-1.5 text-ink-400">{relativeTime(r.fetched_at)}</td>
                <td className="py-1.5 text-ink-400">{r.interval >= 60 ? `${Math.round(r.interval / 60)} min` : `${r.interval} s`}</td>
                <td className="max-w-[320px] truncate py-1.5 text-ink-400" title={r.error ?? ""}>
                  {r.error ?? (!r.configured && !r.mocked ? `set ${r.setup_hint.join(", ")}` : "")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className={`${PANEL_CLASS} p-4 text-sm text-ink-300`}>
        <h2 className="text-base font-semibold text-ink-200">Benefits catalog</h2>
        <p className="mt-1 text-xs text-ink-400">
          config/benefits.yaml was last verified on <span className="text-ink-200">{s ? formatDateOnly(s.catalog_last_verified, "MMMM d, yyyy") : ""}</span>.
          Check it against the Benefits page in the Amex app once a quarter and update last_verified.
        </p>
      </section>
    </main>
  );
}
