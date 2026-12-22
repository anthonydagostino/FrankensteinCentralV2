import type { ContainersData, ProbesData, VaultData } from "../../api/types";

interface Problem {
  key: string;
  text: string;
  fix: string;
}

/** The systems, as one line when all is well and as the exact failures when not. */
export function systemsSummary(
  containers: ContainersData | null | undefined,
  vault: VaultData | null | undefined,
  probes: ProbesData | null | undefined,
): { line: string; problems: Problem[]; total: number } {
  const problems: Problem[] = [];
  let total = 0;
  if (containers) {
    total += containers.summary.total;
    for (const g of containers.groups) {
      for (const c of g.containers) {
        if (c.state === "running" && c.health !== "unhealthy") continue;
        const what =
          c.state === "exited"
            ? `stopped${c.exit_code ? ` with code ${c.exit_code}` : ""}`
            : c.state === "restarting"
              ? "keeps restarting"
              : c.health === "unhealthy"
                ? "is failing its health check"
                : c.state;
        problems.push({ key: `c:${c.id}`, text: `${c.display_name} ${what}`, fix: c.state === "running" ? "Check its logs" : "Restart it" });
      }
    }
  }
  if (vault) {
    total += 1;
    if (!vault.online) problems.push({ key: "vault", text: "Vaultwarden is offline", fix: vault.error ?? "Check the container" });
    else if (vault.backup && vault.backup.available && (vault.backup.age_hours ?? 0) > 48)
      problems.push({ key: "vault-backup", text: `Vault backup is ${Math.round((vault.backup.age_hours ?? 0) / 24)} days old`, fix: "Run the backup" });
  }
  if (probes) {
    for (const p of probes.probes) {
      total += 1;
      if (!p.ok) problems.push({ key: `p:${p.name}`, text: `${p.name} is not answering`, fix: p.error ?? "Check the service" });
    }
  }
  const line = problems.length === 0 ? `All ${total} services running` : `${problems.length} of ${total} services need a look`;
  return { line, problems, total };
}
