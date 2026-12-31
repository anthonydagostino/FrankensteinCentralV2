import { ChevronDown, X } from "lucide-react";
import { useState } from "react";
import { useSwear } from "../../api/hooks";
import type { CharacterData, Oath, OathSize, YearPage } from "../../api/types";
import { ProgressBar } from "../../components/Bars";
import { formatDateOnly } from "../../lib/format";
import { STATS, num } from "../../lib/progress";
import { Panel } from "../smarthome/Panel";

const SIZE_WORDS: Record<OathSize, string> = { steady: "Steady", brave: "Brave", heroic: "Heroic" };
const RUNES = ["M50 34 V74 M50 44 L64 34 M50 58 L36 48", "M38 34 V74 M38 34 L62 54 L38 74", "M50 34 L64 54 L50 74 L36 54 Z"];

/** A standing stone. It fills with light from the ground up, glows when kept, and cracks when the year ran out. */
function Stone({ index, share, status }: { index: number; share: number; status: Oath["status"] }) {
  const id = `stone-${index}`;
  const shape = "M20 112 L24 34 Q28 12 52 10 Q76 12 78 36 L82 112 Z";
  const top = 112 - 102 * Math.min(1, share);
  return (
    <svg viewBox="0 0 100 120" className="h-28 w-24 shrink-0" aria-hidden>
      <defs>
        <clipPath id={id}>
          <path d={shape} />
        </clipPath>
      </defs>
      <ellipse cx="50" cy="113" rx="42" ry="6" fill="#0b0d11" opacity="0.5" />
      <path d={shape} fill={status === "broken" ? "#3d4048" : "#565c69"} stroke="#2a2e37" strokeWidth="2.5" />
      <rect x="0" y={top} width="100" height="112" fill="#a78bfa" opacity={status === "kept" ? 0.75 : 0.45} clipPath={`url(#${id})`} />
      <path d="M30 38 Q34 20 52 17" fill="none" stroke="#fff" strokeWidth="3" opacity="0.25" strokeLinecap="round" />
      <path
        d={RUNES[index % RUNES.length]}
        fill="none"
        stroke={status === "kept" ? "#fff" : "#1a1c22"}
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={status === "kept" ? "glimmer" : ""}
      />
      {status === "broken" && <path d="M58 11 L46 40 L60 62 L44 88 L52 112" fill="none" stroke="#15161a" strokeWidth="4" />}
    </svg>
  );
}

function statusWords(o: Oath): string {
  if (o.status === "kept") return `Kept on ${formatDateOnly(o.day, "MMMM d")}. +${num(o.xp)} XP`;
  if (o.status === "broken") return `Fell ${num(o.need - o.have)} short`;
  if (o.status === "out_of_reach") return "Out of reach this year. Every one still counts for XP.";
  if (o.status === "ahead") return `Starts January 1, ${o.year}`;
  if (o.status === "going") return "The year is young";
  const pace = o.a_week !== null ? `${o.a_week} a week from here` : "";
  return o.status === "on_pace" ? `On pace. ${pace}` : `Behind, not lost. ${pace}`;
}

function Sworn({ oath, index, onDrop, busy }: { oath: Oath; index: number; onDrop?: () => void; busy: boolean }) {
  return (
    <li className="relative flex items-center gap-3 rounded-lg bg-ink-900/50 p-3">
      <Stone index={index} share={oath.have / oath.need} status={oath.status} />
      <div className="min-w-0 flex-1">
        <p className="pr-10 text-sm font-semibold text-ink-100">
          {oath.name} <span className="font-normal text-ink-300">{SIZE_WORDS[oath.size]}</span>
        </p>
        <p className="text-sm text-ink-200">{oath.words}</p>
        {oath.status !== "ahead" && (
          <>
            <ProgressBar className="mt-2" value={oath.have} max={oath.need} color="bg-violet-400" height="h-1.5" label={oath.words} />
            <p className="tabular mt-1 text-xs text-ink-300">
              {num(oath.have)} of {num(oath.need)}
            </p>
          </>
        )}
        <p className={`mt-1 text-xs ${oath.status === "kept" ? "text-emerald-300" : oath.status === "behind" ? "text-amber-300" : "text-ink-300"}`}>
          {statusWords(oath)}
        </p>
      </div>
      {onDrop && (
        <button
          type="button"
          aria-label={`Take back the oath of ${oath.name}`}
          title="Take it back"
          disabled={busy}
          onClick={onDrop}
          className="absolute right-1 top-1 grid h-10 w-10 place-items-center rounded-lg text-ink-400 hover:bg-ink-800 hover:text-ink-100"
        >
          <X size={16} aria-hidden />
        </button>
      )}
    </li>
  );
}

