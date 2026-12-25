import { describe, expect, it, vi } from "vitest";
import { openDialog, outsideBox } from "./dialog";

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

describe("outsideBox", () => {
  const box = { left: 100, right: 300, top: 50, bottom: 250 };
  it("is true only for points beyond the dialog's edges", () => {
    expect(outsideBox(box, 200, 150)).toBe(false);
    expect(outsideBox(box, 100, 50)).toBe(false);
    expect(outsideBox(box, 99, 150)).toBe(true);
    expect(outsideBox(box, 200, 251)).toBe(true);
  });
});
