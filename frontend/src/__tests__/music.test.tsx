import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MusicAlarm, MusicData } from "../api/types";
import { alarmWords, applyMusicPress, clockWords, dayWords } from "../lib/music";
import { MusicPanel } from "../pages/smarthome/Music";
import { envelope, renderWithProviders, testClient } from "./helpers";

const alarm: MusicAlarm = {
  id: 7,
  label: "Morning",
  link: "spotify:playlist:37i9dQZF1DX0UrRvztWcAU",
  at: "07:00",
  days: [0, 1, 2, 3, 4],
  volume: 20,
  speaker: null,
  minutes: 60,
  shuffle: true,
  fade: true,
  enabled: true,
  next: "2027-01-04T12:00:00Z",
  last_at: "2027-01-01T12:05:00Z",
  last_result: "Did not play. Spotify does not see the speaker OptiPlex",
};
const music: MusicData = {
  player: {
    id: "media_player.spotify",
    available: true,
    state: "playing",
    title: "Kettle Song",
    artist: "Paper Boats",
    playlist: "Slow mornings",
    volume: 30,
    source: "OptiPlex",
    sources: ["OptiPlex", "iPhone"],
  },
  speaker: "OptiPlex",
  alarms: [alarm],
  stops_at: null,
};

const fetchMock = vi.fn();
beforeEach(() => {
  // a re-read finds the schedule as it was; a change only has to say ok
  fetchMock.mockReset().mockImplementation((_url: string, init?: RequestInit) => {
    const read = !init?.method || init.method === "GET";
    return Promise.resolve(new Response(JSON.stringify(read ? envelope("music", music) : { ok: true })));
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function mount(data: MusicData = music, readOnly = false) {
  const qc = testClient({ enabled: false });
  qc.setQueryData(["music", false], envelope("music", data));
  qc.setQueryData(["music-playlists", false], envelope("music-playlists", [{ name: "Leg day", link: "spotify:playlist:37i9dQZF1DX76Wlfdnj7AP" }]));
  return renderWithProviders(<MusicPanel preview={false} readOnly={readOnly} order={0} />, qc);
}
const last = (method: string) => {
  const call = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === method).at(-1);
  return call ? { url: call[0] as string, body: JSON.parse(String((call[1] as RequestInit).body ?? "null")) as unknown } : null;
};

describe("music words", () => {
  it("says days and times the way people do", () => {
    expect([dayWords([0, 1, 2, 3, 4]), dayWords([6, 5]), dayWords([0, 1, 2, 3, 4, 5, 6]), dayWords([2, 0]), dayWords([0, 1, 2, 3, 6])]).toEqual([
      "Weekdays",
      "Weekends",
      "Every day",
      "Mon, Wed",
      "Sun to Thu",
    ]);
    expect([clockWords("00:05"), clockWords("12:30"), clockWords("22:15")]).toEqual(["12:05 AM", "12:30 PM", "10:15 PM"]);
    expect(alarmWords(alarm)).toBe("Weekdays · 20%, fades in · 60 min");
  });
  it("flips the player before Spotify answers", () => {
    expect(applyMusicPress(music, { action: "pause" }).player?.state).toBe("paused");
    expect(applyMusicPress({ ...music, player: null }, { action: "pause" }).player).toBeNull();
  });
});

describe("music panel", () => {
  it("pauses at once and sends it", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await screen.findByRole("button", { name: "Play" });
    await waitFor(() => expect(last("POST")).toEqual({ url: "/api/music/control", body: { action: "pause", preview: false } }));
  });
  it("says why the last one stayed quiet", () => {
    mount();
    screen.getByText(/does not see the speaker OptiPlex/);
  });
  it("opens a row in place and saves the change", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: /Weekdays/ }));
    fireEvent.click(within(screen.getByRole("group", { name: "Days" })).getByRole("button", { name: "Sat" }));
    fireEvent.change(screen.getByLabelText("Starts at"), { target: { value: "08:30" } });
    fireEvent.change(screen.getByLabelText("Stops after"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(last("PUT")).toMatchObject({ url: "/api/music/alarms/7", body: { at: "08:30", days: [0, 1, 2, 3, 4, 5], minutes: null } }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save" })).toBeNull());
  });
  it("names new music after the playlist", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Add music" }));
    fireEvent.change(screen.getByLabelText("Playlist"), { target: { value: "spotify:playlist:37i9dQZF1DX76Wlfdnj7AP" } });
    expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Leg day");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(last("POST")).toMatchObject({ url: "/api/music/alarms", body: { label: "Leg day", enabled: true } }));
  });
  it("turns one off without opening it, and plays one now", async () => {
    mount();
    fireEvent.click(screen.getByRole("switch", { name: "Morning on schedule" }));
    await waitFor(() => expect(last("PUT")).toMatchObject({ body: { enabled: false } }));
    fireEvent.click(screen.getByRole("button", { name: "Play Morning now" }));
    await waitFor(() => expect(last("POST")?.url).toBe("/api/music/alarms/7/play"));
    await act(async () => {});
  });
  it("shows the setup steps until Spotify is there, and nothing to press on the kiosk", () => {
    const { unmount } = mount({ ...music, player: null });
    screen.getByText("Spotify is not connected yet");
    expect(screen.queryByRole("button", { name: "Play Morning now" })).toBeNull();
    unmount();
    mount(music, true);
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add music" })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Pause" }).disabled).toBe(true);
  });
});
