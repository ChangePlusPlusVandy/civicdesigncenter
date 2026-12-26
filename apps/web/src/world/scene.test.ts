import { describe, expect, it } from "vitest";
import { DRAG_PX, wasDrag } from "./scene";

// A tap on the map selects a tile or claims a moment; a drag pans the map
// and does neither.
describe("wasDrag", () => {
  it("counts a small wobble as a tap", () => {
    expect(wasDrag({ delta: 0 })).toBe(false);
    expect(wasDrag({ delta: DRAG_PX })).toBe(false);
  });

  it("counts a longer move as a drag", () => {
    expect(wasDrag({ delta: DRAG_PX + 1 })).toBe(true);
    expect(wasDrag({ delta: 80 })).toBe(true);
  });
});
