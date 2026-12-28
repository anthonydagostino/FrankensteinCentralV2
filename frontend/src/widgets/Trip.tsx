import { Check, Luggage, MapPin, Pencil, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { usePlaceSearch, usePlanMutations, usePlans } from "../api/hooks";
import type { PlaceHit, PlannedTrip, PlansData, TripInput, TripItem, TripKind, TripWeather } from "../api/types";
import { Card } from "../components/Card";
import { IconButton } from "../components/IconButton";
import { formatDateOnly } from "../lib/format";
import { whereLine } from "../lib/places";
import { KIND_LABEL, homeLine, tripDates, tripHeadline, wherePart } from "../lib/plans";

const INPUT =
  "h-10 min-w-0 w-full rounded-lg border border-ink-700 bg-ink-900 px-3 text-sm text-ink-200 placeholder:text-ink-500 focus:border-accent/60 focus:outline-none";
const BUTTON =
  "inline-flex h-10 items-center gap-1 rounded-lg border border-ink-700 px-3 text-sm text-ink-300 hover:border-accent/50 hover:text-ink-200 disabled:opacity-40";

/**
 * The next planned trip: countdown, the forecast there, the packing list, and the way home. Adding a trip here is
 * what switches the mode (work trip, weekend away, vacation) on its own on the first morning.
 */
export function TripWidget({ readOnly = false }: { readOnly?: boolean }) {
  const q = usePlans();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<PlannedTrip | null>(null);
  return (
    <Card
      title="Trip"
      icon={<Luggage size={16} />}
      query={q}
      actions={
        !readOnly &&
        !adding &&
        !editing && (
          <IconButton label="Plan a trip" onClick={() => setAdding(true)}>
            <Plus size={16} />
          </IconButton>
        )
      }
    >
      {(d) => <Body data={d} readOnly={readOnly} adding={adding} editing={editing} setAdding={setAdding} setEditing={setEditing} />}
    </Card>
  );
}

function Body({
  data,
  readOnly,
  adding,
  editing,
  setAdding,
  setEditing,
}: {
  data: PlansData;
  readOnly: boolean;
  adding: boolean;
  editing: PlannedTrip | null;
  setAdding: (v: boolean) => void;
  setEditing: (t: PlannedTrip | null) => void;
}) {
  const next = data.next;
  const later = data.trips.filter((t) => t.status !== "past" && t.id !== next?.id);
  return (
    <>
      {adding || editing ? (
        <TripForm
          initial={editing}
          onDone={() => {
            setAdding(false);
            setEditing(null);
          }}
        />
      ) : next ? (
        <NextTrip trip={next} readOnly={readOnly} onEdit={() => setEditing(next)} />
      ) : (
        <p className="text-sm text-ink-400">
          Nothing planned. Add a trip and the dashboard counts down, packs, checks the weather there and switches mode on the day.
        </p>
      )}
      {!adding && !editing && later.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-ink-800 pt-2 text-xs text-ink-400" aria-label="Later trips">
          {later.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-2">
              <span className="truncate">
                {t.name}, {tripDates(t)}
              </span>
              {!readOnly && (
                <button type="button" onClick={() => setEditing(t)} className="h-10 shrink-0 px-3 text-ink-500 hover:text-ink-200">
                  Edit
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function NextTrip({ trip, readOnly, onEdit }: { trip: PlannedTrip & { weather: TripWeather | null }; readOnly: boolean; onEdit: () => void }) {
  const left = trip.packing.total - trip.packing.packed;
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-2xl font-semibold tabular-nums text-ink-100">{tripHeadline(trip)}</p>
          <p className="text-sm text-ink-400">
            {KIND_LABEL[trip.kind]}, {tripDates(trip)}
            {wherePart(trip) ? `, ${wherePart(trip)}` : ""}
          </p>
          {trip.status === "upcoming" && trip.depart && <p className="mt-1 text-sm text-ink-300">{trip.depart}</p>}
          {(trip.status === "away" || trip.back) && <p className="mt-1 text-sm text-ink-300">{homeLine(trip)}</p>}
        </div>
        {!readOnly && (
          <IconButton label="Edit trip" onClick={onEdit}>
            <Pencil size={16} />
          </IconButton>
        )}
      </div>
      <WeatherThere trip={trip} />
      <div>
        <p className="mb-1 flex items-baseline justify-between text-xs uppercase tracking-wide text-ink-500">
          <span>Packing</span>
          <span className="normal-case tracking-normal text-ink-400">
            {trip.packing.total === 0 ? "Nothing on the list yet" : left === 0 ? "All packed" : `${left} of ${trip.packing.total} left`}
          </span>
        </p>
        <PackingList trip={trip} readOnly={readOnly} />
      </div>
      {trip.notes && <p className="whitespace-pre-wrap text-sm text-ink-400">{trip.notes}</p>}
    </div>
  );
}

function WeatherThere({ trip }: { trip: PlannedTrip & { weather: TripWeather | null } }) {
  const days = trip.weather?.daily ?? [];
  if (days.length === 0) {
    return (
      <p className="text-xs text-ink-500">
        {trip.days_until > 7 ? `Weather in ${trip.place} shows up within a week of leaving.` : `No forecast for ${trip.place} yet.`}
      </p>
    );
  }
  return (
    <div className="scroll-x flex gap-2 overflow-x-auto" aria-label={`Weather in ${trip.place}`} role="list">
      {days.map((d) => (
        <div key={d.date} role="listitem" className="min-w-[72px] shrink-0 rounded-lg bg-ink-800/50 px-2 py-1.5 text-center">
          <p className="text-[11px] text-ink-400">{formatDateOnly(d.date, "EEE d")}</p>
          <p className="text-sm tabular-nums text-ink-100">
            {d.hi === null ? "--" : `${Math.round(d.hi)}°`}
            <span className="text-ink-500"> / {d.lo === null ? "--" : `${Math.round(d.lo)}°`}</span>
          </p>
          <p className="truncate text-[11px] text-ink-400" title={d.label}>
            {d.pop >= 40 ? `${d.pop}% rain` : d.label}
          </p>
        </div>
      ))}
    </div>
  );
}

function PackingList({ trip, readOnly }: { trip: PlannedTrip; readOnly: boolean }) {
  const { setPacked, addItem, removeItem } = usePlanMutations();
  const [pulsed, setPulsed] = useState<number | null>(null);
  const [text, setText] = useState("");
  const items = [...trip.items].sort((a, b) => Number(a.packed) - Number(b.packed) || a.position - b.position);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const item = text.trim();
    if (!item) return;
    addItem.mutate({ tripId: trip.id, item }, { onError: () => setText((cur) => cur || item) }); // the words come back
    setText("");
  };
  const failed = setPacked.error ?? addItem.error ?? removeItem.error;
  return (
    <>
      {failed && <p className="mb-1 text-xs text-red-300">Not saved: {failed.message}</p>}
      <ul className="space-y-1" aria-label="Packing list">
        {items.map((item: TripItem) => (
          <li key={item.id} className={`group flex items-center gap-2 rounded-lg ${item.packed ? "bg-ink-800/30" : "bg-ink-800/50"}`}>
            <button
              type="button"
              disabled={readOnly}
              onClick={() => {
                setPulsed(item.id);
                setPacked.mutate({ id: item.id, packed: !item.packed });
              }}
              className="flex min-h-10 min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-1.5 text-left hover:bg-ink-700/60 disabled:hover:bg-transparent"
              aria-pressed={item.packed}
              aria-label={`${item.packed ? "Unpack" : "Pack"} ${item.item}`}
            >
              <span
                className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${item.packed ? "border-accent bg-accent/25 text-accent" : "border-ink-500 text-transparent"} ${pulsed === item.id ? "confirm-pulse" : ""}`}
              >
                {item.packed && (
                  <span key={`${item.id}-packed`} className="icon-in inline-flex">
                    <Check size={14} />
                  </span>
                )}
              </span>
              <span className={`min-w-0 flex-1 truncate text-sm ${item.packed ? "text-ink-500 line-through" : "text-ink-200"}`}>{item.item}</span>
            </button>
            {!readOnly && (
              <button
                type="button"
                onClick={() => removeItem.mutate(item.id)}
                className="mr-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-ink-500 opacity-0 hover:bg-ink-700 hover:text-red-300 focus:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                aria-label={`Remove ${item.item}`}
                title="Remove"
              >
                <Trash2 size={16} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {!readOnly && (
        <form onSubmit={submit} className="mt-2 flex gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={120}
            placeholder="Add to the list"
            aria-label="Add to the packing list"
            className={INPUT}
          />
          <button type="submit" disabled={!text.trim() || addItem.isPending} className={BUTTON}>
            <Plus size={14} /> Add
          </button>
        </form>
      )}
    </>
  );
}

const KINDS: TripKind[] = ["vacation", "weekend", "work"];

function TripForm({ initial, onDone }: { initial: PlannedTrip | null; onDone: () => void }) {
  const { add, update, remove } = usePlanMutations();
  const [form, setForm] = useState<TripInput>(() =>
    initial
      ? { ...initial }
      : {
          name: "",
          place: "",
          region: null,
          country: null,
          country_code: null,
          lat: NaN,
          lon: NaN,
          starts: "",
          ends: "",
          kind: "vacation",
          depart: "",
          back: "",
          notes: "",
        },
  );
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [picked, setPicked] = useState(!!initial);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 220);
    return () => clearTimeout(t);
  }, [query]);
  const search = usePlaceSearch(picked ? "" : debounced);
  const hits = search.data?.places ?? [];
  const set = <K extends keyof TripInput>(key: K, value: TripInput[K]) => setForm((f) => ({ ...f, [key]: value }));
  const pick = (h: PlaceHit) => {
    setForm((f) => ({ ...f, place: h.name, region: h.region, country: h.country, country_code: h.country_code, lat: h.lat, lon: h.lon }));
    setPicked(true);
    setQuery("");
  };
  const ready = picked && form.starts && form.ends && form.ends >= form.starts;
  const pending = add.isPending || update.isPending || remove.isPending;
  const error = (add.error ?? update.error ?? remove.error)?.message ?? search.data?.error ?? null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready || pending) return;
    const body: TripInput = { ...form, name: form.name?.trim() || form.place };
    if (initial) update.mutate({ id: initial.id, ...body }, { onSuccess: onDone });
    else add.mutate(body, { onSuccess: onDone });
  };
  return (
    <form onSubmit={submit} className="space-y-3" aria-label={initial ? "Edit trip" : "Plan a trip"}>
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-ink-200">{initial ? "Edit this trip" : "Plan a trip"}</p>
        <IconButton label="Cancel" onClick={onDone} className="text-ink-400 hover:bg-ink-800 hover:text-ink-200">
          <X size={16} />
        </IconButton>
      </div>
      {picked ? (
        <div className="flex items-center gap-2 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-sm text-ink-200">
          <MapPin size={14} className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate">{whereLine({ place: form.place, region: form.region ?? null, country: form.country ?? "" })}</span>
          <button type="button" onClick={() => setPicked(false)} className="h-10 rounded px-3 text-xs text-ink-400 hover:text-ink-200">
            Change
          </button>
        </div>
      ) : (
        <div>
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={80}
            placeholder="Where to, like Lisbon"
            aria-label="Search for a place"
            className={INPUT}
          />
          {debounced.length >= 2 && (
            <ul className="mt-1 max-h-56 overflow-y-auto rounded-lg border border-ink-700 bg-ink-900 text-sm" role="listbox" aria-label="Matching places">
              {search.isPending && <li className="px-3 py-2 text-ink-500">Searching</li>}
              {!search.isPending && hits.length === 0 && <li className="px-3 py-2 text-ink-500">No match. Try the nearest bigger town.</li>}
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
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-ink-400">
          Leaving
          <input type="date" required value={form.starts} onChange={(e) => set("starts", e.target.value)} className={`${INPUT} mt-1`} />
        </label>
        <label className="text-xs text-ink-400">
          Back
          <input
            type="date"
            required
            value={form.ends}
            min={form.starts || undefined}
            onChange={(e) => set("ends", e.target.value)}
            className={`${INPUT} mt-1`}
          />
        </label>
      </div>
      <div className="flex gap-2" role="radiogroup" aria-label="Kind of trip">
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={form.kind === k}
            onClick={() => set("kind", k)}
            className={`${BUTTON} ${form.kind === k ? "border-accent/60 bg-accent/10 text-ink-100" : ""}`}
          >
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <input
        value={form.name ?? ""}
        onChange={(e) => set("name", e.target.value)}
        maxLength={80}
        placeholder="Name it (optional)"
        aria-label="Trip name"
        className={INPUT}
      />
      <div className="grid grid-cols-2 gap-2">
        <input
          value={form.depart ?? ""}
          onChange={(e) => set("depart", e.target.value)}
          maxLength={120}
          placeholder="How you get there"
          aria-label="How you get there"
          className={INPUT}
        />
        <input
          value={form.back ?? ""}
          onChange={(e) => set("back", e.target.value)}
          maxLength={120}
          placeholder="How you get home"
          aria-label="How you get home"
          className={INPUT}
        />
      </div>
      <textarea
        value={form.notes ?? ""}
        onChange={(e) => set("notes", e.target.value)}
        maxLength={2000}
        rows={2}
        placeholder="Notes"
        aria-label="Notes"
        className="w-full rounded-lg border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-ink-200 placeholder:text-ink-500 focus:border-accent/60 focus:outline-none"
      />
      {error && (
        <p className="text-xs text-red-300" role="alert">
          {error}
        </p>
      )}
      <div className="flex items-center justify-between gap-2">
        {initial ? (
          confirm ? (
            <button type="button" onClick={() => remove.mutate(initial.id, { onSuccess: onDone })} className={`${BUTTON} border-red-500/40 text-red-300`}>
              Delete for sure
            </button>
          ) : (
            <button type="button" onClick={() => setConfirm(true)} className={BUTTON}>
              <Trash2 size={14} /> Delete
            </button>
          )
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <button type="button" onClick={onDone} className={BUTTON}>
            Cancel
          </button>
          <button type="submit" disabled={!ready || pending} className={`${BUTTON} border-accent/40 text-ink-100`}>
            {initial ? "Save" : "Add trip"}
          </button>
        </div>
      </div>
    </form>
  );
}
