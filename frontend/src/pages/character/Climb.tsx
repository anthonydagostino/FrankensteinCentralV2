import { Check, Lock, Mountain } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { CharacterData, Trial } from "../../api/types";
import { Avatar } from "../../components/Avatar";
import { ProgressBar } from "../../components/Bars";
import { HomeArt, RideArt, Scene } from "../../components/Scene";
import { FORMS, formLook } from "../../lib/climb";
import { usePrivacy } from "../../lib/privacyContext";
import { num } from "../../lib/progress";
import { Panel } from "../smarthome/Panel";

const FRAME = { x: 118, y: 6, width: 182, height: 318 };
const NOTHING = {};

function TrialRow({ trial }: { trial: Trial }) {
  const { blurred } = usePrivacy();
  const secret = blurred && trial.key === "fortune";
  return (
    <li>
      <p className="flex items-baseline justify-between gap-3 text-sm">
        <span className="flex items-center gap-1.5 font-semibold text-ink-100">
          {trial.done && !secret && <Check size={16} className="text-emerald-300" aria-hidden />}
          {trial.name}
        </span>
        {!secret && <span className="tabular shrink-0 text-ink-200">{trial.pct}%</span>}
      </p>
      <ProgressBar
        className="mt-1"
        value={secret ? 0 : trial.pct}
        color={trial.done ? "bg-emerald-400" : "bg-amber-300"}
        height="h-2"
        label={`${trial.name}, progress`}
      />
      <p className="mt-1 text-xs text-ink-300">
        {trial.goal}.{" "}
        <span className="text-ink-400">{trial.missing ? `${trial.missing}.` : secret ? "Hidden while your amounts are hidden." : `${trial.have}.`}</span>
        {trial.around && <span className="text-ink-400"> Around {trial.around} at the pace of the last 4 weeks.</span>}
      </p>
    </li>
  );
}

function Trials({ data }: { data: CharacterData }) {
  const { climb } = data;
  const { blurred } = usePrivacy();
  const next = climb.forms[climb.form];
  return (
    <Panel
      title="The nine trials"
      note={`${climb.trials.filter((t) => t.done && !(blurred && t.key === "fortune")).length} of ${climb.trials.length} finished`}
      order={1}
    >
      <p className="flex items-center gap-2 text-xl font-semibold text-ink-100">
        <Mountain size={22} className="text-amber-300" aria-hidden />
        Form {climb.form} of {FORMS}: {climb.forms[climb.form - 1]}
      </p>
      <p className="mt-1 text-sm text-ink-300">
        {!blurred && <span className="tabular font-medium text-ink-100">{climb.pct}% of the climb. </span>}
        {!next
          ? "There is nothing above this. Look what you did."
          : climb.form === FORMS - 1
            ? "The last form takes every trial at 100%."
            : `${next} at ${climb.form * 10}%. The last form takes all nine at 100%.`}
      </p>
      <ul className="mt-4 space-y-4">
        {climb.trials.map((t) => (
          <TrialRow key={t.key} trial={t} />
        ))}
      </ul>
    </Panel>
  );
}

/** Any form of the ten, as a picture of what the work leads to. */
function Preview({ data }: { data: CharacterData }) {
  const [form, setForm] = useState(Math.min(FORMS, data.climb.form + 1));
  const { look, worn, home, ride } = formLook(data, form);
  return (
    <Panel title="What is ahead" note={form <= data.climb.form ? "You are past this one" : "Not yours yet"} order={2}>
      <Scene home={home} ride={ride} className="aspect-[34/33] w-full rounded-lg">
        <Avatar data={data} look={look} worn={worn} form={form} preview frame={FRAME} />
      </Scene>
      <p className="mt-3 text-base font-semibold text-ink-100">
        Form {form}: {data.climb.forms[form - 1]}
      </p>
      <p className="text-sm text-ink-300">
        {look.outfit?.name}. {home.name}. {data.climb.rides[ride]?.name}.
      </p>
      <input
        type="range"
        min={1}
        max={FORMS}
        value={form}
        onChange={(e) => setForm(Number(e.target.value))}
        className="mt-1 h-10 w-full accent-accent"
        aria-label="Form to look at"
        aria-valuetext={`Form ${form}, ${data.climb.forms[form - 1]}`}
      />
      <ol className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm">
        {data.climb.forms.map((name, i) => {
          const mine = i + 1 <= data.climb.form;
          return (
            <li
              key={name}
              className={`flex items-baseline gap-2 ${i + 1 === data.climb.form ? "font-semibold text-ink-100" : mine ? "text-ink-200" : "text-ink-400"}`}
            >
              <span className="tabular w-5 shrink-0 text-right text-xs">{i + 1}</span>
              <span className="min-w-0">{name}</span>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

const short = (need: string | null) => {
  const n = Number(need ?? 0);
  return n >= 1e6 ? `$${n / 1e6} million` : n > 0 ? `$${num(n)}` : "From the start";
};

function Ladder({
  title,
  note,
  steps,
  hidden = false,
  order,
}: {
  title: string;
  note: string;
  steps: { name: string; need: string; owned: boolean; art: ReactNode }[];
  hidden?: boolean;
  order: number;
}) {
  const here = steps.filter((s) => s.owned).length - 1;
  return (
    <Panel title={title} note={hidden ? "Your step is hidden with your amounts" : note} order={order}>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {steps.map((s, i) => {
          const locked = !hidden && !s.owned;
          return (
            <li
              key={s.name}
              className={`min-w-0 rounded-lg border p-2 text-center ${!hidden && i === here ? "border-accent bg-accent/10" : "border-ink-700 bg-ink-900/50"}`}
            >
              <div className={locked ? "opacity-60 saturate-50" : ""}>{s.art}</div>
              <p className="mt-2 text-xs font-medium text-ink-100">{s.name}</p>
              <p className="tabular inline-flex items-center gap-1 text-[11px] text-ink-300">
                {locked && <Lock size={11} aria-hidden />}
                {!hidden && i === here ? "You are here" : s.need}
              </p>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

export function ClimbTab({ data }: { data: CharacterData }) {
  const { blurred } = usePrivacy();
  const { homes, outfits, rides } = data.climb;
  const count = (list: { owned: boolean }[]) => `Step ${list.filter((x) => x.owned).length} of ${list.length}`;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <Trials data={data} />
        <Preview data={data} />
      </div>
      <Ladder
        title="Homes, by level"
        note={count(homes)}
        order={3}
        steps={homes.map((h, i) => ({ ...h, need: `Level ${h.need}`, art: <HomeArt tier={i} className="h-36 w-full rounded-md" /> }))}
      />
      <Ladder
        title="Clothes, by net worth"
        note={count(outfits)}
        hidden={blurred}
        order={4}
        steps={outfits.map((o, i) => ({
          ...o,
          need: short(o.need),
          art: (
            <Avatar
              data={data}
              look={{ ...data.look, outfit: { tier: i, name: o.name, part: 0, next: null, to_next: null } }}
              worn={NOTHING}
              preview
              className="mx-auto h-40 w-full"
            />
          ),
        }))}
      />
      <Ladder
        title="Rides, by net worth"
        note={count(rides)}
        hidden={blurred}
        order={5}
        steps={rides.map((r, i) => ({ ...r, need: short(r.need), art: <RideArt tier={i} className="h-24 w-full rounded-md bg-slate-500/30" /> }))}
      />
    </div>
  );
}
