import { describe, expect, it } from "vitest";
import {
  arrivalFrom,
  beatPose,
  easeInOutCubic,
  poseAt,
  SEASON_LIGHTS,
  seasonLight,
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

  it("turns through each light and comes round again", () => {
    const seen = [1, 2, 3, 4].map((season) => seasonLight(season));
    expect(new Set(seen).size).toBe(SEASON_LIGHTS.length);
    expect(seasonLight(5)).toBe(seasonLight(1));
    expect(seasonLight(0)).toBe(seasonLight(1));
  });
});
