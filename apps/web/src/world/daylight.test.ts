import { Color } from "three";
import { describe, expect, it } from "vitest";
import { SEASON_LIGHTS } from "./cinematic";
import {
  DAY_CYCLE_TICKS,
  dayPhase,
  daylightAt,
  lookOf,
  moodLook,
  RAIN_SECONDS,
  rainAfter,
  droughtHeat,
  toneMapped,
} from "./daylight";
import { FLOOD_NEWS_TICKS, latestFlood } from "./flood";

const clear = { rain: 0, heat: 0 };
const spring = lookOf(SEASON_LIGHTS[0]!);

describe("day and night", () => {
  it("opens the game in the morning and comes round every cycle", () => {
    expect(daylightAt(0).night).toBe(0);
    expect(dayPhase(DAY_CYCLE_TICKS)).toBe(0);
    expect(daylightAt(DAY_CYCLE_TICKS + 10)).toEqual(daylightAt(10));
  });

  it("is mostly day, with a night in the last part of the cycle", () => {
    const nights = Array.from(
      { length: DAY_CYCLE_TICKS },
      (_, tick) => daylightAt(tick).night,
    );
    const dark = nights.filter((night) => night > 0.5).length;
    expect(dark).toBeGreaterThan(0);
    expect(dark).toBeLessThan(DAY_CYCLE_TICKS / 3);
    expect(Math.max(...nights)).toBeCloseTo(1, 1);
  });

  it("turns slowly: no tick changes night or the sun by much", () => {
    for (let tick = 0; tick < DAY_CYCLE_TICKS * 2; tick++) {
      const a = daylightAt(tick);
      const b = daylightAt(tick + 1);
      expect(Math.abs(b.night - a.night)).toBeLessThan(0.15);
      expect(Math.abs(b.sunTurn - a.sunTurn)).toBeLessThan(0.08);
    }
  });

  it("keeps the night bright enough to read the map", () => {
    const night = moodLook(
      lookOf(SEASON_LIGHTS[0]!),
      spring,
      { night: 1, sunHeight: 0 },
      clear,
    );
    expect(night.ambient).toBeGreaterThan(spring.ambient * 0.75);
    expect(night.sunIntensity).toBeGreaterThan(0);
    expect(night.fog.getHSL({ h: 0, s: 0, l: 0 }).l).toBeGreaterThan(0.5);
  });

  it("leaves the season's light alone at noon in clear weather", () => {
    const noon = moodLook(
      lookOf(SEASON_LIGHTS[0]!),
      spring,
      { night: 0, sunHeight: 1 },
      clear,
    );
    expect(noon).toEqual(spring);
  });
});

describe("weather", () => {
  it("heats up only for a drought", () => {
    expect(droughtHeat([])).toBe(0);
    expect(droughtHeat(["festival"])).toBe(0);
    expect(droughtHeat(["drought", "festival"])).toBe(1);
  });

  it("finds the latest flood in the event feed", () => {
    const flood = (seq: number, tick = 100) => ({
      seq,
      tick,
      type: "event.triggered",
      payload: { kind: "flood" },
    });
    const drought = {
      seq: 9,
      tick: 100,
      type: "event.triggered",
      payload: { kind: "drought" },
    };
    const other = { seq: 8, tick: 100, type: "x" };
    expect(latestFlood([], 100)).toBe(0);
    expect(latestFlood([drought], 100)).toBe(0);
    expect(latestFlood([flood(3), drought, flood(7), other], 101)).toBe(7);
  });

  it("doesn't rain for an old flood when a page opens days later", () => {
    const feed = [
      {
        seq: 7,
        tick: 100,
        type: "event.triggered",
        payload: { kind: "flood" },
      },
    ];
    expect(latestFlood(feed, 100 + FLOOD_NEWS_TICKS)).toBe(7);
    expect(latestFlood(feed, 101 + FLOOD_NEWS_TICKS)).toBe(0);
  });

  it("lets a flood's rain fall for a while, then clear", () => {
    expect(rainAfter(0)).toBe(1);
    expect(rainAfter(RAIN_SECONDS / 2)).toBe(1);
    expect(rainAfter(RAIN_SECONDS)).toBe(0);
  });

  it("greys and dims the light in rain and warms it in a drought", () => {
    const rain = moodLook(
      lookOf(SEASON_LIGHTS[0]!),
      spring,
      { night: 0, sunHeight: 1 },
      { rain: 1, heat: 0 },
    );
    expect(rain.sunIntensity).toBeLessThan(spring.sunIntensity);
    expect(rain.fogNear).toBeLessThan(1);
    const heat = moodLook(
      lookOf(SEASON_LIGHTS[0]!),
      spring,
      { night: 0, sunHeight: 1 },
      { rain: 0, heat: 1 },
    );
    expect(heat.fog.r).toBeGreaterThan(heat.fog.b);
  });
});

describe("toneMapped", () => {
  it("matches what the GPU's tone mapping makes of the first season's haze", () => {
    // Read off a frame drawn with post-processing at the map's exposure.
    const haze = toneMapped(new Color("#e4ede7"), 1.1);
    expect(haze.getHexString()).toBe("dde0de");
    expect(toneMapped(new Color("#000000"), 1.1).getHexString()).toBe("000000");
  });
});
