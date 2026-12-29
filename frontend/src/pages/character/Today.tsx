import { Bed, Circle, CircleCheck, CircleX, ShieldAlert, Sparkles } from "lucide-react";
import type { BossFight, CharacterData, Quest } from "../../api/types";
import { BossArt } from "../../components/BossArt";
import { ProgressBar } from "../../components/Bars";
import { Money } from "../../components/Money";
import { formatDateOnly } from "../../lib/format";
import { STATS, fightWords } from "../../lib/progress";
import { Panel } from "../smarthome/Panel";
import { ChapterNow, SeasonNow } from "./Saga";

function QuestRow({ q }: { q: Quest }) {
  const resting = q.key === "rest" && !q.failed && !q.done;
  const Icon = q.done ? CircleCheck : q.failed ? CircleX : resting ? Bed : Circle;
  return (
    <li className="flex items-center gap-3 rounded-lg bg-ink-900/50 px-3 py-2.5">
      <Icon size={22} className={`shrink-0 ${q.done ? "text-emerald-400" : "text-ink-400"}`} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className={`text-sm font-medium ${q.done ? "text-ink-300" : "text-ink-100"}`}>{q.words}</p>
        {resting && <p className="text-xs text-ink-300">Counts at midnight if you skip the gym</p>}
        {q.failed && <p className="text-xs text-ink-300">You trained anyway. It still counts as a workout.</p>}
        {q.need > 1 && !q.done && <ProgressBar className="mt-1.5" value={q.have} max={q.need} height="h-1.5" label={q.words} />}
      </div>
      <span className="tabular shrink-0 text-xs text-ink-300">
        {q.done ? "Done" : q.need > 1 ? `${q.have} of ${q.need}` : ""} <span className="ml-1 text-ink-100">+{q.xp} XP</span>
      </span>
    </li>
  );
}

function Quests({ data }: { data: CharacterData }) {
  const done = data.quests.filter((q) => q.done).length;
  return (
    <Panel title="Today's quests" note={`${done} of ${data.quests.length} done`} order={1}>
      <ul className="space-y-2">
        {data.quests.map((q) => (
          <QuestRow key={q.key} q={q} />
        ))}
      </ul>
      {done > 0 && done === data.quests.length ? (
        <p className="mt-2 flex items-center gap-2 text-sm font-medium text-emerald-300">
          <Sparkles size={16} aria-hidden /> A perfect day: 20 XP more
        </p>
      ) : (
        <p className="mt-2 text-xs text-ink-400">Finish them all for 20 XP more. They check themselves off.</p>
      )}
      <h3 className="mb-2 mt-5 text-sm font-semibold text-ink-200">This week's bounties</h3>
      <ul className="space-y-2">
        {data.bounties.map((q) => (
          <QuestRow key={q.key} q={q} />
        ))}
      </ul>
    </Panel>
  );
}

