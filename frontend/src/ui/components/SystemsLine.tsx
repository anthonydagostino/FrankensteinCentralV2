import type { UseQueryResult } from "@tanstack/react-query";
import { ChevronDown, CircleAlert, Server } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { ContainersData, Envelope, ProbesData, VaultData } from "../../api/types";
import { systemsSummary } from "../lib/systems";
import { agoWords } from "../lib/words";

export function SystemsLine({
  containers,
  vault,
  probes,
  now,
}: {
  containers: UseQueryResult<Envelope<ContainersData>>;
  vault: UseQueryResult<Envelope<VaultData>>;
  probes: UseQueryResult<Envelope<ProbesData>>;
  now: Date;
}) {
  const [open, setOpen] = useState(false);
  const loading = containers.isLoading && vault.isLoading;
  const summary = systemsSummary(containers.data?.data, vault.data?.data, probes.data?.data);
  const stale = containers.data?.stale || containers.data?.status === "error";
  const bad = summary.problems.length > 0;
  const expanded = bad || open;
  return (
    <section aria-labelledby="systems-title" className={`rounded-tile bg-surface ${bad ? "ring-2 ring-urgent" : ""}`} style={{ minHeight: 56 }}>
      <div className="flex min-h-[56px] items-center gap-3 px-4">
        {bad ? <CircleAlert aria-hidden className="h-5 w-5 text-urgent" /> : <Server aria-hidden className="h-5 w-5 text-systems" />}
        <h2 id="systems-title" className="text-body font-semibold text-txt">
          {loading ? "Checking systems" : !containers.data?.data && !vault.data?.data ? "Systems are not set up" : summary.line}
        </h2>
        {stale && containers.data?.fetched_at && <span className="text-small text-txt2">Updated {agoWords(containers.data.fetched_at, now)}</span>}
        <div className="ml-auto flex items-center gap-1">
          <Link to="/systems" className="tap-ack flex min-h-[44px] items-center rounded-control px-3 text-body text-txt2 hover:text-txt">
            Details
          </Link>
          {!bad && !loading && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-label={open ? "Hide the service list" : "Show the service list"}
              className="tap-ack flex h-11 w-11 items-center justify-center rounded-control text-txt2 hover:text-txt"
            >
              <ChevronDown aria-hidden className={`h-5 w-5 transition-transform ${open ? "rotate-180" : ""}`} />
            </button>
          )}
        </div>
      </div>
      {expanded && (
        <ul className="open-in divide-y divide-raised border-t border-raised">
          {bad
            ? summary.problems.map((p) => (
                <li key={p.key} className="flex min-h-[48px] items-center justify-between gap-3 px-4 py-2">
                  <span className="text-body text-txt">{p.text}</span>
                  <span className="shrink-0 text-small text-txt2">{p.fix}</span>
                </li>
              ))
            : (containers.data?.data?.groups ?? []).flatMap((g) =>
                g.containers.map((c) => (
                  <li key={c.id} className="flex min-h-[40px] items-center justify-between gap-3 px-4 py-1 text-body">
                    <span className="text-txt">{c.display_name}</span>
                    <span className="text-small text-txt2">{c.status}</span>
                  </li>
                )),
              )}
        </ul>
      )}
    </section>
  );
}
