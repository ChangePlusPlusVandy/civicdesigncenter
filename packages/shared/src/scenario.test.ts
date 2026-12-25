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

// Parses and returns the issue messages ("" when it parses).
function issues(input: unknown): string {
  const result = ScenarioSchema.safeParse(input);
  return result.success
    ? ""
    : result.error.issues.map((i) => i.message).join("\n");
}

describe("ScenarioSchema", () => {
  it("accepts lc2-default.json", () => {
    expect(issues(lc2)).toBe("");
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

  // #38: Nashville v1 is LC2's rules on a Nashville map.
  it("accepts nashville-v1.json with LC2's rules", () => {
    expect(issues(nashville)).toBe("");
    const parsed = ScenarioSchema.parse(nashville);
    const base = ScenarioSchema.parse(lc2);
    expect(parsed.cities.map((c) => c.id)).toEqual(
      base.cities.map((c) => c.id),
    );
    expect(parsed.buildings).toEqual(base.buildings);
    expect(parsed.resources).toEqual(base.resources);
    expect(parsed.start).toEqual(base.start);
  });

  it("rejects unknown fields", () => {
    const s = { ...scenario(), extra: true };
    expect(issues(s)).not.toBe("");
  });

  it("rejects a wrong schema version", () => {
    expect(issues({ ...scenario(), schemaVersion: 2 })).not.toBe("");
  });

  it("rejects duplicate ids", () => {
    const s = scenario();
    s.cities.push({ ...s.cities[0]! });
    expect(issues(s)).toMatch(/duplicate id "red"/);
  });

  it("rejects a resource named like a stat", () => {
    const s = scenario();
    s.resources.push({ id: "pollution", name: "Pollution" });
    expect(issues(s)).toMatch(/"pollution" is a stat/);
  });

  it("rejects undeclared resources in starting stock", () => {
    const s = scenario();
    s.start.resources.gold = 3;
    expect(issues(s)).toMatch(/unknown resource or stat "gold"/);
  });

  it("rejects undeclared resources in building upkeep and output", () => {
    const s = scenario();
    s.buildings[0]!.upkeep.steel = 1;
    expect(issues(s)).toMatch(/"steel"/);

    const t = scenario();
    t.buildings[0]!.output.gold = 1;
    expect(issues(t)).toMatch(/"gold"/);
  });

  it("rejects stats in upkeep", () => {
    const s = scenario();
    s.buildings[0]!.upkeep.happiness = 1;
    expect(issues(s)).toMatch(/"happiness"/);
  });

  it("rejects an adjacency kind no feature has", () => {
    const s = scenario();
    s.buildings[0]!.adjacency!.featureKind = "volcano";
    expect(issues(s)).toMatch(/no feature has kind "volcano"/);
  });

  it("rejects undeclared resources in feature stocks", () => {
    const s = scenario();
    s.features[0]!.stocks.gems = 5;
    expect(issues(s)).toMatch(/"gems"/);
  });

  it("rejects draws and affects on stocks the adjacent features do not hold", () => {
    const s = scenario();
    const camp = s.buildings.find((b) => b.id === "lumber-camp")!;
    camp.adjacency!.draws = { fish: 3 };
    expect(issues(s)).toMatch(/"fish"/);

    const t = scenario();
    const tcamp = t.buildings.find((b) => b.id === "lumber-camp")!;
    tcamp.adjacency!.affects = { clay: 1 };
    expect(issues(t)).toMatch(/"clay"/);
  });

  it("allows an adjacency to add pollution", () => {
    const s = scenario();
    const camp = s.buildings.find((b) => b.id === "lumber-camp")!;
    camp.adjacency!.affects = { pollution: 1 };
    expect(issues(s)).toBe("");
  });

  it("rejects regrowth for a stock the feature does not hold", () => {
    const s = scenario();
    const feature = s.features[0]!;
    const missing = ["lumber", "clay", "copper", "food", "fish"].find(
      (k) => !(k in feature.stocks),
    )!;
    feature.regrowth[missing] = { base: 1.1, min: 0, penalties: [] };
    expect(issues(s)).toMatch(new RegExp(`"${missing}"`));
  });

  it("rejects a penalty for a stock the feature does not hold", () => {
    const s = scenario();
    const lake = s.features.find((f) => f.id === "lake")!;
    lake.regrowth.fish!.penalties = [
      { kind: "stock", stock: "gold", perUnit: 1 },
    ];
    expect(issues(s)).toMatch(/no stock "gold"/);
  });

  it("rejects an auction range that is upside down", () => {
    const s = scenario();
    s.auction.lots = { min: 5, max: 2 };
    expect(issues(s)).toMatch(/min must not be more than max/);
  });

  it("rejects a map with the wrong number of rows or columns", () => {
    const s = scenario();
    s.map.tiles.pop();
    expect(issues(s)).toMatch(/expected 16 rows, got 15/);

    const t = scenario();
    t.map.tiles[0] = t.map.tiles[0]!.slice(1);
    expect(issues(t)).toMatch(/expected 16 tiles, got 15/);
  });

  it("rejects tile characters missing from the legend", () => {
    const s = scenario();
    s.map.tiles[0] = "X" + s.map.tiles[0]!.slice(1);
    expect(issues(s)).toMatch(/"X" at x=0 is not in the legend/);
  });

  it("rejects a legend entry for an unknown feature", () => {
    const s = scenario();
    s.map.legend.Z = "swamp";
    expect(issues(s)).toMatch(/unknown feature "swamp"/);
  });

  it("rejects a feature with no tiles", () => {
    const s = scenario();
    s.map.tiles = s.map.tiles.map((row) => row.replaceAll("u", "."));
    expect(issues(s)).toMatch(/feature "copper-deposit" has no tiles/);
  });

  it("rejects plots outside the map", () => {
    const s = scenario();
    s.cities[0]!.plot.x = 14;
    expect(issues(s)).toMatch(/plot is outside the map/);
  });

  it("rejects a view that does not contain the plot", () => {
    const s = scenario();
    s.cities[0]!.view = { x: 3, y: 3, width: 2, height: 2 };
    expect(issues(s)).toMatch(/view must contain the plot/);
  });

  it("rejects plots that overlap each other", () => {
    const s = scenario();
    s.cities[1]!.plot = { ...s.cities[0]!.plot };
    s.cities[1]!.view = { ...s.cities[0]!.view };
    expect(issues(s)).toMatch(/plot overlaps another plot or a feature/);
  });

  it("rejects plots that overlap a feature", () => {
    const s = scenario();
    // Red City's plot moved one tile down reaches row 5, where the west woods start at x=1.
    s.cities[0]!.plot.y = 2;
    expect(issues(s)).toMatch(/plot overlaps another plot or a feature at 1,5/);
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
    expect(issues(s)).not.toBe("");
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
      expect(issues(s), name).toMatch(/Too (big|small)/i);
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
        expect(issues(s), `${where} ${JSON.stringify(bad)}`).not.toBe("");
      }
      const s = scenario();
      set(s, "Ñandú City 🌊");
      expect(issues(s), where).toBe("");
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
    expect(issues(s)).toBe("");
    s.cities.push(city(MAX_CITIES));
    expect(issues(s)).toMatch(/Too big/i);
  });
});
