import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeClimate, HomeDevice, SmartHomeData, SmartHomeSetup } from "../api/types";
import { frameReader } from "../lib/liveVideo";
import { applyPress, byRoom, climateWords, doorsWords, stepTarget, viewsFor, zoomStyle } from "../lib/smarthome";
import { SmartHomePage } from "../pages/SmartHome";
import { envelope, renderWithProviders, testClient } from "./helpers";

const device = (id: string, name: string, room: string | null = "Bedroom"): HomeDevice => ({
  id,
  name,
  room,
  available: true,
  changed: "2026-12-20T15:00:00Z",
});
const climate: HomeClimate = {
  ...device("climate.wall", "Thermostat"),
  mode: "heat",
  modes: ["off", "heat"],
  action: "idle",
  current: 71,
  target: 70,
  low: null,
  high: null,
  min: 55,
  max: 72,
  step: 1,
  humidity: null,
};
const home: SmartHomeData = {
  sample: false,
  url: null,
  lights: [
    { ...device("light.lamp", "Lamp"), on: true, dimmable: true, brightness: 40 },
    { ...device("light.hall", "Hall", null), on: false, dimmable: false, brightness: null },
  ],
  switches: [],
  climate: [climate],
  vacuums: [{ ...device("vacuum.robo", "Robo"), state: "docked", battery: 90, progress: null, last_clean: null, error: null }],
  locks: [],
  cameras: [device("camera.room", "Room")],
  scenes: [],
  sensors: [],
  openings: [{ ...device("binary_sensor.window", "Window"), open: true }],
  hazards: [],
  low_batteries: [],
  activity: [],
  summary: { temperature: 71, humidity: null, lights_on: 1, lights_total: 2, open: ["Window"], unlocked: [] },
};
const setup: SmartHomeSetup = {
  configured: true,
  sample: false,
  planned: [
    { kind: "light", name: "Smart bulbs", owned: false, how: "Add the brand.", ready: true },
    { kind: "camera", name: "Webcam", owned: false, how: "Plug it in.", ready: false },
    { kind: "vacuum", name: "Roborock", owned: true, how: "Enter the code it emails you.", ready: false },
  ],
  views: [{ name: "Window", zoom: [0.1, 0.2, 0.5], camera: null }],
  edit: "config/smarthome.yaml",
};

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue(new Response(JSON.stringify({ ok: true })));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mount(data = envelope("smarthome", home), readOnly = false) {
  const qc = testClient({ enabled: false });
  qc.setQueryData(["smart-home", false], data);
  qc.setQueryData(["smart-home-setup"], envelope("smarthome-setup", setup));
  return renderWithProviders(<SmartHomePage readOnly={readOnly} />, qc);
}
const presses = () => fetchMock.mock.calls.filter(([url]) => url === "/api/smart-home/control");
const sent = () => JSON.parse(String(presses().at(-1)?.[1]?.body ?? "null")) as unknown;

describe("smart home helpers", () => {
  it("flips the page before the device answers", () => {
    const off = applyPress(home, { entity_id: "light.lamp", action: "off" });
    expect(off.lights[0]).toMatchObject({ on: false, brightness: null });
    expect(off.summary.lights_on).toBe(0);
    expect(applyPress(home, { entity_id: "", action: "lights_off" }).summary.lights_on).toBe(0);
    expect(applyPress(home, { entity_id: "vacuum.robo", action: "dock" }).vacuums[0].state).toBe("returning");
    expect(applyPress(home, { entity_id: "vacuum.robo", action: "locate" }).vacuums[0].state).toBe("docked");
    expect(home.lights[0].on).toBe(true);
  });
  it("puts devices with no room last", () => {
    expect(byRoom(home.lights).map((r) => r.room)).toEqual(["Bedroom", "No room yet"]);
  });
  it("keeps the thermostat inside its range and says what it is doing", () => {
    expect(stepTarget(climate, 72, 1)).toBe(72);
    expect(stepTarget(climate, 70, -1)).toBe(69);
    expect(climateWords(climate)).toBe("Heat, holding 70°");
    expect(climateWords({ ...climate, target: null, low: 66, high: 72, mode: "heat_cool" })).toBe("Keeping it between 66° and 72°");
  });
  it("cuts a close-up out of the picture", () => {
    expect(zoomStyle(setup.views[0])).toEqual({ width: "200%", height: "200%", left: "-20%", top: "-40%" });
    expect(zoomStyle(null).width).toBe("100%");
    expect(viewsFor("camera.other", home.cameras, setup.views)).toEqual([]);
  });
  it("never calls a silent door shut", () => {
    expect(doorsWords(home)).toMatchObject({ value: "1 open", detail: "Window open", warn: true });
    const silent = { ...home, openings: [{ ...home.openings[0], available: false, open: false }], summary: { ...home.summary, open: [] } };
    expect(doorsWords(silent)).toMatchObject({ value: "Not sure", warn: true });
  });
});

