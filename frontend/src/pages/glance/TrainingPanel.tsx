import type { OuraData } from "../../api/types";
import { Chip } from "../../components/Bars";
import { Figure } from "../../components/Stat";
import type { trainingGlance } from "../../lib/glance";
import type { ouraGlance } from "../../lib/oura";

/** The week in the gym, the ring in one row, the weight, and what today asks for. */
export function TrainingPanel({
  train,
  ring,
  verdict,
}: {
  train: NonNullable<ReturnType<typeof trainingGlance>>;
  ring: ReturnType<typeof ouraGlance>;
  verdict: OuraData["verdict"] | null;
}) {
  return (
    <div className="flex h-full flex-col justify-between">
      <div className="flex items-end justify-between">
        <Figure label="Sessions this week" className="text-5xl font-semibold text-ink-200 short:text-4xl" value={train.sessions} />
        <div className="text-right">
          <div className="text-2xl text-ink-200">{train.streak_weeks} wk streak</div>
          {train.risk === "at_risk" && <Chip tone="warn">streak at risk</Chip>}
          {train.risk === "lost" && <Chip tone="bad">streak lost</Chip>}
          {train.phase && (train.risk === "safe" || train.risk === "ok") && <div className="text-xs text-ink-400">{train.phase}</div>}
        </div>
      </div>
      {ring && (
        <div className="grid grid-cols-4 gap-2 short:hidden 2xl:hidden" aria-label="Oura summary">
          {[
            ["Readiness", ring.readiness == null ? "--" : String(ring.readiness), ring.synced ? "last night" : "not synced"],
            ["Sleep", ring.sleep == null ? "--" : String(ring.sleep), ring.slept],
            ["HRV", ring.hrv == null ? "--" : `${ring.hrv} ms`, ""],
            ["Resting HR", ring.rhr == null ? "--" : `${ring.rhr} bpm`, ""],
          ].map(([label, value, sub]) => (
            <div key={label} className="rounded-lg bg-ink-800/50 px-3 py-2">
              <div className="text-[11px] text-ink-400">{label}</div>
              <div className={`tabular whitespace-nowrap text-lg ${ring.synced ? "text-ink-200" : "text-ink-500"}`}>{value}</div>
              <div className="text-[11px] text-ink-500">{sub || "\u00a0"}</div>
            </div>
          ))}
        </div>
      )}
      {train.week && (
        <div className="grid grid-cols-7 gap-2">
          {train.week.map((d) => (
            <div
              key={d.date}
              className={`rounded-md py-3 text-center text-base short:py-2 ${d.done ? "bg-accent/25 text-accent" : d.today ? "border border-ink-500 text-ink-200" : d.future ? "bg-ink-800/40 text-ink-500" : "bg-ink-800/60 text-ink-500"}`}
            >
              {d.label}
            </div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-3 gap-3">
        <Figure label="Weight, 7 day avg" value={train.weight.avg7 !== null ? `${train.weight.avg7} lb` : "--"} />
        <Figure
          label="Weekly change"
          className={`text-2xl ${train.weight.on_track === false ? "text-amber-300" : "text-ink-200"}`}
          value={train.weight.weekly_change !== null ? `${train.weight.weekly_change > 0 ? "+" : ""}${train.weight.weekly_change} lb` : "--"}
        >
          {train.weight.target !== null && (
            <div className="text-xs text-ink-500">
              target {train.weight.target > 0 ? "+" : ""}
              {train.weight.target} lb/wk
            </div>
          )}
        </Figure>
        <div className="min-w-0" aria-label="Today's verdict">
          <div className="text-xs text-ink-400">Today</div>
          {verdict && verdict.verdict !== "unknown" ? (
            <>
              <div
                className={`truncate text-2xl ${verdict.verdict === "go" ? "text-accent" : verdict.verdict === "light" ? "text-amber-300" : verdict.verdict === "rest" ? "text-red-300" : "text-ink-200"}`}
              >
                {verdict.trained_today
                  ? "Trained"
                  : verdict.verdict === "go"
                    ? `Lift: ${verdict.session ?? "go"}`
                    : verdict.verdict === "light"
                      ? "Go light"
                      : "Rest"}
              </div>
              <div className="truncate text-xs text-ink-500" title={verdict.reason}>
                {verdict.factors.slice(0, 2).join(", ")}
              </div>
            </>
          ) : (
            <>
              <div className="text-2xl text-ink-200">{train.trained_today ? "Trained" : train.next ? train.next : "Rest"}</div>
              <div className={`text-xs ${train.weighed_today ? "text-ink-500" : "text-amber-300"}`}>
                {train.weighed_today ? "Weighed in" : "No weigh-in yet"}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
