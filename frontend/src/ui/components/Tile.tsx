import { AlertTriangle, CircleAlert, CloudOff, Clock, type LucideIcon, Settings2, XCircle } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { AREA_TEXT, STATE_WORD, type Area, type TileState } from "../lib/tile";
import { agoWords } from "../lib/words";

const STATE_ICON: Partial<Record<TileState, LucideIcon>> = {
  warning: AlertTriangle,
  urgent: CircleAlert,
  stale: Clock,
  offline: CloudOff,
  error: XCircle,
  empty: Settings2,
};

/** The border and word color for a state. Amber and red mean status only, and always come with a word. */
const STATE_CLASS: Record<TileState, string> = {
  loading: "",
  empty: "",
  normal: "",
  warning: "",
  urgent: "ring-2 ring-urgent",
  stale: "",
  offline: "",
  error: "",
};
const STATE_TEXT: Record<TileState, string> = {
  loading: "text-txt2",
  empty: "text-txt2",
  normal: "",
  warning: "text-warning",
  urgent: "text-urgent",
  stale: "text-txt2",
  offline: "text-txt2",
  error: "text-urgent",
};

export interface TileProps {
  title: string;
  area: Area;
  icon: LucideIcon;
  state: TileState;
  /** The largest text: the one answer. */
  answer?: ReactNode;
  /** Compared with what. One or two short lines. */
  context?: ReactNode;
  /** At most one small chart. */
  chart?: ReactNode;
  /** At most one main action. */
  action?: ReactNode;
  /** What failed and what to do, for error, offline and empty. */
  problem?: string | null;
  /** When the data was last good, for stale. */
  updatedAt?: string | null;
  /** The detail page the whole tile opens. */
  to?: string;
  /** Column span on the desktop grid (of 12). */
  span?: 4 | 6 | 8 | 12;
  /** A soft tint of the area color, for the few tiles that matter most. */
  tinted?: boolean;
  /** Reserved height so loading and final sizes match and the page never jumps. */
  minHeight?: number;
  now?: Date;
  className?: string;
  children?: ReactNode;
}

/** One question, one answer: title, the answer as the largest text, context, at most one chart, at most one action. */
export function Tile(props: TileProps) {
  const {
    title,
    area,
    icon: Icon,
    state,
    answer,
    context,
    chart,
    action,
    problem,
    updatedAt,
    to,
    span = 4,
    tinted,
    minHeight = 148,
    className = "",
    children,
  } = props;
  const now = props.now ?? new Date();
  const StateIcon = STATE_ICON[state];
  const word = STATE_WORD[state];
  const spanClass = { 4: "md:col-span-4", 6: "md:col-span-6", 8: "md:col-span-8", 12: "md:col-span-12" }[span];
  const body =
    state === "loading" ? (
      <div aria-hidden className="mt-3 space-y-3">
        <div className="placeholder h-8 w-2/3" />
        <div className="placeholder h-4 w-1/2" />
      </div>
    ) : state === "error" || state === "offline" ? (
      <div className="mt-2 text-body text-txt2">
        <p className="text-txt">{state === "offline" ? "Could not reach the dashboard." : problem || "The data did not load."}</p>
        <p className="mt-1">
          {state === "offline" ? "Check the network, then pull to refresh." : "It will try again on its own. Open the detail page for more."}
        </p>
      </div>
    ) : state === "empty" ? (
      <div className="mt-2 text-body text-txt2">
        <p className="text-txt">Not set up yet.</p>
        {problem && <p className="mt-1">{problem}</p>}
      </div>
    ) : (
      <>
        {answer !== undefined && <div className="mt-2 text-answer text-txt tabular-nums">{answer}</div>}
        {context && <div className="mt-1 text-body text-txt2">{context}</div>}
        {chart && <div className="mt-3">{chart}</div>}
        {children}
      </>
    );
  const content = (
    <>
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Icon aria-hidden className={`h-5 w-5 shrink-0 ${AREA_TEXT[area]}`} />
        <h3 className="min-w-0 text-body font-semibold text-txt">{title}</h3>
        {(word || state === "stale") && (
          <span className={`ml-auto flex items-center gap-1 text-small ${STATE_TEXT[state]}`}>
            {StateIcon && <StateIcon aria-hidden className="h-4 w-4" />}
            {state === "stale" && updatedAt ? `Updated ${agoWords(updatedAt, now)}` : word}
          </span>
        )}
      </header>
      {body}
      {action && state !== "loading" && <div className="mt-3">{action}</div>}
    </>
  );
  const surface = `block rounded-tile p-4 ${tinted ? `bg-surface ${AREA_TINT_CLASS[area]}` : "bg-surface"} ${STATE_CLASS[state]} ${spanClass} ${className}`;
  const style = { minHeight };
  if (to) {
    return (
      <Link to={to} aria-label={`${title}, open details`} className={`${surface} tap-ack hover:bg-raised/60`} style={style} data-state={state}>
        {content}
      </Link>
    );
  }
  return (
    <section className={surface} style={style} data-state={state} aria-label={title}>
      {content}
    </section>
  );
}

const AREA_TINT_CLASS: Record<Area, string> = {
  schedule: "bg-gradient-to-br from-schedule/10 to-transparent",
  money: "bg-gradient-to-br from-money/10 to-transparent",
  health: "bg-gradient-to-br from-health/10 to-transparent",
  travel: "bg-gradient-to-br from-travel/10 to-transparent",
  systems: "bg-gradient-to-br from-systems/10 to-transparent",
};
