import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  createGame,
  getMap,
  project,
  type Building,
  type CityId,
  type CityState,
  type IdleState,
  type Projection,
} from "@cs/idle";
import { BuildPanel, SpotPicker, TileDetails } from "./BuildPanel";

vi.mock(
  "@/components/ui/button",
  () => import("../../../components/ui/button"),
);

// Farms on dry cells of Green City's plot, `running` of them switched on.
const CELLS = [
  [10, 0],
  [12, 0],
  [11, 1],
  [10, 2],
] as const;

function greenWithFarms(count: number, running = count): IdleState {
  const state = createGame(5);
  const green = state.cities.green as CityState;
  const farms = CELLS.slice(0, count).map(([x, y], i): Building => ({
    id: `f${i}`,
    kind: "farm",
    x,
    y,
    level: 1,
    running: i < running,
    status: i < running ? "ok" : "stopped",
    lastOutput: {},
  }));
  return {
    ...state,
    cities: {
      ...state.cities,
      green: { ...green, buildings: [...green.buildings, ...farms] },
    },
  };
}

function seenBy(state: IdleState, cityId: CityId): Projection {
  return project(
    state,
    { kind: "player", cityId, playerId: "p1", name: "Ana" },
    1,
    [],
  );
}

function buildTab(state: IdleState): string {
  const city = seenBy(state, "green").myCity;
  if (!city) throw new Error("no city");
  return renderToStaticMarkup(
    <BuildPanel city={city} placing={null} onPick={() => {}} />,
  );
}

function fourthFarm(viewer: CityId): string {
  const game = seenBy(greenWithFarms(4), viewer);
  const tile = getMap(game.mapId).tileAt(...CELLS[3]);
  if (!game.myCity || !tile) throw new Error("no city or tile");
  return renderToStaticMarkup(
    <TileDetails
      tile={tile}
      game={game}
      city={game.myCity}
      run={async () => true}
      onClose={() => {}}
    />,
  );
}

describe("diminishing returns on screen", () => {
  it("warns about the next copy only when enough are switched on", () => {
    expect(buildTab(greenWithFarms(3))).toContain("the next makes 85%");
    expect(buildTab(greenWithFarms(3, 1))).not.toContain("the next makes");
  });

  it("says 'you have many' only about the student's own city", () => {
    expect(fourthFarm("green")).toContain("you have many farms");
    expect(fourthFarm("red")).not.toContain("you have many farms");
  });
});

describe("SpotPicker", () => {
  it("keeps closed spots pressable but out of the Tab order (REQ-106)", () => {
    const game = project(
      createGame(2),
      { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
      1,
      [],
    );
    if (!game.myCity) throw new Error("no city");
    const html = renderToStaticMarkup(
      <SpotPicker
        map={getMap(game.mapId)}
        city={game.myCity}
        kind="farm"
        onPlace={() => {}}
      />,
    );
    const spots = html.match(/<button[^>]*>/g) ?? [];
    const open = spots.filter((spot) => spot.includes('aria-label="Build'));
    const closed = spots.filter((spot) => !open.includes(spot));
    expect(open.length).toBeGreaterThan(0);
    expect(open.length + closed.length).toBe(16);
    expect(closed.length).toBeGreaterThan(0);
    for (const spot of open) expect(spot).not.toContain("tabindex");
    for (const spot of closed) {
      expect(spot).toContain('tabindex="-1"');
      expect(spot).toContain('aria-disabled="true"');
      expect(spot).not.toContain(" disabled");
    }
  });
});
