import { describe, expect, it } from "vitest";
import type { Building, BuildingKind } from "@cs/idle";
import { chimneysOf } from "./storyChimneys";
import {
  SMOG_FULL,
  SMOG_START,
  cityStory,
  hazeRect,
  homeFill,
  puffAt,
  puffBudget,
  puffsFor,
  seeded,
  smogClouds,
  smogLevel,
  sootLevel,
  styleFor,
  glowAfterDark,
  tagHint,
  tone,
  variantOf,
  windowGlow,
} from "./storyCues";

function building(
  kind: BuildingKind,
  id: string,
  extra: Partial<Building> = {},
): Building {
  return {
    id,
    kind,
    x: 0,
    y: 0,
    level: 1,
    running: true,
    status: "ok",
    lastOutput: {},
    ...extra,
  };
}

const town = (
  over: Partial<{
    pollution: number;
    happiness: number;
    population: number;
    buildings: Building[];
  }> = {},
) => ({
  pollution: 0,
  happiness: 60,
  population: 4,
  buildings: [building("hall", "h"), building("house", "a")],
  ...over,
});

describe("smog", () => {
  it("starts at the advisor's warning and is thickest where the happiness penalty stops", () => {
    expect(smogLevel(SMOG_START - 1)).toBe(0);
    expect(smogLevel(SMOG_START)).toBe(0);
    expect(smogLevel((SMOG_START + SMOG_FULL) / 2)).toBeCloseTo(0.5);
    expect(smogLevel(SMOG_FULL + 10)).toBe(1);
  });

  it("darkens walls in steps", () => {
    expect(sootLevel(0)).toBe(0);
    expect(sootLevel(SMOG_START + 1)).toBe(0.5);
    expect(sootLevel(SMOG_FULL)).toBe(1);
  });

  it("puts smog clouds over a polluted city only, half as many on weak devices", () => {
    expect(smogClouds(0, false)).toBe(0);
    expect(smogClouds(1, false)).toBe(8);
    expect(smogClouds(1, true)).toBe(4);
  });
});

describe("cityStory", () => {
  it("shows a clean, content town plainly", () => {
    const story = cityStory(town());
    expect(story).toMatchObject({
      smog: 0,
      gloom: 0,
      soot: 0,
      boarded: false,
      thriving: false,
      crowded: false,
    });
    expect(story.hints).toEqual([]);
  });

  it("greys and boards up as happiness falls past the panel's faces", () => {
    expect(cityStory(town({ happiness: 40 })).gloom).toBe(0);
    expect(cityStory(town({ happiness: 39 })).gloom).toBe(0.5);
    const grim = cityStory(town({ happiness: 10 }));
    expect(grim.gloom).toBe(1);
    expect(grim.boarded).toBe(true);
    expect(grim.hints.map((h) => h.text)).toContain(
      "Boarded windows: very low happiness",
    );
  });

  it("lights fewer windows in an unhappier town", () => {
    expect(cityStory(town({ happiness: 90 })).litShare).toBeGreaterThan(
      cityStory(town({ happiness: 30 })).litShare,
    );
  });

  it("brings out flower boxes only when happy and clean", () => {
    expect(cityStory(town({ happiness: 80 })).thriving).toBe(true);
    expect(cityStory(town({ happiness: 80, pollution: 20 })).thriving).toBe(
      false,
    );
  });

  it("hangs washing out when every home is full, like the Crowded homes factor", () => {
    // Hall 6 + one house 5 = 11 places.
    expect(cityStory(town({ population: 10 })).crowded).toBe(false);
    const full = cityStory(town({ population: 11 }));
    expect(full.crowded).toBe(true);
    expect(full.occupancy).toBe(1);
  });

  it("names the pollution behind the smog", () => {
    expect(cityStory(town({ pollution: 30 })).hints[0]).toEqual({
      icon: "💨",
      text: "Smog and soot: high pollution",
    });
  });
});

describe("tagHint", () => {
  it("shows one hint, the first, and only on the viewer's own city", () => {
    const red = {
      ...town({ pollution: 30, happiness: 10 }),
      id: "red" as const,
    };
    expect(cityStory(red).hints.length).toBeGreaterThan(1);
    expect(tagHint(red, "red")?.text).toBe("Smog and soot: high pollution");
    expect(tagHint(red, "blue")).toBeUndefined();
    // The projector and the teacher console.
    expect(tagHint(red, undefined)).toBeUndefined();
  });
});

