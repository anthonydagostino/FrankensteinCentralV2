import { BookOpen, CircleCheck, Circle } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { CharacterData } from "../../api/types";
import { BossArt } from "../../components/BossArt";
import { ProgressBar } from "../../components/Bars";
import { CupArt, Relic } from "../../components/Trophies";
import { formatDateOnly } from "../../lib/format";
import { num } from "../../lib/progress";
import { Panel } from "../smarthome/Panel";

/** The chapter being written: what it asks and how far along it is. */
export function ChapterNow({ data, order }: { data: CharacterData; order: number }) {
  const { now, total, xp } = data.campaign;
  if (!now) return null;
  return (
    <Panel title="The saga" note={`Chapter ${now.number} of ${total}`} order={order}>
      <p className="text-lg font-semibold text-ink-100">{now.title}</p>
      <p className="mt-1 text-sm text-ink-300">{now.opening}</p>
      <ul className="mt-3 space-y-3">
        {now.goals.map((g) => {
          const Icon = g.done ? CircleCheck : Circle;
          return (
            <li key={g.kind} className="flex items-start gap-3">
              <Icon size={20} className={`mt-0.5 shrink-0 ${g.done ? "text-emerald-400" : "text-ink-400"}`} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="flex justify-between gap-3 text-sm">
                  <span className={g.done ? "text-ink-300" : "text-ink-100"}>{g.words}</span>
                  <span className="tabular shrink-0 text-ink-300">{g.done ? "Done" : `${g.have} of ${g.need}`}</span>
                </p>
                <ProgressBar className="mt-1" value={g.have} max={g.need} color="bg-violet-400" height="h-1.5" label={g.words} />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs text-ink-400">
        Counted since {formatDateOnly(now.since, "MMMM d")}. No deadline: take the time it takes. {xp} XP and a relic, {now.relic}, at the end.
      </p>
    </Panel>
  );
}

export function SeasonNow({ data, order }: { data: CharacterData; order: number }) {
  const s = data.seasons.now;
  const top = s.cups[s.cups.length - 1]?.xp ?? 1;
  return (
    <Panel title={s.name} note={s.days_left === 0 ? "Last day" : `${s.days_left} ${s.days_left === 1 ? "day" : "days"} left`} order={order}>
      <div className="flex items-center gap-4">
        <CupArt season={s.season} cup={s.cup} className="h-24 w-24 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold text-ink-100">{s.theme}</p>
          <p className="text-sm text-ink-300">
            <span className="tabular text-ink-100">{num(s.xp)} XP</span> this season.{" "}
            {s.next_xp !== null ? `${num(s.next_xp - s.xp)} more for the ${s.next} cup.` : "The highest cup is yours."}
          </p>
          {s.pace && s.next_xp !== null && <p className="text-sm text-ink-300">On pace for {s.pace}.</p>}
        </div>
      </div>
      <div className="relative mt-4">
        <ProgressBar value={s.xp} max={top} color="bg-amber-300" height="h-3" label={`${s.name}, XP`} />
        {s.cups.slice(0, -1).map((c) => (
          <span key={c.name} className="absolute top-0 h-3 w-0.5 bg-ink-950/70" style={{ left: `${(c.xp / top) * 100}%` }} aria-hidden />
        ))}
      </div>
      <ul className="mt-1.5 grid grid-cols-5 text-right text-[11px]">
        {s.cups.map((c) => (
          <li key={c.name} className={c.won ? "font-medium text-ink-100" : "text-ink-400"}>
            {c.name}
            <span className="sr-only">
              , {num(c.xp)} XP, {c.won ? "won" : "not yet"}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** The whole campaign as six books. A finished chapter opens in place; a later one keeps its title to itself. */
export function Campaign({ data }: { data: CharacterData }) {
  const { now, past, total, books, a_book: size, book } = data.campaign;
  const [open, setOpen] = useState<number | null>(null);
  return (
    <Panel title="The saga so far" note={`${past.length} of ${total} chapters`} order={1}>
      <ol className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {books.slice(0, book).map((name, b) => (
          <li key={name} className={`rounded-lg border p-3 ${b + 1 === book ? "border-violet-400/50 bg-violet-400/5" : "border-ink-700 bg-ink-900/40"}`}>
            <p className="flex items-center gap-2 text-sm font-semibold text-ink-100">
              <BookOpen size={16} className="text-violet-300" aria-hidden />
              Book {b + 1}: {name}
            </p>
            <ol className="mt-2 space-y-1">
              {Array.from({ length: size }, (_, i) => {
                const n = b * size + i + 1;
                const done = past[n - 1];
                if (done)
                  return (
                    <li key={n}>
                      <button
                        type="button"
                        aria-expanded={open === n}
                        onClick={() => setOpen(open === n ? null : n)}
                        className="flex min-h-10 w-full items-center gap-3 rounded-lg px-2 text-left text-sm text-ink-100 hover:bg-ink-800"
                      >
                        <Relic chapter={n} size={18} />
                        <span className="min-w-0 flex-1">{done.title}</span>
                        <span className="shrink-0 text-xs text-ink-400">{formatDateOnly(done.day, "MMM yyyy")}</span>
                      </button>
                      {open === n && (
                        <div className="icon-in px-2 pb-2 pl-10 text-sm text-ink-300">
                          <p>{done.opening}</p>
                          <p className="mt-1 text-ink-200">{done.ending}</p>
                          <p className="mt-1 text-xs text-ink-400">You kept: {done.relic}</p>
                        </div>
                      )}
                    </li>
                  );
                const here = now?.number === n;
                return (
                  <li key={n} className={`flex min-h-10 items-center gap-3 px-2 text-sm ${here ? "font-medium text-violet-200" : "text-ink-400"}`}>
                    <span className="tabular w-[18px] shrink-0 text-center text-xs">{n}</span>
                    {here ? `${now.title}, being written` : "Not written yet"}
                  </li>
                );
              })}
            </ol>
          </li>
        ))}
        {book < books.length && (
          <li className="flex flex-col justify-end rounded-lg border border-dashed border-ink-700 p-3">
            <div className="flex items-end gap-1.5" aria-hidden>
              {books.slice(book).map((name, i) => (
                <span key={name} className="w-7 rounded-t-sm border border-b-0 border-ink-600 bg-ink-800" style={{ height: 64 + ((i * 13) % 24) }} />
              ))}
            </div>
            <div className="h-2 rounded-b bg-gradient-to-b from-[#7a5234] to-[#4d3220]" aria-hidden />
            <p className="mt-2 text-sm text-ink-300">{books.length - book === 1 ? "One more book" : `${books.length - book} more books`}, still blank</p>
          </li>
        )}
      </ol>
    </Panel>
  );
}

const Shelf = ({ title, empty, children }: { title: string; empty: string | null; children: ReactNode }) => (
  <div>
    <h3 className="text-sm font-semibold text-ink-200">{title}</h3>
    <div className="mt-2 rounded-t-lg bg-gradient-to-b from-amber-950/40 to-amber-900/20 px-3 pt-3">
      {empty ? <p className="pb-4 text-sm text-ink-300">{empty}</p> : <ul className="flex flex-wrap items-end gap-x-5 gap-y-3">{children}</ul>}
    </div>
    <div className="h-3 rounded-b bg-gradient-to-b from-[#7a5234] to-[#4d3220]" aria-hidden />
  </div>
);

/** Everything won that can stand on a shelf. */
export function TrophyRoom({ data }: { data: CharacterData }) {
  const heads = data.bestiary.filter((b) => b.wins > 0);
  const cups = data.seasons.past;
  const relics = data.campaign.past;
  return (
    <Panel title="Trophy room" note={`${cups.length + relics.length + heads.length} on display`} order={3}>
      <div className="space-y-5">
        <Shelf title="Season cups" empty={cups.length ? null : "The first cup lands here when a season ends."}>
          {cups.map((s) => (
            <li key={s.key} className="w-24 pb-1 text-center" title={s.deeds.join(", ")}>
              <CupArt season={s.season} cup={s.cup} className="mx-auto h-20 w-20" />
              <p className="text-xs font-medium text-ink-100">{s.name}</p>
              <p className="text-[11px] text-ink-300">
                {s.cup_name}, {num(s.xp)} XP
              </p>
            </li>
          ))}
        </Shelf>
        <Shelf title="Relics of the saga" empty={relics.length ? null : "Every chapter leaves one behind."}>
          {relics.map((r) => (
            <li key={r.number} className="w-24 pb-1 text-center">
              <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-ink-900/70">
                <Relic chapter={r.number} />
              </span>
              <p className="mt-1 text-xs text-ink-200">{r.relic}</p>
            </li>
          ))}
        </Shelf>
        <Shelf title="Mounted bosses" empty={heads.length ? null : "Beat a monthly boss and its likeness hangs here."}>
          {heads.map((b) => (
            <li key={b.month} className="w-24 pb-1 text-center">
              <BossArt boss={{ name: b.name, month: `2027-${b.month}`, hp: 0, hp_max: 1 }} className="mx-auto h-16 w-16" />
              <p className="text-xs text-ink-200">
                {b.name}
                {b.wins > 1 && `, ${b.wins} times`}
              </p>
            </li>
          ))}
        </Shelf>
      </div>
    </Panel>
  );
}
