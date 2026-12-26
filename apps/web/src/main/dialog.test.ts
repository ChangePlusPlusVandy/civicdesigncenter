import { describe, expect, it, vi } from "vitest";
import { backdropPress, openDialog } from "./dialog";

function fakeDialog() {
  const dialog = {
    open: false,
    showModal: vi.fn(() => {
      dialog.open = true;
    }),
    close: vi.fn(() => {
      dialog.open = false;
    }),
  };
  return dialog;
}

describe("openDialog (REQ-106)", () => {
  it("opens, then closes and gives focus back to the opener", () => {
    const dialog = fakeDialog();
    const opener = { isConnected: true, focus: vi.fn() };
    const undo = openDialog(dialog, opener);
    expect(dialog.showModal).toHaveBeenCalledTimes(1);
    expect(opener.focus).not.toHaveBeenCalled();
    undo();
    expect(dialog.close).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(false);
    expect(opener.focus).toHaveBeenCalledTimes(1);
  });

  it("leaves focus alone when the opener is gone", () => {
    const opener = { isConnected: false, focus: vi.fn() };
    openDialog(fakeDialog(), opener)();
    expect(opener.focus).not.toHaveBeenCalled();
    expect(() => openDialog(fakeDialog(), null)()).not.toThrow();
  });

  it("does not open or close twice", () => {
    const dialog = fakeDialog();
    dialog.open = true;
    const undo = openDialog(dialog, null);
    expect(dialog.showModal).not.toHaveBeenCalled();
    dialog.open = false; // already closed, e.g. by the browser
    undo();
    expect(dialog.close).not.toHaveBeenCalled();
  });
});

describe("backdropPress", () => {
  const dialog = {
    getBoundingClientRect: () => ({
      left: 100,
      right: 300,
      top: 50,
      bottom: 250,
    }),
  };
  const at = (clientX: number, clientY: number, target: unknown = dialog) => ({
    target,
    currentTarget: dialog,
    clientX,
    clientY,
  });

  it("is a click only when it began and ended outside the box", () => {
    const press = backdropPress();
    press.down(at(99, 150));
    expect(press.click(at(200, 251))).toBe(true);
    // The dialog's own padding.
    press.down(at(100, 50));
    expect(press.click(at(100, 50))).toBe(false);
    // Text selected in a field, let go outside.
    press.down(at(150, 100, {}));
    expect(press.click(at(99, 100))).toBe(false);
  });
});
