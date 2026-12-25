import { describe, expect, it, vi } from "vitest";
import {
  AMBIENT_FPS,
  ambientDue,
  frameloopFor,
  tierBounds,
  requestShadowRedraw,
  shadowsFollowMotion,
  type ShadowStore,
} from "./renderLoop";

describe("frameloopFor", () => {
  it("draws on demand while the map is on screen, with or without motion", () => {
    // With motion the ambient clock and camera shots ask for frames.
    expect(frameloopFor(true, true)).toBe("demand");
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

describe("the ambient clock", () => {
  it("draws about AMBIENT_FPS times a second on 60 Hz and 120 Hz screens", () => {
    for (const hz of [60, 120]) {
      let last = -Infinity;
      let drawn = 0;
      for (let frame = 0; frame < hz; frame++) {
        const now = (frame * 1000) / hz;
        if (ambientDue(now, last, AMBIENT_FPS)) {
          last = now;
          drawn += 1;
        }
      }
      expect(drawn, `${hz} Hz`).toBe(AMBIENT_FPS);
    }
  });

  it("steps a tier down only when the map can't hold the ambient rate", () => {
    const [lower] = tierBounds();
    expect(lower).toBeLessThan(AMBIENT_FPS);
    expect(lower).toBeGreaterThan(AMBIENT_FPS / 2);
  });
});
