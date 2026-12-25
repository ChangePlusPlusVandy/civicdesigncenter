import { describe, expect, it } from "vitest";
import type { PublicCity } from "@cs/idle";
import { TOUR_DWELL_MS, tourCaption, tourIndex } from "./tour";

describe("tourIndex", () => {
  it("visits each city in turn and starts over", () => {
    expect(tourIndex(0, 3)).toBe(0);
    expect(tourIndex(TOUR_DWELL_MS - 1, 3)).toBe(0);
    expect(tourIndex(TOUR_DWELL_MS, 3)).toBe(1);
    expect(tourIndex(TOUR_DWELL_MS * 3, 3)).toBe(0);
  });

  it("has nowhere to go without cities", () => {
    expect(tourIndex(5000, 0)).toBe(-1);
  });
});

describe("tourCaption", () => {
  const city = {
    id: "red",
    name: "Red City",
    population: 12,
    happiness: 61.6,
  } as PublicCity;

  it("names the city with facts the whole class may see", () => {
    expect(tourCaption(city)).toBe("Red City · 12 people · happiness 62");
    expect(tourCaption({ ...city, population: 1 })).toBe(
      "Red City · 1 person · happiness 62",
    );
  });
});
