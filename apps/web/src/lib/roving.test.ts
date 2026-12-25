import { describe, expect, it } from "vitest";
import { nextIndex } from "./roving";

// REQ-106: arrow keys, Home and End in tab lists and radio groups.
describe("nextIndex", () => {
  it("moves with the arrow keys and wraps around", () => {
    expect(nextIndex("ArrowRight", 0, 3)).toBe(1);
    expect(nextIndex("ArrowDown", 2, 3)).toBe(0);
    expect(nextIndex("ArrowLeft", 0, 3)).toBe(2);
    expect(nextIndex("ArrowUp", 1, 3)).toBe(0);
  });

  it("jumps to the ends with Home and End", () => {
    expect(nextIndex("Home", 2, 4)).toBe(0);
    expect(nextIndex("End", 0, 4)).toBe(3);
  });

  it("starts at the first item when nothing is chosen", () => {
    expect(nextIndex("ArrowRight", -1, 3)).toBe(0);
    expect(nextIndex("ArrowLeft", -1, 3)).toBe(2);
  });

  it("ignores other keys and empty lists", () => {
    expect(nextIndex("Enter", 0, 3)).toBeNull();
    expect(nextIndex("ArrowRight", 0, 0)).toBeNull();
  });
});
