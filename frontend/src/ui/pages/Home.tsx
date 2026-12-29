import { BedDouble, CalendarClock, CloudSun, Dumbbell, ListTodo, Plane, Scale, TrainFront, Trophy, Wallet, Zap } from "lucide-react";
import { useMemo, useState } from "react";
import { SafeAnswer, SafeContext } from "../components/SafeToSpend";
import { Link } from "react-router-dom";
import type { PublicConfig } from "../../api/types";
import {
  useAttention,
  useBenefitsSummary,
  useBrief,
  useCalendar,
  useWeekly,
  useContainers,
  useDismissAttention,
  useFinance,
  useMode,
  useOura,
  usePlans,
  useProbes,
  useSubway,
  useTasks,
  useEnergy,
  useMilestones,
  useTraining,
  useTransit,
  useVault,
  useWeather,
  useWithings,
} from "../../api/hooks";
import { MODE_LABEL } from "../../lib/modes";
import { tasksLine } from "../../lib/tasks";
import { useNow } from "../../lib/useNow";
import { Money } from "../../components/Money";
import { SectionTitle } from "../components/Bits";
import { Bars, Progress, Trend } from "../components/Charts";
import { DayLine } from "../components/DayLine";
import { NeedsYou } from "../components/NeedsYou";
import { ClassicIsland } from "../components/ClassicIsland";
import { WeeklyWidget } from "../../widgets/Weekly";
import { SystemsLine } from "../components/SystemsLine";
import { Tile } from "../components/Tile";
import { nextUpSentence } from "../lib/dayline";
import { comingUp, dayItems, moneyGlance, nextTimed, nextTrip, skyFor, sleepGlance, trainsGlance, weightGlance, workoutGlance } from "../lib/home";
import { pickNeeds } from "../lib/needs";
import { readEnvelope, type TileState } from "../lib/tile";
import { clock, daysWords, dollars, inWords, sentence } from "../lib/words";
import { weatherGlance } from "../lib/weather";
import { energyBars, energyContext, wattsWords } from "../../lib/energy";

function raise(base: TileState, level: "warning" | "urgent" | null): TileState {
  if (base !== "normal" && base !== "stale") return base;
  return level ?? base;
}

