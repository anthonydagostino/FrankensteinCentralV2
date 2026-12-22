import { useMemo } from "react";
import type { PublicConfig } from "../../api/types";
import { useAttention, useBenefitsSummary, useBrief, useCalendar, useFinance, useMode, useOura, useTraining, useTransit, useWeather } from "../../api/hooks";
import { MODE_LABEL } from "../../lib/modes";
import { useNow } from "../../lib/useNow";
import { Money } from "../../components/Money";
import { DayLine } from "../components/DayLine";
import { nextUpSentence } from "../lib/dayline";
import { comingUp, dayItems, moneyGlance, nextTimed, nextTrip, skyFor, workoutGlance } from "../lib/home";
import { pickNeeds } from "../lib/needs";
import { clock, daysWords, inWords } from "../lib/words";

const fmtClock = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const fmtDate = (d: Date) => d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/New_York" });

/** The wall display: seven things, nothing under 24px, read only. */
export function WallPage({ config }: { config?: PublicConfig }) {
  const now = useNow(15_000);
  const location = config?.selected_location;
  const calendar = useCalendar(14);
  const weather = useWeather(location);
  const brief = useBrief(location);
  const attention = useAttention(location);
  const finance = useFinance();
  const training = useTraining();
  const oura = useOura();
  const transit = useTransit();
  const benefits = useBenefitsSummary();
  const mode = useMode();
  const cal = calendar.data?.data;
  const wx = weather.data?.data;
  const br = brief.data?.data;
  const items = useMemo(() => dayItems(cal, oura.data?.data, br, now), [cal, oura.data?.data, br, now]);
  const sky = useMemo(() => skyFor(wx, now), [wx, now]);
  const leave = br?.leave ? { at: new Date(br.leave.at), event: br.leave.event } : null;
  const sentenceText = nextUpSentence(now, leave, nextTimed(cal), { inWords, clock });
  const needs = pickNeeds(attention.data?.data?.items, br?.actions, 2);
  const money = moneyGlance(finance.data?.data, now);
  const workout = workoutGlance(training.data?.data, oura.data?.data);
  const modeData = mode.data?.data;
  const traveling = modeData?.mode === "WORK_TRAVEL" || modeData?.mode === "VACATION" || modeData?.mode === "WEEKEND_AWAY";
  const trip = nextTrip(cal, now, 30);
  const trains = (transit.data?.data?.outbound ?? []).filter((d) => d.state !== "departed").slice(0, 2);
  const coming = comingUp(finance.data?.data, benefits.data?.data, trip, 3).map((c) => ({ key: c.key, text: c.text, when: c.detail }));
  return (
    <div className="min-h-screen p-8 text-[24px] leading-snug" aria-label="Wall display">
      <header className="mb-6 flex items-baseline justify-between gap-6">
        <p className="text-[72px] font-bold tabular-nums leading-none text-txt">{fmtClock(now)}</p>
        <p className="text-[32px] text-txt2">{fmtDate(now)}</p>
        <p className="ml-auto text-[32px] tabular-nums text-txt">{wx?.current ? `${wx.current.temp ?? "--"}° ${wx.current.label.toLowerCase()}` : ""}</p>
      </header>
      <DayLine now={now} sky={sky} items={items} sentence={sentenceText} mode={modeData ? MODE_LABEL[modeData.mode] : null} size="wall" />
      <div className="mt-6 grid grid-cols-3 gap-6">
        <section aria-label="Needs you" className="rounded-tile bg-surface p-6">
          <h2 className="text-[28px] font-semibold text-txt">Needs you</h2>
          {needs.length === 0 ? (
            <p className="mt-3 text-txt2">Nothing right now.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {needs.map((n) => (
                <li key={n.key} className={`font-semibold ${n.level === "urgent" ? "text-urgent" : n.level === "warning" ? "text-warning" : "text-txt"}`}>
                  {n.level === "urgent" ? "Urgent: " : ""}
                  {n.title}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-label="Safe to spend" className="rounded-tile bg-surface p-6">
          <h2 className="text-[28px] font-semibold text-txt">Safe to spend</h2>
          <p className="mt-2 text-[64px] font-bold tabular-nums leading-none text-txt">
            {money?.left !== null && money ? <Money value={money.left} whole /> : "Unknown"}
          </p>
          {money?.perDay !== null && money && (
            <p className="mt-3 text-txt2">
              <Money value={money.perDay} whole /> a day for {money.daysLeft} days
            </p>
          )}
        </section>
        <section aria-label={traveling ? "Trip" : "Workout"} className="rounded-tile bg-surface p-6">
          <h2 className="text-[28px] font-semibold text-txt">{traveling ? "Trip" : "Workout"}</h2>
          <p className="mt-2 text-[40px] font-bold leading-tight text-txt">
            {traveling ? (trip ? `${trip.title} ${daysWords(trip.days)}` : "On the road") : (workout?.answer ?? "No session data")}
          </p>
          {!traveling && workout?.reason && <p className="mt-3 text-txt2">{workout.reason}</p>}
        </section>
      </div>
      <div className="mt-6 grid grid-cols-2 gap-6">
        <section aria-label="Next trains" className="rounded-tile bg-surface p-6">
          <h2 className="text-[28px] font-semibold text-txt">Next trains</h2>
          {trains.length === 0 ? (
            <p className="mt-3 text-txt2">No departures listed.</p>
          ) : (
            <ul className="mt-3 flex gap-8">
              {trains.map((d) => (
                <li key={d.train_id} className="tabular-nums">
                  <span className="text-[40px] font-bold text-txt">{clock(d.departs)}</span>
                  <span className={`ml-3 ${d.state === "delayed" ? "text-warning" : "text-txt2"}`}>
                    {d.state === "delayed" ? `${d.delay_min} min late` : d.state === "cancelled" ? "cancelled" : "on time"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-label="Coming up" className="rounded-tile bg-surface p-6">
          <h2 className="text-[28px] font-semibold text-txt">Coming up</h2>
          {coming.length === 0 ? (
            <p className="mt-3 text-txt2">Nothing due in two weeks.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {coming.map((c) => (
                <li key={c.key} className="flex justify-between gap-4">
                  <span className="truncate text-txt">{c.text}</span>
                  <span className="shrink-0 text-txt2">{c.when}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
