import { CalendarDays, CloudSun, Film, Footprints, Globe2, Luggage, TrainFront, Video } from "lucide-react";
import { Suspense, lazy } from "react";
import { Link } from "react-router-dom";
import { share } from "../../lib/city";
import type { PublicConfig } from "../../api/types";
import { useCalendar, useCity, usePlans, usePlex, useSubway, useTransit, useWeather } from "../../api/hooks";
import { dayRows, freeLabel } from "../../lib/calendar";
import { useNow } from "../../lib/useNow";
import { ClassicIsland } from "../components/ClassicIsland";
import { SectionTitle, Status } from "../components/Bits";
import { Bars } from "../components/Charts";
import { Tile } from "../components/Tile";
import { readEnvelope } from "../lib/tile";
import { clock } from "../lib/words";
import { KIND_LABEL, homeLine, tripDates, tripHeadline } from "../../lib/plans";
import { formatDateOnly } from "../../lib/format";

const GlobeWidget = lazy(() => import("../../widgets/Globe").then((m) => ({ default: m.GlobeWidget })));
const BucketWidget = lazy(() => import("../../widgets/Bucket").then((m) => ({ default: m.BucketWidget })));
const RenewalsWidget = lazy(() => import("../../widgets/Renewals").then((m) => ({ default: m.RenewalsWidget })));
const CharacterWidget = lazy(() => import("../../widgets/Character").then((m) => ({ default: m.CharacterWidget })));
const TripWidget = lazy(() => import("../../widgets/Trip").then((m) => ({ default: m.TripWidget })));

const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-US", { weekday: "short", timeZone: "America/New_York" });