/** Home: the day line and the sentence, Needs you, Today, Coming up, Systems. The first three never move; modes reorder the rest. */
export function HomePage({ config, readOnly }: { config?: PublicConfig; readOnly: boolean }) {
  const now = useNow(30_000);
  const location = config?.selected_location;
  const calendar = useCalendar(14);
  const resetDue = useWeekly().data?.data?.due ?? false;
  const weather = useWeather(location);
  const brief = useBrief(location);
  const attention = useAttention(location);
  const finance = useFinance();
  const training = useTraining();
  const oura = useOura();
  const withings = useWithings();
  const transit = useTransit();
  const subway = useSubway();
  const benefits = useBenefitsSummary();
  const plans = usePlans();
  const tasks = useTasks();
  const milestones = useMilestones();
  const energy = useEnergy();
  const containers = useContainers();
  const vault = useVault();
  const probes = useProbes();
  const mode = useMode();

  const cal = calendar.data?.data;
  const wx = weather.data?.data;
  const br = brief.data?.data;
  const fin = finance.data?.data;
  const tr = training.data?.data;
  const ou = oura.data?.data;
  const wi = withings.data?.data;
  const modeData = mode.data?.data;
  const hidden = new Set(modeData?.reactions?.hidden ?? []);

  const items = useMemo(() => dayItems(cal, ou, br, now), [cal, ou, br, now]);
  const sky = useMemo(() => skyFor(wx, now), [wx, now]);
  const leave = br?.leave ? { at: new Date(br.leave.at), event: br.leave.event } : null;
  const sentenceText = nextUpSentence(now, leave, nextTimed(cal), { inWords, clock });
  const detail =
    br?.leave?.train && leave && leave.at > now
      ? `Take the ${clock(br.leave.train.departs)} from ${br.leave.train.origin}${br.leave.train.via ? ` via ${br.leave.train.via}` : ""}${br.leave.train.delay_min ? `, running ${br.leave.train.delay_min} min late` : ""}`
      : cal?.next_event?.location
        ? `${cal.next_event.title} at ${cal.next_event.location}`
        : null;

  const dismiss = useDismissAttention();
  const [gone, setGone] = useState<Set<string>>(() => new Set());
  const needs = pickNeeds(
    attention.data?.data?.items?.filter((it) => !gone.has(it.id)),
    br?.actions,
  );
  const gotIt = (id: string) => {
    setGone((prev) => new Set(prev).add(id));
    dismiss.mutate({ id, location });
  };
  const needsLoading = attention.isLoading && brief.isLoading;

  const money = moneyGlance(fin, now);
  const workout = workoutGlance(tr, ou);
  const weight = weightGlance(wi, tr);
  const sleep = sleepGlance(ou);
  const trains = trainsGlance(transit.data?.data, subway.data?.data?.disruptions ?? 0, subway.data?.data?.alerts.flatMap((a) => a.routes) ?? []);
  const wxGlance = weatherGlance(wx, br, now);
  const trip = nextTrip(cal, now, 14, plans.data?.data?.next);
  const traveling = modeData?.mode === "WORK_TRAVEL" || modeData?.mode === "VACATION" || modeData?.mode === "WEEKEND_AWAY";

  const moneyRead = readEnvelope(finance, { now, empty: !!fin && fin.left_to_spend === null && fin.bills.length === 0 });
  const workoutRead = readEnvelope(training.data ? training : oura, { now, empty: !workout });
  const weightRead = readEnvelope(withings.data?.data ? withings : training, { now, empty: !weight });
  const sleepRead = readEnvelope(oura, { now, empty: !sleep });
  const trainsRead = readEnvelope(transit, { now, empty: !trains });
  const wxRead = readEnvelope(weather, { now, empty: !wx?.current });

  const todo = tasks.data?.data;
  const nextTask = todo?.tasks.find((t) => t.status !== "done" && t.due_label);
  const tasksRead = readEnvelope(tasks, { now });

  const coming = comingUp(fin, benefits.data?.data, trip);
  const ms = milestones.data?.data;
  const milestone = ms?.reached[0] ?? ms?.next[0] ?? null;
  const milestoneRead = readEnvelope(milestones, { now, empty: !milestone });
  const en = energy.data?.data;
  const energyRead = readEnvelope(energy, { now, empty: !en?.measured });
  const energyBarPoints = en ? energyBars(en) : null;

  const tiles = [
    !hidden.has("finance") && (
      <Tile
        key="money"
        title="Safe to spend"
        area="money"
        icon={Wallet}
        state={moneyRead.state}
        problem={moneyRead.problem}
        updatedAt={moneyRead.updatedAt}
        now={now}
        to="/money"
        tinted
        answer={<SafeAnswer money={money} />}
        context={
          money ? (
            <>
              <SafeContext money={money} />
              {money.nextBill ? (
                <>
                  {" "}
                  {sentence(money.nextBill.name)} <Money value={money.nextBill.amount} whole /> {daysWords(money.nextBill.days)}.
                </>
              ) : null}
            </>
          ) : (
            "Waiting for Firefly."
          )
        }
        chart={
          money && money.budget > 0 ? (
            <Progress value={money.spent} max={money.budget} area="money" label={`Spent ${dollars(money.spent)} of ${dollars(money.budget)} this month`} />
          ) : undefined
        }
      />
    ),
    !hidden.has("training") && (
      <Tile
        key="workout"
        title="Workout"
        area="health"
        icon={Dumbbell}
        state={raise(workoutRead.state, workout?.atRisk ? "warning" : null)}
        problem={workoutRead.problem ?? "Connect Lock-In or the Oura ring to see today's session."}
        updatedAt={workoutRead.updatedAt}
        now={now}
        to="/health"
        answer={workout?.answer}
        context={
          workout
            ? [workout.reason, workout.streak !== null ? `${workout.streak} day streak${workout.atRisk ? ", at risk today" : ""}` : null]
                .filter(Boolean)
                .join(". ")
            : undefined
        }
        chart={
          workout?.week ? (
            <ol className="flex gap-1" aria-label={`${workout.week.filter((d) => d.done).length} of ${workout.week.length} sessions this week`}>
              {workout.week.map((d) => (
                <li
                  key={d.date}
                  className={`flex h-8 flex-1 items-center justify-center rounded-control text-small font-semibold ${d.done ? "bg-health text-onfill" : d.today ? "bg-raised text-txt ring-2 ring-health" : "bg-raised text-txt2"}`}
                >
                  {d.label.slice(0, 2)}
                </li>
              ))}
            </ol>
          ) : undefined
        }
      />
    ),
    !hidden.has("weather") && (
      <Tile
        key="weather"
        title="Weather"
        area="schedule"
        icon={CloudSun}
        state={raise(wxRead.state, wxGlance?.alert ? "warning" : null)}
        problem={wxRead.problem}
        updatedAt={wxRead.updatedAt}
        now={now}
        to="/life"
        span={4}
        className="col-span-2"
        answer={wxGlance?.answer}
        context={wxGlance?.context}
        chart={wxGlance ? <Bars area="schedule" label={wxGlance.chartLabel} unit="°" points={wxGlance.hours} height={64} /> : undefined}
      />
    ),
    !hidden.has("tasks") && (
      <Tile
        key="tasks"
        title="Tasks"
        area="schedule"
        icon={ListTodo}
        state={raise(tasksRead.state, todo?.overdue ? "warning" : null)}
        problem={tasksRead.problem}
        updatedAt={tasksRead.updatedAt}
        now={now}
        to="/tasks"
        span={4}
        className="col-span-2"
        answer={todo ? (todo.open === 0 ? "Nothing to do" : `${todo.open} to do`) : undefined}
        context={
          todo
            ? nextTask
              ? `${nextTask.title}: ${nextTask.due_label}${todo.overdue + todo.due_today > 1 ? `. ${tasksLine(todo)} in all` : ""}.`
              : "Tap to add something with a due date."
            : undefined
        }
      />
    ),
    !hidden.has("withings") && (
      <Tile
        key="weight"
        title="Weight"
        area="health"
        icon={Scale}
        state={raise(weightRead.state, weight?.warn ? "warning" : null)}
        problem={weightRead.problem ?? "Connect the Withings scale to see the trend."}
        updatedAt={weightRead.updatedAt}
        now={now}
        to="/health"
        answer={weight?.answer}
        context={weight?.context}
        chart={
          weight && weight.series.length > 1 ? (
            <Trend area="health" label={`Trend weight over ${weight.series.length} days`} points={weight.series} unit="" height={56} />
          ) : undefined
        }
      />
    ),
    !hidden.has("oura") && (
      <Tile
        key="sleep"
        title="Sleep"
        area="health"
        icon={BedDouble}
        state={raise(sleepRead.state, sleep?.warn ? "warning" : null)}
        problem={sleepRead.problem ?? "Connect the Oura ring to see last night."}
        updatedAt={sleepRead.updatedAt}
        now={now}
        to="/health"
        answer={sleep?.answer}
        context={sleep?.context}
      />
    ),
    !hidden.has("subway") && !traveling && (
      <Tile
        key="trains"
        title="Trains"
        area="schedule"
        icon={TrainFront}
        state={raise(trainsRead.state, trains?.warn ? "warning" : null)}
        problem={trainsRead.problem ?? "Set the NJ Transit stations in .env to see departures."}
        updatedAt={trainsRead.updatedAt}
        now={now}
        to="/life"
        className="col-span-2"
        answer={trains?.answer}
        context={trains?.context}
      />
    ),
    (traveling || (trip && trip.days <= 3)) && (
      <Tile
        key="trip"
        title="Trip"
        area="travel"
        icon={Plane}
        state={trip ? "normal" : "empty"}
        problem="Put the flight or hotel on the calendar and it shows up here, with the countdown."
        now={now}
        to="/life"
        span={8}
        className="col-span-2"
        tinted
        answer={trip ? (trip.away ? `In ${trip.place}` : trip.days === 0 ? `${trip.title} today` : `${trip.title} ${daysWords(trip.days)}`) : undefined}
        context={
          trip
            ? trip.packLeft !== undefined
              ? trip.away
                ? "Weather there and the way home are on the Life page."
                : trip.packLeft === 0
                  ? "All packed. The weather there is on the Life page."
                  : `${trip.packLeft} thing${trip.packLeft === 1 ? "" : "s"} left to pack.`
              : `${clock(trip.start)}${trip.location ? `, ${trip.location}` : ""}. Bookings and tasks live on the calendar.`
            : undefined
        }
      />
    ),
    !hidden.has("milestones") && (
      <Tile
        key="milestones"
        title="Milestones"
        area="money"
        icon={Trophy}
        state={milestoneRead.state}
        problem={milestoneRead.problem || "Net worth needs Firefly, lifting needs Lock-In."}
        updatedAt={milestoneRead.updatedAt}
        now={now}
        answer={milestone ? milestone.title : undefined}
        context={
          milestone ? (
            <>
              {milestone.new ? "Just crossed. " : ms?.reached[0] ? "" : "Next up. "}
              {milestone.detail}
              {ms?.streaks[0] ? ` ${ms.streaks[0].title}.` : ""}
            </>
          ) : undefined
        }
      />
    ),
    !hidden.has("energy") && energy.data?.configured && (
      <Tile
        key="energy"
        title="Energy"
        area="systems"
        icon={Zap}
        state={raise(energyRead.state, en?.away && en.lights_on.length > 0 ? "warning" : null)}
        problem={energyRead.problem ?? "Add a power sensor or an energy meter to Home Assistant and it shows up here."}
        updatedAt={energyRead.updatedAt}
        now={now}
        to="/smart-home"
        answer={en ? (wattsWords(en.watts_now) ?? (en.kwh_today !== null ? `${en.kwh_today.toFixed(1)} kWh` : undefined)) : undefined}
        context={en ? energyContext(en) : undefined}
        chart={energyBarPoints ? <Bars points={energyBarPoints} area="systems" unit=" kWh" label="Energy used each day this week" /> : undefined}
      />
    ),
  ].filter(Boolean);

  return (
    <div className="space-y-6 pt-2">
      <DayLine
        now={now}
        sky={sky}
        items={items}
        sentence={calendar.isLoading && !cal ? "Loading your day" : sentenceText}
        detail={detail}
        mode={modeData ? MODE_LABEL[modeData.mode] : null}
      />

      <NeedsYou items={needs} loading={needsLoading} onDismiss={readOnly ? undefined : gotIt} />

      {resetDue && (
        <ClassicIsland>
          <WeeklyWidget />
        </ClassicIsland>
      )}

      <section aria-labelledby="today-title">
        <SectionTitle id="today-title">Today</SectionTitle>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-12">{tiles}</div>
      </section>

      <section aria-labelledby="coming-title">
        <SectionTitle id="coming-title" note={<CalendarClock aria-hidden className="inline h-4 w-4" />}>
          Coming up
        </SectionTitle>
        <div className="rounded-tile bg-surface" style={{ minHeight: 64 }}>
          {finance.isLoading && benefits.isLoading ? (
            <div aria-hidden className="p-4">
              <div className="placeholder h-6 w-1/2" />
            </div>
          ) : coming.length === 0 ? (
            <p className="px-4 py-3 text-body text-txt2">Nothing due in the next two weeks.</p>
          ) : (
            <ul className="divide-y divide-raised">
              {coming.map((c) => (
                <li key={c.key}>
                  <Link to={c.to} className="tap-ack flex min-h-[48px] items-center justify-between gap-3 px-4 py-2 hover:bg-raised/60">
                    <span className="min-w-0 truncate text-body text-txt">{c.text}</span>
                    <span className="shrink-0 text-small text-txt2">{c.detail}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <SystemsLine containers={containers} vault={vault} probes={probes} now={now} />
    </div>
  );
}
