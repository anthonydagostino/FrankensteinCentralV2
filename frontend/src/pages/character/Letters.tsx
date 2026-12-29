import { Flame, Mail, MailOpen, PenLine } from "lucide-react";
import { useState } from "react";
import { useBurnLetter, useLetters, useOpenLetter, useWriteLetter } from "../../api/hooks";
import type { CharacterData, Letter, LettersData, SealKind } from "../../api/types";
import { Avatar } from "../../components/Avatar";
import { formatDateOnly } from "../../lib/format";
import { Panel } from "../smarthome/Panel";

const QUIET = "min-h-10 rounded-lg border border-ink-600 px-4 text-sm text-ink-200 hover:border-accent/60 disabled:opacity-50";
const FIELD = "min-h-10 rounded-lg border border-ink-600 bg-ink-900 px-3 text-sm text-ink-100";
const SEALS: Record<SealKind, string> = { date: "On a date", level: "At a level", form: "At a form" };
const MAX = 5000;

/** The same day some years on. */
const yearsOn = (today: string, years: number) => {
  const day = `${Number(today.slice(0, 4)) + years}${today.slice(4)}`;
  return day.endsWith("02-29") && Number(day.slice(0, 4)) % 4 ? day.replace("02-29", "03-01") : day;
};

function Write({ box, today, onDone }: { box: LettersData; today: string; onDone: () => void }) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<SealKind>("date");
  const [day, setDay] = useState(yearsOn(today, 1));
  const [level, setLevel] = useState(String(Math.min(box.last_level, Math.ceil((box.level + 1) / 10) * 10)));
  const [form, setForm] = useState(String(Math.min(box.last_form, box.form + 1)));
  const write = useWriteLetter();
  const target = { date: day, level, form }[kind];
  return (
    <form
      className="icon-in space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        write.mutate({ text, kind, target }, { onSuccess: onDone });
      }}
    >
      <label className="block text-sm text-ink-200">
        Dear future me
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX}
          rows={6}
          className="mt-1 w-full rounded-lg border border-ink-600 bg-ink-900 p-3 text-sm leading-relaxed text-ink-100"
          placeholder="What are you proud of? What are you scared of? What should already be done by now?"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="When it opens">
        {(Object.keys(SEALS) as SealKind[]).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={k === kind}
            onClick={() => setKind(k)}
            className={`min-h-10 rounded-lg px-3 text-sm ${k === kind ? "bg-ink-600 font-medium text-ink-100" : "text-ink-300 hover:bg-ink-800"}`}
          >
            {SEALS[k]}
          </button>
        ))}
      </div>
      {kind === "date" && (
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" aria-label="The day it opens" value={day} min={today} onChange={(e) => setDay(e.target.value)} className={FIELD} />
          {[1, 5, 10].map((y) => (
            <button key={y} type="button" className={QUIET} onClick={() => setDay(yearsOn(today, y))}>
              {y} {y === 1 ? "year" : "years"}
            </button>
          ))}
        </div>
      )}
      {kind === "level" && (
        <input
          type="number"
          aria-label="The level it opens at"
          value={level}
          min={box.level + 1}
          max={box.last_level}
          onChange={(e) => setLevel(e.target.value)}
          className={`${FIELD} w-28`}
        />
      )}
      {kind === "form" && (
        <input
          type="number"
          aria-label="The form it opens at"
          value={form}
          min={box.form + 1}
          max={box.last_form}
          onChange={(e) => setForm(e.target.value)}
          className={`${FIELD} w-28`}
        />
      )}
      {write.isError && (
        <p role="alert" className="text-sm text-red-300">
          Not sealed: {write.error.message}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={!text.trim() || write.isPending} className={`${QUIET} border-accent font-medium text-ink-100`}>
          Seal it
        </button>
        <button type="button" onClick={onDone} className={QUIET}>
          Never mind
        </button>
      </div>
      <p className="text-xs text-ink-400">Once sealed, no screen shows it until it opens, and it cannot be changed.</p>
    </form>
  );
}

const opens = (l: Letter, data: CharacterData) =>
  l.kind === "date"
    ? `Opens ${formatDateOnly(l.target, "MMMM d, yyyy")}`
    : l.kind === "level"
      ? `Opens at level ${l.target}`
      : `Opens at form ${l.target}, ${data.climb.forms[Number(l.target) - 1]}`;

