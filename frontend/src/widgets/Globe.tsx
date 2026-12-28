import { Globe2, MapPin, Pencil, Plus, Trash2, Users, X } from "lucide-react";
import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { usePlaceSearch, useTripMutations, useTrips } from "../api/hooks";
import { getJson } from "../api/client";
import type { PlaceHit, TripsData, Visit, VisitInput } from "../api/types";
import { Card, Skeleton } from "../components/Card";
import { IconButton } from "../components/IconButton";
import { whenLine, whereLine } from "../lib/places";

/**
 * Places visited, as pins on a 3D globe. Click a pin (or its chip) and the details open in place below the globe:
 * when, who came along, what we did, which town. Adding a place searches a city name, so Barcelona pins Barcelona and
 * not all of Spain. Dashboard only, never the kiosk: WebGL has no business on the always-on display.
 */
const GlobeScene = lazy(() => import("./GlobeScene"));

const INPUT =
  "h-10 min-w-0 w-full rounded-lg border border-ink-700 bg-ink-900 px-3 text-sm text-ink-200 placeholder:text-ink-500 focus:border-accent/60 focus:outline-none";
const BUTTON =
  "inline-flex h-10 items-center gap-1 rounded-lg border border-ink-700 px-3 text-sm text-ink-300 hover:border-accent/50 hover:text-ink-200 disabled:opacity-40";

/** True once the element is within a screen's reach, and it stays true: the globe is 600 kB nobody needs until they scroll to it. */
function useNear(el: HTMLElement | null): boolean {
  const [near, setNear] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (!el || near) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [el, near]);
  return near;
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

/**
 * The globe fills its column; the height follows the width so it stays a sphere, capped so it never dominates.
 * ResizeObserver reports the first size on observe, so there is no measuring pass of our own (and no WebGL where it
 * is missing, such as jsdom).
 */
function useBox() {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return { el, setEl, width, height: Math.round(Math.min(Math.max(width * 0.7, 260), 460)) };
}

const EMPTY: VisitInput = { place: "", region: null, country: "", country_code: null, lat: 0, lon: 0, started: null, ended: null, companions: "", notes: "" };

/** The top city for a typed name, or null (with a message set) when the lookup is down or finds nothing. */
async function lookupTop(query: string, setBusy: (b: boolean) => void, setProblem: (m: string | null) => void): Promise<PlaceHit | null> {
  setBusy(true);
  try {
    const res = await getJson<{ places: PlaceHit[]; error: string | null }>(`/api/trips/places?q=${encodeURIComponent(query.trim())}`);
    if (res.places[0]) return res.places[0];
    setProblem(res.error ?? `No city called "${query.trim()}" was found. Try the nearest bigger town, or enter the coordinates.`);
    return null;
  } catch (e) {
    setProblem(e instanceof Error ? e.message : "Place lookup failed. Enter the coordinates instead.");
    return null;
  } finally {
    setBusy(false);
  }
}

/** A spot clicked on the globe: the coordinates are known, the town is typed. */
export interface Spot {
  lat: number;
  lon: number;
  country: string | null;
}

