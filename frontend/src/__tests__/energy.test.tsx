import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { EnergyData, SmartHomeData } from "../api/types";
import { energyBars, energyContext, todayWords, wattsWords } from "../lib/energy";
import { SmartHomeSummary } from "../widgets/SmartHome";
import { renderWithProviders, testClient } from "./helpers";

const energy: EnergyData = {
  watts_now: 412,
  top: [
    { id: "sensor.heater_power", name: "Desk heater", room: "Bedroom", watts: 180 },
    { id: "sensor.fridge_power", name: "Fridge", room: "Kitchen", watts: 95 },
  ],
  kwh_today: 6.4,
  cost_today: 1.6,
  rate_per_kwh: 0.25,
  days: [
    { day: "2026-12-14", kwh: null },
    { day: "2026-12-15", kwh: null },
    { day: "2026-12-16", kwh: null },
    { day: "2026-12-17", kwh: null },
    { day: "2026-12-18", kwh: 9.1 },
    { day: "2026-12-19", kwh: 8.2 },
    { day: "2026-12-20", kwh: 6.4 },
  ],
  away: false,
  lights_on: ["Desk", "Bedside lamp"],
  switches_on: ["Fan"],
  measured: true,
};

const home = {
  summary: { temperature: 71, humidity: null, lights_on: 2, lights_total: 5, open: [], unlocked: [] },
  vacuums: [],
  openings: [],
  locks: [],
} as unknown as SmartHomeData;

describe("energy", () => {
  it("words the numbers", () => {
    expect(wattsWords(412)).toBe("412 W");
    expect(wattsWords(1240)).toBe("1.2 kW");
    expect(wattsWords(null)).toBeNull();
    expect(todayWords(energy)).toBe("6.4 kWh today, $1.60");
    expect(todayWords({ ...energy, cost_today: null })).toBe("6.4 kWh today");
    expect(energyContext(energy)).toBe("6.4 kWh today, $1.60. Desk heater draws the most at 180 W, then Fridge at 95 W.");
    expect(energyContext({ ...energy, away: true })).toBe("6.4 kWh today, $1.60. 2 lights on with nobody home: Desk, Bedside lamp.");
    expect(energyContext({ ...energy, kwh_today: null, cost_today: null, top: [] })).toBe("No power sensor reports yet.");
    const bars = energyBars(energy);
    expect(bars?.length).toBe(7);
    expect(bars?.[6]).toEqual({ label: "Sun", value: 6.4, current: true });
    expect(energyBars({ ...energy, days: energy.days.map((d, i) => ({ ...d, kwh: i === 6 ? 6.4 : null })) })).toBeNull();
  });

  it("adds a power line to the classic summary and names the lights when nobody is home", () => {
    const qc = testClient();
    const { unmount } = renderWithProviders(<SmartHomeSummary data={home} energy={energy} />, qc);
    expect(screen.getByText("Power")).toBeTruthy();
    expect(screen.getByText("Desk heater, 180 W")).toBeTruthy();
    expect(screen.getByText("412 W, 6.4 kWh today, $1.60")).toBeTruthy();
    expect(screen.getByText("Lights on")).toBeTruthy();
    unmount();
    renderWithProviders(<SmartHomeSummary data={home} energy={{ ...energy, away: true }} />, qc);
    expect(screen.getByText("Lights on, nobody home")).toBeTruthy();
  });
});
