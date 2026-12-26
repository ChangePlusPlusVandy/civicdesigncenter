import { afterEach, describe, expect, it, vi } from "vitest";
import { GROWTH_MIN_HAPPINESS } from "@cs/idle";
import {
  Ambience,
  ambienceMix,
  BUILDING_SECONDS,
  buildingSites,
  closeness,
  FAR_HEAR,
  mixCluster,
  musicMix,
  NEAR_HEAR,
  placeSound,
  townHum,
  untilAudioRuns,
  type Listener,
  type Soundscape,
} from "./ambience";

const listener: Listener = { x: 0, z: 0, rightX: 1, rightZ: 0, hear: 6 };

const quiet: Soundscape = {
  water: [],
  woods: [],
  parks: [],
  machines: [],
  sites: [],
  people: 0,
  population: 4,
  happiness: 60,
};

describe("placeSound", () => {
  it("is loudest and centred at the middle of the view", () => {
    expect(placeSound(listener, 0, 0)).toEqual({ gain: 1, pan: 0 });
  });

  it("fades with distance", () => {
    const near = placeSound(listener, 2, 0).gain;
    const edge = placeSound(listener, 6, 0).gain;
    const far = placeSound(listener, 20, 0).gain;
    expect(near).toBeGreaterThan(edge);
    expect(edge).toBeCloseTo(1 / 3);
    expect(far).toBeLessThan(0.05);
  });

  it("pans by which side of the screen a sound is on", () => {
    expect(placeSound(listener, 3, 0).pan).toBeGreaterThan(0);
    expect(placeSound(listener, -3, 0).pan).toBeLessThan(0);
    expect(placeSound(listener, 0, 4).pan).toBeCloseTo(0);
    expect(Math.abs(placeSound(listener, 100, 0).pan)).toBeLessThanOrEqual(0.8);
    // Turning the camera turns the sound.
    const turned = { ...listener, rightX: 0, rightZ: 1 };
    expect(placeSound(turned, 0, 3).pan).toBeGreaterThan(0);
  });

  it("hears a smaller area when zoomed in", () => {
    const zoomed = { ...listener, hear: 2 };
    expect(placeSound(zoomed, 4, 0).gain).toBeLessThan(
      placeSound(listener, 4, 0).gain,
    );
  });
});

describe("mixCluster", () => {
  it("is silent with no sources and never louder than 1", () => {
    expect(mixCluster(listener, [])).toEqual({ gain: 0, pan: 0 });
    const many = Array.from({ length: 50 }, () => [0, 0] as const);
    const mixed = mixCluster(listener, many);
    expect(mixed.gain).toBeLessThanOrEqual(1);
    expect(mixed.gain).toBeGreaterThan(0.99);
  });

  it("is louder with more sources and pans toward them", () => {
    const one = mixCluster(listener, [[2, 0]]);
    const three = mixCluster(listener, [
      [2, 0],
      [2, 1],
      [3, 0],
    ]);
    expect(three.gain).toBeGreaterThan(one.gain);
    expect(three.pan).toBeGreaterThan(0);
  });
});

describe("zoom zoning", () => {
  it("eases from far to near", () => {
    expect(closeness(FAR_HEAR)).toBe(0);
    expect(closeness(FAR_HEAR * 2)).toBe(0);
    expect(closeness(NEAR_HEAR)).toBe(1);
    expect(closeness(1)).toBe(1);
    expect(closeness((NEAR_HEAR + FAR_HEAR) / 2)).toBeCloseTo(0.5);
  });

  it("brings near sounds in and the town hum out as the camera zooms in", () => {
    const scape = { ...quiet, water: [[1, 0]] as const, people: 60 };
    const far = ambienceMix({ ...listener, hear: FAR_HEAR }, scape);
    const near = ambienceMix({ ...listener, hear: NEAR_HEAR }, scape);
    expect(near.hum).toBe(0);
    expect(far.hum).toBeGreaterThan(0);
    expect(far.wind).toBeGreaterThan(near.wind);
    expect(near.water.gain).toBeGreaterThan(far.water.gain);
  });

  it("hums louder with more people on the map", () => {
    expect(townHum(0)).toBe(0);
    expect(townHum(25)).toBeLessThan(townHum(60));
    expect(townHum(500)).toBe(1);
  });

  it("hears birds only from woods that still have them", () => {
    const woods = [[0, 0]] as const;
    const healthy = ambienceMix(listener, {
      ...quiet,
      woods: [{ points: woods, life: 1 }],
    });
    const cut = ambienceMix(listener, {
      ...quiet,
      woods: [{ points: woods, life: 0 }],
    });
    expect(healthy.birds.gain).toBeGreaterThan(0);
    expect(cut.birds.gain).toBe(0);
    const park = ambienceMix(listener, { ...quiet, parks: woods });
    expect(park.birds.gain).toBeGreaterThan(0);
  });
});

