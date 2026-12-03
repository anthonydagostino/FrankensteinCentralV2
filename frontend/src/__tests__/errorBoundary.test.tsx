import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WeatherData } from "../api/types";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { WeatherBody } from "../widgets/Weather";

describe("ErrorBoundary", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("recovers by itself after retryMs once the cause is gone, and keeps trying until then", () => {
    let broken = true;
    const Page = () => {
      if (broken) throw new Error("bad payload");
      return <p>recovered</p>;
    };
    render(
      <ErrorBoundary name="Page" retryMs={30_000}>
        <Page />
      </ErrorBoundary>,
    );
    expect(screen.getByText("Page could not render")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(30_000));
    expect(screen.getByText("Page could not render")).toBeTruthy();
    broken = false;
    act(() => void vi.advanceTimersByTime(30_000));
    expect(screen.getByText("recovered")).toBeTruthy();
  });
});

describe("WeatherBody", () => {
  it("says the forecast is missing instead of failing when only alerts arrived", () => {
    const data: WeatherData = { location: "NYC", alerts: [], aqi: null, available: ["NYC"], units: "imperial", forecast_error: "HTTP 503" };
    render(<WeatherBody data={data} />);
    expect(screen.getByText("No forecast for NYC right now")).toBeTruthy();
  });
});
