import { describe, expect, it } from "vitest";
import {
  createGame,
  fieldTiles,
  getMap,
  project,
  type Building,
  type CityId,
} from "@cs/idle";
import { advise } from "./advisor";

// What the advisor says about wood to a new city, with these buildings.
function woodTip(cityId: CityId, buildings: Building[] = []) {
  const state = createGame(5);
  const city = state.cities[cityId];
  if (!city) throw new Error("no city");
  const view = project(
    {
      ...state,
      cities: {
        ...state.cities,
        [cityId]: { ...city, buildings: [...city.buildings, ...buildings] },
      },
    },
    { kind: "player", cityId, playerId: "p1", name: "Ana" },
    1,
    [],
  );
  if (!view.myCity) throw new Error("no city");
  return advise(view, view.myCity).find((tip) => tip.id.startsWith("wood"));
}

describe("the advisor's wood tip", () => {
  it("sends a city beside the woods to build there from the start", () => {
    expect(woodTip("green")?.action?.build).toBe("lumber-camp");
  });

  it("says the cells beside the woods are taken, not that there are no woods", () => {
    const map = getMap("classic");
    const { hall } = map.cityInfo("green");
    const parks = fieldTiles(map, "green", 0)
      .filter((t) => t.x !== hall.x || t.y !== hall.y)
      .map(({ x, y }, i): Building => ({
        id: `p${i}`,
        kind: "park",
        x,
        y,
        level: 1,
        running: true,
        status: "ok",
        lastOutput: {},
      }));
    expect(woodTip("green", parks)?.text).toBe(
      "There's no free spot next to your woods. Buy wood at the Market, or trade for it.",
    );
  });

  it("says a city without woods has none", () => {
    expect(woodTip("blue")?.text).toMatch(/^Your city has no woods\./);
  });
});
