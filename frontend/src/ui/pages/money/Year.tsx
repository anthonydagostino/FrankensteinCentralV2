import { ChevronDown, ChevronUp } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useYear } from "../../../api/hooks";
import type { YearData, YearDot, YearPlace } from "../../../api/types";
import { Money } from "../../../components/Money";
import { formatDateOnly } from "../../../lib/format";
import { readEnvelope } from "../../lib/tile";
import { YearChart } from "./YearChart";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const about = (value: string) => <Money value={value} whole />;
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function Figure({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-small text-txt2">{label}</p>
      <p className="text-xl font-semibold tabular-nums text-txt sm:text-2xl">{value}</p>
      <p className="text-small text-txt2">{children}</p>
    </div>
  );
}

function Figures({ data }: { data: YearData }) {
  const { earned, kept, net_worth: worth } = data;
  const track = (value: string | null) => value !== null && <>on track for {about(value)} by Dec 31</>;
  const since = worth.since && !worth.from_start ? `since the first snapshot, ${formatDateOnly(worth.since)}` : "since January 1";
  return (
    <div className="mt-3 grid grid-cols-3 gap-3">
      <Figure label="Earned" value={about(earned.total)}>
        {track(earned.projected) || (data.closed ? "after tax" : "after tax, no projection yet")}
      </Figure>
      <Figure label="Kept" value={about(kept.total)}>
        {kept.pct !== null && `${kept.pct} percent of take-home kept`}
        {kept.pct !== null && kept.projected !== null && ", "}
        {track(kept.projected)}
        {kept.not_tracked.length > 0 && `, without ${kept.not_tracked.join(" and ")}`}
      </Figure>
      <Figure label="Net worth change" value={worth.change === null ? "unknown" : <Money value={worth.change} whole sign />}>
        {worth.change === null ? (worth.since ? `the first snapshot is from ${formatDateOnly(worth.since)}` : "no snapshot yet") : since}
      </Figure>
    </div>
  );
}

/** A row that opens in place. */
function Fold({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-raised">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="tap-ack flex min-h-[44px] w-full items-center justify-between gap-3 rounded-control px-1 text-left text-body text-txt hover:bg-control/30"
      >
        {title}
        <span key={String(open)} className="icon-in flex text-txt2">
          {open ? <ChevronUp aria-hidden className="h-4 w-4" /> : <ChevronDown aria-hidden className="h-4 w-4" />}
        </span>
      </button>
      {open && <div className="rise-in px-1 pb-3">{children}</div>}
    </div>
  );
}

function Where({ data }: { data: YearData }) {
  const w = data.where;
  const missing = data.kept.not_tracked;
  const rows: [keyof typeof w, string, ReactNode][] = [
    ["bills", "Bills", null],
    ["spend", "Spend money", null],
    ["set_aside", "Set aside", Number(w.from_pots) > 0 && <>into the pots, which paid for {about(w.from_pots)} of charges</>],
    ["savings", "Savings", missing.length > 0 && `without ${missing.join(" and ")}, not tracked`],
    ["unmatched", "Matched no line", plural(w.unmatched_count, "charge")],
  ];
  return (
    <ul className="text-body">
      {rows.map(([key, label, note]) => {
        const row = w[key] as { amount: string; pct: number | null };
        return (
          <li key={key} className="flex items-baseline justify-between gap-3 py-1">
            <span className="min-w-0 text-txt">
              {label}
              {note && <span className="block text-small text-txt2">{note}</span>}
            </span>
            <span className="shrink-0 text-right tabular-nums text-txt">
              {about(row.amount)}
              <span className="ml-2 inline-block w-12 text-small text-txt2">{row.pct === null ? "" : `${row.pct}%`}</span>
            </span>
          </li>
        );
      })}
      <li className="text-small text-txt2">Each percentage is a share of take-home.</li>
    </ul>
  );
}

const DOT: Record<YearDot, string> = {
  moved: "h-3 w-3 bg-money",
  skipped: "h-3 w-3 border-2 border-txt2",
  open: "h-3 w-3 border-2 border-dotted border-money",
  ahead: "h-1 w-1 bg-control",
  before: "h-1 w-1 bg-control",
};
const DOT_WORD: Record<YearDot, string> = { moved: "moved", skipped: "skipped", open: "not moved yet", ahead: "ahead", before: "before the plan" };

function Place({ place, year }: { place: YearPlace; year: number }) {
  const month = (i: number) => formatDateOnly(`${year}-${String(i + 1).padStart(2, "0")}-01`, "MMM");
  const skipped = place.dots.flatMap((d, i) => (d === "skipped" ? [month(i)] : []));
  const said = place.dots.flatMap((d, i) => (d === "ahead" || d === "before" ? [] : [`${month(i)} ${DOT_WORD[d]}`]));
  return (
    <li className="py-1.5">
      <div className="flex items-baseline justify-between gap-3 text-body">
        <span className="min-w-0 text-txt">{place.name}</span>
        <span className="shrink-0 tabular-nums text-txt">{place.total === null ? <span className="text-txt2">not tracked</span> : about(place.total)}</span>
      </div>
      {place.tracked ? (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span
            role="img"
            aria-label={`${place.name}: ${said.join(", ") || "nothing yet"}`}
            className="grid w-48 grid-cols-12 items-center justify-items-center"
          >
            {place.dots.map((d, i) => (
              <span key={i} className={`rounded-full ${DOT[d]}`} title={`${month(i)}: ${DOT_WORD[d]}`} />
            ))}
          </span>
          <span className="text-small text-txt2">
            {plural(place.months_moved ?? 0, "month")} moved{skipped.length > 0 && `, ${skipped.length} skipped`}
            {place.holds_pots && ", on top of the pots"}
          </span>
        </div>
      ) : (
        <p className="text-small text-txt2">{cap(place.reason ?? "")}. Set it with the pencil on the month's plan.</p>
      )}
    </li>
  );
}

