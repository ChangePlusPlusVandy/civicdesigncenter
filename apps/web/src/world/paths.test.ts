import { describe, expect, it } from "vitest";
import type { GameMap, Plot, Tile } from "@cs/idle";
import { mulberry32 } from "./boids";
import {
  assignRoles,
  buildNavGrid,
  cartGap,
  CART,
  destinations,
  findPath,
  layStreets,
  mainGood,
  nearestNode,
  nextStop,
  nodePoint,
  pathWear,
  replan,
  spawnCart,
  spawnWalker,
  stepWalker,
  updateStreets,
  walkersFor,
  WALKERS_PER_CITY,
  type NavGrid,
  type Stop,
} from "./paths";

// A small map from rows: "." grass, "~" water, "W" woods.
function mapOf(rows: string[]): GameMap {
  const kinds: Record<string, Tile["kind"]> = {
    ".": "grass",
    "~": "water",
    W: "woods",
  };
  return {
    tileAt: (x: number, y: number) => {
      const char = rows[y]?.[x];
      return char === undefined ? undefined : { x, y, kind: kinds[char]! };
    },
  } as unknown as GameMap;
}

const plot: Plot = { x: 0, y: 0, width: 4, height: 4 };
const open4 = mapOf(["....", "....", "....", "...."]);

function stop(id: string, x: number, y: number, more: Partial<Stop> = {}) {
  return {
    id,
    kind: "house",
    x,
    y,
    running: true,
    status: "ok",
    ...more,
  } as Stop;
}

function nodeAt(grid: NavGrid, x: number, y: number): number {
  const node = grid.open.find((n) => {
    const [nx, ny] = nodePoint(grid, n);
    return Math.abs(nx - x) < 1e-9 && Math.abs(ny - y) < 1e-9;
  });
  if (node === undefined) throw new Error(`no walkable node at ${x},${y}`);
  return node;
}

describe("buildNavGrid", () => {
  it("lays a half-tile lattice inside the plot, leaving out the fence line", () => {
    const grid = buildNavGrid(open4, plot, []);
    expect(grid.cols).toBe(7);
    expect(grid.rows).toBe(7);
    expect(grid.open).toHaveLength(49);
    expect(nodePoint(grid, 0)).toEqual([0, 0]);
    expect(nodePoint(grid, 48)).toEqual([3, 3]);
  });

  it("blocks a building's tile centre but keeps the streets around it", () => {
    const grid = buildNavGrid(open4, plot, [stop("a", 1, 1)]);
    const centre = 2 * grid.cols + 2;
    expect(grid.walkable[centre]).toBe(0);
    expect(grid.doors.get("a")).toHaveLength(4);
    for (const door of grid.doors.get("a")!) {
      const [x, y] = nodePoint(grid, door);
      expect(Math.abs(x - 1) + Math.abs(y - 1)).toBeCloseTo(0.5);
    }
  });

  it("never walks on water or through the woods", () => {
    const map = mapOf(["..~.", "..~.", "W...", "...."]);
    const grid = buildNavGrid(map, plot, []);
    for (const node of grid.open) {
      const [x, y] = nodePoint(grid, node);
      for (const tx of [Math.floor(x), Math.ceil(x)]) {
        for (const ty of [Math.floor(y), Math.ceil(y)]) {
          expect(map.tileAt(tx, ty)?.kind).toBe("grass");
        }
      }
    }
  });
});

describe("findPath", () => {
  it("finds the shortest street walk around buildings", () => {
    // A row of buildings across the middle, with a gap on the right.
    const grid = buildNavGrid(open4, plot, [
      stop("a", 0, 2),
      stop("b", 1, 2),
      stop("c", 2, 2),
    ]);
    const from = nodeAt(grid, 0, 1);
    const to = nodeAt(grid, 0, 3);
    const path = findPath(grid, from, to)!;
    expect(path[0]).toBe(from);
    expect(path.at(-1)).toBe(to);
    // Straight through would be 4 steps; the walk steps aside onto the
    // street between the buildings and back: 6.
    expect(path.length - 1).toBe(6);
    for (const node of path) expect(grid.walkable[node]).toBe(1);
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = nodePoint(grid, path[i - 1]!);
      const [bx, by] = nodePoint(grid, path[i]!);
      expect(Math.abs(ax - bx) + Math.abs(ay - by)).toBeCloseTo(0.5);
    }
  });

  it("walks round the river instead of across it", () => {
    const map = mapOf(["..~.", "..~.", "..~.", "...."]);
    const grid = buildNavGrid(map, plot, []);
    const path = findPath(grid, nodeAt(grid, 1, 0), nodeAt(grid, 3, 0))!;
    expect(path).not.toBeNull();
    expect(Math.max(...path.map((n) => nodePoint(grid, n)[1]))).toBe(3);
  });

  it("returns null when there is no way through", () => {
    const map = mapOf(["..~.", "..~.", "..~.", "..~."]);
    const grid = buildNavGrid(map, plot, []);
    expect(findPath(grid, nodeAt(grid, 0, 0), nodeAt(grid, 3, 0))).toBeNull();
  });
});

