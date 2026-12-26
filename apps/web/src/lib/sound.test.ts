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

  // A fresh module each time, so no audio is left from another test. The
  // fake context starts running on resume unless `refuse` is set, as Safari
  // does when the gesture does not count.
  async function load(muted = false, refuse = false) {
    vi.resetModules();
    let mutedNow = muted;
    vi.stubGlobal("localStorage", {
      getItem: () => (mutedNow ? "1" : null),
      setItem(_key: string, value: string) {
        mutedNow = value === "1";
      },
    });
    const made = vi.fn();
    const resume = vi.fn();
    vi.stubGlobal(
      "AudioContext",
      class {
        state = "suspended";
        constructor() {
          made();
        }
        resume = () => {
          resume();
          if (!refuse) this.state = "running";
          return Promise.resolve();
        };
      },
    );
    return { ...(await import("./sound")), resume, made };
  }

  const settle = () => new Promise((done) => setTimeout(done, 0));

  it.each(["pointerup", "touchend", "click", "keydown"])(
    "starts audio on %s, which iPad Safari counts as a gesture",
    async (event) => {
      const { unlockOnGesture, resume } = await load();
      const page = new EventTarget();
      unlockOnGesture(page);
      expect(resume).not.toHaveBeenCalled();
      page.dispatchEvent(new Event(event));
      expect(resume).toHaveBeenCalledTimes(1);
    },
  );

  it("does not count pointerdown, which Safari ignores", async () => {
    const { unlockOnGesture, made } = await load();
    const page = new EventTarget();
    unlockOnGesture(page);
    page.dispatchEvent(new Event("pointerdown"));
    expect(made).not.toHaveBeenCalled();
  });

  it("stops listening once audio is running", async () => {
    const { unlockOnGesture, resume } = await load();
    const page = new EventTarget();
    unlockOnGesture(page);
    page.dispatchEvent(new Event("click"));
    await settle();
    page.dispatchEvent(new Event("keydown"));
    page.dispatchEvent(new Event("touchend"));
    expect(resume).toHaveBeenCalledTimes(1);
  });

  it("keeps listening while the browser refuses to start audio", async () => {
    const { unlockOnGesture, resume } = await load(false, true);
    const page = new EventTarget();
    unlockOnGesture(page);
    page.dispatchEvent(new Event("pointerup"));
    await settle();
    page.dispatchEvent(new Event("touchend"));
    expect(resume).toHaveBeenCalledTimes(2);
  });

  it("stops listening when the page goes away", async () => {
    const { unlockOnGesture, made } = await load();
    const page = new EventTarget();
    unlockOnGesture(page)();
    page.dispatchEvent(new Event("click"));
    expect(made).not.toHaveBeenCalled();
  });

  it("starts nothing while muted, then starts on a tap after unmuting", async () => {
    const { unlockOnGesture, setMuted, made, resume } = await load(true);
    const page = new EventTarget();
    unlockOnGesture(page);
    page.dispatchEvent(new Event("click"));
    expect(made).not.toHaveBeenCalled();
    setMuted(false);
    page.dispatchEvent(new Event("click"));
    expect(resume).toHaveBeenCalledTimes(1);
  });
});
