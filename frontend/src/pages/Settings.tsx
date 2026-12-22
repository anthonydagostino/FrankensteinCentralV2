import { useOuraAuth, useOuraDisconnect, usePublicConfig, useSaveSettings, useSettings, useStatus, useWithingsAuth, useWithingsDisconnect } from "../api/hooks";
import { useSearchParams } from "react-router-dom";
import { Chip } from "../components/Bars";
import { StatusDot } from "../components/Card";
import { LocationPanel } from "../components/LocationPanel";
import { PANEL_CLASS } from "../lib/ui";
import { formatDateOnly, relativeTime } from "../lib/format";
import { usePrivacy } from "../lib/privacyContext";

export function SettingsPage() {
  const settings = useSettings();
  const status = useStatus();
  const config = usePublicConfig();
  const save = useSaveSettings();
  const { blurred, setBlurred } = usePrivacy();
  const ouraAuth = useOuraAuth();
  const ouraDisconnect = useOuraDisconnect();
  const withingsAuth = useWithingsAuth();
  const withingsDisconnect = useWithingsDisconnect();
  const [params] = useSearchParams();
  const ouraResult = params.get("oura");
  const withingsResult = params.get("withings");
  const s = settings.data;
  const cfg = config.data;
  return (
    <main className="mx-auto max-w-[1100px] space-y-4 px-4 py-4">
      <h1 className="text-xl font-semibold text-ink-200">Settings</h1>

      <section className={`${PANEL_CLASS} p-4`}>
        <h2 className="text-base font-semibold text-ink-200">Amex card accounts</h2>
        <p className="mb-3 text-xs text-ink-400">Each card resolves to a Firefly III account by name. Pin a different account if the match is wrong.</p>
        {!s ? (
          <p className="text-sm text-ink-500">Loading</p>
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
                    className="mt-2 w-full rounded border border-ink-700 bg-ink-900 px-2 py-1.5 text-sm text-ink-200"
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
              className="mt-1 w-full rounded border border-ink-700 bg-ink-900 px-2 py-1.5 text-sm text-ink-200"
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
              className="mt-1 w-full rounded border border-ink-700 bg-ink-900 px-2 py-1.5 text-sm text-ink-200"
              value={cfg?.ui.backdrop ?? "smoke"}
              onChange={(e) => save.mutate({ backdrop: e.target.value })}
            >
              <option value="smoke">Smoke (charcoal with grey haze)</option>
              <option value="black">True black (as dark as the screen goes)</option>
            </select>
            <span className="mt-1 block">Applies to the dashboard and the kiosk.</span>
          </label>
          <div className="text-xs text-ink-400">
            Privacy
            <label className="mt-1 flex items-center gap-2 text-sm text-ink-200">
              <input type="checkbox" checked={blurred} onChange={(e) => setBlurred(e.target.checked)} className="accent-[#dfe3e8]" /> Blur dollar amounts on the
              dashboard
            </label>
            <p className="mt-1">
              Kiosk amounts are {cfg?.privacy.kiosk_hide_amounts ? "blurred" : "visible"} (config/dashboard.yaml, finance.kiosk_hide_amounts).
            </p>
          </div>
        </div>
      </section>

      <section className={`${PANEL_CLASS} p-4`} aria-label="Oura">
        <h2 className="text-base font-semibold text-ink-200">Oura ring</h2>
        {ouraAuth.data?.mocked ? (
          <p className="mt-2 text-sm text-ink-400">Mock data. Set OURA_CLIENT_ID and OURA_CLIENT_SECRET and turn MOCK_OURA off to connect a real ring.</p>
        ) : !ouraAuth.data?.configured ? (
          <p className="mt-2 text-sm text-ink-400">
            Create an application at cloud.ouraring.com (My Applications) with the redirect URI{" "}
            <code className="rounded bg-ink-900 px-1.5 py-0.5 font-mono text-xs text-accent">{ouraAuth.data?.redirect_uri ?? "/api/oura/callback"}</code>, then
            set OURA_CLIENT_ID and OURA_CLIENT_SECRET in .env and restart.
          </p>
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
            {ouraAuth.data.connected ? (
              <>
                <Chip tone="good">connected</Chip>
                <span className="text-ink-400">since {relativeTime(ouraAuth.data.connected_at)}</span>
                <button
                  type="button"
                  onClick={() => ouraDisconnect.mutate()}
                  className="inline-flex h-10 items-center rounded-lg border border-ink-700 px-3 text-sm text-ink-300 hover:border-red-400/50 hover:text-red-200"
                >
                  Disconnect
                </button>
              </>
            ) : (
              <>
                <Chip>not connected</Chip>
                <a
                  href="/api/oura/auth/start"
                  className="inline-flex h-10 items-center rounded-lg bg-accent/20 px-4 text-sm font-medium text-accent hover:bg-accent/30"
                >
                  Connect Oura
                </a>
                <span className="text-ink-400">You will sign in at Oura once; the dashboard keeps the token and refreshes it itself.</span>
              </>
            )}
            {ouraResult === "connected" && <Chip tone="good">Oura connected</Chip>}
            {ouraResult === "denied" && <Chip tone="warn">Oura sign-in was cancelled</Chip>}
          </div>
        )}
      </section>

      <section className={`${PANEL_CLASS} p-4`} aria-label="Withings">
        <h2 className="text-base font-semibold text-ink-200">Withings scale</h2>
        {withingsAuth.data?.mocked ? (
          <p className="mt-2 text-sm text-ink-400">
            Mock data. Set WITHINGS_CLIENT_ID and WITHINGS_CLIENT_SECRET and turn MOCK_WITHINGS off to connect the real scale.
          </p>
        ) : !withingsAuth.data?.configured ? (
          <p className="mt-2 text-sm text-ink-400">
            Create a Public API application at developer.withings.com with the callback URL{" "}
            <code className="rounded bg-ink-900 px-1.5 py-0.5 font-mono text-xs text-accent">
              {withingsAuth.data?.redirect_uri ?? "/api/withings/callback"}
            </code>
            , then set WITHINGS_CLIENT_ID and WITHINGS_CLIENT_SECRET in .env and restart.
          </p>
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
            {withingsAuth.data.connected ? (
              <>
                <Chip tone="good">connected</Chip>
                <span className="text-ink-400">since {relativeTime(withingsAuth.data.connected_at)}</span>
                <button
                  type="button"
                  onClick={() => withingsDisconnect.mutate()}
                  className="inline-flex h-10 items-center rounded-lg border border-ink-700 px-3 text-sm text-ink-300 hover:border-red-400/50 hover:text-red-200"
                >
                  Disconnect
                </button>
              </>
            ) : (
              <>
                <Chip>not connected</Chip>
                <a
                  href="/api/withings/auth/start"
                  className="inline-flex h-10 items-center rounded-lg bg-accent/20 px-4 text-sm font-medium text-accent hover:bg-accent/30"
                >
                  Connect Withings
                </a>
                <span className="text-ink-400">You will sign in at Withings once; the dashboard keeps the token and refreshes it itself.</span>
              </>
            )}
            {withingsResult === "connected" && <Chip tone="good">Withings connected</Chip>}
            {withingsResult === "denied" && <Chip tone="warn">Withings sign-in was cancelled</Chip>}
          </div>
        )}
      </section>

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
