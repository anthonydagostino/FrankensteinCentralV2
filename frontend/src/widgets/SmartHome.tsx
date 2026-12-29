import { ChevronRight, House } from "lucide-react";
import { Link } from "react-router-dom";
import { useEnergy, useSmartHome } from "../api/hooks";
import type { EnergyData, SmartHomeData } from "../api/types";
import { Card } from "../components/Card";
import { doorsWords, vacuumWords } from "../lib/smarthome";
import { todayWords, wattsWords } from "../lib/energy";

export function SmartHomeSummary({ data, energy }: { data: SmartHomeData; energy?: EnergyData | null }) {
  const s = data.summary;
  const doors = doorsWords(data);
  const vacuum = data.vacuums[0];
  const watts = energy ? wattsWords(energy.watts_now) : null;
  const today = energy ? todayWords(energy) : null;
  const lit = !!energy?.away && energy.lights_on.length > 0;
  const rows = [
    s.temperature !== null && { label: "Inside", value: `${Math.round(s.temperature)}°`, warn: false },
    s.lights_total > 0 && { label: lit ? "Lights on, nobody home" : "Lights on", value: `${s.lights_on} of ${s.lights_total}`, warn: lit },
    (watts || today) && { label: "Power", value: [watts, today].filter(Boolean).join(", "), warn: false },
    energy?.top[0] && { label: "Drawing most", value: `${energy.top[0].name}, ${wattsWords(energy.top[0].watts)}`, warn: false },
    doors && { label: "Doors and windows", value: doors.value, warn: doors.warn },
    vacuum && { label: vacuum.name, value: vacuumWords(vacuum), warn: vacuum.state === "error" },
  ].filter((r) => !!r);
  if (rows.length === 0) return <p className="text-sm text-ink-300">Connected. No devices yet.</p>;
  return (
    <dl className="space-y-2 text-sm">
      {rows.map((r) => (
        <div key={r.label} className="flex items-baseline justify-between gap-3">
          <dt className="truncate text-ink-400">{r.label}</dt>
          <dd className={`tabular shrink-0 font-semibold ${r.warn ? "text-amber-300" : "text-ink-200"}`}>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The apartment in four lines on the dashboard; the controls are one click away on the Smart home page. */
export function SmartHomeWidget() {
  const q = useSmartHome();
  const energy = useEnergy(!!q.data?.configured);
  return (
    <Card
      title="Smart home"
      icon={<House size={16} />}
      query={q}
      actions={
        <Link to="/smart-home" className="-my-2 -mr-2 inline-flex h-10 items-center gap-1 rounded-lg px-2 text-xs text-ink-300 hover:text-ink-100">
          Open <ChevronRight size={14} aria-hidden />
        </Link>
      }
    >
      {(data) => <SmartHomeSummary data={data} energy={energy.data?.data} />}
    </Card>
  );
}
