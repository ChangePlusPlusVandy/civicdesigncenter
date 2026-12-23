import { describe, expect, it } from "vitest";
import { ScenarioSchema } from "@cs/shared";
import lc2 from "../../../../../../scenarios/lc2-default.json";
import nashville from "../../../../../../scenarios/nashville-v1.json";
import {
  changes,
  edit,
  getAt,
  keyOfPath,
  labelOf,
  openScenario,
  parseDraft,
  problemsOf,
  readScenarioFile,
  resetSection,
  startDraft,
  toggleBuilding,
  toScenario,
} from "./draft";

const base = ScenarioSchema.parse(lc2);
const builtIns = [base, ScenarioSchema.parse(nashville)];
const fresh = startDraft(base);

describe("editing", () => {
  it("starts unchanged and valid", () => {
    for (const s of builtIns) {
      expect(changes(startDraft(s))).toEqual([]);
      expect(problemsOf(s)).toEqual([]);
      expect(toScenario(startDraft(s))).toEqual(s);
    }
  });

  it("sets a value by id and leaves the base alone", () => {
    const draft = edit(fresh, "buildings.farm.upkeep.lumber", 7);
    expect(getAt(draft.edited, "buildings.farm.upkeep.lumber")).toBe(7);
    expect(getAt(draft.base, "buildings.farm.upkeep.lumber")).toBe(2);
    expect(changes(draft)).toEqual(["buildings.farm.upkeep.lumber"]);
  });

  it("drops an amount set to 0, and adding it back is no change", () => {
    const gone = edit(fresh, "buildings.farm.upkeep.lumber", 0);
    expect(toScenario(gone).buildings[2]!.upkeep).toEqual({ clay: 1 });
    expect(problemsOf(toScenario(gone))).toEqual([]);
    expect(changes(edit(gone, "buildings.farm.upkeep.lumber", 2))).toEqual([]);
    expect(changes(edit(fresh, "buildings.farm.upkeep.food", 0))).toEqual([]);
  });

  it("edits a penalty by position", () => {
    const key = "features.lake.regrowth.fish.penalties.0.perUnit";
    const draft = edit(fresh, key, 0.05);
    expect(getAt(draft.edited, key)).toBe(0.05);
    expect(problemsOf(toScenario(draft))).toEqual([]);
  });

  it("takes cities from the end and keeps the scenario valid", () => {
    const draft = { ...fresh, cityCount: 2 };
    const scenario = toScenario(draft);
    expect(scenario.cities.map((c) => c.id)).toEqual(["red", "green"]);
    expect(scenario.map).toEqual(base.map);
    expect(problemsOf(scenario)).toEqual([]);
    expect(changes(draft)).toEqual(["cities"]);
  });

  it("switching a building off and on keeps its edits", () => {
    const edited = edit(fresh, "buildings.farm.workers", 3);
    const off = toggleBuilding(edited, "farm");
    expect(toScenario(off).buildings.map((b) => b.id)).not.toContain("farm");
    expect(toggleBuilding(off, "farm")).toEqual(edited);
  });

  it("resets one section only", () => {
    let draft = edit(fresh, "stats.peoplePerFood", 5);
    draft = toggleBuilding(edit(draft, "auction.minBid", 3), "farm");
    draft = resetSection({ ...draft, cityCount: 3 }, "basics");
    expect(changes(draft)).toEqual(["stats.peoplePerFood", "buildings.farm"]);
  });
});

describe("problems", () => {
  const keys = (draft = fresh) =>
    problemsOf(toScenario(draft)).map((p) => p.key);

  it("puts a problem on its field, also after a building before it is off", () => {
    let draft = edit(fresh, "buildings.farm.workers", Number.NaN);
    draft = toggleBuilding(draft, "clay-mine");
    expect(problemsOf(toScenario(draft))).toEqual([
      {
        key: "buildings.farm.workers",
        message: "Enter a whole number from 0 to 99.",
      },
    ]);
  });

  it("finds empty names, bad ranges and no buildings", () => {
    expect(keys(edit(fresh, "cities.red.name", " "))).toEqual([
      "cities.red.name",
    ]);
    expect(keys(edit(fresh, "auction.lots.min", 9))).toEqual([
      "auction.lots.min",
    ]);
    expect(keys({ ...fresh, off: base.buildings.map((b) => b.id) })).toEqual([
      "buildings",
    ]);
  });

  it("maps server paths, in either form, to keys", () => {
    expect(keyOfPath(base, "buildings.2.upkeep.lumber")).toBe(
      "buildings.farm.upkeep.lumber",
    );
    expect(keyOfPath(base, ["cities", 1, "plot"])).toBe("cities.green.plot");
    expect(keyOfPath(base, "start.round")).toBe("start.round");
  });

  it("names a key in plain words", () => {
    expect(labelOf(base, "buildings.farm.upkeep.lumber")).toBe(
      "Farm: uses lumber",
    );
    expect(labelOf(base, "start.stats.population")).toBe(
      "At the start: people",
    );
    expect(labelOf(base, "features.lake.regrowth.fish.base")).toBe(
      "Lake: growth of fish each round",
    );
  });
});

describe("files and storage", () => {
  it("reopens a customized built-in on its original", () => {
    let draft = toggleBuilding(edit(fresh, "auction.minBid", 3), "farm");
    draft = { ...draft, cityCount: 3 };
    const reopened = openScenario(toScenario(draft), builtIns);
    expect(reopened.base).toBe(base);
    expect(toScenario(reopened)).toEqual(toScenario(draft));
    expect(changes(reopened)).toEqual(changes(draft));
  });

  it("treats an unknown scenario as its own original", () => {
    const own = { ...base, id: "my-town" };
    expect(openScenario(own, builtIns)).toEqual(startDraft(own));
  });

  it("explains a file it can't read", () => {
    expect(readScenarioFile("nope").ok).toBe(false);
    const bad = readScenarioFile(JSON.stringify({ ...base, buildings: [] }));
    expect(bad.ok ? [] : bad.problems[0]).toContain("buildings");
    expect(readScenarioFile(JSON.stringify(base)).ok).toBe(true);
  });

  it("keeps a half-typed draft over a refresh, and refuses junk", () => {
    const half = edit(fresh, "auction.minBid", Number.NaN);
    const back = parseDraft(JSON.stringify(half))!;
    expect(problemsOf(toScenario(back)).map((p) => p.key)).toEqual([
      "auction.minBid",
    ]);
    expect(parseDraft(null)).toBeNull();
    expect(parseDraft('{"base":{}}')).toBeNull();
  });
});
