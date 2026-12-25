import { describe, expect, it } from "vitest";
import { getMap, type LoggedEvent } from "@cs/idle";
import { describeEvent, refusalTone } from "./format";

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
