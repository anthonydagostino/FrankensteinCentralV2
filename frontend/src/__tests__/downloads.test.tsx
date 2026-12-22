import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MiniBars, Sparkline } from "../components/Spark";
import { reloadOnce } from "../lib/reload";

describe("Sparkline", () => {
  const points = (el: HTMLElement) => el.querySelector("polyline")?.getAttribute("points");
  it("spaces values evenly and skips a missing day", () => {
    const { container } = render(<Sparkline values={[40, null, 100]} min={40} max={100} />);
    expect(points(container)).toBe("0.00,100.00 100.00,0.00");
  });
  it("widens the range for a value outside it instead of drawing off the chart", () => {
    const { container } = render(<Sparkline values={[20, 100]} min={40} max={100} />);
    expect(points(container)).toBe("0.00,100.00 100.00,0.00");
  });
  it("draws nothing with fewer than two readings", () => {
    const { container } = render(<Sparkline values={[null, 70, null]} min={40} max={100} />);
    expect(container.querySelector("svg")).toBeNull();
  });
});

describe("MiniBars", () => {
  it("scales to the tallest bar and copes with refunds and an empty month", () => {
    const heights = (values: number[]) =>
      [...render(<MiniBars values={values} />).container.querySelectorAll<HTMLElement>("[style]")].map((e) => e.style.height);
    expect(heights([50, 100, -5])).toEqual(["50%", "100%", "0%"]);
    expect(heights([0, 0])).toEqual(["0%", "0%"]);
  });
});

describe("reloadOnce", () => {
  beforeEach(() => sessionStorage.clear());
  it("reloads for a missing page file, but never in a loop", () => {
    const reload = vi.fn();
    expect(reloadOnce(1_000_000, reload)).toBe(true);
    expect(reloadOnce(1_030_000, reload)).toBe(false);
    expect(reloadOnce(1_061_000, reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
