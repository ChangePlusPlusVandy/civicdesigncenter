import { describe, expect, it } from "vitest";
import type { KeyboardEvent } from "react";
import { moveChoice, nextIndex } from "./roving";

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

describe("nextIndex without wrapping", () => {
  it("stops at the ends", () => {
    expect(nextIndex("ArrowLeft", 0, 3, false)).toBe(0);
    expect(nextIndex("ArrowUp", 0, 3, false)).toBe(0);
    expect(nextIndex("ArrowRight", 2, 3, false)).toBe(2);
    expect(nextIndex("ArrowRight", 0, 3, false)).toBe(1);
  });
});

// A radio group of three, with the second radio focused.
function group(focusedIndex: number) {
  const focused: number[] = [];
  const radios = [0, 1, 2].map((i) => ({
    getAttribute: () => "radio",
    focus: () => focused.push(i),
    closest: () => container,
  }));
  const container = { querySelectorAll: () => radios };
  return { radio: radios[focusedIndex]!, focused };
}

function keydown(key: string, target: unknown) {
  return {
    key,
    currentTarget: target,
    preventDefault: () => {},
  } as unknown as KeyboardEvent<HTMLElement>;
}

describe("moveChoice", () => {
  it("steps from the focused radio, not the confirmed choice", () => {
    const { radio, focused } = group(1);
    const picked: number[] = [];
    // The server still says 1; the second press already focused ×4.
    moveChoice(keydown("ArrowRight", radio), [1, 2, 4], 1, (n) =>
      picked.push(n),
    );
    expect(picked).toEqual([4]);
    expect(focused).toEqual([2]);
  });

  it("sends nothing at an end when it doesn't wrap", () => {
    const { radio } = group(0);
    const picked: number[] = [];
    moveChoice(
      keydown("ArrowLeft", radio),
      [1, 2, 4],
      1,
      (n) => picked.push(n),
      {
        wrap: false,
      },
    );
    expect(picked).toEqual([]);
  });
});
