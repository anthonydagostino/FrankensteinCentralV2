import { Chip } from "../../components/Bars";
import { formatTime } from "../../lib/format";
import { routeColor, type subwayGlance, type SubwayRow, type transitGlance, type TransitRow } from "../../lib/glance";
import { Empty } from "./Panel";

/** One direction of the train board: departure time, minutes away, status, and whether it runs through. */
function TrainBoard({ heading, rows }: { heading: string; rows: TransitRow[] }) {
  return (
    <div className="flex min-h-0 flex-col">
      <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-500">{heading}</div>
      {rows.length === 0 ? (
        <Empty text="No trains in the next few hours" />
      ) : (
        <ul className="space-y-1.5">
          {rows.map((r) => (
            <li
              key={r.train_id}
              className={`rounded-lg px-3 py-1.5 short:py-1 short:[&:nth-child(n+4)]:hidden ${r.state === "cancelled" ? "bg-ink-800/30 text-ink-500" : "bg-ink-800/50"}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`tabular whitespace-nowrap text-lg ${r.state === "cancelled" ? "line-through" : "text-ink-200"}`}>
                  {formatTime(r.departs)}
                </span>
                <Chip tone={r.tone}>{r.label}</Chip>
              </div>
              <div className="truncate text-xs text-ink-400">
                {r.state === "cancelled" ? "" : r.minutes === 0 ? "now · " : `in ${r.minutes} min · `}
                {r.direct ? "Direct" : r.via ? `via ${r.via}` : r.destination}
                {r.track ? ` · Track ${r.track}` : ""}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One line per direction: the sign label, then the next trains as line bullets with minutes until they arrive. */
function SubwayRows({ stations, large }: { stations: SubwayRow[]; large?: boolean }) {
  return (
    <ul className={large ? "space-y-3" : "space-y-1.5"} aria-label="Subway">
      {stations.map((st) => (
        <li key={st.id} className="rounded-lg bg-ink-800/50 px-3 py-2">
          <div className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-500">
            <span className="truncate">{st.name}</span>
            <span className="flex gap-1">
              {st.routes.map((r) => (
                <span key={r} className={`grid h-4 w-4 place-items-center rounded-full text-[10px] font-bold ${routeColor(r)}`}>
                  {r}
                </span>
              ))}
            </span>
            <span className="ml-auto font-normal normal-case tracking-normal">next trains, minutes away</span>
          </div>
          <div className={`flex flex-col ${large ? "gap-2" : "gap-1"}`}>
            {st.directions.map((d) => (
              <div key={d.label} className="flex min-w-0 items-center gap-3">
                <span className={`shrink-0 truncate ${large ? "w-28 text-base" : "w-20 text-sm"} text-ink-400`}>{d.label}</span>
                {d.arrivals.length === 0 ? (
                  <span className="text-xs text-ink-500">none in the next 45 min</span>
                ) : (
                  d.arrivals.map((a, i) => (
                    <span key={`${a.route}-${i}`} className="inline-flex items-baseline gap-1 whitespace-nowrap">
                      <span
                        className={`grid ${large ? "h-7 w-7 text-sm" : "h-5 w-5 text-[11px]"} translate-y-0.5 place-items-center rounded-full font-bold ${routeColor(a.route)}`}
                      >
                        {a.route}
                      </span>
                      <span className={`tabular ${large ? "text-xl" : "text-base"} text-ink-200`}>{a.minutes === 0 ? "now" : a.minutes}</span>
                      {a.minutes > 0 && <span className="text-xs text-ink-500">min</span>}
                    </span>
                  ))
                )}
              </div>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The rail board above the subway board; either one alone takes the whole panel. */
export function TrainsPanel({ trains, metro }: { trains: ReturnType<typeof transitGlance>; metro: ReturnType<typeof subwayGlance> }) {
  return (
    <div className="flex h-full flex-col gap-3">
      {trains && (
        <div className={`grid grid-cols-2 gap-4 ${metro ? "min-h-0 flex-1 overflow-hidden" : "h-full"}`}>
          <TrainBoard heading={`${trains.from} to ${trains.to}`} rows={trains.outbound} />
          <TrainBoard heading={`${trains.to} to ${trains.from}`} rows={trains.inbound} />
        </div>
      )}
      {metro && (
        <div className={trains ? "shrink-0" : "min-h-0 flex-1"}>
          <SubwayRows stations={metro.stations} large={!trains} />
          {metro.disruptions > 0 && (
            <div
              className="mt-1.5 truncate text-xs text-amber-300"
              title={metro.alerts
                .filter((a) => a.disruption)
                .map((a) => a.header)
                .join("\n")}
            >
              {metro.alerts.find((a) => a.disruption)?.header}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
