import { ChevronDown, Music2, Pause, Play, Plus, SkipBack, SkipForward, Trash2, Volume2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useDeleteAlarm, useMusic, useMusicPress, usePlayAlarm, usePlaylists, useSaveAlarm } from "../../api/hooks";
import type { MusicAlarm, MusicAlarmDraft, MusicData, MusicPlayer, MusicPress } from "../../api/types";
import { ErrorState } from "../../components/Card";
import { formatTime } from "../../lib/format";
import { alarmWords, blankAlarm, clockWords, DAYS, LIKED, nextWords } from "../../lib/music";
import { Panel } from "./Panel";

const FIELD = "h-11 w-full min-w-0 rounded-lg border border-ink-600 bg-ink-900 px-3 text-sm text-ink-100";
const LENGTHS = [15, 30, 45, 60, 90, 120, 180];

function Volume({ value, label, disabled, onSend }: { value: number; label: string; disabled?: boolean; onSend: (v: number) => void }) {
  const [draft, setDraft] = useState<number | null>(null);
  const level = draft ?? value;
  const send = () => {
    if (draft === null) return;
    if (draft !== value) onSend(draft);
    setDraft(null);
  };
  return (
    <div className="flex items-center gap-3">
      <Volume2 size={16} className="shrink-0 text-ink-300" aria-hidden />
      <input
        type="range"
        min={1}
        max={100}
        value={level}
        disabled={disabled}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={send}
        onKeyUp={send}
        onBlur={send}
        aria-label={label}
        aria-valuetext={`${level} percent`}
        className="h-10 w-full min-w-0 cursor-pointer accent-emerald-300"
      />
      <span className="tabular w-10 shrink-0 text-right text-xs text-ink-200">{level}%</span>
    </div>
  );
}

function Key({ label, big, onPress, disabled, children }: { label: string; big?: boolean; onPress: () => void; disabled: boolean; children: ReactNode }) {
  const [pressed, setPressed] = useState(0);
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        setPressed((n) => n + 1);
        onPress();
      }}
      className={`grid place-items-center rounded-full disabled:opacity-40 ${big ? "h-14 w-14 bg-emerald-300 text-ink-950 enabled:hover:bg-emerald-200" : "h-11 w-11 text-ink-200 enabled:hover:bg-ink-800"}`}
    >
      <span key={pressed} className={pressed ? "confirm-pulse" : ""}>
        {children}
      </span>
    </button>
  );
}