describe("musicMix", () => {
  it("adds voices as the city grows", () => {
    const voices = (people: number) =>
      musicMix(people, 60).voices.reduce((a, b) => a + b, 0);
    expect(voices(4)).toBe(2);
    expect(voices(8)).toBe(3);
    expect(voices(15)).toBe(4);
    expect(voices(40)).toBe(5);
    expect(musicMix(40, 60).brightness).toBe(1);
    expect(musicMix(0, 60).brightness).toBe(0);
  });

  it("turns minor when people are too unhappy to move in", () => {
    expect(musicMix(10, GROWTH_MIN_HAPPINESS).minor).toBe(false);
    expect(musicMix(10, GROWTH_MIN_HAPPINESS - 1).minor).toBe(true);
  });
});

describe("buildingSites", () => {
  it("keeps only buildings put up in the last few seconds", () => {
    const seen = new Map([
      ["old", { at: 0, point: [1, 1] as const }],
      ["new", { at: 20, point: [2, 2] as const }],
    ]);
    expect(buildingSites(seen, 21)).toEqual([[2, 2]]);
    expect(buildingSites(seen, 20 + BUILDING_SECONDS)).toEqual([]);
  });
});

describe("pausing and stopping the sound", () => {
  // Whether the browser would let the page make sound right now.
  let allowed = false;
  let contexts: FakeContext[] = [];

  // An audio node or parameter: any method works, chains, and does nothing.
  const node = (): unknown =>
    new Proxy(function () {}, {
      get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : node()),
      set: () => true,
      apply: () => node(),
    });

  class FakeContext {
    state = "suspended";
    currentTime = 0;
    sampleRate = 8;
    destination = node();
    createGain = node;
    createOscillator = node;
    createBiquadFilter = node;
    createStereoPanner = node;
    createBufferSource = node;
    createBuffer = () => ({ getChannelData: () => new Float32Array(16) });
    constructor() {
      contexts.push(this);
      if (allowed) this.state = "running";
    }
    // Like Chrome and Safari: a refused request just never settles.
    resume() {
      if (!allowed) return new Promise<void>(() => {});
      this.state = "running";
      return Promise.resolve();
    }
    suspend() {
      this.state = "suspended";
      return Promise.resolve();
    }
    close() {
      this.state = "closed";
      return Promise.resolve();
    }
  }

  function setUp() {
    vi.useFakeTimers();
    vi.stubGlobal("AudioContext", FakeContext);
    allowed = false;
    contexts = [];
    const engine = new Ambience();
    engine.setOn(true);
    return engine;
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("pauses while muted, plays again after, and closes with the map", async () => {
    const engine = setUp();
    allowed = true;
    engine.start();
    engine.setOn(false);
    vi.advanceTimersByTime(2000);
    expect(contexts[0]!.state).toBe("suspended");
    engine.setOn(true);
    expect(contexts[0]!.state).toBe("running");
    engine.dispose();
    expect(contexts.map((c) => c.state)).toEqual(["closed"]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

// The soundscape must start on iPads too, where only the end of a touch or a
// key press may start audio, and Safari can refuse one.
describe("untilAudioRuns", () => {
  it.each(["pointerup", "touchend", "click", "keydown"])(
    "tries to start audio on %s",
    (event) => {
      const page = new EventTarget();
      let tries = 0;
      untilAudioRuns(page, () => (tries++, true));
      page.dispatchEvent(new Event(event));
      expect(tries).toBe(1);
    },
  );

  it("ignores pointerdown, which iPad Safari does not count", () => {
    const page = new EventTarget();
    let tries = 0;
    untilAudioRuns(page, () => (tries++, true));
    page.dispatchEvent(new Event("pointerdown"));
    expect(tries).toBe(0);
  });

  it("keeps trying until audio runs, then stops", () => {
    const page = new EventTarget();
    let tries = 0;
    untilAudioRuns(page, () => ++tries >= 2);
    page.dispatchEvent(new Event("click"));
    page.dispatchEvent(new Event("touchend"));
    page.dispatchEvent(new Event("keydown"));
    expect(tries).toBe(2);
  });

  it("stops when the map goes away", () => {
    const page = new EventTarget();
    let tries = 0;
    untilAudioRuns(page, () => (tries++, false))();
    page.dispatchEvent(new Event("click"));
    expect(tries).toBe(0);
  });
});
