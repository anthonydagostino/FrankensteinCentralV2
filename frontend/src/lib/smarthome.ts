import type { CameraView, HomeClimate, HomeDevice, HomePress, HomeVacuum, SmartHomeData, SmartHomeSetup } from "../api/types";

/** The page after a press, before the device has answered, so a control flips under the finger. */
export function applyPress(data: SmartHomeData, press: HomePress): SmartHomeData {
  const { entity_id: id, action, value } = press;
  const next = { ...data };
  if (action === "lights_off") next.lights = data.lights.map((l) => (l.available ? { ...l, on: false, brightness: null } : l));
  if (action === "on" || action === "off") {
    const on = action === "on";
    next.lights = data.lights.map((l) => (l.id === id ? { ...l, on, brightness: on ? l.brightness : null } : l));
    next.switches = data.switches.map((s) => (s.id === id ? { ...s, on } : s));
  }
  if (action === "brightness") next.lights = data.lights.map((l) => (l.id === id ? { ...l, on: true, brightness: Number(value) } : l));
  if (action === "temperature") next.climate = data.climate.map((c) => (c.id === id ? { ...c, target: Number(value) } : c));
  if (action === "mode") next.climate = data.climate.map((c) => (c.id === id ? { ...c, mode: String(value), action: null } : c));
  const vacuum = ({ start: "cleaning", pause: "paused", dock: "returning" } as const)[action as "start" | "pause" | "dock"];
  if (vacuum) next.vacuums = data.vacuums.map((v) => (v.id === id ? { ...v, state: vacuum } : v));
  const working = next.lights.filter((l) => l.available);
  next.summary = { ...data.summary, lights_on: working.filter((l) => l.on).length, lights_total: working.length };
  return next;
}

/** Devices grouped by room in name order; the ones Home Assistant has in no room come last. */
export function byRoom<T extends HomeDevice>(devices: T[]): { room: string; devices: T[] }[] {
  const rooms = new Map<string | null, T[]>();
  for (const d of devices) rooms.set(d.room, [...(rooms.get(d.room) ?? []), d]);
  return [...rooms.entries()]
    .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b)))
    .map(([room, list]) => ({ room: room ?? "No room yet", devices: list }));
}

const VACUUM_WORDS: Record<HomeVacuum["state"], string> = {
  cleaning: "Cleaning",
  docked: "On its dock",
  idle: "Idle",
  paused: "Paused",
  returning: "Heading home",
  error: "Stuck",
};
export const vacuumWords = (v: HomeVacuum): string => (v.available ? VACUUM_WORDS[v.state] : "Not answering");

const MODE_WORDS: Record<string, string> = { off: "Off", heat: "Heat", cool: "Cool", heat_cool: "Auto", auto: "Auto", dry: "Dry", fan_only: "Fan" };
export const modeWords = (mode: string): string => MODE_WORDS[mode] ?? mode.replace(/_/g, " ");

/** What the thermostat is doing, in a few words. */
export function climateWords(c: HomeClimate): string {
  if (!c.available) return "Not answering";
  if (c.mode === "off") return "Off";
  if (c.action === "heating") return "Heating now";
  if (c.action === "cooling") return "Cooling now";
  if (c.target !== null) return `${modeWords(c.mode)}, holding ${c.target}°`;
  if (c.low !== null && c.high !== null) return `Keeping it between ${c.low}° and ${c.high}°`;
  return modeWords(c.mode);
}

/** One step up or down, kept inside what the thermostat allows. */
export function stepTarget(c: HomeClimate, from: number, direction: 1 | -1): number {
  const next = Math.round((from + direction * c.step) * 10) / 10;
  return Math.min(c.max ?? next, Math.max(c.min ?? next, next));
}

/** The close-ups that belong to a camera: the ones that name it, and the unnamed ones on the first camera. */
export function viewsFor(cameraId: string, cameras: HomeDevice[], views: CameraView[]): CameraView[] {
  return views.filter((v) => (v.camera === null ? cameras[0]?.id === cameraId : v.camera === cameraId));
}

/** Where the picture sits so that only the close-up fills the frame. */
export function zoomStyle(view: CameraView | null): { width: string; height: string; left: string; top: string } {
  const [x, y, size] = view?.zoom ?? [0, 0, 1];
  const pct = (n: number) => `${Math.round(n * 1e4) / 100}%`;
  return { width: pct(1 / size), height: pct(1 / size), left: pct(-x / size), top: pct(-y / size) };
}

/** Doors, windows and locks as one answer. */
export function doorsWords(data: SmartHomeData): { value: string; detail: string; warn: boolean } | null {
  const total = data.openings.length + data.locks.length;
  if (total === 0) return null;
  const loose = [...data.summary.unlocked.map((n) => `${n} unlocked`), ...data.summary.open.map((n) => `${n} open`)];
  const silent = [...data.openings, ...data.locks].filter((d) => !d.available).length;
  if (loose.length) return { value: `${loose.length} open`, detail: loose.join(", "), warn: true };
  if (silent) return { value: "Not sure", detail: `${silent} of ${total} not answering`, warn: true };
  return { value: "All shut", detail: data.locks.length ? "Locked, nothing open" : "Nothing open", warn: false };
}

/** What still has to arrive, things already owned first. */
export function stillToCome(setup: SmartHomeSetup | null | undefined) {
  return (setup?.planned ?? []).filter((p) => !p.ready).sort((a, b) => Number(b.owned) - Number(a.owned));
}
