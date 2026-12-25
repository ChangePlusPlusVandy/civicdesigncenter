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

// The projector has no controls, so any click or key on it allows sound.
describe("unlockOnGesture", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  // A fresh module each time, so no audio is left from another test.
  async function load(muted = false) {
    vi.resetModules();
    vi.stubGlobal("localStorage", {
      getItem: () => (muted ? "1" : null),
      setItem() {},
    });
    // As in a browser on a touch screen: only the end of a tap, or a key,
    // lets audio start.
    let allowed = false;
    const waiting: (() => void)[] = [];
    const resume = vi.fn(
      () =>
        new Promise<void>((done) => {
          waiting.push(done);
          if (allowed) waiting.splice(0).forEach((go) => go());
        }),
    );
    const allow = () => (allowed = true);
    const made = vi.fn();
    vi.stubGlobal(
      "AudioContext",
      class {
        state = "suspended";
        resume = resume;
        constructor() {
          made();
        }
      },
    );
    return { ...(await import("./sound")), resume, made, allow };
  }

  it("starts audio on the first click or key, once", async () => {
    const { unlockOnGesture, resume, allow } = await load();
    const page = new EventTarget();
    unlockOnGesture(page);
    expect(resume).not.toHaveBeenCalled();
    allow();
    page.dispatchEvent(new Event("keydown"));
    await Promise.resolve();
    page.dispatchEvent(new Event("pointerdown"));
    expect(resume).toHaveBeenCalledTimes(1);
  });

  it("keeps trying until the browser lets audio start, at the end of a tap", async () => {
    const { unlockOnGesture, resume, allow } = await load();
    const page = new EventTarget();
    unlockOnGesture(page);
    page.dispatchEvent(new Event("pointerdown"));
    await Promise.resolve();
    allow();
    page.dispatchEvent(new Event("pointerup"));
    expect(resume).toHaveBeenCalledTimes(2);
    await Promise.resolve();
    page.dispatchEvent(new Event("click"));
    expect(resume).toHaveBeenCalledTimes(2);
  });

  it("stops listening when the page goes away", async () => {
    const { unlockOnGesture, made } = await load();
    const page = new EventTarget();
    unlockOnGesture(page)();
    page.dispatchEvent(new Event("pointerdown"));
    expect(made).not.toHaveBeenCalled();
  });

  it("starts nothing on a muted device", async () => {
    const { unlockOnGesture, made } = await load(true);
    const page = new EventTarget();
    unlockOnGesture(page);
    page.dispatchEvent(new Event("pointerdown"));
    expect(made).not.toHaveBeenCalled();
  });
});
