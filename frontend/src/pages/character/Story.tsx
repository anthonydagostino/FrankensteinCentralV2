import { Award, BookOpen, Compass, Landmark, MapPin, Skull, Sparkles, Star, TrendingUp, type LucideIcon } from "lucide-react";
import { useState } from "react";
import type { BossFight, CharacterData } from "../../api/types";
import { Avatar } from "../../components/Avatar";
import { BossArt } from "../../components/BossArt";
import { ProgressBar } from "../../components/Bars";
import { formatDateOnly } from "../../lib/format";
import { fightWords, num } from "../../lib/progress";
import { Panel } from "../smarthome/Panel";
import { Letters } from "./Letters";
import { Campaign, TrophyRoom } from "./Saga";

const NOTHING = {};

/** The figure as it was at the end of any month, next to today's. */
function TimeMachine({ data }: { data: CharacterData }) {
  const last = data.then.length - 1;
  const [at, setAt] = useState(0);
  const past = data.then[Math.min(at, last)];
  if (last < 1 || !past) return null;
  const now = data.then[last]!;
  const sum = (b: typeof past.body) => b.reduce((n, r) => n + r.sets, 0);
  return (
    <Panel title="Time machine" order={1}>
      <div className="grid grid-cols-2 gap-3 text-center">
        <figure>
          <Avatar
            data={data}
            look={{ body: past.body, build: past.build, outfit: past.outfit, ride: past.ride, tired: false }}
            worn={NOTHING}
            className="mx-auto h-60 w-full"
          />
          <figcaption className="text-sm text-ink-200">
            <span className="block font-semibold text-ink-100">{formatDateOnly(past.day, "MMMM yyyy")}</span>
            Level {past.level}, {num(sum(past.body))} sets
          </figcaption>
        </figure>
        <figure>
          <Avatar data={data} worn={NOTHING} className="mx-auto h-60 w-full" />
          <figcaption className="text-sm text-ink-200">
            <span className="block font-semibold text-ink-100">Today</span>
            Level {now.level}, {num(sum(now.body))} sets
          </figcaption>
        </figure>
      </div>
      <input
        type="range"
        min={0}
        max={last - 1}
        value={Math.min(at, last - 1)}
        onChange={(e) => setAt(Number(e.target.value))}
        className="mt-2 h-10 w-full accent-accent"
        aria-label="Month to look back to"
        aria-valuetext={formatDateOnly(past.day, "MMMM yyyy")}
      />
      <div className="flex justify-between text-xs text-ink-400" aria-hidden>
        <span>{formatDateOnly(data.then[0]?.day, "MMM yyyy")}</span>
        <span>{formatDateOnly(data.then[last - 1]?.day, "MMM yyyy")}</span>
      </div>
    </Panel>
  );
}

function LongRoad({ data }: { data: CharacterData }) {
  const road = data.road;
  if (!road) return null;
  const next = road.stops[road.here + 1];
  const from = road.stops[road.here]!;
  return (
    <Panel title="The long road" note={`${num(road.steps)} steps since ${formatDateOnly(road.since)}`} order={2}>
      <p className="text-xl font-semibold text-ink-100">
        <span className="tabular">{road.miles.toLocaleString("en-US")}</span> miles walked
      </p>
      {next && (
        <>
          <ProgressBar
            className="mt-2"
            value={road.miles - from.miles}
            max={next.miles - from.miles}
            color="bg-sky-400"
            height="h-3"
            label={`On the way to ${next.name}`}
          />
          <p className="mt-1.5 text-sm text-ink-300">
            {num(Math.ceil(next.miles - road.miles))} miles to {next.name}
          </p>
        </>
      )}
      <ol className="mt-4 space-y-3 border-l-2 border-ink-600 pl-4">
        {road.stops.map((s, i) => (
          <li key={s.name} className="relative">
            <span
              className={`absolute -left-[23px] top-1 h-3 w-3 rounded-full border-2 ${i === road.here ? "border-sky-300 bg-sky-400" : s.reached ? "border-sky-400 bg-ink-900" : "border-ink-500 bg-ink-900"}`}
              aria-hidden
            />
            <p className={`flex justify-between gap-3 text-sm ${s.reached ? "font-medium text-ink-100" : "text-ink-400"}`}>
              <span>{s.reached || i === road.here + 1 ? s.name : "Unknown"}</span>
              <span className="tabular shrink-0 text-xs">{num(s.miles)} mi</span>
            </p>
            {s.reached && <p className="text-xs text-ink-300">{s.line}</p>}
          </li>
        ))}
      </ol>
    </Panel>
  );
}

