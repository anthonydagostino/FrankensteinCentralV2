import { Activity, BedDouble, Dumbbell, ExternalLink, Scale } from "lucide-react";
import { Link } from "react-router-dom";
import { useOura, useTraining, useWithings } from "../../api/hooks";
import { useNow } from "../../lib/useNow";
import { LinkButton } from "../components/Button";
import { SectionTitle } from "../components/Bits";
import { Bars, Trend } from "../components/Charts";
import { Tile } from "../components/Tile";
import { sleepGlance, weightGlance, workoutGlance } from "../lib/home";
import { readEnvelope, type TileState } from "../lib/tile";

const raise = (s: TileState, warn: boolean): TileState => (warn && (s === "normal" || s === "stale") ? "warning" : s);

/** Health: the workout and the week, sleep and readiness with a two-week trend, weight over 90 days and the scale's composition. */
export function HealthPage() {
  const now = useNow(60_000);
  const training = useTraining();
  const oura = useOura();
  const withings = useWithings();
  const tr = training.data?.data;
  const ou = oura.data?.data;
  const wi = withings.data?.data;
  const workout = workoutGlance(tr, ou);
  const sleep = sleepGlance(ou);
  const weight = weightGlance(wi, tr);
  const workoutRead = readEnvelope(tr || !ou ? training : oura, { now, empty: !workout });
  const sleepRead = readEnvelope(oura, { now, empty: !sleep });
  const weightRead = readEnvelope(wi || !tr ? withings : training, { now, empty: !weight });
  const readinessSeries = (ou?.series ?? []).slice(-14).map((p) => ({ x: p.day, y: p.readiness_score }));
  const sleepBars = (ou?.series ?? []).slice(-7).map((p, i, arr) => ({
    label: new Date(`${p.day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }),
    value: p.total_sleep_min === null ? null : Math.round((p.total_sleep_min / 60) * 10) / 10,
    current: i === arr.length - 1,
  }));
  const nights = sleepBars.flatMap((b) => (b.value === null ? [] : [b.value]));
  const weightSeries = (wi?.series ?? []).slice(-90).map((p) => ({ x: p.date, y: p.trend_lb ?? p.weight_lb }));
  const lifts = tr?.top_lifts ?? [];
  return (
    <div className="space-y-6 pt-2">
      <SectionTitle note={tr?.phase.name ? `${tr.phase.name}${tr.phase.week ? `, week ${tr.phase.week}` : ""}${tr.phase.deload ? ", deload" : ""}` : undefined}>
        Health
      </SectionTitle>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
        <Tile
          title="Workout"
          area="health"
          icon={Dumbbell}
          state={raise(workoutRead.state, !!workout?.atRisk)}
          problem={workoutRead.problem ?? "Connect Lock-In to see sessions."}
          updatedAt={workoutRead.updatedAt}
          now={now}
          span={6}
          tinted
          answer={workout?.answer}
          context={
            workout
              ? [
                  workout.reason,
                  workout.load ?? (tr ? `${tr.sessions_this_week} of ${tr.sessions_planned} sessions this week` : null),
                  workout.streak ? `${workout.streak} day streak` : null,
                ]
                  .filter(Boolean)
                  .join(". ")
              : undefined
          }
          chart={
            workout?.week ? (
              <ol className="flex gap-1" aria-label={`${workout.week.filter((d) => d.done).length} of ${workout.week.length} sessions this week`}>
                {workout.week.map((d) => (
                  <li
                    key={d.date}
                    className={`flex h-10 flex-1 items-center justify-center rounded-control text-small font-semibold ${d.done ? "bg-health text-onfill" : d.today ? "bg-raised text-txt ring-2 ring-health" : "bg-raised text-txt2"}`}
                  >
                    {d.label.slice(0, 2)}
                  </li>
                ))}
              </ol>
            ) : undefined
          }
          action={
            tr?.public_url ? (
              <LinkButton to={tr.public_url} external icon={ExternalLink}>
                Open Lock-In
              </LinkButton>
            ) : undefined
          }
        />
        <Tile
          title="Sleep and readiness"
          area="health"
          icon={BedDouble}
          state={raise(sleepRead.state, !!sleep?.warn)}
          problem={sleepRead.problem ?? "Connect the Oura ring in Settings."}
          updatedAt={sleepRead.updatedAt}
          now={now}
          span={6}
          answer={sleep?.answer}
          context={sleep?.context}
          chart={
            readinessSeries.length > 1 ? (
              <>
                <Trend area="health" label="Readiness over the last 14 days" points={readinessSeries} band={[70, 100]} />
                <p className="mt-1 text-small text-txt2">Readiness over two weeks. The band is 70 and up.</p>
              </>
            ) : undefined
          }
        />
        <Tile
          title="Weight"
          area="health"
          icon={Scale}
          state={raise(weightRead.state, !!weight?.warn)}
          problem={weightRead.problem ?? "Connect the Withings scale in Settings."}
          updatedAt={weightRead.updatedAt}
          now={now}
          span={6}
          answer={weight?.answer}
          context={[
            weight?.context,
            wi?.latest?.weight_lb
              ? `Last weigh-in ${wi.latest.weight_lb} lb${wi.days_since_weigh_in === null ? "" : wi.days_since_weigh_in === 0 ? " today" : wi.days_since_weigh_in === 1 ? " yesterday" : `, ${wi.days_since_weigh_in} days ago`}`
              : null,
          ]
            .filter(Boolean)
            .join(". ")}
          chart={
            weightSeries.length > 1 ? (
              <>
                <Trend area="health" label="Trend weight over 90 days" points={weightSeries} unit="" height={80} />
                <p className="mt-1 text-small text-txt2">
                  {wi?.change_30d_lb !== null && wi?.change_30d_lb !== undefined
                    ? Math.abs(wi.change_30d_lb) < 0.05
                      ? "Flat over 30 days."
                      : `${wi.change_30d_lb > 0 ? "Up" : "Down"} ${Math.abs(wi.change_30d_lb).toFixed(1)} lb over 30 days.`
                    : "Trend weight, not single weigh-ins."}
                </p>
              </>
            ) : undefined
          }
          action={<LinkButton to="/fitness">Fitness detail</LinkButton>}
        />
        <Tile
          title="Sleep this week"
          area="health"
          icon={Activity}
          state={sleepRead.state}
          problem={sleepRead.problem}
          updatedAt={sleepRead.updatedAt}
          now={now}
          span={6}
          answer={
            nights.length ? `${(nights.reduce((a, b) => a + b, 0) / nights.length).toFixed(1)} h a night` : sleepBars.length ? "No sleep logged" : undefined
          }
          context="Average over the last seven nights."
          chart={sleepBars.length > 1 ? <Bars area="health" label="Hours of sleep per night, last seven nights" points={sleepBars} unit="h" /> : undefined}
        />
      </div>
      {wi?.latest && (
        <section aria-labelledby="scale-title" className="rounded-tile bg-surface p-4">
          <h2 id="scale-title" className="text-body font-semibold">
            Scale
          </h2>
          <dl className="mt-2 grid grid-cols-2 gap-3 text-body sm:grid-cols-4">
            <div>
              <dt className="text-small text-txt2">Body fat</dt>
              <dd className="tabular-nums">{wi.latest.fat_pct !== null ? `${wi.latest.fat_pct}%` : "unknown"}</dd>
            </div>
            <div>
              <dt className="text-small text-txt2">Fat, 7 day average</dt>
              <dd className="tabular-nums">{wi.fat_avg7_pct !== null ? `${wi.fat_avg7_pct}%` : "unknown"}</dd>
            </div>
            <div>
              <dt className="text-small text-txt2">90 day change</dt>
              <dd className="tabular-nums">{wi.change_90d_lb !== null ? `${wi.change_90d_lb > 0 ? "+" : ""}${wi.change_90d_lb} lb` : "unknown"}</dd>
            </div>
            <div>
              <dt className="text-small text-txt2">Weigh-ins in {wi.series_days} days</dt>
              <dd className="tabular-nums">{wi.weigh_ins}</dd>
            </div>
          </dl>
        </section>
      )}
      {lifts.length > 0 && (
        <section aria-labelledby="lifts-title" className="rounded-tile bg-surface p-4">
          <h2 id="lifts-title" className="text-body font-semibold">
            Best lifts
          </h2>
          <ul className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {lifts.map((l) => (
              <li key={l.key} className="text-body">
                <p className="text-small text-txt2">{l.label}</p>
                <p className="tabular-nums text-txt">
                  {l.weight} lb x {l.reps}
                </p>
              </li>
            ))}
          </ul>
          <Link to="/fitness/strength" className="mt-3 inline-flex min-h-[44px] items-center text-body text-health">
            Strength over time
          </Link>
        </section>
      )}
    </div>
  );
}
