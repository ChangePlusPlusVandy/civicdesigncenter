import { describe, expect, it } from "vitest";
import { frameloopFor, shadowsFollowMotion } from "./renderLoop";

describe("frameloopFor", () => {
  it("draws every frame while motion is allowed and the map is on screen", () => {
    expect(frameloopFor(true, true)).toBe("always");
  });

  it("draws only on change for reduced motion", () => {
    expect(frameloopFor(false, true)).toBe("demand");
  });

  it("draws nothing while the map is scrolled out of view", () => {
    expect(frameloopFor(true, false)).toBe("never");
    expect(frameloopFor(false, false)).toBe("never");
  });
});

describe("shadowsFollowMotion", () => {
  it("redraws shadows every frame only behind the drifting clouds", () => {
    expect(shadowsFollowMotion("backdrop")).toBe(true);
    expect(shadowsFollowMotion("interactive")).toBe(false);
  });
});
