import { describe, expect, it } from "vitest";
import type { ProjectView } from "@cs/idle";
import {
  giftAmount,
  giftThanks,
  newlyFinished,
  projectsFor,
  projectTitle,
  stillNeeded,
} from "./projects";

function view(over: Partial<ProjectView> = {}): ProjectView {
  return {
    id: "library",
    owner: "green",
    cost: { coins: 200, wood: 30 },
    paid: {},
    progress: 0,
    done: false,
    completedTick: null,
    shares: [],
    site: { x: 0, y: 0 },
    ...over,
  };
}

const have = { coins: 120, goods: { food: 3, wood: 8, clay: 0, copper: 0 } };

describe("civic project helpers", () => {
  it("gives a step, or less when the project or the city has less", () => {
    expect(giftAmount("coins", 200, have)).toBe(50);
    expect(giftAmount("coins", 20, have)).toBe(20);
    expect(giftAmount("wood", 30, have)).toBe(8);
    expect(giftAmount("clay", 30, have)).toBe(0);
  });

  it("thanks for a payment without naming an amount the server may cut", () => {
    expect(giftThanks("library")).toBe(
      "Your payment went to the Library. Thank you!",
    );
  });

  it("lists what is still to pay", () => {
    expect(stillNeeded(view({ paid: { coins: 200, wood: 10 } }))).toEqual({
      wood: 20,
    });
  });

  it("splits shared projects from the city's own", () => {
    const shared = view({ id: "transit-line", owner: null });
    const mine = view();
    const theirs = view({ owner: "blue" });
    expect(projectsFor([shared, mine, theirs], "green")).toEqual({
      shared: [shared],
      mine: [mine],
    });
  });

  it("announces a project only when it finishes while the page is open", () => {
    const building = view({ progress: 0.9 });
    const finished = view({ progress: 1, done: true });
    expect(newlyFinished(null, [finished])).toEqual([]);
    expect(newlyFinished([building], [finished])).toEqual([finished]);
    expect(newlyFinished([finished], [finished])).toEqual([]);
  });

  it("names a town project after its city", () => {
    expect(projectTitle(view(), "Germantown")).toBe("Germantown's Library");
    expect(projectTitle(view({ id: "water-treatment", owner: null }))).toBe(
      "Water Treatment Plant",
    );
  });
});