function Places({ data }: { data: YearData }) {
  return (
    <>
      <ul className="divide-y divide-raised">
        {data.places.map((p) => (
          <Place key={`${p.kind}:${p.name}`} place={p} year={data.year} />
        ))}
      </ul>
      {Number(data.pots_unbacked) > 0 && (
        <p className="mt-1 text-small text-warning">The pots are marked for {about(data.pots_unbacked)} more than the savings account received this year.</p>
      )}
      <p className="mt-1 text-small text-txt2">January to December. Filled: moved. Hollow: skipped.</p>
    </>
  );
}

/** "At this pace you end 2027 with ...", from the plan carried forward. It names only what is tracked. */
function YearEnd({ data }: { data: YearData }) {
  const worth = data.net_worth.projected;
  if (data.closed || data.kept.projected === null) return null;
  const pots = data.places.filter((p) => p.kind === "pot" && p.projected !== null);
  const parts = data.places.filter((p) => p.kind === "savings" && p.projected !== null).map((p) => ({ name: p.name, value: Number(p.projected) }));
  if (pots.length > 0) parts.push({ name: "the pots", value: pots.reduce((sum, p) => sum + Number(p.projected), 0) });
  return (
    <p className="border-t border-raised pt-3 text-body text-txt">
      <span className="mr-2 rounded-full bg-raised px-2 py-0.5 text-small font-semibold text-txt2">Projection</span>
      At this pace you end {data.year} with about{" "}
      {parts.map((p, i) => (
        <span key={p.name}>
          {i > 0 && (i === parts.length - 1 && worth === null ? " and " : ", ")}
          <Money value={p.value} whole /> {i === 0 && "more "}in {p.name}
        </span>
      ))}
      {worth !== null && (
        <>
          {parts.length > 0 && ", and "}net worth around {about(worth)}
        </>
      )}
      .
      <span className="block text-small text-txt2">
        From the plan's remaining checks and amounts, before anything you spend from savings or the pots.
        {data.kept.not_tracked.length > 0 &&
          ` ${data.kept.not_tracked.join(" and ")} ${data.kept.not_tracked.length === 1 ? "is not tracked, so it is" : "are not tracked, so they are"} left out.`}
      </span>
    </p>
  );
}

/** What was taken home this year, where it went, what was kept, and where December 31 lands if the plan holds. */
export function YearCard({ dense = false }: { dense?: boolean }) {
  const [asked, setAsked] = useState<number | undefined>();
  const current = useYear();
  // the switch comes from this year's answer, so it stays while last year loads. It goes when January's two weeks are
  // over, and then the card is back on this year: nothing else would bring it back
  const other = current.data?.data?.years[1];
  const q = useYear(asked === other ? asked : undefined);
  const read = readEnvelope(q, { now: new Date() });
  const data = q.data?.data ?? null;
  return (
    <section aria-labelledby="year-title" className="rounded-tile bg-surface p-4">
      <div className="flex min-h-10 items-start justify-between gap-3">
        <div>
          <h2 id="year-title" className="text-body font-semibold">
            The year
          </h2>
          {data && (
            <p className="text-small text-txt2">
              {data.year}, {data.closed ? "the whole year" : `through ${formatDateOnly(data.as_of)}`}
            </p>
          )}
        </div>
        {other !== undefined && (
          <button
            type="button"
            aria-pressed={asked === other}
            onClick={() => setAsked(asked === other ? undefined : other)}
            className={`tap-ack h-10 min-w-10 shrink-0 rounded-control px-3 text-body tabular-nums ${asked === other ? "confirm-pulse bg-money/15 font-semibold text-money" : "bg-raised text-txt2"}`}
          >
            {other}
          </button>
        )}
      </div>
      {!data ? (
        <p className="mt-2 text-small text-txt2">{read.state === "loading" ? "Loading the year." : (read.problem ?? "No data yet.")}</p>
      ) : (
        <>
          {data.just_started && <p className="mt-2 text-body text-txt2">The year just started.</p>}
          <Figures data={data} />
          <div className={dense ? "lg:grid lg:grid-cols-2 lg:gap-6" : ""}>
            <div className="min-w-0">
              {(!data.just_started || data.earned.projected !== null) && <YearChart key={data.year} data={data} />}
              {!data.earned.lumps_tracked && (
                <p className="mt-2 text-small text-txt2">
                  Quarterly lumps are not tracked yet: say what the deposit looks like with the pencil on the month's plan.
                </p>
              )}
            </div>
            <div className="mt-3 min-w-0">
              <Fold title="Where it went">
                <Where data={data} />
              </Fold>
              <Fold title="Kept, by place">
                <Places data={data} />
              </Fold>
              <YearEnd data={data} />
            </div>
          </div>
        </>
      )}
    </section>
  );
}