describe("walkers", () => {
  const stops = [
    stop("hall", 0, 0, { kind: "hall" }),
    stop("home", 3, 3),
    stop("farm", 3, 0, { kind: "farm" }),
  ];

  it("scale with the population, up to a cap", () => {
    expect(walkersFor(0, "high")).toBe(0);
    expect(walkersFor(4, "high")).toBe(2);
    expect(walkersFor(15, "high")).toBe(5);
    expect(walkersFor(400, "high")).toBe(WALKERS_PER_CITY.high);
    expect(walkersFor(400, "low")).toBe(WALKERS_PER_CITY.low);
    expect(walkersFor(9, "high")).toBeGreaterThan(walkersFor(6, "high"));
  });

  it("only visit workplaces that are running", () => {
    const all = [
      ...stops,
      stop("dock", 2, 2, {
        kind: "fishing-dock",
        running: false,
        status: "commons-empty",
      }),
    ];
    expect(destinations(all).map((s) => s.id)).toEqual([
      "hall",
      "home",
      "farm",
    ]);
  });

  it("commute from home to work and back", () => {
    const grid = buildNavGrid(open4, plot, stops);
    const w = spawnWalker(grid, stops, 0, mulberry32(1))!;
    assignRoles(w, 0, stops);
    expect(w.home).toBe("hall");
    expect(w.job).toBe("farm");
    w.target = w.home;
    w.rng = () => 0.5;
    expect(nextStop(w, stops)).toMatchObject({ id: "farm" });
    w.target = w.job;
    w.rng = () => 0.9;
    expect(nextStop(w, stops)).toMatchObject({ id: "hall" });
  });

  it("walk to a building, ease to a stop and wait there", () => {
    const grid = buildNavGrid(open4, plot, stops);
    const w = spawnWalker(grid, stops, 1, mulberry32(3))!;
    expect(w.state).toBe("idle");
    let walked = false;
    let topSpeed = 0;
    for (let t = 0; t < 60; t += 1 / 30) {
      stepWalker(w, grid, stops, 1 / 30);
      if (w.state === "walk") walked = true;
      topSpeed = Math.max(topSpeed, w.speed);
      // Never off the walkable ground.
      const node = nearestNode(grid, w.x, w.y);
      const [nx, ny] = nodePoint(grid, node);
      expect(Math.hypot(nx - w.x, ny - w.y)).toBeLessThanOrEqual(0.36);
    }
    expect(walked).toBe(true);
    expect(topSpeed).toBeGreaterThan(0.1);
    expect(topSpeed).toBeLessThanOrEqual(0.3 + 1e-9);
  });

  it("stop the same place at any frame rate (delta time)", () => {
    const grid = buildNavGrid(open4, plot, stops);
    const run = (frame: number) => {
      const w = spawnWalker(grid, stops, 2, mulberry32(8))!;
      w.wait = 0;
      for (let t = 0; t < 4; t += frame) stepWalker(w, grid, stops, frame);
      return [w.x, w.y];
    };
    const [ax, ay] = run(1 / 60);
    const [bx, by] = run(1 / 20);
    expect(Math.hypot(ax! - bx!, ay! - by!)).toBeLessThan(0.05);
  });

  it("re-plan around a building that goes up in their way", () => {
    const grid = buildNavGrid(open4, plot, stops);
    const w = spawnWalker(grid, stops, 0, mulberry32(5))!;
    for (let i = 0; i < 400 && w.state !== "walk"; i++) {
      stepWalker(w, grid, stops, 1 / 30);
    }
    const more = [...stops, stop("new", 1, 1), stop("new2", 2, 2)];
    const next = buildNavGrid(open4, plot, more);
    replan(w, next, destinations(more));
    for (const node of w.path) expect(next.walkable[node]).toBe(1);
  });
});

