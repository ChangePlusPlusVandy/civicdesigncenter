import { describe, expect, it } from "vitest";
import lc2 from "../../../scenarios/lc2-default.json";
import nashville from "../../../scenarios/nashville-v1.json";
import { z } from "zod";
import {
  IdSchema,
  MAX_CITIES,
  MAX_ID_LENGTH,
  MAX_NAME_LENGTH,
  SCENARIO_RANGES,
  ScenarioSchema,
} from "./scenario.ts";

type ScenarioInput = z.input<typeof ScenarioSchema>;

// A fresh, editable copy of the reference scenario.
function scenario() {
  return JSON.parse(JSON.stringify(lc2)) as ScenarioInput;
}

// Every problem as "path: message", the path the teacher's form shows (REQ-053).
function issues(input: unknown): string[] {
  const { error } = ScenarioSchema.safeParse(input);
  return (error?.issues ?? []).map((i) => `${i.path.join(".")}: ${i.message}`);
}

describe("ScenarioSchema", () => {
  it("accepts lc2-default.json", () => {
    expect(issues(lc2)).toEqual([]);
    const parsed = ScenarioSchema.parse(lc2);
    expect(parsed.cities.map((c) => c.id)).toEqual([
      "red",
      "green",
      "pink",
      "blue",
      "yellow",
    ]);
    expect(parsed.buildings).toHaveLength(6);
  });

  // Nashville v1 is LC2's rules on a Nashville map.
  it("accepts nashville-v1.json with LC2's rules", () => {
    expect(issues(nashville)).toEqual([]);
    const parsed = ScenarioSchema.parse(nashville);
    const base = ScenarioSchema.parse(lc2);
    expect(parsed.cities.map((c) => c.id)).toEqual(
      base.cities.map((c) => c.id),
    );
    expect(parsed.buildings).toEqual(base.buildings);
    expect(parsed.resources).toEqual(base.resources);
    expect(parsed.start).toEqual(base.start);
  });

  it("rejects unknown fields and other schema versions", () => {
    expect(issues({ ...scenario(), extra: true })).toEqual([
      ': Unrecognized key: "extra"',
    ]);
    expect(issues({ ...scenario(), schemaVersion: 2 })).toEqual([
      "schemaVersion: Invalid input: expected 1",
    ]);
  });

  const camp = (s: ScenarioInput) =>
    s.buildings.find((b) => b.id === "lumber-camp")!.adjacency!;
  const overlap = "plot overlaps another plot or a feature at";
  // [what is wrong, the change, the only problem reported]
  const broken: [string, (s: ScenarioInput) => void, string][] = [
    [
      "a resource twice",
      (s) => s.natureResources.push({ id: "clay", name: "Clay" }),
      'resources: duplicate id "clay"',
    ],
    [
      "a building twice",
      (s) => s.buildings.push(s.buildings[0]!),
      'buildings: duplicate id "clay-mine"',
    ],
    [
      "a feature twice",
      (s) => s.features.push(s.features[2]!),
      'features: duplicate id "lake"',
    ],
    [
      "a city twice",
      (s) => (s.cities[1]!.id = "red"),
      'cities: duplicate id "red"',
    ],
    [
      "a resource named like a stat",
      (s) => s.resources.push({ id: "pollution", name: "Pollution" }),
      'resources: "pollution" is a stat, not a resource',
    ],
    [
      "unknown starting stock",
      (s) => (s.start.resources.gold = 3),
      'start.resources.gold: unknown resource or stat "gold"',
    ],
    [
      "unknown upkeep",
      (s) => (s.buildings[1]!.upkeep.steel = 1),
      'buildings.1.upkeep.steel: unknown resource or stat "steel"',
    ],
    [
      "a stat as upkeep",
      (s) => (s.buildings[1]!.upkeep.happiness = 1),
      'buildings.1.upkeep.happiness: unknown resource or stat "happiness"',
    ],
    [
      "unknown output",
      (s) => (s.buildings[1]!.output.gold = 1),
      'buildings.1.output.gold: unknown resource or stat "gold"',
    ],
    [
      "unknown bonus output",
      (s) => (camp(s).bonusOutput = { gold: 1 }),
      'buildings.5.adjacency.bonusOutput.gold: unknown resource or stat "gold"',
    ],
    [
      "a feature kind that does not exist",
      (s) => {
        camp(s).featureKind = "volcano";
        camp(s).draws = {};
      },
      'buildings.5.adjacency.featureKind: no feature has kind "volcano"',
    ],
    [
      "a draw the feature does not hold",
      (s) => (camp(s).draws = { fish: 3 }),
      'buildings.5.adjacency.draws.fish: unknown resource or stat "fish"',
    ],
    [
      "an effect on a stock the feature does not hold",
      (s) => (camp(s).affects = { clay: 1 }),
      'buildings.5.adjacency.affects.clay: unknown resource or stat "clay"',
    ],
    [
      "unknown feature stock",
      (s) => (s.features[0]!.stocks.gems = 5),
      'features.0.stocks.gems: unknown resource or stat "gems"',
    ],
    [
      "regrowth of a stock the feature does not hold",
      (s) =>
        (s.features[0]!.regrowth.fish = { base: 1, min: 0, penalties: [] }),
      'features.0.regrowth.fish: unknown resource or stat "fish"',
    ],
    [
      "a penalty for a stock the feature does not hold",
      (s) =>
        (s.features[2]!.regrowth.fish!.penalties = [
          { kind: "stock", stock: "gold", perUnit: 1 },
        ]),
      'features.2.regrowth.fish.penalties.0.stock: "lake" has no stock "gold"',
    ],
    [
      "an auction range upside down",
      (s) => (s.auction.lots = { min: 5, max: 4 }),
      "auction.lots.min: min must not be more than max",
    ],
    [
      "a missing map row",
      (s) => s.map.tiles.pop(),
      "map.tiles: expected 16 rows, got 15",
    ],
    [
      "a short map row",
      (s) => (s.map.tiles[7] = s.map.tiles[7]!.slice(0, -1)),
      "map.tiles.7: expected 16 tiles, got 15",
    ],
    [
      "a tile that is not in the legend",
      (s) => (s.map.tiles[0] = "X" + s.map.tiles[0]!.slice(1)),
      'map.tiles.0: "X" at x=0 is not in the legend',
    ],
    [
      "a legend entry for an unknown feature",
      (s) => (s.map.legend.Z = "swamp"),
      'map.legend.Z: unknown feature "swamp"',
    ],
    [
      "the empty tile in the legend",
      (s) => (s.map.legend["."] = "lake"),
      'map.legend: "." is reserved for empty tiles',
    ],
    [
      "a feature with no tiles",
      (s) => (s.map.tiles = s.map.tiles.map((r) => r.replaceAll("u", "."))),
      'features: feature "copper-deposit" has no tiles on the map',
    ],
    [
      "a plot off the right edge",
      (s) => (s.cities[2]!.plot.x = 13),
      "cities.2.plot: plot is outside the map",
    ],
    [
      "a plot off the bottom edge",
      (s) => (s.cities[3]!.plot.y = 13),
      "cities.3.plot: plot is outside the map",
    ],
    [
      "a view off the right edge",
      (s) => (s.cities[2]!.view.width = 6),
      "cities.2.view: view is outside the map",
    ],
    [
      "a view off the bottom edge",
      (s) => (s.cities[3]!.view.height = 6),
      "cities.3.view: view is outside the map",
    ],
    // Red's plot covers (1,1) to (4,4).
    ...(
      [
        ["left", { x: 2, y: 0, width: 4, height: 6 }],
        ["top", { x: 0, y: 2, width: 6, height: 4 }],
        ["right", { x: 0, y: 0, width: 4, height: 6 }],
        ["bottom", { x: 0, y: 0, width: 6, height: 4 }],
      ] as const
    ).map(([side, view]): [string, (s: ScenarioInput) => void, string] => [
      `a view that cuts the plot off at the ${side}`,
      (s) => (s.cities[0]!.view = { ...view }),
      "cities.0.view: view must contain the plot",
    ]),
    [
      "two plots on one tile",
      (s) => {
        s.cities[1]!.plot = { x: 4, y: 0, width: 2, height: 2 };
        s.cities[1]!.view = { x: 4, y: 0, width: 2, height: 2 };
      },
      `cities.1.plot: ${overlap} 4,1`,
    ],
    [
      "a plot on a feature",
      (s) => (s.cities[0]!.plot.y = 2),
      `cities.0.plot: ${overlap} 1,5`,
    ],
  ];

  it.each(broken)("rejects %s and says where", (_what, change, problem) => {
    const s = scenario();
    change(s);
    expect(issues(s)).toEqual([problem]);
  });

  it("allows the limits: equal lots, a view as tight as the plot", () => {
    const s = scenario();
    s.auction.lots = { min: 4, max: 4 };
    s.cities[0]!.view = { ...s.cities[0]!.plot };
    camp(s).affects = { pollution: 1 };
    delete s.buildings[0]!.adjacency;
    expect(issues(s)).toEqual([]);
  });

  it("caps id length", () => {
    expect(IdSchema.safeParse("a".repeat(MAX_ID_LENGTH)).success).toBe(true);
    expect(IdSchema.safeParse("a".repeat(MAX_ID_LENGTH + 1)).success).toBe(
      false,
    );
    expect(MAX_ID_LENGTH).toBe(64);
  });

  // Inherited keys would be read through the prototype: `start.resources
  // ["constructor"]` is the function Object.
  it("rejects ids that name an Object.prototype property", () => {
    for (const id of ["constructor", "__proto__", "tostring"]) {
      expect(IdSchema.safeParse(id).success, id).toBe(id === "tostring");
    }
    const s = scenario();
    s.resources.push({ id: "constructor", name: "Constructor" });
    expect(issues(s)).not.toEqual([]);
  });

  // Past Number.MAX_SAFE_INTEGER the event catalog refuses the values, so
  // every logged event that carries them would fail.
  it("caps starting values, stocks and building amounts", () => {
    const tooBig: [string, (s: ScenarioInput) => void][] = [
      ["start resource", (s) => (s.start.resources.lumber = 1000)],
      ["start stat", (s) => (s.start.stats.population = 1000)],
      ["stock", (s) => (s.features[0]!.stocks.lumber = 10_000)],
      ["huge stock", (s) => (s.features[0]!.stocks.lumber = 2 ** 53 - 1)],
      ["upkeep", (s) => (s.buildings[0]!.upkeep.lumber = 100)],
      ["output", (s) => (s.buildings[0]!.output.pollution = -100)],
      ["workers", (s) => (s.buildings[0]!.workers = 100)],
      ["min bid", (s) => (s.auction.minBid = 100)],
    ];
    for (const [name, change] of tooBig) {
      const s = scenario();
      change(s);
      expect(issues(s).join("\n"), name).toMatch(/Too (big|small)/i);
    }
    expect(SCENARIO_RANGES.startResource).toEqual({
      min: 0,
      max: 999,
      step: 1,
    });
  });

  it("caps names and rejects control characters in them", () => {
    const named: [string, (s: ScenarioInput, v: string) => void][] = [
      ["scenario", (s, v) => (s.name = v)],
      ["resource", (s, v) => (s.resources[0]!.name = v)],
      ["building", (s, v) => (s.buildings[0]!.name = v)],
      ["feature", (s, v) => (s.features[0]!.name = v)],
      ["city", (s, v) => (s.cities[0]!.name = v)],
    ];
    for (const [where, set] of named) {
      for (const bad of [
        "a".repeat(MAX_NAME_LENGTH + 1),
        "Red\u0000",
        "A\nB",
      ]) {
        const s = scenario();
        set(s, bad);
        expect(issues(s), `${where} ${JSON.stringify(bad)}`).not.toEqual([]);
      }
      const s = scenario();
      set(s, "Ñandú City 🌊");
      expect(issues(s), where).toEqual([]);
    }
  });

  // An action that touches every city copies the cities record once per
  // city, so a scenario with thousands of cities stalls the server.
  it(`allows at most ${MAX_CITIES} cities`, () => {
    const s = scenario();
    const free: { x: number; y: number }[] = [];
    s.map.tiles.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        if (ch === ".") free.push({ x, y });
      }),
    );
    const city = (i: number) => {
      const at = free[i]!;
      const plot = { ...at, width: 1, height: 1 };
      return { id: `c${i}`, name: `C${i}`, color: "#000", plot, view: plot };
    };
    s.cities = Array.from({ length: MAX_CITIES }, (_, i) => city(i));
    expect(issues(s)).toEqual([]);
    s.cities.push(city(MAX_CITIES));
    expect(issues(s).join("\n")).toMatch(/Too big/i);
  });
});