function Burn({ id }: { id: number }) {
  const [sure, setSure] = useState(false);
  const burn = useBurnLetter();
  return sure ? (
    <span className="icon-in flex flex-wrap items-center gap-2">
      <button type="button" className={`${QUIET} border-red-400/60 text-red-200`} disabled={burn.isPending} onClick={() => burn.mutate(id)}>
        Burn it for good
      </button>
      <button type="button" className={QUIET} onClick={() => setSure(false)}>
        Keep it
      </button>
    </span>
  ) : (
    <button
      type="button"
      aria-label="Burn this letter"
      title="Burn this letter"
      onClick={() => setSure(true)}
      className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-ink-400 hover:bg-ink-800 hover:text-ink-100"
    >
      <Flame size={17} aria-hidden />
    </button>
  );
}

function Card({ letter, data }: { letter: Letter; data: CharacterData }) {
  const open = useOpenLetter();
  const written = `Written ${formatDateOnly(letter.written, "MMMM d, yyyy")}`;
  if (letter.state === "open" && letter.then)
    return (
      <li className="rounded-lg border border-amber-200/30 bg-amber-100/5 p-4">
        <p className="flex items-center gap-2 text-sm font-semibold text-ink-100">
          <MailOpen size={18} className="text-amber-200" aria-hidden />
          <span className="min-w-0 flex-1">From level {letter.then.level}</span>
          <Burn id={letter.id} />
        </p>
        <div className="mt-2 flex gap-4">
          <Avatar data={data} look={letter.then.look} worn={letter.then.worn} form={letter.then.form} className="h-40 w-24 shrink-0" />
          <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-100">{letter.text}</p>
        </div>
        <p className="mt-2 text-xs text-ink-400">
          {written}, when you were {letter.then.form_name}. You are level {data.level.level} now.
        </p>
      </li>
    );
  const ready = letter.state === "ready";
  return (
    <li className={`flex flex-wrap items-center gap-3 rounded-lg border p-3 ${ready ? "border-amber-300/60 bg-amber-300/10" : "border-ink-700 bg-ink-900/50"}`}>
      <span className="relative shrink-0">
        <Mail size={34} strokeWidth={1.4} className="text-amber-100/80" aria-hidden />
        <span className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500 ring-2 ring-red-800" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink-100">{ready ? "It is time" : opens(letter, data)}</p>
        <p className="text-xs text-ink-300">{written}</p>
        {open.isError && <p className="text-xs text-red-300">Could not open it. Try again.</p>}
      </div>
      {ready ? (
        <button
          type="button"
          disabled={open.isPending}
          onClick={() => open.mutate(letter.id)}
          className={`${QUIET} border-amber-300/70 font-medium text-ink-100`}
        >
          Break the seal
        </button>
      ) : (
        <Burn id={letter.id} />
      )}
    </li>
  );
}

export function Letters({ data }: { data: CharacterData }) {
  const q = useLetters();
  const [writing, setWriting] = useState(false);
  const box = q.data?.data;
  const sealed = box?.letters.filter((l) => l.state !== "open").length ?? 0;
  return (
    <Panel title="Letters to your future self" note={sealed ? `${sealed} sealed` : undefined} order={2}>
      {!box ? (
        <p className="text-sm text-ink-300">{q.isError ? "Could not open the letter box." : "Looking in the letter box."}</p>
      ) : (
        <>
          {writing ? (
            <Write box={box} today={data.today} onDone={() => setWriting(false)} />
          ) : (
            <>
              {box.letters.length === 0 && (
                <p className="mb-3 text-sm text-ink-300">
                  Write to the person you are working on becoming. It opens on a day, a level or a form you pick, next to a picture of who you were.
                </p>
              )}
              <button type="button" onClick={() => setWriting(true)} className={`${QUIET} inline-flex items-center gap-2`}>
                <PenLine size={16} aria-hidden /> Write a letter
              </button>
            </>
          )}
          {box.letters.length > 0 && (
            <ul className="mt-4 space-y-3">
              {box.letters.map((l) => (
                <Card key={l.id} letter={l} data={data} />
              ))}
            </ul>
          )}
        </>
      )}
    </Panel>
  );
}
