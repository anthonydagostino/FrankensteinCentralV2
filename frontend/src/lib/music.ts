import type { MusicAlarm, MusicAlarmDraft, MusicData, MusicPress } from "../api/types";
import { formatTime } from "./format";

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const LIKED = "liked";

/** The panel as it will look once the press lands. */
export function applyMusicPress(data: MusicData, { action, value }: MusicPress): MusicData {
  const p = data.player;
  if (!p) return data;
  if (action === "play" || action === "pause") return { ...data, player: { ...p, state: action === "play" ? "playing" : "paused" } };
  if (action === "volume") return { ...data, player: { ...p, volume: Number(value) } };
  if (action === "speaker") return { ...data, player: { ...p, source: String(value) } };
  return data;
}

export function dayWords(days: number[]): string {
  const key = [...days].sort().join("");
  if (key === "0123456") return "Every day";
  if (key === "01234") return "Weekdays";
  if (key === "56") return "Weekends";
  if (key === "01236") return "Sun to Thu";
  return [...days]
    .sort()
    .map((d) => DAYS[d])
    .join(", ");
}

/** "07:00" as "7:00 AM". */
export function clockWords(at: string): string {
  const [h, m] = at.split(":");
  return `${Number(h) % 12 || 12}:${m} ${Number(h) < 12 ? "AM" : "PM"}`;
}

export const alarmWords = (a: MusicAlarm): string =>
  [dayWords(a.days), `${a.volume}%${a.fade ? ", fades in" : ""}`, a.minutes ? `${a.minutes} min` : null].filter(Boolean).join(" · ");

export const nextWords = (a: MusicAlarm): string => (a.next ? `Next: ${formatTime(a.next, "EEEE, h:mm a")}` : "Off");

export const blankAlarm = (): MusicAlarmDraft => ({
  label: "",
  link: "",
  at: "07:00",
  days: [0, 1, 2, 3, 4],
  volume: 20,
  speaker: null,
  minutes: 60,
  shuffle: true,
  fade: true,
  enabled: true,
});
