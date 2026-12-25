import { describe, expect, it } from "vitest";
import {
  createInitialState,
  project,
  reduce,
  type Action,
  type Actor,
  type BuildingState,
  type GameState,
  type Gift,
} from "@cs/engine";
import { ScenarioSchema } from "@cs/shared";
import lc2 from "../../../../../scenarios/lc2-default.json";
import { clampBid, overCommitted, shownBid, stepBid } from "./bids";
import {
  giftTarget,
  giftsByRound,
  giftsBySender,
  newGifts,
  noGiftTarget,
} from "./gifts";
import { roundRows } from "./report";
import { blocked, freeWorkers, shortBy } from "./rules";
import { contentOf, targetTiles } from "./tiles";
import { newGiftRows, recentGifts } from "../projector/recentGifts";

const scenario = ScenarioSchema.parse(lc2);
const teacher: Actor = { kind: "teacher", teacherId: "t" };
const red: Actor = { kind: "player", participantId: "p", cityId: "red" };

function play(state: GameState, ...actions: Omit<Action, "at">[]): GameState {
  return actions.reduce((s, action) => {
    const result = reduce(scenario, s, { ...action, at: 1 } as Action);
    if (!result.ok) throw new Error(result.error.message);
    return result.state;
  }, state);
}
const step = { type: "advancePhase", payload: {}, actor: teacher } as const;
const placed = (type: string, x: number, y: number): BuildingState => ({
  id: `${type}-${x}-${y}`,
  type,
  city: "red",
  cell: { x, y },
  running: false,
});

describe("bids (RULE-051)", () => {
  const limits = { min: 2, max: 4 };

  it("starts at the lowest bid and clears below it", () => {
    expect(stepBid(0, 1, limits)).toBe(2);
    expect(stepBid(2, 1, limits)).toBe(3);
    expect(stepBid(2, -1, limits)).toBe(0);
  });

  it("never goes over the stock, even when the stock dropped", () => {
    expect(stepBid(4, 1, limits)).toBe(4);
    expect(stepBid(9, -1, limits)).toBe(4);
    expect(stepBid(0, 1, { min: 2, max: 1 })).toBe(0);
  });

  it("brings typed amounts into range", () => {
    expect(clampBid(99, limits)).toBe(4);
    expect(clampBid(1, limits)).toBe(0);
    expect(clampBid(Number.NaN, limits)).toBe(0);
  });

  it("shows the user's edit until the server's state includes it", () => {
    expect(shownBid({ amount: 3, version: null }, 1, 7)).toBe(3);
    expect(shownBid({ amount: 3, version: 8 }, 1, 7)).toBe(3);
    // A teammate bid 4 after our 3 was accepted.
    expect(shownBid({ amount: 3, version: 8 }, 4, 9)).toBe(4);
    expect(shownBid(undefined, undefined, 1)).toBe(0);
  });

  it("finds resources the bids overspend (RULE-054)", () => {
    const lots = [
      { id: "b1", buildingType: "farm", resource: "clay" },
      { id: "b2", buildingType: "farm", resource: "clay" },
      { id: "b3", buildingType: "farm", resource: "food" },
    ];
    const bids: Record<string, number> = { b1: 3, b2: 2, b3: 4 };
    expect(
      overCommitted(lots, (id) => bids[id] ?? 0, { clay: 4, food: 4 }),
    ).toEqual([{ resource: "clay", total: 5, held: 4 }]);
  });
});

describe("tiles (RULE-060)", () => {
  it("offers only free plot tiles that touch what the building needs", () => {
    const targets = targetTiles(scenario, [], "red", "lumber-camp");
    expect(targets.map(({ x, y }) => [x, y])).toEqual([
      [1, 2],
      [1, 3],
      [1, 4],
      [2, 4],
    ]);
    const after = targetTiles(
      scenario,
      [placed("farm", 1, 3)],
      "red",
      "lumber-camp",
    );
    expect(after.map((t) => t.y)).toEqual([2, 4, 4]);
  });

  it("offers every free tile when touching is only a bonus", () => {
    const targets = targetTiles(scenario, [], "red", "clay-mine");
    expect(targets).toHaveLength(16);
    expect(
      targets.filter((t) => t.features.includes("clay-deposit")).length,
    ).toBe(2);
  });

  it("says what a tile holds", () => {
    const farm = placed("farm", 1, 2);
    expect(contentOf(scenario, [farm], { x: 1, y: 2 })).toEqual({
      kind: "building",
      building: farm,
      touches: [],
    });
    expect(contentOf(scenario, [], { x: 0, y: 2 })).toEqual({
      kind: "feature",
      feature: "west-woods",
    });
    expect(contentOf(scenario, [], { x: 1, y: 2 })).toEqual({
      kind: "land",
      city: "red",
      touches: ["west-woods"],
    });
  });
});

