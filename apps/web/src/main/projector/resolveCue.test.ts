import { describe, expect, it } from "vitest";
import type { ProjectorProjection } from "@cs/engine";
import { cityChanges, firstCue, nextCue, signed } from "./resolveCue";

type Cities = ProjectorProjection["cities"];

const city = (population: number, happiness: number, wealth = 10) => ({
  stats: { population, happiness, pollution: 0 },
  wealth,
  ready: false,
});

const before: Cities = { red: city(5, 3), blue: city(4, 4) };
const after: Cities = { red: city(8, 1, 12), blue: city(4, 4) };

// REQ-038: the projector's change chips when a round resolves.
describe("cityChanges", () => {
  it("lists each city's changed numbers in table order", () => {
    expect(cityChanges(before, after)).toEqual({
      red: [
        { id: "population", by: 3 },
        { id: "happiness", by: -2 },
        { id: "wealth", by: 2 },
      ],
      blue: [],
    });
  });

  it("skips a city it has nothing to compare with", () => {
    expect(cityChanges({}, after)).toEqual({});
  });
});

describe("nextCue", () => {
  it("shows the changes when the phase moves into resolve", () => {
    const build = firstCue({ round: 1, phase: "build", cities: before });
    const resolve = nextCue(build, {
      round: 1,
      phase: "resolve",
      cities: after,
    });
    expect(resolve.changes).toEqual(cityChanges(before, after));
  });

  it("shows nothing when the page opens mid-resolve", () => {
    const cue = firstCue({ round: 1, phase: "resolve", cities: after });
    expect(cue.changes).toBeNull();
    expect(
      nextCue(cue, { round: 1, phase: "resolve", cities: before }).changes,
    ).toBe(null);
  });

  it("keeps the chips through resolve and clears them at the next phase", () => {
    const resolve = nextCue(
      firstCue({ round: 1, phase: "build", cities: before }),
      {
        round: 1,
        phase: "resolve",
        cities: after,
      },
    );
    const gift = nextCue(resolve, {
      round: 1,
      phase: "resolve",
      cities: { ...after, red: city(8, 1, 0) },
    });
    expect(gift.changes).toBe(resolve.changes);
    expect(
      nextCue(gift, { round: 1, phase: "auction", cities: after }).changes,
    ).toBe(null);
  });

  it("shows nothing when the page was offline and missed this round's build", () => {
    const auction = firstCue({ round: 1, phase: "auction", cities: before });
    const build = firstCue({ round: 1, phase: "build", cities: before });
    const resolve = nextCue(build, {
      round: 1,
      phase: "resolve",
      cities: after,
    });
    expect(resolve.changes).not.toBeNull();
    const seen = { round: 1, phase: "resolve", cities: after } as const;
    expect(nextCue(auction, seen).changes).toBeNull();
    for (const cue of [build, resolve]) {
      expect(nextCue(cue, { ...seen, round: 2 }).changes).toBeNull();
    }
  });

  it("returns the same cue when nothing new was seen", () => {
    const cue = firstCue({ round: 1, phase: "build", cities: before });
    expect(nextCue(cue, { round: 1, phase: "build", cities: before })).toBe(
      cue,
    );
  });
});

describe("signed", () => {
  it("marks gains with a plus and losses with a true minus", () => {
    expect(signed(3)).toBe("+3");
    expect(signed(-2)).toBe("\u22122");
  });
});
