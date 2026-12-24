import { describe, expect, it } from "vitest";
import { tileInDirection } from "./tile-keys";

const at = (x: number, y: number) => ({ x, y });

describe("tileInDirection (REQ-106)", () => {
  // . A B .
  // C . . D
  const [a, b, c, d] = [at(1, 0), at(2, 0), at(0, 1), at(3, 1)];
  const tiles = [a, b, c, d];

  it("goes to the next tile, over gaps", () => {
    expect(tileInDirection(tiles, a, "ArrowRight")).toBe(b);
    expect(tileInDirection(tiles, c, "ArrowRight")).toBe(d);
    expect(tileInDirection(tiles, d, "ArrowLeft")).toBe(c);
  });

  it("leaves the row only when nothing is straight ahead", () => {
    expect(tileInDirection(tiles, b, "ArrowRight")).toBe(d);
    expect(tileInDirection(tiles, a, "ArrowDown")).toBe(c);
    expect(tileInDirection(tiles, d, "ArrowUp")).toBe(b);
  });

  it("stays at the edge and ignores other keys", () => {
    expect(tileInDirection(tiles, a, "ArrowUp")).toBeNull();
    expect(tileInDirection(tiles, a, "Enter")).toBeNull();
  });
});
