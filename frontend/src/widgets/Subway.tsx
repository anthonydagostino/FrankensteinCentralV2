import { TrainTrack } from "lucide-react";
import { useSubway } from "../api/hooks";
import type { SubwayData } from "../api/types";
import { Card } from "../components/Card";
import { useClock } from "../lib/useNow";
import { routeColor, subwayGlance } from "../lib/glance";

const Bullet = ({ route, size = "h-6 w-6 text-xs" }: { route: string; size?: string }) => (
  <span className={`grid ${size} place-items-center rounded-full font-bold ${routeColor(route)}`}>{route}</span>
);

/** Next arrivals at the watched stations, both directions, and active alerts on their lines. */
export function SubwayWidget() {
  const q = useSubway();
  const now = useClock(30_000);
  return (
    <Card<SubwayData> title="Subway" icon={<TrainTrack size={16} />} query={q}>
      {(data) => {
        const view = subwayGlance(data, now, 4);
        if (!view || view.stations.length === 0) return <p className="text-sm text-ink-500">No stations: set MTA_STOPS in .env</p>;
        return (
          <div className="space-y-3">
            {view.stations.map((st) => (
              <div key={st.id} className="rounded-lg bg-ink-800/50 p-3">
                <div className="mb-2 flex items-center gap-2">
                  <span className="text-sm font-semibold text-ink-200">{st.name}</span>
                  <span className="flex gap-1">
                    {st.routes.map((r) => (
                      <Bullet key={r} route={r} size="h-4 w-4 text-[10px]" />
                    ))}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {st.directions.map((d) => (
                    <div key={d.label} className="flex items-center gap-2 text-sm">
                      <span className="w-24 shrink-0 truncate text-ink-400">{d.label}</span>
                      {d.arrivals.length === 0 ? (
                        <span className="text-xs text-ink-500">none in the next 45 min</span>
                      ) : (
                        d.arrivals.map((a, i) => (
                          <span key={`${a.route}-${i}`} className="inline-flex items-center gap-1">
                            <Bullet route={a.route} />
                            <span className="tabular text-ink-200">{a.minutes === 0 ? "now" : `${a.minutes}`}</span>
                          </span>
                        ))
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {view.alerts.length > 0 && (
              <ul className="space-y-1.5" aria-label="Subway alerts">
                {view.alerts.map((a, i) => (
                  <li
                    key={`${a.header.slice(0, 20)}-${i}`}
                    className={`flex items-start gap-2 rounded-lg border px-3 py-1.5 text-xs ${a.disruption ? "border-amber-500/40 bg-amber-500/10 text-amber-100" : "border-ink-700 bg-ink-800/40 text-ink-300"}`}
                  >
                    <span className="flex shrink-0 gap-1 pt-0.5">
                      {a.routes.map((r) => (
                        <Bullet key={r} route={r} size="h-4 w-4 text-[10px]" />
                      ))}
                    </span>
                    <span>
                      {a.kind && <span className="mr-1 font-semibold">{a.kind}:</span>}
                      {a.header}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      }}
    </Card>
  );
}
