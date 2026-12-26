import { describe, expect, it } from "vitest";
import {
  addTrauma,
  approach,
  arrivalFrom,
  beatPose,
  cellsCentre,
  DEBRIEF_CHAPTERS,
  DEBRIEF_SECONDS,
  debriefChapterAt,
  debriefShot,
  decayTrauma,
  easeInOutCubic,
  poseAt,
  SEASON_LIGHTS,
  seasonLight,
  SHAKE_MAX_OFFSET,
  SHAKE_SECONDS,
  shakeOffset,
  smoothNoise,
  type Pose,
} from "./cinematic";

describe("easeInOutCubic", () => {
  it("starts and ends still, and passes the middle at half way", () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBe(0.5);
    expect(easeInOutCubic(1)).toBe(1);
    // Slow at the ends, fast in the middle.
    expect(easeInOutCubic(0.1)).toBeLessThan(0.1);
    expect(easeInOutCubic(0.9)).toBeGreaterThan(0.9);
  });

  it("holds at the ends when a frame overshoots", () => {
    expect(easeInOutCubic(-0.2)).toBe(0);
    expect(easeInOutCubic(1.3)).toBe(1);
  });
});

describe("the arrival shot", () => {
  const city: Pose = { x: 4, z: -3, zoom: 38, yaw: Math.PI / 4 };
  const wide = arrivalFrom(city, 18);

  it("opens on the middle of the whole map, turned a little", () => {
    expect(wide).toMatchObject({ x: 0, z: 0, zoom: 18 });
    expect(wide.yaw).toBeLessThan(city.yaw);
  });

  it("ends exactly on the city, and stays there after the last frame", () => {
    expect(poseAt(wide, city, 1)).toEqual(city);
    expect(poseAt(wide, city, 1.4)).toEqual(city);
    expect(poseAt(wide, city, 0)).toEqual(wide);
  });

  it("moves every part of the pose together", () => {
    const half = poseAt(wide, city, 0.5);
    expect(half.x).toBeCloseTo(2);
    expect(half.z).toBeCloseTo(-1.5);
    expect(half.zoom).toBeCloseTo(28);
    expect(half.yaw).toBeCloseTo((wide.yaw + city.yaw) / 2);
  });
});

describe("the season beat", () => {
  const base: Pose = { x: 3, z: 1, zoom: 30, yaw: 1 };

  it("starts and ends exactly where the camera was", () => {
    expect(beatPose(base, 0)).toEqual(base);
    const end = beatPose(base, 1);
    expect(end.zoom).toBeCloseTo(base.zoom);
    expect(end.yaw).toBeCloseTo(base.yaw);
    expect(beatPose(base, 1.2)).toEqual(end);
  });

  it("pulls back and turns in the middle, without moving the target", () => {
    const mid = beatPose(base, 0.5);
    expect(mid.zoom).toBeLessThan(base.zoom);
    expect(mid.yaw).toBeGreaterThan(base.yaw);
    expect(mid).toMatchObject({ x: 3, z: 1 });
  });
});

