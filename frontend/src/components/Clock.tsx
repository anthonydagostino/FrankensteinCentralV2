import { formatInTimeZone } from "date-fns-tz";
import { TZ } from "../lib/format";
import { useMinute } from "../lib/useNow";

/** Live clock in America/New_York. */
export function Clock() {
  const [time, ampm, day] = formatInTimeZone(useMinute(), TZ, "h:mm|a|EEE, MMM d, yyyy").split("|");
  return (
    <div className="tabular">
      <div className="text-lg font-semibold leading-none text-ink-200">
        {time}
        <span className="ml-1 text-xs text-ink-400">{ampm}</span>
      </div>
      <div className="text-[11px] text-ink-400">{day}</div>
    </div>
  );
}
