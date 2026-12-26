import { describe, expect, it } from "vitest";
import { keepInPlace } from "./inPlace";

// Carts that arrived leave the list every frame, without a new array.
describe("keepInPlace", () => {
  it("keeps the passing items in order, in the same array", () => {
    const list = [1, 2, 3, 4, 5, 6];
    const same = list;
    keepInPlace(list, (n) => n % 2 === 0);
    expect(list).toBe(same);
    expect(list).toEqual([2, 4, 6]);
  });

  it("can empty the list or keep it whole", () => {
    const list = ["a", "b"];
    keepInPlace(list, () => true);
    expect(list).toEqual(["a", "b"]);
    keepInPlace(list, () => false);
    expect(list).toEqual([]);
  });
});
