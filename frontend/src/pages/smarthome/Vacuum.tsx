import { AlertTriangle, BatteryFull, BatteryLow, BatteryMedium, House, MapPin, Pause, Play, type LucideIcon } from "lucide-react";
import type { HomeAction, HomePress, HomeVacuum } from "../../api/types";
import { ProgressBar } from "../../components/Bars";
import { relativeTime } from "../../lib/format";
import { useNow } from "../../lib/useNow";
import { vacuumWords } from "../../lib/smarthome";
import { Panel } from "./Panel";

export function VacuumPanel({ vacuum, press, readOnly, order }: { vacuum: HomeVacuum; press: (p: HomePress) => void; readOnly: boolean; order: number }) {
  const now = useNow(30_000);
  const busy = vacuum.state === "cleaning" || vacuum.state === "returning";
  const level = vacuum.battery;
  const Battery = level === null ? null : level <= 20 ? BatteryLow : level < 80 ? BatteryMedium : BatteryFull;
  const button = (action: HomeAction, label: string, Icon: LucideIcon, main = false) => (
    <button
      type="button"
      disabled={readOnly || !vacuum.available}
      onClick={() => press({ entity_id: vacuum.id, action })}
      className={`inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium disabled:opacity-40 ${main ? "bg-accent text-ink-950 enabled:hover:bg-ink-100" : "border border-ink-600 text-ink-200 enabled:hover:bg-ink-800"}`}
    >
      <Icon key={action} size={16} className="icon-in" aria-hidden /> {label}
    </button>
  );
  return (
    <Panel
      title={vacuum.name}
      order={order}
      note={
        Battery && (
          <span className={`tabular flex items-center gap-1.5 ${level! <= 20 ? "text-amber-300" : "text-ink-300"}`}>
            <Battery size={16} aria-hidden /> {Math.round(level!)}%
          </span>
        )
      }
    >
      <p className="text-2xl font-semibold tracking-tight text-ink-100">{vacuumWords(vacuum)}</p>
      <p className="mt-1 text-xs text-ink-300">
        {vacuum.last_clean ? `Last finished cleaning ${relativeTime(vacuum.last_clean, now)}` : "No clean recorded yet"}
      </p>
      {vacuum.state === "error" && vacuum.error && (
        <p className="mt-2 flex items-center gap-2 text-sm text-amber-200">
          <AlertTriangle size={16} aria-hidden /> {vacuum.error}
        </p>
      )}
      {vacuum.state === "cleaning" && vacuum.progress !== null && <ProgressBar value={vacuum.progress} className="mt-3" label="Cleaning progress" />}
      <div className="mt-4 flex gap-2">
        {busy ? button("pause", "Pause", Pause, true) : button("start", vacuum.state === "paused" ? "Resume" : "Clean", Play, true)}
        {vacuum.state === "docked" ? button("locate", "Find it", MapPin) : button("dock", "Send home", House)}
      </div>
    </Panel>
  );
}
