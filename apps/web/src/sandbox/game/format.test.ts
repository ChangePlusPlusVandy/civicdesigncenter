import { describe, expect, it } from "vitest";
import { getMap, type LoggedEvent } from "@cs/idle";
import {
  describeAction,
  describeEvent,
  formatCount,
  refusalTone,
} from "./format";

const goal = (payload: Record<string, unknown>) =>
  describeEvent(
    { type: "goal.achieved", city: "green", payload } as LoggedEvent,
    getMap("classic"),
  )?.text;

describe("goal toast", () => {
  it("states what was added, and says when storage cut it", () => {
    expect(goal({ goal: "first-farm", reward: { food: 10 } })).toBe(
      "🏆 Goal reached: First Harvest! Reward: +10 🌾",
    );
    expect(goal({ goal: "first-farm", reward: { food: 2.5 } })).toBe(
      "🏆 Goal reached: First Harvest! Reward: +2.5 🌾 (your storage is full)",
    );
    expect(goal({ goal: "first-farm", reward: {} })).toBe(
      "🏆 Goal reached: First Harvest! Reward: nothing (your storage is full)",
    );
    // Rows from before rewards.
    expect(goal({ goal: "first-farm" })).toBe(
      "🏆 Goal reached: First Harvest!",
    );
  });
});

describe("refusalTone", () => {
  it("isn't an error when a teammate already did it", () => {
    expect(refusalTone("ALREADY_DONE")).toBe("info");
    expect(refusalTone("CANT_AFFORD")).toBe("bad");
  });
});

describe("formatCount", () => {
  it("groups thousands and shortens big numbers so they fit the strip", () => {
    expect(formatCount(0)).toBe("0");
    expect(formatCount(41.9)).toBe("41");
    expect(formatCount(3412.4)).toBe("3,412");
    expect(formatCount(9999.9)).toBe("9,999");
    expect(formatCount(12_345)).toBe("12.3K");
    expect(formatCount(1_234_567)).toBe("1.2M");
  });
});

describe("describeAction", () => {
  it("names a new building with the right article", () => {
    const built = (kind: string) =>
      describeAction(
        { type: "building.built", payload: { building: { kind } } } as never,
        getMap("nashville"),
      );
    expect(built("farm")).toBe("built a Farm");
    expect(built("house")).toBe("built Houses");
  });
});
