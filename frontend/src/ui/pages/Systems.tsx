import { ExternalLink, Network, RotateCw, Server, ShieldCheck } from "lucide-react";
import { Suspense, lazy, useState } from "react";
import { useContainers, useProbes, useRestartContainer, useVault } from "../../api/hooks";
import { useNow } from "../../lib/useNow";
import { ClassicIsland } from "../components/ClassicIsland";
import { Button, LinkButton } from "../components/Button";
import { SectionTitle, Status } from "../components/Bits";
import { systemsSummary } from "../lib/systems";
import { Tile } from "../components/Tile";
import { readEnvelope } from "../lib/tile";
import { agoWords } from "../lib/words";

const HomelabWidget = lazy(() => import("../../widgets/Homelab").then((m) => ({ default: m.HomelabWidget })));

/** Systems: every container with a restart, the vault, and the service checks. Healthy rows stay quiet. */
export function SystemsPage({ readOnly }: { readOnly: boolean }) {
  const now = useNow(30_000);
  const containers = useContainers();
  const vault = useVault();
  const probes = useProbes();
  const restart = useRestartContainer();
  const [asked, setAsked] = useState<string | null>(null);
  const co = containers.data?.data;
  const va = vault.data?.data;
  const pr = probes.data?.data;
  const summary = systemsSummary(co, va, pr);
  const coRead = readEnvelope(containers, { now });
  const vaRead = readEnvelope(vault, { now });
  return (
    <div className="space-y-6 pt-2">
      <SectionTitle note={co?.summary.server_version ? `Docker ${co.summary.server_version}` : undefined}>Systems</SectionTitle>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
        <Tile
          title="Services"
          area="systems"
          icon={Server}
          state={coRead.state === "normal" && summary.problems.length ? "urgent" : coRead.state}
          problem={coRead.problem ?? "Point the docker socket proxy at this box to list containers."}
          updatedAt={coRead.updatedAt}
          now={now}
          span={8}
          answer={summary.line}
          context={
            co
              ? `${co.summary.running} running, ${co.summary.stopped} stopped, ${co.summary.unhealthy} unhealthy, ${co.summary.restarting} restarting`
              : undefined
          }
        >
          {summary.problems.length > 0 && (
            <ul className="mt-3 divide-y divide-raised">
              {summary.problems.map((p) => (
                <li key={p.key} className="flex min-h-[44px] items-center justify-between gap-3 py-1 text-body">
                  <Status level="urgent">{p.text}</Status>
                  <span className="text-small text-txt2">{p.fix}</span>
                </li>
              ))}
            </ul>
          )}
        </Tile>
        <Tile
          title="Vault"
          area="systems"
          icon={ShieldCheck}
          state={vaRead.state === "normal" && va && !va.online ? "urgent" : vaRead.state}
          problem={vaRead.problem}
          updatedAt={vaRead.updatedAt}
          now={now}
          span={4}
          answer={va ? (va.online ? "Online" : "Offline") : undefined}
          context={
            va
              ? `${va.version ? `Version ${va.version}. ` : ""}${va.backup?.available ? `Backup ${va.backup.age_hours !== null && va.backup.age_hours !== undefined ? `${Math.round(va.backup.age_hours)} hours ago` : "present"}` : "No backup found"}`
              : undefined
          }
          action={
            va?.public_url ? (
              <LinkButton to={va.public_url} external icon={ExternalLink}>
                Open vault
              </LinkButton>
            ) : undefined
          }
        />
      </div>

      {co && (
        <section aria-labelledby="containers-title" className="rounded-tile bg-surface p-4">
          <h2 id="containers-title" className="text-body font-semibold">
            Containers
          </h2>
          {co.groups.map((g) => (
            <div key={g.project} className="mt-3">
              <p className="text-small text-txt2">{g.project}</p>
              <ul className="divide-y divide-raised">
                {g.containers.map((c) => {
                  const ok = c.state === "running" && c.health !== "unhealthy";
                  return (
                    <li key={c.id} className="flex min-h-[48px] items-center gap-3 py-1 text-body">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-txt">{c.display_name}</span>
                        <span className="block truncate text-small text-txt2">
                          {c.status}
                          {c.restart_increased ? ", restarts went up" : ""}
                        </span>
                      </span>
                      {!ok && <Status level="urgent">{c.state === "exited" ? "Stopped" : c.health === "unhealthy" ? "Unhealthy" : c.state}</Status>}
                      {c.url && (
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Open ${c.display_name}`}
                          className="flex h-11 w-11 items-center justify-center rounded-control text-txt2 hover:text-txt"
                        >
                          <ExternalLink aria-hidden className="h-5 w-5" />
                        </a>
                      )}
                      {co.restart_allowed && !readOnly && (
                        <Button
                          icon={RotateCw}
                          aria-label={asked === c.id ? `Restart ${c.display_name} for sure` : `Restart ${c.display_name}`}
                          onClick={() => {
                            if (asked === c.id) restart.mutate(c.id);
                            setAsked(asked === c.id ? null : c.id);
                          }}
                          onBlur={() => setAsked((id) => (id === c.id ? null : id))}
                          disabled={restart.isPending}
                          look={asked === c.id ? "danger" : "quiet"}
                          className={asked === c.id ? "" : "h-11 w-11 px-0"}
                        >
                          {asked === c.id ? "Restart now" : null}
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          {restart.error && <p className="mt-2 text-small text-urgent">Not restarted: {restart.error.message}</p>}
          {co.portainer_url && (
            <LinkButton to={co.portainer_url} external icon={ExternalLink} className="mt-3">
              Open Portainer
            </LinkButton>
          )}
        </section>
      )}

      {pr && pr.probes.length > 0 && (
        <section aria-labelledby="probes-title" className="rounded-tile bg-surface p-4">
          <h2 id="probes-title" className="text-body font-semibold">
            Service checks
          </h2>
          <ul className="mt-2 divide-y divide-raised">
            {pr.probes.map((p) => (
              <li key={p.name} className="flex min-h-[40px] items-center justify-between gap-3 py-1 text-body">
                <span className="text-txt">{p.name}</span>
                {p.ok ? (
                  <span className="text-small tabular-nums text-txt2">{p.latency_ms !== null ? `${p.latency_ms} ms` : "ok"}</span>
                ) : (
                  <Status level="urgent">{p.error ?? "Not answering"}</Status>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-small text-txt2">Checked {agoWords(pr.checked_at, now)}.</p>
        </section>
      )}

      <section aria-labelledby="homelab-title">
        <SectionTitle id="homelab-title" note={<Network aria-hidden className="inline h-4 w-4" />}>
          Hardware and network
        </SectionTitle>
        <ClassicIsland>
          <Suspense fallback={<div className="placeholder m-4 h-64" aria-hidden />}>
            <HomelabWidget />
          </Suspense>
        </ClassicIsland>
      </section>
    </div>
  );
}
