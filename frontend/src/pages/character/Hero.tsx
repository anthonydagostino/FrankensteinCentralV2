import { Download, Landmark, MailOpen, MessageCircle, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useLetters, useWeather } from "../../api/hooks";
import type { CharacterData } from "../../api/types";
import { Avatar } from "../../components/Avatar";
import { ProgressBar } from "../../components/Bars";
import { IconButton } from "../../components/IconButton";
import { Scene } from "../../components/Scene";
import { FORMS, formLook } from "../../lib/climb";
import { formatDateOnly } from "../../lib/format";
import { usePrivacy } from "../../lib/privacyContext";
import { characterName, linesOf, num, readSeen, sinceSeen, writeSeen } from "../../lib/progress";
import { savePicture } from "../../lib/picture";
import { PANEL_CLASS } from "../../lib/ui";

const FRAME = { x: 118, y: 6, width: 182, height: 318 };

/** What changed since this browser last had the page open. Nothing the first time. */
function News({ data }: { data: CharacterData }) {
  const [news] = useState(() => sinceSeen(readSeen(), data));
  useEffect(() => writeSeen(data), [data]);
  if (!news) return null;
  return (
    <p className="mb-3 flex items-start gap-2 rounded-lg border border-amber-300/40 bg-amber-300/10 px-3 py-2 text-sm text-ink-100">
      <Sparkles size={16} className="mt-0.5 shrink-0 text-amber-300" aria-hidden />
      <span>Since your last visit: {news}</span>
    </p>
  );
}

/** A letter whose day has come, or else a new year without oaths. */
function Post({ data }: { data: CharacterData }) {
  const ready = useLetters().data?.data?.letters.find((l) => l.state === "ready");
  const { open_year: year, now } = data.oaths;
  if (!ready)
    return year !== null && !now.some((o) => o.year === year) ? (
      <Link
        to="/character?tab=year"
        className="mb-3 flex min-h-10 items-center gap-2 rounded-lg border border-violet-400/40 bg-violet-400/10 px-3 py-2 text-sm text-ink-100 hover:border-violet-400"
      >
        <Landmark size={16} className="shrink-0 text-violet-300" aria-hidden />
        <span>The stones for {year} are blank. Swear your oaths in Year.</span>
      </Link>
    ) : null;
  return (
    <Link
      to="/character?tab=story"
      className="mb-3 flex min-h-10 items-center gap-2 rounded-lg border border-amber-300/40 bg-amber-300/10 px-3 py-2 text-sm text-ink-100 hover:border-amber-300"
    >
      <MailOpen size={16} className="shrink-0 text-amber-300" aria-hidden />
      <span>A letter you wrote on {formatDateOnly(ready.written, "MMMM d, yyyy")} can be opened. Read it in Story.</span>
    </Link>
  );
}

export function Hero({ data, readOnly }: { data: CharacterData; readOnly: boolean }) {
  const { level, home, climb } = data;
  const { blurred } = usePrivacy();
  const [final, setFinal] = useState(false);
  const [failed, setFailed] = useState(false);
  const picture = useRef<SVGSVGElement>(null);
  const weather = useWeather().data?.data?.current;
  const good = data.effects.filter((e) => e.good).length;
  const bad = data.effects.length - good;
  const name = characterName(data);
  const lines = linesOf(data);
  const last = formLook(data, FORMS);
  const [said, setSaid] = useState(0);
  return (
    <section className={`${PANEL_CLASS} rise-in grid overflow-hidden md:grid-cols-[340px_minmax(0,1fr)]`} aria-label="Level">
      <button type="button" onClick={() => setSaid((n) => n + 1)} className="block w-full text-left" title="Tap for another thought">
        <Scene
          pictureRef={picture}
          home={final ? last.home : home}
          ride={final ? last.ride : blurred ? null : data.look.ride?.tier}
          weather={weather}
          className="h-[330px] w-full"
        >
          {final ? <Avatar data={data} look={last.look} worn={last.worn} form={FORMS} preview frame={FRAME} /> : <Avatar data={data} frame={FRAME} />}
        </Scene>
        <span className="flex min-h-[4.5rem] items-center gap-2.5 bg-ink-900/80 px-4 py-2 text-sm text-ink-100" aria-live="polite">
          <MessageCircle size={18} className="shrink-0 text-ink-300" aria-hidden />
          <span key={said} className="icon-in">
            {lines[said % lines.length]}
          </span>
        </span>
      </button>
      <div className="min-w-0 self-center p-5">
        <News data={data} />
        {!readOnly && <Post data={data} />}
        <h1 className="text-2xl font-semibold tracking-tight text-ink-100">{name}</h1>
        <p className="mt-1 text-sm text-ink-300">{data.class.motto}.</p>
        <ProgressBar className="mt-4" value={level.into} max={level.needs} height="h-3" label={`Progress to level ${level.level + 1}`} />
        <p className="tabular mt-1.5 text-sm text-ink-200">
          {num(level.needs - level.into)} XP to level {level.level + 1}, {num(data.week_xp)} earned this week
        </p>
        {data.last_level_up && (
          <p className="text-sm text-ink-400">
            Reached level {data.last_level_up.level} on {formatDateOnly(data.last_level_up.day, "MMMM d")}
          </p>
        )}
        <p className="mt-3 text-sm text-ink-200">
          Form {climb.form} of {FORMS}: {climb.forms[climb.form - 1]?.toLowerCase()}
          {!blurred && <span className="tabular text-ink-300">. {climb.pct}% of the climb.</span>}
        </p>
        <p className="text-sm text-ink-200">
          Home: {home.name.toLowerCase()}
          {home.next && (
            <span className="text-ink-300">
              . {home.next} at level {home.next_level}.
            </span>
          )}
        </p>
        {data.effects.length > 0 && (
          <p className="text-sm text-ink-300">
            {good} {good === 1 ? "buff" : "buffs"} and {bad} {bad === 1 ? "curse" : "curses"} active today
          </p>
        )}
        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFinal((v) => !v)}
            className="inline-flex min-h-10 items-center rounded-lg border border-ink-600 px-4 text-sm text-ink-200 hover:border-accent/60"
          >
            {final ? "Back to today" : "See the final form"}
          </button>
          <IconButton
            label="Save as a picture"
            onClick={() => {
              setFailed(false);
              if (picture.current) savePicture(picture.current, name).catch(() => setFailed(true));
            }}
          >
            <Download size={18} />
          </IconButton>
          {failed && <span className="text-sm text-red-300">Could not save the picture.</span>}
        </div>
      </div>
    </section>
  );
}
