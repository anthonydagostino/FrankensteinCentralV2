import { Lightbulb, LightbulbOff, Plug } from "lucide-react";
import { useState } from "react";
import type { HomeLight, HomePress, HomeSwitch, SmartHomeData } from "../../api/types";
import { byRoom } from "../../lib/smarthome";
import { Panel } from "./Panel";

interface Controls {
  press: (p: HomePress) => void;
  readOnly: boolean;
}

/** Brightness follows the finger and is sent once, on release. */
function Dimmer({ light, press, readOnly }: { light: HomeLight } & Controls) {
  const [draft, setDraft] = useState<number | null>(null);
  const level = draft ?? light.brightness ?? 100;
  const send = () => {
    if (draft === null) return;
    if (draft !== light.brightness) press({ entity_id: light.id, action: "brightness", value: draft });
    setDraft(null);
  };
  return (
    <div className="flex items-center gap-3 px-3 pb-1">
      <input
        type="range"
        min={1}
        max={100}
        value={level}
        disabled={readOnly}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={send}
        onKeyUp={send}
        onBlur={send}
        aria-label={`${light.name} brightness`}
        aria-valuetext={`${level} percent`}
        className="h-10 w-full min-w-0 cursor-pointer accent-amber-300"
      />
      <span className="tabular w-9 shrink-0 text-right text-xs text-amber-100">{level}%</span>
    </div>
  );
}

function DeviceTile({ device, press, readOnly }: { device: HomeLight | HomeSwitch } & Controls) {
  const [pressed, setPressed] = useState(0);
  const light = "dimmable" in device ? device : null;
  const on = device.on && device.available;
  const Icon = !light ? Plug : on ? Lightbulb : LightbulbOff;
  return (
    <div
      className={`overflow-hidden rounded-xl border transition-colors duration-200 ${on ? "border-amber-300/50 bg-gradient-to-b from-amber-300/20 to-amber-300/5" : "border-ink-700 bg-ink-800/60"}`}
    >
      <button
        type="button"
        aria-pressed={on}
        disabled={readOnly || !device.available}
        onClick={() => {
          setPressed((n) => n + 1);
          press({ entity_id: device.id, action: device.on ? "off" : "on" });
        }}
        className="flex min-h-[56px] w-full items-center gap-3 px-3 py-2 text-left enabled:hover:bg-ink-100/5 disabled:cursor-default"
      >
        <span key={pressed} className={pressed ? "confirm-pulse" : ""}>
          <Icon key={String(on)} size={20} className={`icon-in ${on ? "text-amber-200" : "text-ink-400"}`} aria-hidden />
        </span>
        <span className="min-w-0">
          <span className={`block truncate text-sm font-medium ${on ? "text-ink-100" : "text-ink-200"}`}>{device.name}</span>
          <span className={`block text-xs ${on ? "text-amber-100/90" : "text-ink-300"}`}>{device.available ? (on ? "On" : "Off") : "Not answering"}</span>
        </span>
      </button>
      {light?.dimmable && on && <Dimmer light={light} press={press} readOnly={readOnly} />}
    </div>
  );
}

/** Every light and plug by room. The tile is the switch; a lit one glows and opens its dimmer in place. */
export function LightsPanel({ data, press, readOnly, order }: { data: SmartHomeData; order: number } & Controls) {
  const rooms = byRoom<HomeLight | HomeSwitch>([...data.lights, ...data.switches]);
  if (rooms.length === 0) return null;
  const anyOn = data.lights.some((l) => l.on && l.available);
  return (
    <Panel
      title="Lights and plugs"
      order={order}
      note={
        !readOnly &&
        anyOn && (
          <button
            type="button"
            onClick={() => press({ entity_id: "", action: "lights_off" })}
            className="-my-2 h-10 rounded-lg px-3 text-sm text-ink-200 hover:bg-ink-800"
          >
            All lights off
          </button>
        )
      }
    >
      <div className="space-y-4">
        {rooms.map((r) => (
          <div key={r.room}>
            <h3 className="mb-2 text-xs text-ink-300">{r.room}</h3>
            <div className="grid grid-cols-2 items-start gap-2 md:grid-cols-3 xl:grid-cols-4">
              {r.devices.map((d) => (
                <DeviceTile key={d.id} device={d} press={press} readOnly={readOnly} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}
