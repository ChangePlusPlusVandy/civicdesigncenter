import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  STORAGE_CAP,
  createGame,
  getMap,
  project,
  reduce,
  type CityState,
  type IdleState,
  type Intent,
  type Projection,
} from "@cs/idle";
import { TileDetails } from "./BuildPanel";
import { MarketPanel } from "./EconomyPanels";

vi.mock(
  "@/components/ui/button",
  () => import("../../../components/ui/button"),
);

const run = async () => true;

// A running two-city game; `green` changes the green city before its player
// sees it.
function view(green: (city: CityState) => CityState): Projection {
  let state: IdleState = createGame(2);
  const step = (intent: Intent) => {
    const result = reduce(state, { kind: "teacher" }, intent);
    if (!result.ok) throw new Error(result.error.message);
    state = result.state;
  };
  step({ type: "start" });
  state = {
    ...state,
    cities: {
      ...state.cities,
      green: green(state.cities.green as CityState),
    },
  };
  return project(
    state,
    { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
    1,
    [],
  );
}

// Every <button> in the markup: its text and whether it's disabled.
function buttons(html: string): { text: string; disabled: boolean }[] {
  return [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map(
    ([, attributes = "", inner = ""]) => ({
      text: inner.replace(/<[^>]+>/g, "").trim(),
      disabled: /\sdisabled(=""|\s|$)/.test(attributes),
    }),
  );
}

// The market's rows, one per good, with their two buttons and the reason
// line under them.
function marketRows(game: Projection) {
  const city = game.myCity;
  if (!city) throw new Error("no city");
  const html = renderToStaticMarkup(
    <MarketPanel game={game} city={city} run={run} />,
  );
  return [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map(
    ([, row = ""]) => {
      const [buy, sell] = buttons(row).filter((b) =>
        /^(Buy|Sell)/.test(b.text),
      );
      return { row: row.replace(/<[^>]+>/g, " "), buy, sell };
    },
  );
}

describe("orders the game would refuse", () => {
  it("leave the market's buttons disabled, with the reason", () => {
    // The order size starts at 5.
    const game = view((city) => ({
      ...city,
      coins: 1000,
      goods: { food: 20, wood: 3, clay: STORAGE_CAP - 2, copper: 0 },
    }));
    const [food, wood, clay, copper] = marketRows(game);
    expect(food?.buy?.disabled).toBe(false);
    expect(food?.sell?.disabled).toBe(false);
    expect(wood?.sell?.disabled).toBe(true);
    expect(wood?.row).toMatch(/You only have 3 wood\./);
    expect(clay?.buy?.disabled).toBe(true);
    expect(clay?.row).toMatch(/Your storage is full\./);
    expect(copper?.sell?.disabled).toBe(true);
    expect(copper?.buy?.disabled).toBe(false);
  });

  it("leave Buy disabled when the city can't pay", () => {
    const game = view((city) => ({ ...city, coins: 3 }));
    for (const row of marketRows(game)) {
      expect(row.buy?.disabled).toBe(true);
      expect(row.row).toMatch(/That costs \d+ coins\./);
    }
  });

  it("leave Upgrade disabled when the city can't pay for it", () => {
    const map = getMap("classic");
    const withFarm = (coins: number) =>
      view((city) => {
        const spot = map
          .plotTiles(map.cityInfo("green"))
          .find(
            (tile) =>
              tile.kind === "grass" &&
              !city.buildings.some((b) => b.x === tile.x && b.y === tile.y),
          );
        if (!spot) throw new Error("no open spot");
        return {
          ...city,
          coins,
          goods: { food: 0, wood: 0, clay: 0, copper: 0 },
          buildings: [
            ...city.buildings,
            {
              id: "b-farm",
              kind: "farm",
              x: spot.x,
              y: spot.y,
              level: 1,
              running: true,
              status: "ok",
              lastOutput: {},
            },
          ],
        };
      });
    const upgrade = (game: Projection) => {
      const city = game.myCity;
      const farm = city?.buildings.find((b) => b.id === "b-farm");
      const tile = farm && map.tileAt(farm.x, farm.y);
      if (!city || !tile) throw new Error("no farm");
      return buttons(
        renderToStaticMarkup(
          <TileDetails
            tile={tile}
            game={game}
            city={city}
            run={run}
            onClose={() => {}}
          />,
        ),
      ).find((b) => b.text.startsWith("Upgrade to level 2"));
    };
    expect(upgrade(withFarm(0))?.disabled).toBe(true);
  });
});