describe("seasonLight", () => {
  it("keeps the map's usual light for the first season", () => {
    expect(seasonLight(1)).toMatchObject({
      sky: "#fff8e7",
      ground: "#6f8a52",
      ambient: 1.3,
      sunIntensity: 2.4,
    });
  });

  it("gives every season a haze colour", () => {
    for (const light of SEASON_LIGHTS)
      expect(light.fog).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("turns through each light and comes round again", () => {
    const seen = [1, 2, 3, 4].map((season) => seasonLight(season));
    expect(new Set(seen).size).toBe(SEASON_LIGHTS.length);
    expect(seasonLight(5)).toBe(seasonLight(1));
    expect(seasonLight(0)).toBe(seasonLight(1));
  });
});

describe("camera trauma", () => {
  // Plays `seconds` of decay in frames of `dt`.
  function fade(trauma: number, seconds: number, dt: number): number {
    let t = trauma;
    for (let time = 0; time < seconds - 1e-9; time += dt)
      t = decayTrauma(t, dt);
    return t;
  }

  it("stacks bumps but never past full", () => {
    expect(addTrauma(0, 0.7)).toBeCloseTo(0.7);
    expect(addTrauma(0.7, 0.7)).toBe(1);
  });

  it("fades out over SHAKE_SECONDS whatever the frame rate", () => {
    expect(SHAKE_SECONDS).toBeCloseTo(0.6);
    for (const dt of [1 / 144, 1 / 60, 1 / 30, 0.1]) {
      expect(fade(1, SHAKE_SECONDS / 2, dt)).toBeCloseTo(0.5, 1);
      expect(fade(1, SHAKE_SECONDS, dt)).toBeCloseTo(0, 6);
    }
    expect(decayTrauma(0.1, 5)).toBe(0);
  });

  it("doesn't move without trauma and stays within trauma squared", () => {
    expect(shakeOffset(0, 1.23)).toEqual({ right: 0, up: 0 });
    for (const trauma of [0.3, 0.7, 1]) {
      for (let time = 0; time < 2; time += 0.037) {
        const { right, up } = shakeOffset(trauma, time);
        const limit = SHAKE_MAX_OFFSET * trauma * trauma + 1e-9;
        expect(Math.abs(right)).toBeLessThanOrEqual(limit);
        expect(Math.abs(up)).toBeLessThanOrEqual(limit);
      }
    }
  });

  it("drifts smoothly instead of jumping, the same every time", () => {
    for (let x = 0; x < 10; x += 0.13) {
      const v = smoothNoise(x);
      expect(Math.abs(v)).toBeLessThanOrEqual(1);
      expect(Math.abs(smoothNoise(x + 0.001) - v)).toBeLessThan(0.01);
      expect(smoothNoise(x)).toBe(v);
    }
    expect(shakeOffset(1, 0.4)).toEqual(shakeOffset(1, 0.4));
  });
});

describe("approach", () => {
  it("covers the same ground in one long frame as in many short ones", () => {
    let many = 0;
    for (let i = 0; i < 60; i++) many = approach(many, 1, 8, 1 / 60);
    expect(approach(0, 1, 8, 1)).toBeCloseTo(many, 10);
    expect(approach(0, 1, 8, 0)).toBe(0);
    expect(approach(0, 1, 8, 100)).toBeCloseTo(1);
  });
});

describe("the debrief's chapters", () => {
  it("plays each chapter in turn, then holds on the summary", () => {
    expect(debriefChapterAt(0)).toEqual({ id: "title", progress: 0 });
    expect(debriefChapterAt(5)).toEqual({ id: "chart", progress: 0 });
    expect(debriefChapterAt(10)).toEqual({ id: "chart", progress: 0.5 });
    const ids: string[] = [];
    for (let t = 0; t < DEBRIEF_SECONDS + 5; t += 0.5) {
      const { id } = debriefChapterAt(t);
      if (ids.at(-1) !== id) ids.push(id);
    }
    expect(ids).toEqual([
      ...DEBRIEF_CHAPTERS.map((chapter) => chapter.id),
      "summary",
    ]);
    expect(debriefChapterAt(DEBRIEF_SECONDS)).toEqual({
      id: "summary",
      progress: 1,
    });
    // Short enough for a class to watch together.
    expect(DEBRIEF_SECONDS).toBeLessThanOrEqual(45);
  });

  it("sends the camera over the river and the woods, else the whole map", () => {
    expect(debriefShot("river", "eastWoods")).toBe("river");
    expect(debriefShot("woods", "eastWoods")).toBe("eastWoods");
    for (const id of ["title", "chart", "paid", "change", "summary"] as const)
      expect(debriefShot(id, "eastWoods")).toBeNull();
  });

  it("looks at the cell nearest the middle of a set", () => {
    // An L of woods round a corner: a woods cell, not the open land inside
    // the corner (the average, 0.6, 0.6).
    expect(
      cellsCentre([
        { x: 0, y: 2 },
        { x: 0, y: 1 },
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 2, y: 0 },
      ]),
    ).toEqual({ x: 0, y: 1 });
    expect(cellsCentre([])).toBeNull();
  });
});
