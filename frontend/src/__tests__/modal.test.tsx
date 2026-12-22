import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Modal } from "../components/Modal";

describe("Modal", () => {
  it("Escape closes only the top modal", () => {
    const closeOuter = vi.fn();
    const closeInner = vi.fn();
    render(
      <Modal title="Outer" onClose={closeOuter}>
        <Modal title="Inner" onClose={closeInner}>
          <p>hi</p>
        </Modal>
      </Modal>,
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(closeInner).toHaveBeenCalledTimes(1);
    expect(closeOuter).not.toHaveBeenCalled();
  });

  it("keeps the focus in a field when the parent redraws, and Escape calls the newest onClose", () => {
    const first = vi.fn();
    const second = vi.fn();
    const view = (onClose: () => void) => (
      <Modal title="Edit" onClose={onClose}>
        <input aria-label="Amount" />
      </Modal>
    );
    const { getByLabelText, getByRole, rerender } = render(view(first));
    expect(document.activeElement).toBe(getByRole("dialog"));
    getByLabelText("Amount").focus();
    rerender(view(second));
    expect(document.activeElement).toBe(getByLabelText("Amount"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