/** Life: the week's calendar, the forecast, both train boards, Plex, places and the bucket list. */
export function LifePage({ config, readOnly }: { config?: PublicConfig; readOnly: boolean }) {
  const now = useNow(60_000);
  const calendar = useCalendar(7);
  const weather = useWeather(config?.selected_location);
  const transit = useTransit();
  const subway = useSubway();
  const plex = usePlex();
  const plans = usePlans();
  const city = useCity(!readOnly);
  const cal = calendar.data?.data;
  const trip = plans.data?.data?.next ?? null;
  const tripRead = readEnvelope(plans, { now, empty: !trip });
  const wx = weather.data?.data;
  const tr = transit.data?.data;
  const sub = subway.data?.data;
  const px = plex.data?.data;
  const calRead = readEnvelope(calendar, { now });
  const wxRead = readEnvelope(weather, { now, empty: !wx?.current });
  const trRead = readEnvelope(transit, { now });
  const plexRead = readEnvelope(plex, { now });
  const playing = (px?.sessions ?? []).filter((s) => s.state === "playing");
  const daily = (wx?.daily ?? []).slice(0, 7).map((d, i) => ({ label: dayLabel(d.date), value: d.hi, current: i === 0 }));
  return (
    <div className="space-y-6 pt-2">
      <SectionTitle>Life</SectionTitle>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-start">
        {trip && (
          <Tile
            title="Trip"
            area="travel"
            icon={Luggage}
            state={tripRead.state}
            problem={tripRead.problem}
            updatedAt={tripRead.updatedAt}
            now={now}
            span={12}
            answer={tripHeadline(trip)}
            context={`${KIND_LABEL[trip.kind]}, ${tripDates(trip)}. ${
              trip.packing.total - trip.packing.packed === 0 ? "All packed." : `${trip.packing.total - trip.packing.packed} of ${trip.packing.total} to pack.`
            } ${trip.status === "away" || trip.back ? homeLine(trip) + "." : trip.depart || ""}`.trim()}
          >
            {trip.weather && trip.weather.daily.length > 0 && (
              <ul className="scroll-x mt-3 flex gap-2 overflow-x-auto" aria-label={`Weather in ${trip.place}`}>
                {trip.weather.daily.map((d) => (
                  <li key={d.date} className="min-w-[72px] shrink-0 rounded-control bg-raised px-2 py-1.5 text-center">
                    <p className="text-small text-txt2">{formatDateOnly(d.date, "EEE d")}</p>
                    <p className="text-body tabular-nums text-txt">
                      {d.hi === null ? "--" : `${Math.round(d.hi)}°`}
                      <span className="text-txt2"> / {d.lo === null ? "--" : `${Math.round(d.lo)}°`}</span>
                    </p>
                    <p className="truncate text-small text-txt2">{d.pop >= 40 ? `${d.pop}% rain` : d.label}</p>
                  </li>
                ))}
              </ul>
            )}
          </Tile>
        )}
        {!readOnly && city.data?.data && (
          <Link to="/city" className="tap-ack flex min-h-[56px] items-center gap-3 rounded-tile bg-surface px-4 py-3 hover:bg-raised/60 md:col-span-12">
            <Footprints aria-hidden className="h-5 w-5 text-txt2" />
            <span className="min-w-0">
              <span className="block text-body font-semibold text-txt">The city</span>
              <span className="block text-small text-txt2">
                {share(city.data.data.lit_total, city.data.data.blocks)} of Manhattan lit, {city.data.data.lit_week} new{" "}
                {city.data.data.lit_week === 1 ? "block" : "blocks"} this week
              </span>
            </span>
          </Link>
        )}
        <Tile
          title="This week"
          area="schedule"
          icon={CalendarDays}
          state={calRead.state}
          problem={calRead.problem}
          updatedAt={calRead.updatedAt}
          now={now}
          span={8}
          minHeight={200}
        >
          {cal && (
            <ol className="mt-2 divide-y divide-raised">
              {dayRows(cal.days, 7).map((row, i) =>
                row.kind === "free" ? (
                  <li key={`free-${i}`} className="py-2 text-body text-txt2">
                    {freeLabel(row)}
                  </li>
                ) : (
                  <li key={row.day.date} className="py-2">
                    <p className="text-small font-semibold text-txt2">{row.day.label}</p>
                    <ul className="mt-1 space-y-1">
                      {row.events.map((ev) => (
                        <li key={ev.id} className="flex items-baseline gap-2 text-body">
                          <span className="w-20 shrink-0 tabular-nums text-txt2">{ev.all_day ? "All day" : clock(ev.start)}</span>
                          <span className="min-w-0 flex-1 truncate text-txt">{ev.title}</span>
                          {ev.join_url && (
                            <a
                              href={ev.join_url}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`Join ${ev.title}`}
                              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control text-schedule"
                            >
                              <Video aria-hidden className="h-5 w-5" />
                            </a>
                          )}
                        </li>
                      ))}
                      {row.events.length === 0 && <li className="text-body text-txt2">Free</li>}
                    </ul>
                  </li>
                ),
              )}
            </ol>
          )}
        </Tile>
        <Tile
          title="Forecast"
          area="schedule"
          icon={CloudSun}
          state={wxRead.state}
          problem={wxRead.problem}
          updatedAt={wxRead.updatedAt}
          now={now}
          span={4}
          answer={wx?.current ? `${wx.current.temp ?? "--"}°` : undefined}
          context={
            wx?.current
              ? `${wx.current.label}. ${wx.daily?.[0] ? `High ${wx.daily[0].hi}°, low ${wx.daily[0].lo}°` : ""}${wx.alerts?.[0] ? `. ${wx.alerts[0].event}` : ""}`
              : undefined
          }
          chart={daily.length > 1 ? <Bars area="schedule" label="Daily high for the next seven days" unit="°" points={daily} /> : undefined}
        >
          {wx?.daily?.some((d) => d.pop >= 40) && (
            <p className="mt-2 text-small text-txt2">
              Rain likely{" "}
              {wx.daily
                .filter((d) => d.pop >= 40)
                .map((d) => dayLabel(d.date))
                .join(", ")}
              .
            </p>
          )}
        </Tile>
        <Tile
          title="Trains"
          area="schedule"
          icon={TrainFront}
          state={trRead.state}
          problem={trRead.problem ?? "Set the NJ Transit stations in .env."}
          updatedAt={trRead.updatedAt}
          now={now}
          span={6}
          minHeight={180}
        >
          {tr && (
            <div className="mt-2 grid grid-cols-2 gap-3 text-body">
              {(["outbound", "inbound"] as const).map((dir) => (
                <div key={dir}>
                  <p className="text-small text-txt2">{dir === "outbound" ? `${tr.from.name} to ${tr.to.name}` : `${tr.to.name} to ${tr.from.name}`}</p>
                  <ul className="mt-1 space-y-1">
                    {tr[dir]
                      .filter((d) => d.state !== "departed")
                      .slice(0, 4)
                      .map((d) => (
                        <li key={d.train_id} className="flex items-center justify-between gap-2 tabular-nums">
                          <span className="text-txt">{clock(d.departs)}</span>
                          {d.state === "delayed" ? (
                            <Status level="warning">{d.delay_min} min late</Status>
                          ) : d.state === "cancelled" ? (
                            <Status level="urgent">Cancelled</Status>
                          ) : (
                            <span className="text-small text-txt2">{d.track ? `track ${d.track}` : "on time"}</span>
                          )}
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
          {sub && sub.alerts.length > 0 && (
            <ul className="mt-3 space-y-1 text-small text-txt2">
              {sub.alerts.slice(0, 3).map((a, i) => (
                <li key={i}>
                  <Status level={a.disruption ? "warning" : "info"}>{a.routes.join("/")}</Status> {a.header}
                </li>
              ))}
            </ul>
          )}
        </Tile>
        <Tile
          title="Plex"
          area="travel"
          icon={Film}
          state={plexRead.state}
          problem={plexRead.problem}
          updatedAt={plexRead.updatedAt}
          now={now}
          span={6}
          answer={playing[0] ? playing[0].title : px?.server.online ? "Nothing playing" : "Server offline"}
          context={
            playing[0]
              ? `${playing[0].subtitle ?? ""}${playing[0].user ? ` for ${playing[0].user}` : ""}`
              : px?.on_deck?.[0]
                ? `Up next: ${px.on_deck[0].title}`
                : undefined
          }
        >
          {px && px.on_deck.length > 0 && (
            <ul className="mt-3 flex gap-2 overflow-x-auto scroll-x" aria-label="On deck" tabIndex={0}>
              {px.on_deck.slice(0, 6).map((it) => (
                <li key={it.rating_key} className="w-20 shrink-0">
                  {it.thumb ? (
                    <img
                      src={it.thumb}
                      alt=""
                      className="h-28 w-20 rounded-control bg-raised object-cover"
                      loading="lazy"
                      onError={(e) => {
                        e.currentTarget.style.visibility = "hidden";
                      }}
                    />
                  ) : (
                    <div className="h-28 w-20 rounded-control bg-raised" />
                  )}
                  <p className="mt-1 truncate text-small text-txt2">{it.title}</p>
                </li>
              ))}
            </ul>
          )}
        </Tile>
      </div>
      <section aria-labelledby="places-title">
        <SectionTitle id="places-title" note={<Globe2 aria-hidden className="inline h-4 w-4" />}>
          Trips, places and the list
        </SectionTitle>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <ClassicIsland>
            <Suspense fallback={<div className="placeholder m-4 h-64" aria-hidden />}>
              <TripWidget readOnly={readOnly} />
            </Suspense>
          </ClassicIsland>
          <ClassicIsland>
            <Suspense fallback={<div className="placeholder m-4 h-64" aria-hidden />}>
              <GlobeWidget readOnly={readOnly} />
            </Suspense>
          </ClassicIsland>
          <ClassicIsland>
            <Suspense fallback={<div className="placeholder m-4 h-64" aria-hidden />}>
              <BucketWidget readOnly={readOnly} />
            </Suspense>
          </ClassicIsland>
          <ClassicIsland>
            <Suspense fallback={<div className="placeholder m-4 h-64" aria-hidden />}>
              <RenewalsWidget readOnly={readOnly} />
            </Suspense>
          </ClassicIsland>
          <ClassicIsland>
            <Suspense fallback={<div className="placeholder m-4 h-64" aria-hidden />}>
              <CharacterWidget />
            </Suspense>
          </ClassicIsland>
        </div>
      </section>
    </div>
  );
}
