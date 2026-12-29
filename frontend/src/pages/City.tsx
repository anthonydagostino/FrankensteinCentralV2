import { Search } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useCity, useLightBlock, usePlaces, useStreets } from "../api/hooks";
import type { CityData } from "../api/types";
import { ErrorState, Skeleton } from "../components/Card";
import { litDays, share, type Place, type Streets } from "../lib/city";
import { formatDateOnly } from "../lib/format";
import { PANEL_CLASS } from "../lib/ui";
import { useNow } from "../lib/useNow";
import { CityMap } from "./city/CityMap";
import { GROUP_COLORS } from "./city/labels";
import { PhoneSetup } from "./city/PhoneSetup";

const FIELD =
  "h-11 rounded-lg border border-ink-700 bg-ink-900 text-base text-ink-100 placeholder:text-ink-400 focus:border-accent/60 focus:outline-none sm:text-sm";
const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);

const NONE: Place[] = [];

function Figures({ data }: { data: CityData }) {
  const started = data.hoods.filter((h) => h.lit > 0).length;
  const figures = [
    ["Lit", share(data.lit_total, data.blocks), "of Manhattan"],
    ["Blocks", data.lit_total.toLocaleString("en-US"), `of ${data.blocks.toLocaleString("en-US")}`],
    ["New this week", data.lit_week.toLocaleString("en-US"), data.lit_week === 1 ? "block" : "blocks"],
    ["Neighborhoods", String(started), `of ${data.hoods.length} started`],
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {figures.map(([label, value, detail], i) => (
        <div key={label} className={`${PANEL_CLASS} rise-in px-4 py-3`} style={{ animationDelay: `${i * 60}ms` }}>
          <dt className="text-xs text-ink-300">{label}</dt>
          <dd className="tabular mt-1 text-2xl font-semibold tracking-tight text-ink-100">{value}</dd>
          <dd className="text-xs text-ink-300">{detail}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The picked block, and the way to light one walked before the phone was watching. */
function Picked({ data, streets, block, place, litOn }: { data: CityData; streets: Streets; block: number | null; place: Place | null; litOn?: string }) {
  const light = useLightBlock();
  if (block === null)
    return (
      <p className="flex min-h-[44px] items-center text-sm text-ink-300">Zoom in for street names and places. Tap a block to light one you walked before.</p>
    );
  const hood = data.hoods[streets.hood[block]];
  return (
    <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-3">
      <p className="min-w-0 text-sm text-ink-300" aria-live="polite">
        {place && (
          <span className="block">
            <span className="font-semibold text-ink-100">{place.name}</span>, {place.note}
          </span>
        )}
        <span className={place ? "" : "font-semibold text-ink-100"}>{streets.street(block)}</span>, {hood?.name}.{" "}
        {litOn ? `Lit ${formatDateOnly(litOn, "MMM d, yyyy")}.` : "Still dark."}
        {light.isError && <span className="text-red-300"> That did not save.</span>}
      </p>
      <button
        type="button"
        disabled={light.isPending}
        onClick={() => light.mutate({ block, lit: !litOn })}
        className={`tap-ack h-10 rounded-lg border px-3 text-sm ${litOn ? "border-ink-700 text-ink-300 hover:bg-ink-700" : "border-amber-400/60 text-amber-200 hover:bg-amber-400/10"}`}
      >
        {litOn ? "Turn it dark" : "I walked this"}
      </button>
    </div>
  );
}

function Hoods({ data, hood, onHood }: { data: CityData; hood: number | null; onHood: (h: number | null) => void }) {
  const [search, setSearch] = useState("");
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.hoods
      .map((h, i) => ({ ...h, i }))
      .filter((h) => !q || h.name.toLowerCase().includes(q))
      .sort((a, b) => b.lit / b.blocks - a.lit / a.blocks || a.name.localeCompare(b.name));
  }, [data, search]);
  return (
    <section aria-label="Neighborhoods" className={`${PANEL_CLASS} flex min-h-0 flex-col p-3 lg:h-[72vh]`}>
      <h2 className="text-base font-semibold text-ink-200">Neighborhoods</h2>
      <div className="mt-2 flex gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Find a neighborhood</span>
          <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-3.5 text-ink-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find one" className={`${FIELD} w-full pl-9 pr-2`} />
        </label>
      </div>
      <ul className="scrollbar-thin mt-2 max-h-[60vh] min-h-0 flex-1 overflow-y-auto lg:max-h-none">
        {rows.map((h) => (
          <li key={h.i}>
            <button
              type="button"
              aria-pressed={hood === h.i}
              onClick={() => onHood(hood === h.i ? null : h.i)}
              className={`tap-ack block min-h-[48px] w-full rounded-lg px-2 py-1.5 text-left hover:bg-ink-700 ${hood === h.i ? "bg-ink-700" : ""}`}
            >
              <span className="flex items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0 truncate text-ink-200">{h.name}</span>
                <span className="tabular shrink-0 text-ink-300">{share(h.lit, h.blocks)}</span>
              </span>
              <span aria-hidden className="mt-1 block h-1 overflow-hidden rounded-full bg-ink-700">
                <span className="block h-full rounded-full bg-amber-400" style={{ width: `${(h.lit / h.blocks) * 100}%` }} />
              </span>
            </button>
          </li>
        ))}
        {rows.length === 0 && <li className="px-2 py-3 text-sm text-ink-300">No neighborhood by that name.</li>}
      </ul>
    </section>
  );
}

/** The city: Manhattan starts dark, and every block walked lights up for good. */
export function CityPage() {
  const city = useCity();
  const data = city.data?.data ?? null;
  const streets = useStreets(data?.map);
  const [hood, setHood] = useState<number | null>(null);
  const map = useRef<HTMLElement>(null);
  const goTo = (h: number | null) => {
    setHood(h);
    // on a phone the list is below the map
    if (h !== null) map.current?.scrollIntoView?.({ block: "nearest" });
  };
  const [{ block, place }, setPicked] = useState<{ block: number | null; place: Place | null }>({ block: null, place: null });
  const places = usePlaces(data?.map);
  const lit = useMemo(() => (data ? litDays(data) : new Map<number, string>()), [data]);
  const names = useMemo(() => data?.hoods.map((h) => h.name) ?? [], [data]);
  const now = useNow(60_000);
  const week = day(new Date(now.getTime() - 6 * 86_400_000));
  const failed = city.isError || streets.isError;
  return (
    <main className="mx-auto max-w-[1600px] space-y-4 p-4">
      <h1 className="text-xl font-semibold text-ink-100">The city</h1>
      {failed && !(data && streets.data) ? (
        <ErrorState
          message={String((city.error ?? streets.error)?.message ?? "The map did not load")}
          onRetry={() => void (city.isError ? city : streets).refetch()}
        />
      ) : !data ? (
        <Skeleton className="h-[72vh]" />
      ) : (
        <>
          <Figures data={data} />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <section ref={map} aria-label="Map" className={`${PANEL_CLASS} flex scroll-mt-20 flex-col gap-3 p-3 lg:h-[72vh]`}>
              <div className="h-[56vh] min-h-0 lg:h-auto lg:flex-1">
                {streets.data ? (
                  <CityMap
                    streets={streets.data}
                    lit={lit}
                    freshSince={week}
                    hoodNames={names}
                    hood={hood}
                    picked={block}
                    places={places.data ?? NONE}
                    place={place}
                    onPick={(b, p) => setPicked({ block: b, place: p })}
                  />
                ) : (
                  <Skeleton className="h-full" />
                )}
              </div>
              {streets.data && (
                <Picked key={block} data={data} streets={streets.data} block={block} place={place} litOn={block === null ? undefined : lit.get(block)} />
              )}
              <p className="flex flex-wrap gap-x-4 text-xs text-ink-300">
                <span>
                  <span aria-hidden className="mr-1.5 inline-block h-1 w-4 rounded bg-amber-500 align-middle" />
                  Walked
                </span>
                <span>
                  <span aria-hidden className="mr-1.5 inline-block h-1 w-4 rounded bg-amber-100 align-middle" />
                  In the last seven days
                </span>
                {GROUP_COLORS.map(([name, color]) => (
                  <span key={name}>
                    <span aria-hidden className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: color }} />
                    {name}
                  </span>
                ))}
                <span>Streets © OpenStreetMap contributors, Overture Maps. Neighborhoods and restaurants: NYC Open Data</span>
              </p>
            </section>
            <Hoods data={data} hood={hood} onHood={goTo} />
          </div>
          <PhoneSetup tracker={data.tracker} />
        </>
      )}
    </main>
  );
}