describe("hazeRect", () => {
  it("spreads past a plot but never past the map's edge", () => {
    const inland = hazeRect({ x: 5, y: 2, width: 4, height: 4 });
    expect(inland.x1 - inland.x0).toBeCloseTo(5.4);
    expect([inland.u0, inland.u1]).toEqual([0, 1]);
    // 12 South, in the map's corner: cut at the edges, with the texture's
    // middle still on the plot's.
    const corner = hazeRect({ x: 0, y: 12, width: 4, height: 4 });
    expect(corner.x0).toBe(-8);
    expect(corner.z1).toBe(8);
    const middle = (0.5 - corner.u0) / (corner.u1 - corner.u0);
    expect(corner.x0 + middle * (corner.x1 - corner.x0)).toBeCloseTo(-6);
  });
});

describe("homeFill", () => {
  it("fills homes in the order they were built", () => {
    const fill = homeFill(
      town({
        population: 8,
        buildings: [
          building("hall", "h"),
          building("farm", "f"),
          building("house", "a"),
          building("house", "b"),
        ],
      }),
    );
    expect(fill.get("h")).toBe(1);
    expect(fill.get("a")).toBeCloseTo(2 / 5);
    expect(fill.get("b")).toBe(0);
    expect(fill.has("f")).toBe(false);
  });
});

describe("chimneysOf", () => {
  it("smokes only from working industry", () => {
    expect(chimneysOf(building("copper-mine", "m"), 0)).toHaveLength(1);
    expect(
      chimneysOf(building("copper-mine", "m", { status: "no-workers" }), 0),
    ).toEqual([]);
    expect(
      chimneysOf(building("clay-pit", "c", { running: false }), 0),
    ).toEqual([]);
    expect(chimneysOf(building("farm", "f"), 1)).toEqual([]);
  });

  it("adds a chimney for each occupied cottage", () => {
    const house = building("house", "a", { level: 3 });
    expect(chimneysOf(house, 0)).toHaveLength(0);
    expect(chimneysOf(house, 0.3)).toHaveLength(1);
    expect(chimneysOf(house, 1)).toHaveLength(3);
    for (const chimney of chimneysOf(house, 1)) {
      expect(chimney.kind).toBe("home");
      expect(Math.abs(chimney.position[0])).toBeLessThan(0.5);
      expect(Math.abs(chimney.position[2])).toBeLessThan(0.5);
    }
  });
});

describe("smoke", () => {
  it("rises, drifts downwind and vanishes at the top", () => {
    const low = puffAt(0.1, "industry", 0);
    const high = puffAt(0.7, "industry", 0);
    expect(high.y).toBeGreaterThan(low.y);
    expect(high.x).toBeGreaterThan(low.x);
    expect(puffAt(1, "home", 0).scale).toBeLessThan(0.01);
  });

  it("billows bigger and longer over a polluted city", () => {
    expect(puffAt(0.5, "industry", 1).scale).toBeGreaterThan(
      puffAt(0.5, "industry", 0).scale,
    );
    expect(puffsFor("industry", 1, false)).toBeGreaterThan(
      puffsFor("industry", 0, false),
    );
  });

  it("draws fewer puffs on weak devices", () => {
    expect(puffsFor("industry", 1, true)).toBeLessThan(
      puffsFor("industry", 1, false),
    );
    expect(puffBudget(true)).toBeLessThan(puffBudget(false));
  });
});

describe("look", () => {
  it("is the same on every device", () => {
    expect(seeded("b12")).toBe(seeded("b12"));
    expect(seeded("b12")).not.toBe(seeded("b13"));
    expect(variantOf("b12")).toBeGreaterThanOrEqual(0);
    expect(variantOf("b12")).toBeLessThan(4);
  });

  it("varies paint a little and greys it with gloom", () => {
    expect(tone("#f2e8d2", 0)).not.toBe(tone("#f2e8d2", 3));
    const grey = tone("#3070d0", 0, 1);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(grey.slice(i, i + 2), 16));
    // Much closer to grey than the bright blue it started as.
    expect(Math.max(r!, g!, b!) - Math.min(r!, g!, b!)).toBeLessThan(80);
  });

  it("builds homes in timber, then brick, then glass and steel", () => {
    expect([1, 2, 3].map(styleFor)).toEqual(["timber", "brick", "glass"]);
  });

  it("glows windows most in the golden and cool seasons", () => {
    expect(windowGlow(3)).toBeGreaterThan(windowGlow(2));
    expect(windowGlow(4)).toBeGreaterThan(windowGlow(1));
    expect(windowGlow(5)).toBe(windowGlow(1));
    expect(windowGlow(undefined)).toBe(windowGlow(1));
  });

  it("glows windows at midnight brighter than on any season's day", () => {
    const seasons = [1, 2, 3, 4].map((season) => windowGlow(season));
    for (const glow of seasons) {
      expect(glowAfterDark(glow, 0)).toBe(glow);
      expect(glowAfterDark(glow, 1)).toBeGreaterThan(Math.max(...seasons));
    }
  });
});
