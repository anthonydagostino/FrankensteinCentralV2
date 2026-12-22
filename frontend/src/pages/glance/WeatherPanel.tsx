import { AlertTriangle } from "lucide-react";
import { Chip } from "../../components/Bars";
import { formatDateOnly, formatHour } from "../../lib/format";
import type { weatherGlance } from "../../lib/glance";
import { DynamicIcon } from "../../lib/icons";

/** The next hours, the next days, and the alerts. */
export function WeatherPanel({ w }: { w: NonNullable<ReturnType<typeof weatherGlance>> }) {
  return (
    <div className="flex h-full flex-col justify-between">
      <div className="grid grid-cols-5 gap-2 text-center">
        {w.hours.map((h) => (
          <div key={h.time} className="rounded-lg bg-ink-800/50 py-3 short:py-2">
            <div className="text-xs text-ink-400">{formatHour(h.time)}</div>
            <DynamicIcon name={h.icon} size={28} className="mx-auto my-1.5 text-ink-300" />
            <div className="text-xl text-ink-200">{h.temp !== null ? `${Math.round(h.temp)}°` : "--"}</div>
            <div className={`text-xs ${h.pop >= 20 ? "text-sky-300" : "text-transparent"}`}>{h.pop}%</div>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between text-sm text-ink-400 short:hidden">
        <span>Feels {w.feels_like !== null ? `${Math.round(w.feels_like)}°` : "--"}</span>
        <span>Wind {w.wind_mph !== null ? `${Math.round(w.wind_mph)} mph` : "--"}</span>
        <span>Humidity {w.humidity !== null ? `${Math.round(w.humidity)}%` : "--"}</span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {w.days.map((d) => (
          <div key={d.date} className="flex items-center gap-3 rounded-lg bg-ink-800/50 px-3 py-2">
            <DynamicIcon name={d.icon} size={22} className="shrink-0 text-ink-300" />
            <div className="min-w-0 leading-tight">
              <div className="text-xs text-ink-400">{formatDateOnly(d.date, "EEE")}</div>
              <div className="text-base text-ink-200">
                {d.hi !== null ? `${Math.round(d.hi)}°` : "--"} <span className="text-ink-500">/ {d.lo !== null ? `${Math.round(d.lo)}°` : "--"}</span>
              </div>
              <div className={`text-xs short:hidden ${d.pop >= 20 ? "text-sky-300" : "text-transparent"}`}>{d.pop}% rain</div>
            </div>
          </div>
        ))}
      </div>
      <div className="flex min-h-6 items-center gap-2 text-sm text-ink-300">
        {w.alerts > 0 && (
          <Chip tone="bad">
            <AlertTriangle size={12} /> {w.alerts} alert{w.alerts > 1 ? "s" : ""}
          </Chip>
        )}
        {w.badges.map((b) => (
          <Chip key={b} tone="info">
            {b}
          </Chip>
        ))}
        {w.alerts === 0 && w.badges.length === 0 && <span className="text-ink-500">No alerts</span>}
      </div>
    </div>
  );
}
