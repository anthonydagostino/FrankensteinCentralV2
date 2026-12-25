import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { HomeClimate, HomePress } from "../../api/types";
import { climateWords, modeWords, stepTarget } from "../../lib/smarthome";
import { Panel } from "./Panel";

const SETTLE_MS = 700;

/** The thermostat. Several quick taps are sent as one change, once the finger rests. */
export function ClimatePanel({ climate, press, readOnly, order }: { climate: HomeClimate; press: (p: HomePress) => void; readOnly: boolean; order: number }) {
  const [draft, setDraft] = useState<number | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const target = draft ?? climate.target;
  const off = readOnly || !climate.available;
  const step = (direction: 1 | -1) => {
    if (target === null) return;
    const next = stepTarget(climate, target, direction);
    setDraft(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      press({ entity_id: climate.id, action: "temperature", value: next });
      setDraft(null);
    }, SETTLE_MS);
  };
  const round = "grid h-12 w-12 place-items-center rounded-full border border-ink-600 text-ink-100 enabled:hover:bg-ink-800 disabled:opacity-40";
  return (
    <Panel title={climate.name} note={climateWords({ ...climate, target })} order={order}>
      {target !== null && climate.mode !== "off" ? (
        <div className="flex items-center justify-between">
          <button type="button" className={round} disabled={off} onClick={() => step(-1)} aria-label="Cooler">
            <Minus size={20} aria-hidden />
          </button>
          <div className="text-center">
            <div className="tabular text-5xl font-semibold tracking-tight text-ink-100" aria-live="polite" aria-label={`Set to ${target} degrees`}>
              {target}°
            </div>
            {climate.current !== null && <div className="mt-1 text-xs text-ink-300">{climate.current}° in the room</div>}
          </div>
          <button type="button" className={round} disabled={off} onClick={() => step(1)} aria-label="Warmer">
            <Plus size={20} aria-hidden />
          </button>
        </div>
      ) : (
        <p className="text-sm text-ink-300">{climate.current !== null ? `${climate.current}° in the room` : "No reading yet"}</p>
      )}
      {climate.modes.length > 1 && (
        <div className="mt-4 flex flex-wrap gap-1 rounded-xl bg-ink-800/60 p-1" role="group" aria-label="Thermostat mode">
          {climate.modes.map((m) => (
            <button
              key={m}
              type="button"
              disabled={off}
              aria-pressed={m === climate.mode}
              onClick={() => press({ entity_id: climate.id, action: "mode", value: m })}
              className={`h-10 min-w-[4rem] flex-1 rounded-lg px-2 text-sm ${m === climate.mode ? "bg-ink-600 font-semibold text-ink-100" : "text-ink-300 enabled:hover:bg-ink-700"}`}
            >
              {modeWords(m)}
            </button>
          ))}
        </div>
      )}
    </Panel>
  );
}
