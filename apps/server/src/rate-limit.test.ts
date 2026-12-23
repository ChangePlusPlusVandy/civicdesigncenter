import { describe, expect, it } from "vitest";
import { csvLine } from "./csv.ts";
import { isWeakPin, newPin } from "./db/tokens.ts";
import { RateLimit } from "./rate-limit.ts";

describe("RateLimit", () => {
  it("allows `max` per window, per key", () => {
    let now = 0;
    const limit = new RateLimit(2, 1000, () => now);
    expect([limit.take("a"), limit.take("a"), limit.take("a")]).toEqual([
      true,
      true,
      false,
    ]);
    expect(limit.take("b")).toBe(true);
    now = 1000;
    expect(limit.take("a")).toBe(true);
    limit.giveBack("a");
    expect([limit.take("a"), limit.take("a"), limit.take("a")]).toEqual([
      true,
      true,
      false,
    ]);
  });

  it("drops the oldest key when it is full", () => {
    const limit = new RateLimit(1, 1000, () => 0, 2);
    for (const key of ["a", "b", "c"]) limit.take(key);
    expect(limit.take("c")).toBe(false);
    expect(limit.take("a")).toBe(true);
  });
});

describe("PINs (ARCH-030)", () => {
  it("rejects the ones people try first", () => {
    for (const pin of ["0000", "1111", "1234", "4321", "1488"]) {
      expect(isWeakPin(pin), pin).toBe(true);
    }
    for (const pin of ["1235", "1357", "9012", "1100"]) {
      expect(isWeakPin(pin), pin).toBe(false);
    }
    expect(newPin()).toMatch(/^\d{4}$/);
  });
});

describe("csvLine", () => {
  it("quotes per RFC 4180 and defuses formulas", () => {
    expect(csvLine(["a,b", 'say "hi"', null, -5, true, "x\ny"])).toBe(
      '"a,b","say ""hi""",,-5,true,"x\ny"\r\n',
    );
    expect(csvLine(["=1+1", "@SUM(A1)", "+1", "-1", "=A,B"])).toBe(
      "'=1+1,'@SUM(A1),'+1,'-1,\"'=A,B\"\r\n",
    );
  });
});
