import { describe, expect, it, vi } from "vitest";
import {
  frameloopFor,
  requestShadowRedraw,
  shadowsFollowMotion,
  type ShadowStore,
} from "./renderLoop";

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

describe("requestShadowRedraw", () => {
  it("flags the shadow map and asks for a frame", () => {
    const store: ShadowStore = {
      gl: { shadowMap: { needsUpdate: false } },
      invalidate: vi.fn(),
    };
    requestShadowRedraw(() => store);
    expect(store.gl.shadowMap.needsUpdate).toBe(true);
    expect(store.invalidate).toHaveBeenCalledTimes(1);
  });

  it("reaches the new shadow map after a lost GPU context is restored", () => {
    const store: ShadowStore = {
      gl: { shadowMap: { needsUpdate: false } },
      invalidate: vi.fn(),
    };
    const get = () => store;
    const redraw = () => requestShadowRedraw(get);
    const discarded = store.gl.shadowMap;
    // three's restore handler swaps in a fresh shadow map before ours runs.
    store.gl.shadowMap = { needsUpdate: false };
    discarded.needsUpdate = false;
    redraw();
    expect(store.gl.shadowMap.needsUpdate).toBe(true);
    expect(discarded.needsUpdate).toBe(false);
  });
});
