import { Camera, Check, ChevronDown, DoorClosed, Gauge, Lightbulb, Plug, Thermometer, Bot, type LucideIcon } from "lucide-react";
import { useState } from "react";
import type { HomeKind, SmartHomeSetup } from "../../api/types";
import { stillToCome } from "../../lib/smarthome";
import { Panel } from "./Panel";

const KIND_ICON: Record<HomeKind, LucideIcon> = {
  light: Lightbulb,
  switch: Plug,
  vacuum: Bot,
  camera: Camera,
  climate: Thermometer,
  sensor: Gauge,
  lock: DoorClosed,
};

/** What is missing before the page is all real. A row opens in place to say how to add it, and drops off by itself. */
export function StillToCome({ setup, connected, order }: { setup: SmartHomeSetup; connected: boolean; order: number }) {
  const [open, setOpen] = useState<string | null>(null);
  const rows = stillToCome(setup);
  if (connected && rows.length === 0) return null;
  const hub = {
    name: "Home Assistant",
    note: connected ? "Connected" : setup.configured ? "Not answering" : "The hub everything else plugs into",
    how: "Start it with deploy/home-assistant, create a long-lived token in your profile, and put HOMEASSISTANT_URL and HOMEASSISTANT_TOKEN in .env. The steps are in deploy/home-assistant/README.md.",
    icon: connected ? Check : Plug,
  };
  const items = [
    hub,
    ...rows.map((p) => ({ name: p.name, note: p.owned ? "You have it, not set up yet" : "Not here yet", how: p.how, icon: KIND_ICON[p.kind] })),
  ];
  return (
    <Panel title="Still to come" order={order}>
      <ul className="-mx-2">
        {items.map((item) => {
          const shown = open === item.name;
          return (
            <li key={item.name}>
              <button
                type="button"
                aria-expanded={shown}
                onClick={() => setOpen(shown ? null : item.name)}
                className="flex min-h-[52px] w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-ink-800/70"
              >
                <item.icon size={18} className={`shrink-0 ${item.icon === Check ? "text-ok" : "text-ink-300"}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-ink-200">{item.name}</span>
                  <span className="block text-xs text-ink-300">{item.note}</span>
                </span>
                <ChevronDown
                  size={16}
                  className={`shrink-0 text-ink-400 motion-safe:transition-transform motion-safe:duration-200 ${shown ? "rotate-180" : ""}`}
                  aria-hidden
                />
              </button>
              {shown && <p className="rise-in break-words px-2 pb-3 pl-[42px] text-sm leading-relaxed text-ink-300">{item.how}</p>}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-ink-400">Edit this list in {setup.edit}.</p>
    </Panel>
  );
}
