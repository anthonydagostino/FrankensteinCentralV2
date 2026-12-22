import { toZonedTime } from "date-fns-tz";
import type { BriefData, WeatherData } from "../../api/types";
import { TZ } from "../../lib/format";
import type { BarPoint } from "../components/Charts";

export interface WeatherGlance {
  /** What to do, or the conditions when nothing needs doing. */
  answer: string;
  context: string;
  hours: BarPoint[];
  chartLabel: string;
  alert: boolean;
}

const hourLabel = (iso: string) => {
  const d = toZonedTime(iso, TZ);
  const h = d.getHours();
  return `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "a" : "p"}`;
};

/** The action first ("Bring the umbrella after 4"), then now, the high, and the next rain. */
export function weatherGlance(wx: WeatherData | null | undefined, brief: BriefData | null | undefined, now: Date): WeatherGlance | null {
  if (!wx?.current) return null;
  const cur = wx.current;
  const today = wx.daily?.[0];
  const action = brief?.actions.find((a) => a.sources.includes("weather") && a.key !== "commute");
  const rain = wx.next_12h?.find((h) => h.pop >= 40 && new Date(h.time) > now);
  const parts: string[] = [];
  parts.push(
    `${cur.temp ?? "--"}° ${cur.label.toLowerCase()}${cur.feels_like !== null && Math.abs((cur.feels_like ?? 0) - (cur.temp ?? 0)) >= 4 ? `, feels ${cur.feels_like}°` : ""}`,
  );
  if (today?.hi !== null && today?.hi !== undefined) parts.push(`high ${today.hi}°`);
  if (rain) parts.push(`${rain.pop}% rain at ${hourLabel(rain.time)}`);
  const alert = wx.alerts?.[0];
  const answer = action
    ? action.title
    : alert
      ? alert.event
      : rain
        ? `Rain likely at ${hourLabel(rain.time)}`
        : `${cur.temp ?? "--"}° and ${cur.label.toLowerCase()}`;
  const hours: BarPoint[] = (wx.next_12h ?? []).slice(0, 8).map((h, i) => ({ label: hourLabel(h.time), value: h.temp, current: i === 0 }));
  return {
    answer,
    context: [action?.detail, parts.join(", ")].filter(Boolean).join(" ").replace(/\.\s/g, ". "),
    hours,
    chartLabel: `Temperature for the next ${hours.length} hours`,
    alert: !!alert && /warning|watch/i.test(alert.severity + " " + alert.event),
  };
}
