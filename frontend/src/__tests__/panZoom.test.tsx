import { createEvent, fireEvent, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePanZoom } from "../lib/usePanZoom";

const BASE = { w: 100, h: 100 };

function Drawing() {
  const { attach, handlers, viewBox, zoomIn } = usePanZoom(BASE);
  return (
    <>
      <button type="button" onClick={zoomIn}>
        in
      </button>
      <svg data-testid="svg" ref={attach} viewBox={viewBox} {...handlers} />
    </>
  );
}
const view = (svg: Element) => svg.getAttribute("viewBox")!.split(" ").map(Number);

beforeEach(() => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 200, height: 100 } as DOMRect);
});

describe("usePanZoom", () => {
  it("takes Ctrl and the wheel away from the browser, and leaves a plain wheel to scroll", () => {
    const svg = render(<Drawing />).getByTestId("svg");
    const plain = createEvent.wheel(svg, { deltaY: -1 });
    fireEvent(svg, plain);
    expect(plain.defaultPrevented).toBe(false);
    const zoom = createEvent.wheel(svg, { deltaY: -1, ctrlKey: true, clientX: 100, clientY: 50 });
    fireEvent(svg, zoom);
    expect(zoom.defaultPrevented).toBe(true);
    const [x, y, w] = view(svg); // the middle of a square drawing in a wide box is its own middle
    expect(w).toBeCloseTo(100 / 1.2);
    expect(x + w / 2).toBeCloseTo(50);
    expect(y + w / 2).toBeCloseTo(50);
  });

  it("goes on from the finger that stays after a pinch", () => {
    const page = render(<Drawing />);
    const svg = page.getByTestId("svg");
    fireEvent.click(page.getByText("in"));
    const at = (type: "pointerDown" | "pointerMove" | "pointerUp", pointerId: number, clientX: number) =>
      fireEvent[type](svg, { pointerId, clientX, clientY: 50, pointerType: "touch" });
    at("pointerDown", 1, 60);
    at("pointerDown", 2, 140);
    at("pointerUp", 1, 60);
    const before = view(svg);
    at("pointerMove", 2, 141);
    expect(Math.abs(view(svg)[0] - before[0])).toBeLessThan(2);
  });
});