describe("controls", () => {
  const now = { phase: "build", paused: false, connected: true } as const;

  it("explains why an action is off", () => {
    expect(blocked("placeBuilding", now)).toBeNull();
    expect(blocked("placeBid", now)).toContain("Auction");
    expect(blocked("giftResource", { ...now, phase: "resolve" })).toBeNull();
    expect(blocked("placeBuilding", { ...now, paused: true })).toContain(
      "paused",
    );
    expect(blocked("placeBuilding", { ...now, connected: false })).toContain(
      "offline",
    );
  });

  it("knows when nobody is free to work (RULE-063)", () => {
    const { city } = project(scenario, createInitialState(scenario, 1), {
      kind: "team",
      cityId: "red",
    });
    expect(freeWorkers(scenario, { city, workers: 2 }, "farm")).toBe(true);
    expect(freeWorkers(scenario, { city, workers: 3 }, "farm")).toBe(false);
  });

  it("counts how far a resource falls below 0", () => {
    expect(shortBy(4, -6)).toBe(2);
    expect(shortBy(4, -4)).toBe(0);
  });
});

describe("round report", () => {
  it("starts from what the city held before its buildings ran", () => {
    let state = play(
      createInitialState(scenario, 1),
      { type: "startGame", payload: {}, actor: teacher },
      step,
      {
        type: "grantBuilding",
        payload: {
          city: "red",
          buildingType: "clay-mine",
          cell: { x: 2, y: 2 },
        },
        actor: teacher,
      },
    );
    const mine = state.buildings.find((b) => b.city === "red")!.id;
    state = play(state, {
      type: "toggleBuilding",
      payload: { building: mine },
      actor: red,
    });
    const before = state.cities.red!;
    const view = project(scenario, play(state, step), {
      kind: "team",
      cityId: "red",
    });
    const table = roundRows(view.runs, view.change!);
    const start = Object.fromEntries(table.map((r) => [r.id, r.before]));
    const end = Object.fromEntries(table.map((r) => [r.id, r.after]));
    expect(view.runs[0]?.skipReason).toBeUndefined();
    expect(start).toEqual({ ...before.resources, ...before.stats, wealth: 12 });
    expect(end).toMatchObject({ lumber: 2, clay: 9, food: 1, pollution: 2 });
  });
});

describe("gifts (REQ-025, REQ-026)", () => {
  const gift = (round: number, from: string, to: string): Gift => ({
    round,
    from,
    to,
    resource: "clay",
    amount: 1,
  });
  const gifts = [
    gift(1, "blue", "red"),
    gift(1, "red", "blue"),
    gift(2, "green", "red"),
  ];

  it("announces only gifts to us that came after the last look", () => {
    expect(newGifts(gifts, 3, "red")).toEqual([]);
    expect(newGifts(gifts, 1, "red")).toEqual([gifts[2]]);
  });

  it("lists the newest round and gift first", () => {
    expect(giftsByRound(gifts)).toEqual([
      { round: 2, gifts: [gifts[2]] },
      { round: 1, gifts: [gifts[1], gifts[0]] },
    ]);
  });

  it("keeps the projector's feed short, newest first", () => {
    expect(recentGifts(gifts, 2).map((g) => g.id)).toEqual([2, 1]);
  });

  it("groups the notice by giver, in the order they gave", () => {
    const more = [...gifts, gift(2, "blue", "red")];
    expect(giftsBySender(newGifts(more, 0, "red"))).toEqual([
      { from: "blue", gifts: [more[0], more[3]] },
      { from: "green", gifts: [more[2]] },
    ]);
    expect(giftsBySender([])).toEqual([]);
  });

  it("wipes in only the projector rows that came after the page opened", () => {
    const rows = recentGifts(gifts, 5);
    // Opened with all three listed: nothing is new.
    expect(newGiftRows(rows, 3)).toEqual(new Map());
    // Opened with one: the two since then, newest first, take turns.
    expect(newGiftRows(rows, 1)).toEqual(
      new Map([
        [2, 0],
        [1, 1],
      ]),
    );
    // A row that scrolled off the short list is not counted.
    expect(newGiftRows(recentGifts(gifts, 1), 0)).toEqual(new Map([[2, 0]]));
  });

  it("sends to the city the list shows, even after a move", () => {
    const others = [{ id: "blue" }, { id: "green" }];
    expect(giftTarget(others, "green")).toBe("green");
    // The player was moved into the picked city: it left the list.
    expect(giftTarget(others, "red")).toBe("blue");
    expect(giftTarget([], "red")).toBe("");
  });

  it("blocks giving when the scenario has no other city", () => {
    expect(noGiftTarget([])).toBe("There's no other city to give to.");
    expect(noGiftTarget([{ id: "blue" }])).toBeNull();
  });
});