const KIND: Record<string, { icon: LucideIcon; text: string }> = {
  first: { icon: Sparkles, text: "text-yellow-200" },
  place: { icon: MapPin, text: "text-orange-300" },
  bucket: { icon: Star, text: "text-orange-300" },
  boss: { icon: Skull, text: "text-red-300" },
  oath: { icon: Landmark, text: "text-violet-300" },
  chapter: { icon: BookOpen, text: "text-violet-300" },
  badge: { icon: Award, text: "text-amber-300" },
  level: { icon: TrendingUp, text: "text-emerald-300" },
};
const SHOWN = 14;

function Chronicle({ data }: { data: CharacterData }) {
  const [all, setAll] = useState(false);
  const rows = all ? data.chronicle : data.chronicle.slice(0, SHOWN);
  return (
    <Panel title="The chronicle" note={`${data.chronicle.length} entries`} order={2}>
      <ol className="space-y-3.5">
        {rows.map((c, i) => {
          const { icon: Icon, text } = KIND[c.kind] ?? { icon: Compass, text: "text-ink-300" };
          return (
            <li key={`${c.day}${c.title}${i}`} className="flex gap-3">
              <Icon size={18} className={`mt-0.5 shrink-0 ${text}`} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="flex justify-between gap-3 text-sm font-medium text-ink-100">
                  {c.title}
                  <span className="shrink-0 text-xs font-normal text-ink-400">{formatDateOnly(c.day, "MMM d, yyyy")}</span>
                </p>
                <p className="text-sm text-ink-300">{c.line}</p>
              </div>
            </li>
          );
        })}
      </ol>
      {data.chronicle.length > SHOWN && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="mt-3 min-h-10 rounded-lg border border-ink-600 px-4 text-sm text-ink-200 hover:border-accent/60"
        >
          {all ? "Show less" : "Read the whole story"}
        </button>
      )}
    </Panel>
  );
}

function Past({ fights }: { fights: BossFight[] }) {
  if (fights.length === 0) return null;
  return (
    <Panel title="Past fights" note={`${fights.filter((f) => f.status === "won").length} won of ${fights.length}`} order={3}>
      <ul className="space-y-2">
        {fights.map((f) => (
          <li key={f.month} className="flex items-center gap-3 text-sm">
            <BossArt boss={f} className="h-12 w-12 shrink-0" />
            <div className="min-w-0">
              <p className="font-medium text-ink-100">
                {f.name}
                {(f.rank ?? 1) > 1 && <span className="text-ink-300">, rank {f.rank}</span>}
              </p>
              <p className={f.status === "won" ? "text-emerald-300" : "text-ink-300"}>{fightWords(f)}</p>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const MET: Record<BossFight["status"], string> = {
  won: "Beaten",
  lost: "Got away",
  fighting: "Fighting now",
  boss_down: "Down, for now",
  knocked_out: "Winning, for now",
};

function Bestiary({ data }: { data: CharacterData }) {
  const year = data.today.slice(0, 4);
  return (
    <Panel title="Bestiary" note={`${data.bestiary.filter((b) => b.wins > 0).length} of 12 beaten`} order={4}>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {data.bestiary.map((b) => (
          <li key={b.month} className="rounded-lg bg-ink-900/50 p-3 text-center">
            <BossArt
              boss={{ name: b.name, month: `${year}-${b.month}`, hp: b.status === "won" || b.status === "boss_down" ? 0 : 1, hp_max: 1 }}
              className={`mx-auto h-20 w-20 ${b.status ? "" : "opacity-60 brightness-[0.25]"}`}
            />
            <p className="mt-2 text-sm font-medium text-ink-100">{b.name}</p>
            <p className="text-xs text-ink-300">{b.status ? MET[b.status] : `Arrives in ${b.month_name}`}</p>
            <p className="text-xs text-ink-400">Weak to {b.weak_to}</p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function StoryTab({ data, readOnly }: { data: CharacterData; readOnly: boolean }) {
  return (
    <div className="space-y-4">
      <Campaign data={data} />
      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <div className="min-w-0 space-y-4">
          {!readOnly && <Letters data={data} />}
          <LongRoad data={data} />
        </div>
        <div className="min-w-0 space-y-4">
          <Chronicle data={data} />
          <TimeMachine data={data} />
          <Past fights={data.past} />
        </div>
      </div>
      <TrophyRoom data={data} />
      <Bestiary data={data} />
    </div>
  );
}
