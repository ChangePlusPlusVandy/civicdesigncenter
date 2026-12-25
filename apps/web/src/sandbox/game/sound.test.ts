import { afterEach, describe, expect, it, vi } from "vitest";
import { play, soundLength } from "./sound";

describe("the projector's stings", () => {
  it("are short enough that a moment never drags", () => {
    for (const sting of ["season", "meeting", "finale"] as const) {
      expect(soundLength(sting)).toBeGreaterThan(0.3);
      expect(soundLength(sting)).toBeLessThanOrEqual(2.2);
    }
  });
});

// Browsers suspend audio until the first click on the page.
describe("play before the page is clicked", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("drops the sounds whose moment has passed", async () => {
    vi.useFakeTimers();
    let notes = 0;
    const waiting: (() => void)[] = [];
    const node = {
      frequency: {},
      gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      connect: () => node,
      start: () => notes++,
      stop() {},
    };
    vi.stubGlobal(
      "AudioContext",
      class {
        state = "suspended";
        currentTime = 0;
        createOscillator = () => node;
        createGain = () => node;
        resume = () => new Promise<void>((done) => waiting.push(done));
      },
    );
    play("season");
    vi.setSystemTime(Date.now() + 60_000);
    play("meeting");
    waiting.forEach((done) => done());
    await vi.advanceTimersByTimeAsync(0);
    // Only the meeting's two knocks, not the season's four notes as well.
    expect(notes).toBe(2);
  });
});