/** The oaths left to pick from. One opens in place to show its three sizes. */
function Choices({ data, year, full }: { data: CharacterData; year: number; full: boolean }) {
  const swear = useSwear();
  const [open, setOpen] = useState<string | null>(null);
  const sworn = new Map(data.oaths.now.filter((o) => o.year === year).map((o) => [o.kind, o]));
  const left = data.oaths.choices.filter((c) => sworn.get(c.kind)?.status !== "kept" && (!full || sworn.has(c.kind)));
  return (
    <>
      <ul className="mt-4 grid gap-2 md:grid-cols-2 md:items-start">
        {left.map((c) => {
          const picked = sworn.get(c.kind);
          return (
            <li key={c.kind} className="rounded-lg border border-ink-700 bg-ink-900/40">
              <button
                type="button"
                aria-expanded={open === c.kind}
                onClick={() => setOpen(open === c.kind ? null : c.kind)}
                className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-ink-100">
                    {c.name}
                    {picked && <span className="font-normal text-violet-300">, sworn</span>}
                  </span>
                  <span className="block text-xs text-ink-300">
                    {num(c.last_year)} {c.words} in the last 12 months
                  </span>
                </span>
                <ChevronDown size={17} className={`shrink-0 text-ink-400 ${open === c.kind ? "rotate-180" : ""}`} aria-hidden />
              </button>
              {open === c.kind && (
                <div className="icon-in grid grid-cols-3 gap-2 px-3 pb-3">
                  {c.sizes.map((s) => (
                    <button
                      key={s.size}
                      type="button"
                      aria-pressed={picked?.size === s.size}
                      disabled={swear.isPending}
                      onClick={() => swear.mutate({ year, kind: c.kind, size: s.size }, { onSuccess: () => setOpen(null) })}
                      className={`rounded-lg border px-2 py-2 text-center ${picked?.size === s.size ? "border-violet-400 bg-violet-400/15" : "border-ink-600 hover:border-violet-400"}`}
                    >
                      <span className="tabular block text-lg font-semibold text-ink-100">{num(s.need)}</span>
                      <span className="block text-xs text-ink-200">{SIZE_WORDS[s.size]}</span>
                      <span className="tabular block text-xs text-ink-300">{num(s.xp)} XP</span>
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {swear.isError && (
        <p role="alert" className="mt-2 text-sm text-red-300">
          Not carved: {swear.error.message}
        </p>
      )}
    </>
  );
}

function Oaths({ data, readOnly }: { data: CharacterData; readOnly: boolean }) {
  const { now, open_year: openYear, max, past } = data.oaths;
  const drop = useSwear();
  const thisYear = Number(data.today.slice(0, 4));
  const years = [...new Set([...(openYear ? [openYear] : []), ...now.map((o) => o.year), thisYear])].sort((a, b) => b - a);
  return (
    <>
      {years.map((year, i) => {
        const mine = now.filter((o) => o.year === year);
        const isOpen = year === openYear;
        if (!isOpen && mine.length === 0 && years.length > 1) return null;
        return (
          <Panel
            key={year}
            title={`Oaths for ${year}`}
            note={isOpen ? `${mine.length} of ${max} sworn, open until January 31` : "Carved in stone"}
            order={i + 1}
          >
            {mine.length > 0 && (
              <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {mine.map((o, n) => (
                  <Sworn
                    key={o.kind}
                    oath={o}
                    index={n}
                    busy={drop.isPending}
                    onDrop={isOpen && !readOnly && o.status !== "kept" ? () => drop.mutate({ year, kind: o.kind, size: null }) : undefined}
                  />
                ))}
              </ul>
            )}
            {isOpen ? (
              <>
                <p className={`text-sm text-ink-300 ${mine.length ? "mt-3" : ""}`}>
                  {mine.length >= max
                    ? "That is your year. You can still change these until January 31."
                    : `Swear up to ${max}. You can change them until January 31, then they are carved in stone. The bigger the oath, the bigger the reward.`}
                </p>
                {!readOnly && <Choices data={data} year={year} full={mine.length >= max} />}
              </>
            ) : (
              mine.length === 0 && <p className="text-sm text-ink-300">No oaths this year. The stones for {year + 1} open on December 1.</p>
            )}
          </Panel>
        );
      })}
      {past.length > 0 && (
        <Panel title="Old stones" note={`${past.filter((o) => o.status === "kept").length} of ${past.length} kept`} order={3}>
          <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {past.map((o) => (
              <li key={`${o.year}${o.kind}`} className="flex justify-between gap-3 text-sm">
                <span className="text-ink-200">
                  {o.year}: {o.words}
                </span>
                <span className={`shrink-0 ${o.status === "kept" ? "text-emerald-300" : "text-ink-400"}`}>
                  {o.status === "kept" ? "Kept" : `${num(o.have)} done`}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

function Months({ page, thisMonth }: { page: YearPage; thisMonth: number }) {
  const top = Math.max(1, ...page.months);
  const best = page.months.indexOf(top);
  return (
    <ol className="mt-4 flex h-32 items-end gap-1.5">
      {page.months.map((xp, i) => {
        const name = formatDateOnly(`${page.year}-${String(i + 1).padStart(2, "0")}-01`, "MMMM");
        const later = page.going && i > thisMonth;
        return (
          <li key={i} className="flex h-full min-w-0 flex-1 flex-col justify-end text-center" title={later ? name : `${name}: ${num(xp)} XP`}>
            {i === best && (
              <span className="tabular text-[11px] text-ink-200" aria-hidden>
                {num(xp)}
              </span>
            )}
            <span
              className={`block rounded-t ${later ? "bg-ink-800" : i === best ? STATS[page.stat].bar : "bg-ink-500"}`}
              style={{ height: `${Math.max(2, (xp / top) * 72)}%` }}
              aria-hidden
            />
            <span className="mt-1 text-[11px] text-ink-300" aria-hidden>
              {name[0]}
            </span>
            <span className="sr-only">
              {name}: {later ? "still to come" : `${num(xp)} XP`}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Yearbook({ data }: { data: CharacterData }) {
  const pages = data.yearbook;
  const [year, setYear] = useState<number | null>(null);
  const page = pages.find((p) => p.year === year) ?? pages[0];
  if (!page) return null;
  const { icon: Icon, text } = STATS[page.stat];
  const thisMonth = Number(data.today.slice(5, 7)) - 1;
  const compared = page.rows.some((r) => r.before !== null);
  return (
    <Panel title="Yearbook" note={page.going ? "Still being written" : "Closed"} order={4}>
      {pages.length > 1 && (
        <div className="mb-4 flex gap-1 overflow-x-auto" role="group" aria-label="Year">
          {pages.map((p) => (
            <button
              key={p.year}
              type="button"
              aria-pressed={p === page}
              onClick={() => setYear(p.year)}
              className={`tabular min-h-10 min-w-16 rounded-lg px-3 text-sm ${p === page ? "bg-ink-600 font-medium text-ink-100" : "text-ink-300 hover:bg-ink-800"}`}
            >
              {p.year}
            </button>
          ))}
        </div>
      )}
      <div key={page.year} className="icon-in grid gap-6 lg:grid-cols-2">
        <div className="min-w-0">
          <p className="flex items-center gap-3">
            <Icon size={30} className={`shrink-0 ${text}`} aria-hidden />
            <span className="text-2xl font-semibold leading-tight text-ink-100">{page.title}</span>
          </p>
          <p className="mt-2 text-sm text-ink-200">
            {num(page.xp)} XP on {num(page.active_days)} days.{" "}
            {page.level_to > page.level_from ? `Level ${page.level_from} became level ${page.level_to}.` : `Level ${page.level_to} all along.`}
          </p>
          <Months page={page} thisMonth={thisMonth} />
          <p className="mt-3 text-sm text-ink-300">
            Biggest day: {formatDateOnly(page.best_day.day, "MMMM d")}, {num(page.best_day.xp)} XP.
            {page.streak && ` Longest run: ${page.streak}.`}
          </p>
        </div>
        <div className="min-w-0">
          <ul className="divide-y divide-ink-700/70">
            {page.rows.map((r) => {
              const diff = r.before === null ? null : r.count - r.before;
              return (
                <li key={r.kind} className="flex items-baseline gap-3 py-2 text-sm">
                  <span className="tabular w-14 shrink-0 text-right text-lg font-semibold text-ink-100">{num(r.count)}</span>
                  <span className="min-w-0 flex-1 text-ink-200">{r.words}</span>
                  {diff !== null && (
                    <span className={`tabular shrink-0 text-xs ${diff > 0 ? "text-emerald-300" : "text-ink-300"}`}>
                      {diff === 0 ? "same as" : `${num(Math.abs(diff))} ${diff > 0 ? "more than" : "fewer than"}`} {page.year - 1}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-xs text-ink-400">
            {compared && page.going && `${page.year - 1} is counted up to the same day. `}
            {page.rows.some((r) => r.before === null) && "A count without a comparison was not tracked for all of the year before."}
          </p>
        </div>
      </div>
    </Panel>
  );
}

export function YearTab({ data, readOnly }: { data: CharacterData; readOnly: boolean }) {
  return (
    <div className="space-y-4">
      <Oaths data={data} readOnly={readOnly} />
      <Yearbook data={data} />
    </div>
  );
}
