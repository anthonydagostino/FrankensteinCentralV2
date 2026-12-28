import { Chip } from "../../components/Bars";
import { formatDateOnly, formatTime } from "../../lib/format";
import type { upcomingEvents } from "../../lib/glance";

/** The next events, with a heading whenever the day changes. */
export function CalendarPanel({ events }: { events: ReturnType<typeof upcomingEvents> }) {
  return (
    <ul className="space-y-1.5">
      {events.map((ev, i) => {
        const first = i === 0 || events[i - 1].date !== ev.date;
        return (
          <li key={`${ev.date}:${ev.id}`} className="short:[&:nth-child(n+4)]:hidden">
            {first && (
              <div className="mb-1 mt-2 text-xs font-semibold uppercase tracking-wide text-ink-500 first:mt-0">
                {ev.day === "today" ? "Today" : ev.day === "tomorrow" ? "Tomorrow" : formatDateOnly(ev.date, "EEEE, MMM d")}
              </div>
            )}
            <div className={`flex items-center gap-3 rounded-lg px-3 py-1.5 short:py-1 ${ev.in_progress ? "bg-accent/10" : "bg-ink-800/50"}`}>
              <span className="h-7 w-1 shrink-0 rounded" style={{ background: ev.color }} />
              <span className="w-20 shrink-0 text-sm text-ink-400">{ev.all_day ? "All day" : formatTime(ev.start)}</span>
              <span className="flex min-w-0 flex-1 items-baseline gap-2">
                <span className="truncate text-base text-ink-200">{ev.title}</span>
                {ev.location && !/^https?:\/\//i.test(ev.location) && <span className="truncate text-xs text-ink-500">{ev.location}</span>}
              </span>
              {ev.in_progress && <Chip tone="good">now</Chip>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