/** The boss's health at the end of each day. The number is on the bar above; this shows how the fight went. */
function Trail({ boss }: { boss: BossFight }) {
  const n = new Date(Number(boss.month.slice(0, 4)), Number(boss.month.slice(5)), 0).getDate();
  const x = (i: number) => (i / (n - 1)) * 300;
  const y = (hp: number) => 46 - (hp / boss.hp_max) * 42;
  const line = boss.trail.map((hp, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(hp).toFixed(1)}`).join(" ");
  if (boss.trail.length < 2) return null;
  return (
    <svg
      viewBox="0 0 300 48"
      className="mt-3 h-14 w-full"
      preserveAspectRatio="none"
      role="img"
      aria-label={`Boss health by day, from ${boss.trail[0]} to ${boss.hp}`}
    >
      <path d={`${line} L${x(boss.trail.length - 1)} 46 L0 46 Z`} fill="#f87171" opacity="0.18" />
      <path d={line} fill="none" stroke="#f87171" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      <path d="M0 46 H300" stroke="currentColor" className="text-ink-600" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Boss({ boss }: { boss: BossFight }) {
  const landed = boss.hits.filter((h) => h.count > 0);
  return (
    <Panel title={`${boss.month_name}'s boss`} order={1}>
      <div className="flex items-center gap-4">
        <div className="shrink-0 rounded-xl bg-ink-900/60 p-2">
          <BossArt boss={boss} className="h-28 w-28" />
        </div>
        <div className="min-w-0">
          <p className="text-xl font-semibold leading-tight text-ink-100">{boss.name}</p>
          <p className="mt-1 text-sm text-ink-300">{boss.line}</p>
          <p className="mt-2 text-sm text-ink-200">Weak to {boss.weak_to}: double damage</p>
        </div>
      </div>
      <div className="mt-4 space-y-3">
        <div>
          <div className="mb-1 flex justify-between text-sm">
            <span className="text-ink-200">Boss health</span>
            <span className="tabular text-ink-300">
              {boss.hp} of {boss.hp_max}
            </span>
          </div>
          <ProgressBar value={boss.hp} max={boss.hp_max} color="bg-red-400" height="h-3" label="Boss health" />
          <Trail boss={boss} />
        </div>
        {boss.shield ? (
          <div>
            <div className="mb-1 flex justify-between gap-3 text-sm">
              <span className="text-ink-200">Your health: the month's spend money</span>
              <span className="tabular shrink-0 text-ink-300">
                <Money value={boss.shield.left} whole /> left
              </span>
            </div>
            <ProgressBar value={boss.shield.pct} color={boss.shield.pct < 15 ? "bg-amber-400" : "bg-ok"} height="h-3" label="Your health" />
          </div>
        ) : (
          <p className="text-sm text-ink-400">
            {boss.budget_missing ? "Waiting for the bank data to show your health." : "No budget covers this month, so only the boss can fall."}
          </p>
        )}
      </div>
      <p className={`mt-4 text-sm font-medium ${boss.status === "knocked_out" ? "text-red-300" : "text-ink-100"}`}>{fightWords(boss)}</p>
      {landed.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {landed.map((h) => (
            <li key={h.kind} className="tabular flex justify-between gap-3">
              <span className="text-ink-300">
                {h.count} {h.words}
              </span>
              <span className="text-ink-200">{h.damage} damage</span>
            </li>
          ))}
        </ul>
      )}
      {boss.last_blow && (
        <p className="mt-2 text-sm text-ink-300">
          Final blow on {formatDateOnly(boss.last_blow.day, "MMMM d")}: {boss.last_blow.label}
        </p>
      )}
      <p className="mt-3 text-xs text-ink-400">Damage: {boss.hits.map((h) => `${h.one} ${h.each}`).join(", ")}.</p>
    </Panel>
  );
}

function Effects({ data }: { data: CharacterData }) {
  return (
    <Panel title="Buffs and curses" order={3}>
      {data.effects.length === 0 ? (
        <p className="text-sm text-ink-300">Nothing on you right now, good or bad.</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {data.effects.map((e) => (
            <li key={e.key} className={`rounded-lg border p-3 ${e.good ? "border-emerald-500/30 bg-emerald-500/10" : "border-red-500/30 bg-red-500/10"}`}>
              <p className="flex items-center gap-2 text-sm font-semibold text-ink-100">
                {e.good ? <Sparkles size={16} className="text-emerald-300" aria-hidden /> : <ShieldAlert size={16} className="text-red-300" aria-hidden />}
                {e.name}
                <span className="sr-only">{e.good ? "(helps)" : "(hurts)"}</span>
              </p>
              <p className="mt-1 text-xs text-ink-200">{e.why}</p>
              <p className="text-xs text-ink-300">{e.tip}</p>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Recent({ data }: { data: CharacterData }) {
  return (
    <Panel title="Latest XP" order={4}>
      <ul className="space-y-2">
        {data.recent.map((e, i) => {
          const { icon: Icon, text } = STATS[e.stat];
          return (
            <li key={i} className="flex items-center gap-2.5 text-sm">
              <Icon size={15} className={`shrink-0 ${text}`} aria-hidden />
              <span className="min-w-0 flex-1 truncate text-ink-200" title={e.label}>
                {e.label}
              </span>
              <span className="shrink-0 text-xs text-ink-400">{formatDateOnly(e.day)}</span>
              <span className="tabular w-10 shrink-0 text-right text-ink-100">+{e.xp}</span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

export function TodayTab({ data }: { data: CharacterData }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
      <div className="min-w-0 space-y-4">
        <Quests data={data} />
        <ChapterNow data={data} order={2} />
        <Effects data={data} />
      </div>
      <div className="min-w-0 space-y-4">
        <Boss boss={data.boss} />
        <SeasonNow data={data} order={2} />
        <Recent data={data} />
      </div>
    </div>
  );
}