describe("SmartHomePage", () => {
  it("switches a light at once and sends the press", async () => {
    mount();
    const lamp = screen.getByRole("button", { name: /^Lamp/ });
    expect(lamp.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(lamp);
    await waitFor(() => expect(lamp.getAttribute("aria-pressed")).toBe("false"));
    await waitFor(() => expect(sent()).toEqual({ entity_id: "light.lamp", action: "off", preview: false }));
  });
  it("sends the brightness once, on release", async () => {
    mount();
    const slider = screen.getByLabelText("Lamp brightness");
    fireEvent.change(slider, { target: { value: "60" } });
    fireEvent.change(slider, { target: { value: "75" } });
    expect(presses()).toHaveLength(0);
    fireEvent.pointerUp(slider);
    await waitFor(() => expect(sent()).toMatchObject({ action: "brightness", value: 75 }));
    expect(presses()).toHaveLength(1);
  });
  it("turns several thermostat taps into one change", async () => {
    vi.useFakeTimers();
    mount();
    fireEvent.click(screen.getByLabelText("Warmer"));
    fireEvent.click(screen.getByLabelText("Warmer"));
    expect(screen.getByLabelText("Set to 72 degrees")).toBeTruthy();
    expect(presses()).toHaveLength(0);
    await act(() => vi.advanceTimersByTimeAsync(800));
    expect(presses()).toHaveLength(1);
    expect(sent()).toMatchObject({ action: "temperature", value: 72 });
  });
  it("lists only what is missing, owned things first, and opens the steps in place", () => {
    mount();
    const list = screen.getByRole("region", { name: "Still to come" });
    expect([...list.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "Home AssistantConnected",
      "RoborockYou have it, not set up yet",
      "WebcamNot here yet",
    ]);
    fireEvent.click(screen.getByRole("button", { name: /Roborock/ }));
    expect(screen.getByText("Enter the code it emails you.")).toBeTruthy();
  });
  it("keeps the camera and the controls away from a read only session", () => {
    mount(undefined, true);
    expect(screen.queryByLabelText("Camera")).toBeNull();
    expect(screen.getByText(/never on the kiosk/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /^Lamp/ }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("offers the sample home before anything is connected", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response(JSON.stringify(envelope("smarthome", { ...home, sample: true })))));
    mount(envelope("smarthome", null as unknown as SmartHomeData, { status: "disabled", configured: false }));
    expect(screen.queryByRole("button", { name: /^Lamp/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Try it with sample devices/ }));
    await screen.findByRole("button", { name: /^Lamp/ });
    expect(screen.getByText(/nothing here is real yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Leave the preview/ }));
    expect(screen.queryByRole("button", { name: /^Lamp/ })).toBeNull();
  });
});

describe("live video", () => {
  const packed = (...pictures: number[][]) => Uint8Array.from(pictures.flatMap((p) => [0, 0, 0, p.length, ...p]));

  it("cuts pictures out of any chunks and keeps the newest", () => {
    const whole = frameReader();
    expect(whole(packed([1, 2], [3, 4, 5]))).toEqual(Uint8Array.from([3, 4, 5]));
    const bits = frameReader();
    const got = [...packed([1, 2], [3])].map((b) => bits(Uint8Array.from([b]))).filter(Boolean);
    expect(got).toEqual([Uint8Array.from([1, 2]), Uint8Array.from([3])]);
  });
});
