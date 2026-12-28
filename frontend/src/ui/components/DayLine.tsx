import { CalendarDays, Dumbbell, LogOut, Plane } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { type DayItem, type DayItemKind, type Sky, DAY_MINUTES, fraction, hourTicks, minuteOfBand, skyGradient } from "../lib/dayline";
import { clock } from "../lib/words";

const KIND_ICON: Record<DayItemKind, typeof CalendarDays> = { event: CalendarDays, workout: Dumbbell, travel: Plane, leave: LogOut };
const KIND_CLASS: Record<DayItemKind, string> = { event: "bg-schedule", workout: "bg-health", travel: "bg-travel", leave: "bg-warning" };
const KIND_WORD: Record<DayItemKind, string> = { event: "event", workout: "workout", travel: "travel", leave: "leave by" };

/** The phone shows six hours of the band at a time; the rest scrolls sideways. Desktop shows the whole day. */
const PHONE_WINDOW_HOURS = 6;
/** A mark is at least this wide so its title reads; lanes keep neighbors apart. */
const MIN_MARK_PX = 120;

interface Props {
  now: Date;
  sky: Sky | null;
  items: DayItem[];
  sentence: string;
  detail?: string | null;
  mode?: string | null;
  /** Lets the wall view scale the band and type up. */
  size?: "normal" | "wall";
}

/** The one bold element: the day as a band of sky, with events, workouts, travel and leave-by marks on it, now marked, past items receded. */
export function DayLine({ now, sky, items, sentence, detail, mode, size = "normal" }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const nowFraction = fraction(now, now);
  const bandWidthPhone = `${(100 * (DAY_MINUTES / 60)) / PHONE_WINDOW_HOURS}%`;
  const placed = useRef<number | null>(null);
  // On the phone, start the window at now (less a little) so the next six hours are the ones in view. It follows the
  // clock until someone scrolls the band; from then on it stays where they left it.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const place = () => {
      if (el.scrollWidth <= el.clientWidth + 1) return;
      if (placed.current !== null && Math.abs(el.scrollLeft - placed.current) > 2) return;
      const minutes = minuteOfBand(now, now);
      const startMinute = Math.max(0, Math.min(DAY_MINUTES - PHONE_WINDOW_HOURS * 60, minutes - 30));
      el.scrollLeft = (startMinute / DAY_MINUTES) * el.scrollWidth;
      placed.current = el.scrollLeft;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [now]);
  const wall = size === "wall";
  const bandHeight = wall ? "h-40" : "h-24";
  const list = items.map(
    (it) => `${KIND_WORD[it.kind]}: ${it.title} at ${clock(it.start)}${it.end > it.start ? ` until ${clock(it.end)}` : ""}${it.end < now ? ", done" : ""}`,
  );
  return (
    <section aria-labelledby="dayline-sentence" className="rounded-band bg-surface p-2 md:p-3">
      <div ref={scroller} className="scroll-x rounded-[20px]" aria-hidden>
        <div className={`relative ${bandHeight} min-w-full md:!w-full`} style={{ width: bandWidthPhone, backgroundImage: skyGradient(sky, now) }}>
          {hourTicks().map((t) =>
            t.hour < 24 ? (
              <span
                key={t.hour}
                className={`absolute bottom-0 -translate-x-1/2 rounded-t px-1 text-small font-semibold text-white ${t.hour % 3 === 0 ? "" : "md:inline hidden"} ${wall ? "text-body" : ""}`}
                style={{ left: `${t.fraction * 100}%`, textShadow: "0 1px 2px rgb(0 0 0 / 0.8)" }}
              >
                {t.label}
              </span>
            ) : null,
          )}
          {items.map((it, i) => {
            const left = fraction(it.start, now) * 100;
            const right = fraction(it.end, now) * 100;
            const width = Math.max(wall ? 1.2 : 0.8, right - left);
            const past = it.end < now;
            const Icon = KIND_ICON[it.kind];
            const lane = i % 2;
            return (
              <div
                key={it.id}
                className={`absolute flex items-center gap-1 overflow-hidden rounded-control px-1.5 text-onfill ${KIND_CLASS[it.kind]} ${past ? "opacity-45" : "shadow-float"} ${wall ? "h-9 text-body" : "h-6 text-small"}`}
                style={{
                  left: `${left}%`,
                  width: `${width}%`,
                  minWidth: wall ? 160 : MIN_MARK_PX,
                  top: wall ? (lane ? 56 : 16) : lane ? 36 : 8,
                  maxWidth: "48%",
                }}
                title={`${it.title} at ${clock(it.start)}`}
              >
                <Icon aria-hidden className={`${wall ? "h-5 w-5" : "h-3.5 w-3.5"} shrink-0`} />
                <span className="truncate font-semibold">{it.title}</span>
              </div>
            );
          })}
          <div className="absolute top-0 h-full w-0.5 bg-white" style={{ left: `${nowFraction * 100}%` }}>
            <span
              className={`absolute -top-0 left-1/2 -translate-x-1/2 rounded-b-control bg-white px-1 text-small font-semibold text-black ${wall ? "text-body" : ""}`}
            >
              now
            </span>
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 px-2 pb-1 md:px-1">
        <p id="dayline-sentence" className={`${wall ? "text-[56px] font-bold leading-tight" : "text-hero-phone md:text-hero"} text-txt`}>
          {sentence}
        </p>
        {mode && (
          <Link
            to="/modes"
            className={`tap-ack inline-flex min-h-10 items-center rounded-control bg-raised px-2 py-1 font-semibold text-txt2 ${wall ? "pointer-events-none text-title" : "text-small"}`}
            aria-label={`Life mode ${mode}, open modes`}
          >
            {mode}
          </Link>
        )}
        {detail && <p className={`w-full ${wall ? "text-title" : "text-body"} text-txt2`}>{detail}</p>}
      </div>
      <ul className="sr-only" aria-label="Today on the day line">
        {list.length === 0 ? <li>Nothing on the calendar today.</li> : list.map((line, i) => <li key={i}>{line}</li>)}
      </ul>
    </section>
  );
}