function NowPlaying({ player, stopsAt, press, readOnly }: { player: MusicPlayer; stopsAt: string | null; press: (p: MusicPress) => void; readOnly: boolean }) {
  const playing = player.state === "playing";
  const nowhere = player.source === null;
  const line = [player.artist, player.playlist].filter(Boolean).join(" · ");
  const speakers = nowhere || player.sources.includes(player.source!) ? player.sources : [player.source!, ...player.sources];
  return (
    <div className="rounded-xl border border-ink-700 bg-ink-800/60 p-4">
      <div className="flex items-center gap-3">
        <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-lg ${playing ? "bg-emerald-300/20 text-emerald-200" : "bg-ink-800 text-ink-300"}`}>
          <Music2 size={22} aria-hidden />
        </span>
        <div className="min-w-0" aria-live="polite">
          <p className="truncate font-semibold text-ink-100">{player.title ?? "Nothing playing"}</p>
          <p className="truncate text-sm text-ink-300">{line || (nowhere ? "Pick a speaker to start" : playing ? "Playing" : "Paused")}</p>
        </div>
      </div>
      <div className="my-3 flex items-center justify-center gap-4">
        <Key label="Previous song" disabled={readOnly || nowhere} onPress={() => press({ action: "previous" })}>
          <SkipBack size={20} aria-hidden />
        </Key>
        <Key label={playing ? "Pause" : "Play"} big disabled={readOnly || nowhere} onPress={() => press({ action: playing ? "pause" : "play" })}>
          <span key={player.state} className="icon-in block">
            {playing ? <Pause size={24} aria-hidden /> : <Play size={24} aria-hidden />}
          </span>
        </Key>
        <Key label="Next song" disabled={readOnly || nowhere} onPress={() => press({ action: "next" })}>
          <SkipForward size={20} aria-hidden />
        </Key>
      </div>
      {player.volume !== null && (
        <Volume value={player.volume} label="Music volume" disabled={readOnly || nowhere} onSend={(value) => press({ action: "volume", value })} />
      )}
      <label className="mt-2 block text-xs text-ink-300">
        Playing on
        <select
          value={player.source ?? ""}
          disabled={readOnly}
          onChange={(e) => press({ action: "speaker", value: e.target.value })}
          className={`${FIELD} mt-1`}
        >
          {nowhere && <option value="">No speaker yet</option>}
          {speakers.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      {stopsAt && <p className="mt-3 text-xs text-ink-300">Stops by itself at {formatTime(stopsAt)}</p>}
    </div>
  );
}

function Connect({ speaker }: { speaker: string }) {
  const steps = [
    `Install Spotify's player on the box, so it shows up in Spotify as ${speaker}.`,
    "Pick it once in the Spotify app on your phone, on the same Wi-Fi.",
    "Add the Spotify integration in Home Assistant.",
  ];
  return (
    <div className="rounded-xl border border-ink-700 bg-ink-800/60 p-4 text-sm">
      <p className="font-semibold text-ink-100">Spotify is not connected yet</p>
      <ol className="mt-2 list-decimal space-y-1.5 pl-5 leading-relaxed text-ink-300">
        {steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-ink-300">Every step is in deploy/music/README.md. Music you add now starts once this is done.</p>
    </div>
  );
}

function PlaylistPick({ preview, draft, set }: { preview: boolean; draft: MusicAlarmDraft; set: (d: Partial<MusicAlarmDraft>) => void }) {
  const lists = usePlaylists(preview);
  const found = lists.data?.data ?? [];
  const known = draft.link === LIKED || found.some((p) => p.link === draft.link);
  return (
    <div className="space-y-2">
      <label className="block text-xs text-ink-300">
        Playlist
        <select
          value={known ? draft.link : ""}
          onChange={(e) => {
            const name = e.target.value === LIKED ? "Liked songs" : (found.find((p) => p.link === e.target.value)?.name ?? "");
            set({ link: e.target.value, ...(draft.label ? {} : { label: name }) });
          }}
          className={`${FIELD} mt-1`}
        >
          <option value="">{lists.isFetching ? "Looking up your playlists" : draft.link ? "The link below" : "Choose one"}</option>
          <option value={LIKED}>Liked songs</option>
          {found.map((p) => (
            <option key={p.link} value={p.link}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {lists.isError && <p className="text-xs text-ink-300">{lists.error.message}</p>}
      <label className="block text-xs text-ink-300">
        Or paste a Spotify link
        <input
          type="text"
          value={draft.link === LIKED ? "" : draft.link}
          onChange={(e) => set({ link: e.target.value })}
          placeholder="https://open.spotify.com/playlist/..."
          className={`${FIELD} mt-1`}
        />
      </label>
    </div>
  );
}

function AlarmForm({ id, start, data, preview, onDone }: { id?: number; start: MusicAlarmDraft; data: MusicData; preview: boolean; onDone: () => void }) {
  const [draft, setDraft] = useState(start);
  const set = (d: Partial<MusicAlarmDraft>) => setDraft((old) => ({ ...old, ...d }));
  const save = useSaveAlarm();
  const remove = useDeleteAlarm();
  const failed = save.error ?? remove.error;
  const others = (data.player?.sources ?? []).filter((s) => s !== data.speaker);
  if (draft.speaker && !others.includes(draft.speaker)) others.push(draft.speaker);
  const checks = [
    ["fade", "Fade in over 5 minutes"],
    ["shuffle", "Shuffle"],
  ] as const;
  return (
    <form
      className="rise-in space-y-3 px-3 pb-4 pt-1"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ id, alarm: draft }, { onSuccess: onDone });
      }}
    >
      <PlaylistPick preview={preview} draft={draft} set={set} />
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs text-ink-300">
          Name
          <input type="text" required maxLength={80} value={draft.label} onChange={(e) => set({ label: e.target.value })} className={`${FIELD} mt-1`} />
        </label>
        <label className="block text-xs text-ink-300">
          Starts at
          <input type="time" required value={draft.at} onChange={(e) => set({ at: e.target.value })} className={`${FIELD} mt-1`} />
        </label>
      </div>
      <div role="group" aria-label="Days" className="grid grid-cols-7 gap-1">
        {DAYS.map((day, i) => {
          const on = draft.days.includes(i);
          return (
            <button
              key={day}
              type="button"
              aria-pressed={on}
              onClick={() => set({ days: on ? draft.days.filter((d) => d !== i) : [...draft.days, i].sort() })}
              className={`h-10 min-w-0 rounded-lg border text-xs ${on ? "border-emerald-300/60 bg-emerald-300/15 text-emerald-100" : "border-ink-600 text-ink-300 hover:bg-ink-800"}`}
            >
              {day}
            </button>
          );
        })}
      </div>
      <Volume value={draft.volume} label={`Volume for ${draft.label || "this music"}`} onSend={(volume) => set({ volume })} />
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs text-ink-300">
          Stops after
          <select value={draft.minutes ?? ""} onChange={(e) => set({ minutes: e.target.value ? Number(e.target.value) : null })} className={`${FIELD} mt-1`}>
            <option value="">Never</option>
            {LENGTHS.map((m) => (
              <option key={m} value={m}>
                {m} minutes
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs text-ink-300">
          Speaker
          <select value={draft.speaker ?? ""} onChange={(e) => set({ speaker: e.target.value || null })} className={`${FIELD} mt-1`}>
            <option value="">{data.speaker}</option>
            {others.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-x-6">
        {checks.map(([key, words]) => (
          <label key={key} className="flex min-h-[40px] cursor-pointer items-center gap-2 text-sm text-ink-200">
            <input type="checkbox" checked={draft[key]} onChange={(e) => set({ [key]: e.target.checked })} className="h-5 w-5 accent-emerald-300" />
            {words}
          </label>
        ))}
      </div>
      {failed && <ErrorState message={failed.message} />}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={save.isPending} className="h-11 rounded-lg bg-emerald-300 px-5 text-sm font-semibold text-ink-950 hover:bg-emerald-200">
          {save.isPending ? "Saving" : "Save"}
        </button>
        <button type="button" onClick={onDone} className="h-11 rounded-lg px-4 text-sm text-ink-200 hover:bg-ink-800">
          Cancel
        </button>
        {id !== undefined && (
          <button
            type="button"
            aria-label={`Delete ${start.label}`}
            onClick={() => remove.mutate(id, { onSuccess: onDone })}
            className="ml-auto grid h-11 w-11 place-items-center rounded-lg text-ink-300 hover:bg-ink-800 hover:text-red-300"
          >
            <Trash2 size={18} aria-hidden />
          </button>
        )}
      </div>
    </form>
  );
}

function AlarmRow({ alarm, data, preview, readOnly }: { alarm: MusicAlarm; data: MusicData; preview: boolean; readOnly: boolean }) {
  const [open, setOpen] = useState(false);
  const flip = useSaveAlarm();
  const play = usePlayAlarm(preview);
  const { id, next, last_at, last_result, ...draft } = alarm;
  const on = flip.isPending ? flip.variables.alarm.enabled : alarm.enabled;
  const trouble = last_result !== null && last_result !== "Played";
  const failed = play.error ?? flip.error;
  return (
    <li className={`rounded-xl border transition-colors duration-200 ${on ? "border-ink-600 bg-ink-800/60" : "border-ink-700"}`}>
      <div className="flex items-center pr-2">
        <button
          type="button"
          aria-expanded={open}
          disabled={readOnly}
          onClick={() => setOpen(!open)}
          className="flex min-h-[64px] min-w-0 flex-1 items-center gap-1 rounded-xl py-2 pl-3 text-left enabled:hover:bg-ink-100/5"
        >
          <span className="min-w-0 flex-1">
            <span className={`flex items-baseline gap-2 ${on ? "text-ink-100" : "text-ink-300"}`}>
              <span className="tabular shrink-0 text-base font-semibold">{clockWords(alarm.at)}</span>
              <span className="truncate text-sm font-medium">{alarm.label}</span>
            </span>
            <span className="mt-0.5 block text-xs text-ink-300">{alarmWords(alarm)}</span>
          </span>
          {!readOnly && <ChevronDown size={16} className={`shrink-0 text-ink-400 transition-transform duration-200 ${open ? "rotate-180" : ""}`} aria-hidden />}
        </button>
        {!readOnly && data.player && (
          <button
            type="button"
            aria-label={`Play ${alarm.label} now`}
            disabled={play.isPending}
            onClick={() => play.mutate(id)}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-200 hover:bg-ink-800"
          >
            <Play key={String(play.isPending)} size={18} className={play.isPending ? "confirm-pulse text-emerald-300" : ""} aria-hidden />
          </button>
        )}
        {!readOnly && (
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={`${alarm.label} on schedule`}
            onClick={() => flip.mutate({ id, alarm: { ...draft, enabled: !on } })}
            className="grid h-10 w-12 shrink-0 place-items-center"
          >
            <span className={`flex h-6 w-10 items-center rounded-full p-0.5 transition-colors duration-200 ${on ? "bg-emerald-300" : "bg-ink-600"}`}>
              <span className={`h-5 w-5 rounded-full bg-ink-950 transition-transform duration-200 ${on ? "translate-x-4" : ""}`} />
            </span>
          </button>
        )}
      </div>
      {!open && (trouble || play.isPending) && (
        <p className={`px-3 pb-2.5 text-xs ${play.isPending ? "text-ink-300" : "text-amber-200"}`}>
          {play.isPending ? "Starting, Spotify takes a few seconds" : `${last_result}${last_at ? ` (${formatTime(last_at, "EEE h:mm a")})` : ""}`}
        </p>
      )}
      {failed && (
        <div className="px-3 pb-3">
          <ErrorState message={failed.message} />
        </div>
      )}
      {open && (
        <>
          <p className="px-3 pb-2 text-xs text-ink-300">{on ? nextWords({ ...alarm, next }) : "Off"}</p>
          <AlarmForm id={id} start={draft} data={data} preview={preview} onDone={() => setOpen(false)} />
        </>
      )}
    </li>
  );
}

/** The Spotify player and the music that starts by itself. A row opens in place to change it. */
export function MusicPanel({ preview, readOnly, order }: { preview: boolean; readOnly: boolean; order: number }) {
  const env = useMusic(preview).data;
  const control = useMusicPress(preview);
  const [adding, setAdding] = useState(false);
  const data = env?.data;
  if (!data) return null;
  const { player } = data;
  return (
    <Panel title="Music" order={order}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-start">
        <div className="min-w-0 space-y-3">
          {player?.available ? (
            <NowPlaying player={player} stopsAt={data.stops_at} press={(p) => control.mutate(p)} readOnly={readOnly} />
          ) : player ? (
            <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">Spotify is not answering in Home Assistant.</p>
          ) : (
            <Connect speaker={data.speaker} />
          )}
          {control.isError && <ErrorState message={`That did not go through: ${control.error.message}`} />}
        </div>
        <div className="min-w-0">
          <h3 className="mb-2 text-xs text-ink-300">Plays by itself, only while you are home</h3>
          <ul className="space-y-2">
            {data.alarms.map((a) => (
              <AlarmRow key={a.id} alarm={a} data={data} preview={preview} readOnly={readOnly} />
            ))}
            {!readOnly && (
              <li className="rounded-xl border border-dashed border-ink-600">
                <button
                  type="button"
                  aria-expanded={adding}
                  onClick={() => setAdding(!adding)}
                  className="flex h-12 w-full items-center gap-2 rounded-xl px-3 text-sm text-ink-200 hover:bg-ink-800/60"
                >
                  <Plus size={16} aria-hidden /> Add music
                </button>
                {adding && <AlarmForm start={blankAlarm()} data={data} preview={preview} onDone={() => setAdding(false)} />}
              </li>
            )}
          </ul>
        </div>
      </div>
    </Panel>
  );
}
