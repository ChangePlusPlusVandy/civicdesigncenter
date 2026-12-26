import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { KeyboardEvent } from "react";
import { createGame, getMap, project, type Building } from "@cs/idle";
import { describeBuilding, moveRow, returnIndex, spotAt } from "../myBuildings";
import { MyBuildings } from "./MyBuildings";

// The green city on the classic map, with buildings put on its plot.
function cityWith(buildings: Building[]) {
  const game = project(
    createGame(2),
    { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
    1,
    [],
  );
  const city = game.myCity;
  if (!city) throw new Error("no city");
  return { game, map: getMap(game.mapId), city: { ...city, buildings } };
}

function building(
  id: string,
  kind: Building["kind"],
  column: number,
  extra: Partial<Building> = {},
): Building {
  const { plot } = getMap("classic").cityInfo("green");
  return {
    id,
    kind,
    x: plot.x + column - 1,
    y: plot.y,
    level: 1,
    running: true,
    status: "ok",
    lastOutput: {},
    ...extra,
  };
}

describe("describeBuilding", () => {
  it("names the building, its level, its state and its spot", () => {
    const farm = building("b1", "farm", 3, { level: 2 });
    const { map, city } = cityWith([farm]);
    expect(describeBuilding(map, city, farm)).toMatchObject({
      name: "Farm",
      level: 2,
      state: "Working",
      ok: true,
      place: "Row 1, column 3",
      label: "Farm, level 2, working, Row 1, column 3",
    });
  });

  it("says when a building is stopped or short of workers", () => {
    const stopped = building("b1", "farm", 1, {
      running: false,
      status: "stopped",
    });
    const idle = building("b2", "farm", 2, { status: "no-workers" });
    const { map, city } = cityWith([stopped, idle]);
    expect(describeBuilding(map, city, stopped)).toMatchObject({
      state: "Stopped",
      ok: false,
    });
    expect(describeBuilding(map, city, idle).label).toBe(
      "Farm, level 1, needs workers, Row 1, column 2",
    );
  });

  it("leaves out levels for the town hall and states for houses", () => {
    const hall = building("h", "hall", 1);
    const houses = building("b1", "house", 2);
    const { map, city } = cityWith([hall, houses]);
    expect(describeBuilding(map, city, hall)).toMatchObject({
      level: null,
      state: null,
      label: "Town Hall, Row 1, column 1",
    });
    expect(describeBuilding(map, city, houses).label).toBe(
      "Houses, level 1, Row 1, column 2",
    );
  });
});

describe("returnIndex", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("finds the building that opened the details", () => {
    expect(returnIndex(list, { id: "c", index: 0 })).toBe(2);
  });

  it("falls back to the row in its place when it was removed", () => {
    expect(returnIndex(list, { id: "gone", index: 1 })).toBe(1);
    expect(returnIndex(list, { id: "gone", index: 3 })).toBe(2);
    expect(returnIndex([], { id: "gone", index: 0 })).toBe(-1);
  });
});

// Placing a building from the spot picker opens its details; closing them
// returns focus to its row (REQ-106).
describe("spotAt", () => {
  const list = [
    { id: "a", x: 1, y: 1 },
    { id: "b", x: 2, y: 1 },
  ];

  it("finds the row of the building just placed", () => {
    const spot = spotAt(list, { x: 2, y: 1 });
    expect(spot).toEqual({ id: "b", index: 1 });
    expect(returnIndex(list, spot)).toBe(1);
  });

  it("points at the heading when nothing stands there any more", () => {
    const spot = spotAt(list, { x: 5, y: 5 });
    expect(returnIndex(list, spot)).toBe(-1);
  });
});

// Three rows in a list, with one focused (REQ-106).
function rows(focusedIndex: number) {
  const focused: number[] = [];
  const list = { querySelectorAll: () => items };
  const items = [0, 1, 2].map((i) => ({
    focus: () => focused.push(i),
    closest: () => list,
  }));
  return { row: items[focusedIndex]!, focused };
}

function keydown(key: string, target: unknown) {
  let prevented = false;
  const event = {
    key,
    currentTarget: target,
    preventDefault: () => {
      prevented = true;
    },
  } as unknown as KeyboardEvent<HTMLElement>;
  return { event, prevented: () => prevented };
}

describe("moveRow", () => {
  it("moves focus down and up with the arrow keys", () => {
    const down = rows(1);
    const key = keydown("ArrowDown", down.row);
    moveRow(key.event);
    expect(down.focused).toEqual([2]);
    expect(key.prevented()).toBe(true);

    const up = rows(1);
    moveRow(keydown("ArrowUp", up.row).event);
    expect(up.focused).toEqual([0]);
  });

  it("stops at the ends and jumps to them with Home and End", () => {
    const last = rows(2);
    moveRow(keydown("ArrowDown", last.row).event);
    expect(last.focused).toEqual([]);

    const home = rows(2);
    moveRow(keydown("Home", home.row).event);
    expect(home.focused).toEqual([0]);

    const end = rows(0);
    moveRow(keydown("End", end.row).event);
    expect(end.focused).toEqual([2]);
  });

  it("leaves Enter, Space and Tab to the browser", () => {
    for (const name of ["Enter", " ", "Tab"]) {
      const list = rows(1);
      const key = keydown(name, list.row);
      moveRow(key.event);
      expect(list.focused).toEqual([]);
      expect(key.prevented()).toBe(false);
    }
  });
});

const count = (html: string, part: string) => html.split(part).length - 1;

function render(buildings: Parameters<typeof cityWith>[0]) {
  const { map, city } = cityWith(buildings);
  return renderToStaticMarkup(
    <MyBuildings
      map={map}
      city={city}
      returnTo={null}
      onReturned={() => {}}
      onOpen={() => {}}
    />,
  );
}

describe("MyBuildings", () => {
  it("lists every building as a named button, one Tab stop (REQ-106)", () => {
    const html = render([
      building("h", "hall", 1),
      building("b1", "farm", 2, { level: 3 }),
      building("b2", "lumber-camp", 3, { running: false, status: "stopped" }),
    ]);
    expect(html).toContain('aria-labelledby="my-buildings"');
    expect(html).toContain(">Your buildings</h3>");
    expect(count(html, "data-building-row")).toBe(3);
    expect(count(html, 'tabindex="0"')).toBe(1);
    expect(count(html, 'tabindex="-1"')).toBe(3); // two rows and the heading
    expect(html).toContain('aria-label="Town Hall, Row 1, column 1"');
    expect(html).toContain(
      'aria-label="Farm, level 3, working, Row 1, column 2"',
    );
    expect(html).toContain(
      'aria-label="Lumber Camp, level 1, stopped, Row 1, column 3"',
    );
  });

  it("makes rows at least 44 px tall for touch screens", () => {
    const html = render([building("b1", "farm", 1)]);
    expect(html).toMatch(/<button[^>]*class="[^"]*\bmin-h-11\b/);
  });

  it("says when nothing is built", () => {
    const html = render([]);
    expect(html).toContain("Nothing built yet.");
    expect(html).not.toContain("<ul");
  });
});
