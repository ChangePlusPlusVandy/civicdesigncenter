import { describe, expect, it } from "vitest";
import { PUFF_COUNT, PUFF_SECONDS, landingIds, puffStyle } from "./landing";

describe("landingIds", () => {
  it("lands only the buildings that are new since the first draw (REQ-039)", () => {
    const known = new Set(["b1", "b2"]);
    expect([...landingIds(known, ["b1", "b2"])]).toEqual([]);
    expect([...landingIds(known, ["b1", "b2", "b3"])]).toEqual(["b3"]);
  });

  it("lands nothing on the first draw, mid-game or after a reconnect", () => {
    const ids = ["b1", "b2", "b3"];
    expect(landingIds(new Set(ids), ids).size).toBe(0);
  });

  it("ignores known buildings that have gone", () => {
    expect([...landingIds(new Set(["b1"]), ["b4"])]).toEqual(["b4"]);
  });
});

describe("puffStyle", () => {
  const value = (style: object, key: string) =>
    parseFloat(String((style as Record<string, unknown>)[key]));

  it("lasts as long as the 3D world's puff", () => {
    expect(puffStyle(0).animationDuration).toBe(`${PUFF_SECONDS}s`);
  });

  it("throws each cloud out from the tile and fades it", () => {
    for (let i = 0; i < PUFF_COUNT; i++) {
      const style = puffStyle(i);
      const near = Math.hypot(value(style, "--x0"), value(style, "--y0"));
      const far = Math.hypot(value(style, "--x2"), value(style, "--y2"));
      expect(far).toBeGreaterThan(near);
      expect(value(style, "--o0")).toBeGreaterThan(value(style, "--o1"));
      expect(value(style, "--o2")).toBeLessThan(0.01);
    }
  });

  it("sends the clouds in different directions", () => {
    const ends = Array.from({ length: PUFF_COUNT }, (_, i) => {
      const style = puffStyle(i);
      return `${value(style, "--x2")},${value(style, "--y2")}`;
    });
    expect(new Set(ends).size).toBe(PUFF_COUNT);
  });
});