describe("carts", () => {
  it("leave more often the more a building made", () => {
    expect(cartGap(0)).toBe(Infinity);
    expect(cartGap(1)).toBe(CART.secondsPerGood);
    expect(cartGap(2)).toBeLessThan(cartGap(1));
    expect(cartGap(100)).toBe(CART.minGap);
    expect(cartGap(0.01)).toBe(CART.maxGap);
  });

  it("carry the good a building made most of", () => {
    expect(mainGood({ food: 1.5 })).toEqual({ good: "food", amount: 1.5 });
    expect(mainGood({ clay: 1, copper: 2 })).toEqual({
      good: "copper",
      amount: 3,
    });
    expect(mainGood({})).toBeNull();
    expect(mainGood({ wood: 0 })).toBeNull();
  });

  it("follow the streets from the building to the hall", () => {
    const stops = [stop("hall", 0, 0, { kind: "hall" }), stop("pit", 3, 3)];
    const grid = buildNavGrid(open4, plot, stops);
    const cart = spawnCart(grid, stops[1]!, stops[0]!, mulberry32(1))!;
    expect(cart.state).toBe("walk");
    for (let t = 0; t < 30 && cart.state === "walk"; t += 1 / 30) {
      stepWalker(cart, grid, stops, 1 / 30);
    }
    expect(cart.state).toBe("idle");
    expect(grid.doors.get("hall")).toContain(cart.node);
    expect(spawnCart(grid, stops[0]!, stops[0]!, mulberry32(1))).toBeNull();
  });
});

describe("pathWear", () => {
  it("wears the streets between buildings, the busiest most", () => {
    const stops = [
      stop("a", 0, 0),
      stop("b", 3, 0),
      stop("c", 0, 3),
      stop("d", 3, 3),
    ];
    const grid = buildNavGrid(open4, plot, stops);
    const wear = pathWear(grid, stops);
    expect(wear.length).toBeGreaterThan(0);
    expect(Math.max(...wear.map((w) => w.amount))).toBe(1);
    for (const { a, b, amount } of wear) {
      expect(amount).toBeGreaterThan(0);
      expect(grid.walkable[a]).toBe(1);
      expect(grid.walkable[b]).toBe(1);
    }
    // The same city always wears the same paths.
    expect(pathWear(grid, stops)).toEqual(wear);
  });
});

describe("updateStreets", () => {
  const hall = stop("hall", 0, 0, { kind: "hall" });
  const farm = stop("farm", 3, 0, { kind: "farm" });
  const mine = stop("mine", 3, 3, { kind: "copper-mine" });
  const city = [hall, farm, mine];

  // A city with one cart half-way from the farm to the hall.
  function withCart() {
    const streets = layStreets(open4, plot, city);
    const cart = spawnCart(streets.grid, farm, hall, mulberry32(1))!;
    for (let t = 0; t < 3; t += 1 / 30)
      stepWalker(cart, streets.grid, streets.stops, 1 / 30);
    streets.carts.push(cart);
    return { streets, cart };
  }

  it("leaves carts on their way when a building only stops running", () => {
    const { streets, cart } = withCart();
    const before = structuredClone({ ...cart, rng: null });
    const { grid } = streets;
    const stopped = { ...mine, running: false, status: "no-workers" } as Stop;
    updateStreets(streets, open4, [hall, farm, stopped]);
    expect(streets.carts).toEqual([cart]);
    expect({ ...cart, rng: null }).toEqual(before);
    expect(streets.grid).toBe(grid);
    // Nobody visits the mine now, so its street isn't worn.
    expect(streets.stops.map((s) => s.id)).toEqual(["hall", "farm"]);
    expect(streets.wear).toEqual(pathWear(grid, [hall, farm]));
  });

  it("sends carts round a building that goes up, still to the hall", () => {
    const { streets, cart } = withCart();
    updateStreets(streets, open4, [...city, stop("new", 1, 1)]);
    expect(streets.carts).toEqual([cart]);
    for (const node of cart.path) expect(streets.grid.walkable[node]).toBe(1);
    for (let t = 0; t < 30 && cart.state === "walk"; t += 1 / 30)
      stepWalker(cart, streets.grid, streets.stops, 1 / 30);
    expect(streets.grid.doors.get("hall")).toContain(cart.node);
  });

  it("takes a cart away when its way is gone", () => {
    const { streets } = withCart();
    updateStreets(streets, open4, [farm, mine]);
    expect(streets.carts).toEqual([]);
  });
});
