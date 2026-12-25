import { describe, expect, it } from "vitest";
import { formatCount } from "./format";

describe("formatCount", () => {
  it("groups thousands and shortens big numbers so they fit the strip", () => {
    expect(formatCount(0)).toBe("0");
    expect(formatCount(41.9)).toBe("41");
    expect(formatCount(3412.4)).toBe("3,412");
    expect(formatCount(9999.9)).toBe("9,999");
    expect(formatCount(12_345)).toBe("12.3K");
    expect(formatCount(1_234_567)).toBe("1.2M");
  });
});
