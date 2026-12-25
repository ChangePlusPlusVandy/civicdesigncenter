import { describe, expect, it } from "vitest";
import { mapShortcut } from "./shortcuts";

const press = (key: string, target: unknown = null, mods = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  target: target as EventTarget | null,
  ...mods,
});

describe("mapShortcut", () => {
  it("turns the map and cancels from the page", () => {
    expect(mapShortcut(press("q"))).toBe("turn-left");
    expect(mapShortcut(press("E", { tagName: "BUTTON" }))).toBe("turn-right");
    expect(mapShortcut(press("Escape", { tagName: "DIV" }))).toBe("cancel");
    expect(mapShortcut(press("x"))).toBeNull();
  });

  it("leaves typing alone, including the reflection box", () => {
    for (const tagName of ["INPUT", "SELECT", "TEXTAREA"]) {
      expect(mapShortcut(press("e", { tagName }))).toBeNull();
    }
    expect(
      mapShortcut(press("q", { tagName: "DIV", isContentEditable: true })),
    ).toBeNull();
  });

  it("leaves browser shortcuts alone", () => {
    expect(mapShortcut(press("e", null, { ctrlKey: true }))).toBeNull();
    expect(mapShortcut(press("q", null, { metaKey: true }))).toBeNull();
  });
});
