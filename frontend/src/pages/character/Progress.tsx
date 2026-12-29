import { Award, Castle, Flame, Shirt, TrendingUp, Trophy } from "lucide-react";
import type { CharacterData, StatKey } from "../../api/types";
import { ProgressBar } from "../../components/Bars";
import { formatDateOnly } from "../../lib/format";
import { STATS, num } from "../../lib/progress";
import { Panel } from "../smarthome/Panel";

/** The skill a stat has reached, and the next one with its level. */
function SkillLine({ data, stat }: { data: CharacterData; stat: StatKey }) {
  const all = data.skills.find((s) => s.stat === stat)?.skills ?? [];
  const learned = all.filter((s) => s.learned);
  const next = all.find((s) => !s.learned);
  return (
    <p className="mt-0.5 text-xs text-ink-300">
      {learned.length > 0 && <span className="font-medium text-ink-100">{learned[learned.length - 1]?.name}. </span>}
      {next ? `${next.name} at level ${next.level}` : "Every skill learned"}
    </p>
  );
}

function Stats({ data }: { data: CharacterData }) {
  return (
    <Panel title="Stats" order={2}>
      <ul className="grid gap-4 sm:grid-cols-2">
        {data.stats.map((s) => {
          const { label, icon: Icon, from, text, bar } = STATS[s.key];
          return (
            <li key={s.key}>
              <div className="flex items-center gap-2">
                <Icon size={18} className={text} aria-hidden />
                <span className="text-sm font-semibold text-ink-100">{label}</span>
                {s.week > 0 && <span className="tabular text-xs text-ink-300">+{s.week} this week</span>}
                <span className="tabular ml-auto text-lg font-semibold text-ink-100">{s.level}</span>
              </div>
              <ProgressBar className="mt-1.5" value={s.into} max={s.needs} color={bar} label={`${label}, progress to level ${s.level + 1}`} />
              <p className="mt-1 text-xs text-ink-400">{from}</p>
              <SkillLine data={data} stat={s.key} />
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

/** Twelve weeks of XP. The value sits on the best week and this one; every bar says its own to a screen reader. */
function Weeks({ data }: { data: CharacterData }) {
  const top = Math.max(1, ...data.weeks.map((w) => w.xp));
  const best = data.weeks.findIndex((w) => w.xp === top);
  const last = data.weeks.length - 1;
  return (
    <Panel title="XP by week" note="The last 12 weeks" order={3}>
      <ol className="flex h-32 items-end gap-1.5">
        {data.weeks.map((w, i) => (
          <li
            key={w.week_start}
            className="flex h-full min-w-0 flex-1 flex-col justify-end text-center"
            title={`Week of ${formatDateOnly(w.week_start)}: ${num(w.xp)} XP`}
          >
            {(i === best || i === last) && (
              <span className="tabular text-[11px] text-ink-200" aria-hidden>
                {num(w.xp)}
              </span>
            )}
            <span className="sr-only">
              Week of {formatDateOnly(w.week_start)}: {num(w.xp)} XP
            </span>
            <span
              className={`block rounded-t ${i === last ? "bg-accent" : "bg-ink-500"}`}
              style={{ height: `${Math.max(2, (w.xp / top) * 80)}%` }}
              aria-hidden
            />
          </li>
        ))}
      </ol>
      <div className="mt-1 flex justify-between text-[11px] text-ink-400" aria-hidden>
        <span>{formatDateOnly(data.weeks[0]?.week_start)}</span>
        <span>This week</span>
      </div>
    </Panel>
  );
}

/** Half a year of days, a column a week. Four steps of one color; every square says its own number. */
function Calendar({ data }: { data: CharacterData }) {
  const days = data.calendar;
  const active = days.filter((d) => d.xp > 0);
  const top = Math.max(1, ...active.map((d) => d.xp));
  const shade = (xp: number) => (xp === 0 ? "#2a2e37" : ["#1f5c46", "#2b8a62", "#3fbf83", "#86efac"][Math.min(3, Math.floor((xp / top) * 4))]);
  const months = days.filter((d, i) => i % 7 === 0 && Number(d.day.slice(8)) <= 7).map((d) => ({ x: days.indexOf(d) / 7, day: d.day }));
  return (
    <Panel title="Every day" note={`${active.length} of ${days.length} days earned something`} order={2}>
      <svg
        viewBox="0 0 364 112"
        className="w-full"
        role="img"
        aria-label={`XP by day for half a year: ${active.length} of ${days.length} days earned something`}
      >
        {months.map((m) => (
          <text key={m.day} x={m.x * 14} y="9" fontSize="9" className="fill-ink-300">
            {formatDateOnly(m.day, "MMM")}
          </text>
        ))}
        {days.map((d, i) => (
          <rect key={d.day} x={Math.floor(i / 7) * 14} y={14 + (i % 7) * 14} width="12" height="12" rx="2.5" fill={shade(d.xp)}>
            <title>{`${formatDateOnly(d.day)}: ${num(d.xp)} XP`}</title>
          </rect>
        ))}
      </svg>
    </Panel>
  );
}

const AHEAD = { level: TrendingUp, home: Castle, gear: Shirt };

function Forecast({ data }: { data: CharacterData }) {
  if (data.forecast.length === 0) return null;
  return (
    <Panel title="What comes next" note="At your pace of the last 4 weeks" order={1}>
      <ul className="space-y-2.5">
        {data.forecast.map((f) => {
          const Icon = AHEAD[f.kind];
          return (
            <li key={f.name} className="flex items-center gap-3 text-sm">
              <Icon size={17} className="shrink-0 text-ink-300" aria-hidden />
              <span className="min-w-0 flex-1 text-ink-100">{f.name}</span>
              <span className="tabular shrink-0 text-ink-300">around {formatDateOnly(f.day)}</span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Duel({ data }: { data: CharacterData }) {
  const { rounds, you, shadow } = data.duel;
  const words = you > shadow ? "You are ahead of last week" : you < shadow ? "Last week's you is ahead" : "Even so far";
  return (
    <Panel title="Duel with last week" note="Up to the same weekday" order={2}>
      {rounds.length === 0 ? (
        <p className="text-sm text-ink-300">Nothing yet from either of you. Land the first hit.</p>
      ) : (
        <>
          <p className="text-base font-semibold text-ink-100">
            {words}
            {you !== shadow && (
              <span className="tabular text-ink-300">
                , {Math.max(you, shadow)} to {Math.min(you, shadow)}
              </span>
            )}
          </p>
          <ul className="mt-3 space-y-3">
            {rounds.map((r) => {
              const { label, bar } = STATS[r.stat];
              const top = Math.max(r.you, r.shadow, 1);
              return (
                <li key={r.stat} className="text-sm">
                  <p className="flex justify-between gap-3">
                    <span className="text-ink-200">{label}</span>
                    <span className="tabular text-ink-300">
                      {num(r.you)} XP, last week {num(r.shadow)}
                    </span>
                  </p>
                  <div className="mt-1 space-y-1" aria-hidden>
                    <div className={`h-2 rounded-full ${bar}`} style={{ width: `${Math.max(1, (r.you / top) * 100)}%` }} />
                    <div className="h-2 rounded-full bg-ink-500" style={{ width: `${Math.max(1, (r.shadow / top) * 100)}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Panel>
  );
}

function Streaks({ data }: { data: CharacterData }) {
  return (
    <Panel title="Streaks" order={3}>
      <ul className="space-y-3">
        {data.streaks.map((s) => (
          <li key={s.key} className="flex items-center gap-3">
            <Flame size={22} className={`shrink-0 ${s.now >= 3 ? "text-orange-400" : s.now > 0 ? "text-orange-300/70" : "text-ink-600"}`} aria-hidden />
            <span className="tabular w-8 text-xl font-semibold text-ink-100">{s.now}</span>
            <span className="min-w-0 flex-1 text-sm text-ink-200">{s.words} in a row</span>
            <span className="tabular shrink-0 text-xs text-ink-300">{s.best > 0 && s.now === s.best ? "Your best yet" : `Best ${s.best}`}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Records({ data }: { data: CharacterData }) {
  if (data.records.length === 0) return null;
  return (
    <Panel title="Hall of records" order={5}>
      <ul className="space-y-2.5">
        {data.records.map((r) => (
          <li key={r.name} className="flex items-center gap-3 text-sm">
            <Trophy size={16} className="shrink-0 text-amber-300" aria-hidden />
            <span className="min-w-0 flex-1 text-ink-200">{r.name}</span>
            <span className="tabular shrink-0 text-right font-medium text-ink-100">
              {r.value}
              <span className="block text-xs font-normal text-ink-400">{formatDateOnly(r.day)}</span>
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const TIER: Record<string, string> = {
  Bronze: "text-orange-300",
  Silver: "text-slate-200",
  Gold: "text-amber-300",
  Diamond: "text-cyan-300",
  Master: "text-emerald-300",
  Grandmaster: "text-violet-300",
  Mythic: "text-rose-300",
  Immortal: "text-yellow-100",
};

function Badges({ data }: { data: CharacterData }) {
  return (
    <Panel title="Badges" note={`${data.badges.filter((b) => b.tier).length} of ${data.badges.length}`} order={4}>
      <ul className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        {data.badges.map((b) => (
          <li key={b.key} className="flex items-center gap-3">
            <Award size={24} className={`shrink-0 ${b.tier ? TIER[b.tier] : "text-ink-600"}`} aria-hidden />
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink-100">
                {b.name}
                {b.tier && <span className="text-ink-300">, {b.tier}</span>}
              </p>
              <p className="tabular text-xs text-ink-300">
                {num(b.count)}
                {b.next ? ` of ${num(b.next)}` : ""} {b.words}
                {b.next_tier ? ` for ${b.next_tier}` : ""}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function ProgressTab({ data }: { data: CharacterData }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
      <div className="min-w-0 space-y-4">
        <Stats data={data} />
        <Calendar data={data} />
        <Weeks data={data} />
        <Records data={data} />
      </div>
      <div className="min-w-0 space-y-4">
        <Forecast data={data} />
        <Duel data={data} />
        <Streaks data={data} />
        <Badges data={data} />
      </div>
    </div>
  );
}
