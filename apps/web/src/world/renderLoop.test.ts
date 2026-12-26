import { describe, expect, it, vi } from "vitest";
import {
  AMBIENT_FPS,
  ambientDue,
  frameloopFor,
  requestShadowRedraw,
  TierJudge,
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
});

describe("TierJudge", () => {
  // Draws `seconds` of frames, `ms` apart, and counts the verdicts of "slow".
  function draw(judge: TierJudge, ms: number, seconds: number, from = 0) {
    let slow = 0;
    for (let t = 0; t <= seconds * 1000; t += ms)
      if (judge.frame(from + t)) slow++;
    return slow;
  }

  // The time between the ambient clock's frames on a screen of `hz`.
  function ambientMs(hz: number): number {
    let frame = 1;
    while (!ambientDue((frame * 1000) / hz, 0, AMBIENT_FPS)) frame++;
    return (frame * 1000) / hz;
  }

  it("finds 20 frames a second and fewer too slow", () => {
    expect(draw(new TierJudge(true), 50, 3)).toBe(1);
    expect(draw(new TierJudge(true), 900, 12)).toBe(1);
  });

  it("is content with the ambient clock on any screen", () => {
    for (const hz of [48, 50, 59.94, 60, 75, 90, 120, 144])
      expect(draw(new TierJudge(true), ambientMs(hz), 30), `${hz} Hz`).toBe(0);
  });

  it("doesn't mind a hitch, a hidden page or a map scrolled away", () => {
    const judge = new TierJudge(true);
    let from = 0;
    // Every second of smooth frames is followed by a pause, short and long.
    for (const pause of [400, 1200, 5000, 60_000, 1200, 400, 5000, 1200]) {
      expect(draw(judge, 1000 / 30, 1, from)).toBe(0);
      from += 1000 + pause;
    }
    // Coming back, the first frames are slow while the page catches up.
    expect(draw(judge, 80, 0.8, from + 60_000)).toBe(0);
    expect(draw(judge, 1000 / 30, 10, from + 60_830)).toBe(0);
  });

  it("never steps down a still map with reduced motion", () => {
    const judge = new TierJudge(false);
    expect(judge.wantsFrames).toBe(true);
    // Asked for without a pause, a fast device passes...
    expect(draw(judge, 1000 / 60, 3)).toBe(0);
    expect(judge.wantsFrames).toBe(false);
    // ...and one frame per game day afterwards, at each speed, says nothing.
    for (const ms of [2000, 1000, 500])
      expect(draw(judge, ms, 120, 10_000)).toBe(0);
  });

  it("steps a slow device down with reduced motion too", () => {
    const judge = new TierJudge(false);
    expect(draw(judge, 100, 3)).toBe(1);
    expect(judge.wantsFrames).toBe(false);
  });
});