function PlaceForm({ initial, spot, onDone, onCancel }: { initial?: Visit; spot?: Spot; onDone: (saved: Visit) => void; onCancel: () => void }) {
  const { add, update } = useTripMutations();
  const [form, setForm] = useState<VisitInput>(
    initial ? { ...initial } : spot ? { ...EMPTY, lat: spot.lat, lon: spot.lon, country: spot.country ?? "" } : EMPTY,
  );
  // as typed: "" is nothing yet, not the equator, and "-" is on the way to a number
  const [at, setAt] = useState(() => (initial || spot ? { lat: String(form.lat), lon: String(form.lon) } : { lat: "", lon: "" }));
  const lat = at.lat.trim() === "" ? NaN : Number(at.lat);
  const lon = at.lon.trim() === "" ? NaN : Number(at.lon);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<boolean>(!!initial);
  const [manual, setManual] = useState(!!spot);
  const [debounced, setDebounced] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 220);
    return () => clearTimeout(t);
  }, [query]);
  const search = usePlaceSearch(picked ? "" : debounced);
  const hits = search.data?.places ?? [];
  const pending = add.isPending || update.isPending || resolving;
  const error = problem ?? search.data?.error ?? (add.error ?? update.error)?.message ?? null;

  const pick = (h: PlaceHit) => {
    setForm((f) => ({ ...f, place: h.name, region: h.region, country: h.country, country_code: h.country_code, lat: h.lat, lon: h.lon }));
    setAt({ lat: String(h.lat), lon: String(h.lon) });
    setPicked(true);
    setQuery("");
  };
  const set = <K extends keyof VisitInput>(key: K, value: VisitInput[K]) => setForm((f) => ({ ...f, [key]: value }));
  const typedOnly = !picked && !manual && query.trim().length >= 2;
  const ready = typedOnly || (form.place.trim() && form.country.trim() && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (picked || manual));
  const save = (body: VisitInput) => {
    if (initial) update.mutate({ id: initial.id, ...body }, { onSuccess: (r) => onDone(r.visit) });
    else add.mutate(body, { onSuccess: (r) => onDone(r.visit) });
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || pending) return;
    setProblem(null);
    let body: VisitInput = { ...form, lat, lon, started: form.started || null, ended: form.ended || null };
    if (typedOnly) {
      // Enter or Add with a city typed but nothing clicked: take the top match, the way a search box would
      // the list may still be about what was typed a moment ago
      const top = (debounced === query.trim() ? hits[0] : null) ?? (await lookupTop(query, setResolving, setProblem));
      if (!top) {
        setManual(true);
        return;
      }
      pick(top);
      body = { ...body, place: top.name, region: top.region, country: top.country, country_code: top.country_code, lat: top.lat, lon: top.lon };
    }
    save(body);
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg border border-ink-700 bg-ink-900/60 p-3" aria-label={initial ? "Edit place" : "Add a place"}>
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-ink-200">{initial ? "Edit this place" : "Add a place"}</p>
        <IconButton label="Cancel" onClick={onCancel} className="text-ink-400 hover:bg-ink-800 hover:text-ink-200">
          <X size={16} />
        </IconButton>
      </div>
      {picked ? (
        <div className="flex items-center gap-2 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-sm text-ink-200">
          <MapPin size={14} className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate">{whereLine(form)}</span>
          <button type="button" onClick={() => setPicked(false)} className="h-10 rounded px-3 text-xs text-ink-400 hover:text-ink-200">
            Change
          </button>
        </div>
      ) : (
        <div className="relative">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={80}
            placeholder="City or town, like Barcelona"
            aria-label="Search for a city"
            className={INPUT}
          />
          {debounced.length >= 2 && (
            <ul className="mt-1 max-h-56 overflow-y-auto rounded-lg border border-ink-700 bg-ink-900 text-sm" role="listbox" aria-label="Matching places">
              {search.isPending && <li className="px-3 py-2 text-ink-500">Searching</li>}
              {!search.isPending && hits.length === 0 && (
                <li className="px-3 py-2 text-ink-500">No match. Try the nearest bigger town, or enter coordinates below.</li>
              )}
              {hits.map((h, i) => (
                <li key={`${h.name}-${h.lat}-${h.lon}-${i}`}>
                  <button type="button" onClick={() => pick(h)} className="flex h-10 w-full items-center gap-2 px-3 text-left text-ink-200 hover:bg-ink-800">
                    <MapPin size={14} className="shrink-0 text-ink-500" />
                    <span className="truncate">{whereLine({ place: h.name, region: h.region, country: h.country })}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" onClick={() => setManual((m) => !m)} className="mt-1 h-10 px-1 text-xs text-ink-500 hover:text-ink-300">
            {manual ? "Hide coordinates" : "Enter coordinates instead"}
          </button>
          {manual && spot && !form.place && <p className="mt-1 text-xs text-ink-400">Pin dropped on the globe. Name the town and country.</p>}
          {manual && (
            <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <input value={form.place} onChange={(e) => set("place", e.target.value)} placeholder="Town" aria-label="Town" className={INPUT} />
              <input value={form.country} onChange={(e) => set("country", e.target.value)} placeholder="Country" aria-label="Country" className={INPUT} />
              <input
                type="number"
                step="any"
                min={-90}
                max={90}
                value={at.lat}
                onChange={(e) => setAt({ ...at, lat: e.target.value })}
                placeholder="Latitude"
                aria-label="Latitude"
                className={INPUT}
              />
              <input
                type="number"
                step="any"
                min={-180}
                max={180}
                value={at.lon}
                onChange={(e) => setAt({ ...at, lon: e.target.value })}
                placeholder="Longitude"
                aria-label="Longitude"
                className={INPUT}
              />
            </div>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-ink-400">
          From
          <input type="date" value={form.started ?? ""} onChange={(e) => set("started", e.target.value || null)} className={`${INPUT} mt-1`} />
        </label>
        <label className="text-xs text-ink-400">
          To
          <input type="date" value={form.ended ?? ""} onChange={(e) => set("ended", e.target.value || null)} className={`${INPUT} mt-1`} />
        </label>
      </div>
      <input
        value={form.companions}
        onChange={(e) => set("companions", e.target.value)}
        maxLength={200}
        placeholder="Who came along"
        aria-label="Who came along"
        className={INPUT}
      />
      <textarea
        value={form.notes}
        onChange={(e) => set("notes", e.target.value)}
        maxLength={2000}
        rows={3}
        placeholder="What we did"
        aria-label="What we did"
        className="w-full rounded-lg border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-ink-200 placeholder:text-ink-500 focus:border-accent/60 focus:outline-none"
      />
      {error && (
        <p className="text-xs text-red-300" role="alert">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={BUTTON}>
          Cancel
        </button>
        <button type="submit" disabled={!ready || pending} className={`${BUTTON} border-accent/40 text-ink-100`}>
          {initial ? "Save" : "Add pin"}
        </button>
      </div>
    </form>
  );
}

function Detail({ visit, readOnly, onClose, onEdit }: { visit: Visit; readOnly: boolean; onClose: () => void; onEdit: () => void }) {
  const { remove } = useTripMutations();
  const [confirm, setConfirm] = useState(false);
  const when = whenLine(visit.started, visit.ended);
  return (
    <div className="rounded-lg border border-ink-700 bg-ink-900/60 p-3" data-testid="visit-detail">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-base font-semibold text-ink-100">{visit.place}</p>
          <p className="truncate text-xs text-ink-400">
            {[visit.region && visit.region !== visit.place ? visit.region : null, visit.country].filter(Boolean).join(", ")}
          </p>
        </div>
        <IconButton label="Close details" onClick={onClose} className="text-ink-400 hover:bg-ink-800 hover:text-ink-200">
          <X size={16} />
        </IconButton>
      </div>
      <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-ink-500">When</dt>
          <dd className="text-ink-200">{when || "Date not recorded"}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-500">Who</dt>
          <dd className="flex items-center gap-1 text-ink-200">
            <Users size={13} className="text-ink-500" /> {visit.companions || "Solo, or not recorded"}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-xs text-ink-500">What we did</dt>
          <dd className="whitespace-pre-wrap text-ink-200">{visit.notes || "Nothing written down yet."}</dd>
        </div>
      </dl>
      {remove.error && <p className="mt-2 text-xs text-red-300">Not removed: {remove.error.message}</p>}
      {!readOnly && (
        <div className="mt-3 flex justify-end gap-2">
          {confirm ? (
            <>
              <span className="self-center text-xs text-ink-400">Remove this pin?</span>
              <button type="button" onClick={() => setConfirm(false)} className={BUTTON}>
                Keep
              </button>
              <button type="button" onClick={() => remove.mutate(visit.id, { onSuccess: onClose })} className={`${BUTTON} border-red-500/40 text-red-200`}>
                <Trash2 size={14} /> Remove
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => setConfirm(true)} className={BUTTON} aria-label="Remove pin">
                <Trash2 size={14} />
              </button>
              <button type="button" onClick={onEdit} className={BUTTON}>
                <Pencil size={14} /> Edit
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Body({ data, readOnly }: { data: TripsData; readOnly: boolean }) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [mode, setMode] = useState<"view" | "add" | "edit">("view");
  const [spot, setSpot] = useState<Spot | undefined>(undefined);
  const [pulse, setPulse] = useState<number | null>(null);
  const { el, setEl, width, height } = useBox();
  const near = useNear(el);
  const reducedMotion = useReducedMotion();
  const selected = useMemo(() => data.visits.find((v) => v.id === selectedId) ?? null, [data.visits, selectedId]);
  const select = (id: number | null) => {
    setSelectedId(id);
    setMode("view");
  };
  const openAdd = (at?: Spot) => {
    setSelectedId(null);
    setSpot(at);
    setMode("add");
  };
  const saved = (v: Visit) => {
    setSelectedId(v.id);
    setMode("view");
    setPulse(v.id);
    setTimeout(() => setPulse(null), 260);
  };
  const countries = data.countries.length;
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between text-xs text-ink-400">
        <span>
          {data.places} {data.places === 1 ? "place" : "places"} in {countries} {countries === 1 ? "country" : "countries"}
        </span>
        <span className="hidden sm:inline">Drag to spin, scroll to zoom, click a pin{readOnly ? "" : ", or click a spot to add one"}</span>
      </div>
      <div ref={setEl} className="relative overflow-hidden rounded-lg" style={{ height }} data-testid="globe-box">
        {near && width > 0 && (
          <Suspense fallback={<Skeleton className="h-full w-full rounded-full" />}>
            <GlobeScene
              visits={data.visits}
              selectedId={selectedId}
              onSelect={select}
              onPick={(lat, lon, country) => !readOnly && openAdd({ lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4, country })}
              width={width}
              height={height}
              reducedMotion={reducedMotion}
            />
          </Suspense>
        )}
      </div>
      {data.visits.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Visited places">
          {data.visits.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                onClick={() => select(v.id === selectedId ? null : v.id)}
                aria-pressed={v.id === selectedId}
                className={`inline-flex h-10 items-center gap-1 rounded-full border px-3 text-sm ${pulse === v.id ? "confirm-pulse" : ""} ${
                  v.id === selectedId ? "border-accent/60 bg-accent/10 text-ink-100" : "border-ink-700 text-ink-300 hover:border-accent/40 hover:text-ink-200"
                }`}
              >
                <MapPin size={13} className={v.id === selectedId ? "text-accent" : "text-ink-500"} /> {v.place}
                {v.started && <span className="text-xs text-ink-500">{v.started.slice(0, 4)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {mode === "add" && <PlaceForm key={spot ? `${spot.lat},${spot.lon}` : "blank"} spot={spot} onDone={saved} onCancel={() => setMode("view")} />}
      {mode === "edit" && selected && <PlaceForm initial={selected} onDone={saved} onCancel={() => setMode("view")} />}
      {mode === "view" && selected && <Detail visit={selected} readOnly={readOnly} onClose={() => select(null)} onEdit={() => setMode("edit")} />}
      {mode === "view" && !selected && data.visits.length === 0 && <p className="text-sm text-ink-400">No pins yet. Add the first place you have been.</p>}
      {mode === "view" && !readOnly && (
        <div className="flex justify-end">
          <button type="button" onClick={() => openAdd()} className={BUTTON}>
            <Plus size={16} /> Add a place
          </button>
        </div>
      )}
    </div>
  );
}

export function GlobeWidget({ readOnly }: { readOnly: boolean }) {
  const q = useTrips();
  return (
    <Card title="Places" icon={<Globe2 size={16} />} query={q}>
      {(d) => <Body data={d} readOnly={readOnly} />}
    </Card>
  );
}
