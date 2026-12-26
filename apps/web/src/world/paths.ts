// Walkers going about a city: where they can walk, how they find a way
// there, and how they move. Pure, so it is tested without WebGL; Crowds.tsx
// draws it.
//
// The walkable ground is a lattice at half-tile spacing over the city's plot
// (a small stand-in for a navigation mesh). Each tile gives a node at its
// centre, one at the middle of each edge and one at each corner, so the lines
// between tiles act as streets. A node is walkable when every tile it touches
// is open land (not river, not woods), and a tile's centre is not walkable
// while a building stands on it. The plot's outer edge, where the fence
// runs, is left out.

import {
  BUILDINGS,
  type Building,
  type GameMap,
  type Good,
  type Plot,
} from "@cs/idle";
import type { LifeTier, Rng } from "./boids";

export interface NavGrid {
  plot: Plot;
  cols: number;
  rows: number;
  walkable: Uint8Array;
  // Every walkable node, for strolls.
  open: number[];
  // The walkable nodes next to each building's tile, by building id.
  doors: Map<string, number[]>;
}

// What a walker needs to know about a building.
export type Stop = Pick<
  Building,
  "id" | "kind" | "x" | "y" | "running" | "status"
> &
  Partial<Pick<Building, "lastOutput">>;

const OPEN_LAND = new Set(["grass", "clay", "copper"]);

// Lattice index i (1 .. 2·width-1) to the plot columns it touches.
function touching(i: number): number[] {
  return i % 2 === 1 ? [(i - 1) / 2] : [i / 2 - 1, i / 2];
}

export function buildNavGrid(
  map: GameMap,
  plot: Plot,
  buildings: readonly Stop[],
): NavGrid {
  const cols = plot.width * 2 - 1;
  const rows = plot.height * 2 - 1;
  const walkable = new Uint8Array(cols * rows);
  const built = new Set(buildings.map((b) => `${b.x},${b.y}`));
  const open: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let ok = true;
      const centre = c % 2 === 0 && r % 2 === 0;
      for (const tx of touching(c + 1)) {
        for (const ty of touching(r + 1)) {
          const x = plot.x + tx;
          const y = plot.y + ty;
          const tile = map.tileAt(x, y);
          if (!tile || !OPEN_LAND.has(tile.kind)) ok = false;
          if (centre && built.has(`${x},${y}`)) ok = false;
        }
      }
      if (ok) {
        walkable[r * cols + c] = 1;
        open.push(r * cols + c);
      }
    }
  }
  const doors = new Map<string, number[]>();
  for (const b of buildings) {
    const c = (b.x - plot.x) * 2;
    const r = (b.y - plot.y) * 2;
    const found: number[] = [];
    for (const [dc, dr] of [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
    ] as const) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      if (walkable[nr * cols + nc]) found.push(nr * cols + nc);
    }
    if (found.length > 0) doors.set(b.id, found);
  }
  return { plot, cols, rows, walkable, open, doors };
}

// A node's position in grid (tile) coordinates. The separate halves are for
// code that runs every frame, so it makes no garbage.
const nodeX = (grid: NavGrid, node: number) =>
  grid.plot.x + (node % grid.cols) / 2;
const nodeY = (grid: NavGrid, node: number) =>
  grid.plot.y + Math.floor(node / grid.cols) / 2;

export function nodePoint(grid: NavGrid, node: number): [number, number] {
  return [nodeX(grid, node), nodeY(grid, node)];
}

// The walkable node closest to a point, or -1 if none is.
export function nearestNode(grid: NavGrid, x: number, y: number): number {
  let best = -1;
  let bestD = Infinity;
  for (const node of grid.open) {
    const [nx, ny] = nodePoint(grid, node);
    const d = (nx - x) ** 2 + (ny - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = node;
    }
  }
  return best;
}

// The shortest walk between two nodes (A* with a Manhattan estimate, four
// ways from each node), both ends included; null when there is none.
export function findPath(
  grid: NavGrid,
  from: number,
  to: number,
): number[] | null {
  const { cols, rows, walkable } = grid;
  if (!walkable[from] || !walkable[to]) return null;
  if (from === to) return [from];
  const size = cols * rows;
  const cost = new Float64Array(size).fill(Infinity);
  const came = new Int32Array(size).fill(-1);
  const closed = new Uint8Array(size);
  const tc = to % cols;
  const tr = Math.floor(to / cols);
  const estimate = (n: number) =>
    Math.abs((n % cols) - tc) + Math.abs(Math.floor(n / cols) - tr);
  const openList = [from];
  cost[from] = 0;
  while (openList.length > 0) {
    // The lattice has a few dozen nodes, so a scan beats a heap.
    let pick = 0;
    for (let i = 1; i < openList.length; i++) {
      const a = openList[i]!;
      const b = openList[pick]!;
      if (cost[a]! + estimate(a) < cost[b]! + estimate(b)) pick = i;
    }
    const node = openList[pick]!;
    openList.splice(pick, 1);
    if (node === to) break;
    if (closed[node]) continue;
    closed[node] = 1;
    const c = node % cols;
    const r = Math.floor(node / cols);
    for (const [nc, nr] of [
      [c + 1, r],
      [c - 1, r],
      [c, r + 1],
      [c, r - 1],
    ] as const) {
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const next = nr * cols + nc;
      if (!walkable[next] || closed[next]) continue;
      const step = cost[node]! + 1;
      if (step < cost[next]!) {
        cost[next] = step;
        came[next] = node;
        openList.push(next);
      }
    }
  }
  if (came[to] === -1) return null;
  const path = [to];
  for (let n = to; n !== from;) {
    n = came[n]!;
    path.push(n);
  }
  return path.reverse();
}

// Buildings people walk to: homes, parks and the hall, and workplaces that
// ran on the last tick. A workplace that stopped (no workers, an empty
// river or woods, or switched off) gets no visitors.
export function destinations(buildings: readonly Stop[]): Stop[] {
  return buildings.filter(
    (b) => BUILDINGS[b.kind].workers === 0 || (b.running && b.status === "ok"),
  );
}

// Walkers in a city: one for every 3 people, up to a cap, so a growing city
// visibly gets busier and a shrinking one quieter.
export const PEOPLE_PER_WALKER = 3;
export const WALKERS_PER_CITY: Record<LifeTier, number> = { high: 12, low: 5 };

export function walkersFor(population: number, tier: LifeTier): number {
  if (!(population > 0)) return 0;
  return Math.min(
    Math.ceil(population / PEOPLE_PER_WALKER),
    WALKERS_PER_CITY[tier],
  );
}

export const WALK = {
  // Tiles a second, and how fast a walker gets up to speed and slows down.
  speed: 0.3,
  accel: 0.5,
  // How quickly a walker turns to face where it's going (per second).
  turn: 8,
  // Seconds spent at a building before setting off again.
  idleMin: 1.5,
  idleMax: 5,
  // Chance the next walk is a stroll to open ground, not a building.
  stroll: 0.1,
};

export interface Walker {
  state: "walk" | "idle";
  // Grid (tile) coordinates.
  x: number;
  y: number;
  // Facing, as three.js rotation.y: 0 faces +y on the grid (+z in the world).
  heading: number;
  speed: number;
  path: number[];
  // Index in `path` of the node being walked to.
  next: number;
  // The node the walker is at or last passed.
  node: number;
  wait: number;
  // The building being walked to or visited, if any.
  target: string | null;
  // Where this walker lives and works (assignRoles).
  home: string | null;
  job: string | null;
  rng: Rng;
}

// A new walker standing at its home's door (assignRoles), waiting a little
// before it sets off, so a crowd doesn't all leave at once.
export function spawnWalker(
  grid: NavGrid,
  stops: readonly Stop[],
  index: number,
  rng: Rng,
): Walker | null {
  const w: Walker = {
    state: "idle",
    x: 0,
    y: 0,
    heading: rng() * Math.PI * 2,
    speed: 0,
    path: [],
    next: 0,
    node: -1,
    wait: rng() * WALK.idleMax,
    target: null,
    home: null,
    job: null,
    rng,
  };
  assignRoles(w, index, stops);
  const withDoor = stops.filter((s) => grid.doors.has(s.id));
  const stop =
    withDoor.find((s) => s.id === w.home) ??
    withDoor[index % Math.max(withDoor.length, 1)];
  const doorList = stop ? grid.doors.get(stop.id) : undefined;
  const node = doorList
    ? doorList[Math.floor(rng() * doorList.length)]!
    : grid.open[Math.floor(rng() * grid.open.length)];
  if (node === undefined) return null;
  const [x, y] = nodePoint(grid, node);
  w.x = x;
  w.y = y;
  w.node = node;
  w.path = [node];
  if (stop) {
    w.target = stop.id;
    w.heading = faceTowards(x, y, stop.x, stop.y);
  }
  return w;
}

function faceTowards(x: number, y: number, tx: number, ty: number) {
  return Math.atan2(tx - x, ty - y);
}

const isHome = (s: Stop) => s.kind === "house" || s.kind === "hall";
const isErrand = (s: Stop) => s.kind === "park" || s.kind === "hall";
const isJob = (s: Stop) => BUILDINGS[s.kind].workers > 0;

// Gives walker number `index` a home (houses, or the hall) and a job (a
// workplace that is running), shared out in turn, so the walks are commutes
// between real buildings rather than random wandering.
export function assignRoles(w: Walker, index: number, stops: readonly Stop[]) {
  const homes = stops.filter(isHome);
  const jobs = stops.filter(isJob);
  w.home = homes.length > 0 ? homes[index % homes.length]!.id : null;
  w.job = jobs.length > 0 ? jobs[index % jobs.length]!.id : null;
}

// Where a walker goes next: from home to work, from work home (now and then
// by way of a park or the hall), and from anywhere else home. A walker with
// no job runs errands instead; now and then anyone takes a stroll.
export function nextStop(w: Walker, stops: readonly Stop[]): Stop | "stroll" {
  const byId = (id: string | null) => stops.find((s) => s.id === id);
  const home = byId(w.home);
  const job = byId(w.job);
  const errands = stops.filter((s) => isErrand(s) && s.id !== w.target);
  const errand = () =>
    errands.length > 0
      ? errands[Math.floor(w.rng() * errands.length)]!
      : undefined;
  if (w.rng() < WALK.stroll) return "stroll";
  let next: Stop | undefined;
  if (w.target !== null && w.target === w.home) next = job ?? errand();
  else if (w.target !== null && w.target === w.job)
    next = w.rng() < 0.3 ? (errand() ?? home) : home;
  else next = home ?? job;
  return next && next.id !== w.target ? next : "stroll";
}

// Picks where to go next and plans the walk there.
function setOff(w: Walker, grid: NavGrid, stops: readonly Stop[]) {
  const next = nextStop(w, stops);
  let goal: number | undefined;
  let target: string | null = null;
  const doorList = next === "stroll" ? undefined : grid.doors.get(next.id);
  if (next !== "stroll" && doorList) {
    goal = doorList[Math.floor(w.rng() * doorList.length)];
    target = next.id;
  } else if (grid.open.length > 0) {
    goal = grid.open[Math.floor(w.rng() * grid.open.length)];
  }
  const path = goal === undefined ? null : findPath(grid, w.node, goal);
  if (!path || path.length < 2) {
    // Nowhere to go from here: wait and try again.
    w.wait = WALK.idleMin;
    return;
  }
  w.state = "walk";
  w.path = path;
  // Off the lattice (a building went up where it stood): back onto it first.
  const [sx, sy] = nodePoint(grid, path[0]!);
  w.next = Math.hypot(sx - w.x, sy - w.y) > 1e-3 ? 0 : 1;
  w.target = target;
}

// Moves a walker on by `dt` seconds: walk the path, easing up to speed and
// slowing to a stop at the end, then wait at the building and set off again.
export function stepWalker(
  w: Walker,
  grid: NavGrid,
  stops: readonly Stop[],
  dt: number,
) {
  if (!(dt > 0)) return;
  if (w.state === "idle") {
    w.wait -= dt;
    if (w.wait <= 0) setOff(w, grid, stops);
    return;
  }

  // What's left of the walk: to the next node, then 0.5 a node after it.
  const at = w.path[w.next]!;
  const toNext = Math.hypot(nodeX(grid, at) - w.x, nodeY(grid, at) - w.y);
  const left = toNext + (w.path.length - 1 - w.next) * 0.5;
  // Never faster than it could still stop in, so it eases to a halt.
  const goal = Math.min(WALK.speed, Math.sqrt(2 * WALK.accel * left));
  const change = WALK.accel * dt;
  w.speed += Math.min(Math.max(goal - w.speed, -change * 2), change);
  // A little speed always, so a walker never stalls just short of a node.
  let travel = Math.max(w.speed, 0.02) * dt;

  while (travel > 0 && w.state === "walk") {
    const tx = nodeX(grid, w.path[w.next]!);
    const ty = nodeY(grid, w.path[w.next]!);
    const dx = tx - w.x;
    const dy = ty - w.y;
    const d = Math.hypot(dx, dy);
    if (d > 1e-6) {
      const want = Math.atan2(dx, dy);
      w.heading = turnTowards(w.heading, want, 1 - Math.exp(-WALK.turn * dt));
    }
    if (travel < d) {
      w.x += (dx / d) * travel;
      w.y += (dy / d) * travel;
      travel = 0;
    } else {
      w.x = tx;
      w.y = ty;
      travel -= d;
      w.node = w.path[w.next]!;
      w.next++;
      if (w.next >= w.path.length) arrive(w, stops);
    }
  }
}

function arrive(w: Walker, stops: readonly Stop[]) {
  w.state = "idle";
  w.speed = 0;
  w.wait = WALK.idleMin + w.rng() * (WALK.idleMax - WALK.idleMin);
  const stop = stops.find((s) => s.id === w.target);
  if (stop) w.heading = faceTowards(w.x, w.y, stop.x, stop.y);
}

// Turns `from` toward `to` by share `k` of the way, the short way round.
export function turnTowards(from: number, to: number, k: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return from + diff * k;
}

// After the city changes (a building goes up or comes down), puts a walker
// back on the new lattice and re-plans its walk.
export function replan(w: Walker, grid: NavGrid, stops: readonly Stop[]) {
  const node = nearestNode(grid, w.x, w.y);
  if (node === -1) return;
  w.node = node;
  if (w.state !== "walk") return;
  const goal = w.path[w.path.length - 1]!;
  const stillThere =
    w.target === null
      ? grid.walkable[goal] === 1
      : stops.some((s) => s.id === w.target) &&
        (grid.doors.get(w.target)?.includes(goal) ?? false);
  const path = stillThere ? findPath(grid, node, goal) : null;
  if (path && path.length >= 1) {
    w.path = path;
    w.next = 0;
  } else {
    w.state = "idle";
    w.speed = 0;
    w.wait = WALK.idleMin;
  }
}

// Goods on their way to the town hall: a cart leaves a building that
// produced on the last tick, more often the more it made, and wheels along
// the streets to the hall. Carts move like walkers (stepWalker) and are gone
// when they arrive.
export const CART = {
  // Seconds between carts for a building making 1 good a tick.
  secondsPerGood: 7,
  minGap: 3,
  maxGap: 20,
};
export const CARTS_PER_CITY: Record<LifeTier, number> = { high: 6, low: 3 };

// Seconds between carts from a building that made `amount` goods on the
// last tick; Infinity when it made none.
export function cartGap(amount: number): number {
  if (!(amount > 0)) return Infinity;
  return Math.min(
    Math.max(CART.secondsPerGood / amount, CART.minGap),
    CART.maxGap,
  );
}

// The good a building made most of on the last tick, and how much of
// everything it made.
export function mainGood(
  output: Partial<Record<Good, number>> | undefined,
): { good: Good; amount: number } | null {
  let good: Good | null = null;
  let most = 0;
  let amount = 0;
  for (const [g, n] of Object.entries(output ?? {}) as [Good, number][]) {
    if (!(n > 0)) continue;
    amount += n;
    if (n > most) {
      most = n;
      good = g;
    }
  }
  return good ? { good, amount } : null;
}

// A cart setting off from one building's door to another's, or null when
// there is no way between them.
export function spawnCart(
  grid: NavGrid,
  from: Stop,
  to: Stop,
  rng: Rng,
): Walker | null {
  const start = grid.doors.get(from.id)?.[0];
  const end = grid.doors.get(to.id)?.[0];
  if (start === undefined || end === undefined || from.id === to.id) {
    return null;
  }
  const path = findPath(grid, start, end);
  if (!path || path.length < 2) return null;
  const [x, y] = nodePoint(grid, start);
  const [nx, ny] = nodePoint(grid, path[1]!);
  return {
    state: "walk",
    x,
    y,
    heading: Math.atan2(nx - x, ny - y),
    speed: 0,
    path,
    next: 1,
    node: start,
    wait: 0,
    target: to.id,
    home: null,
    job: null,
    rng,
  };
}

// A worn footpath: a street segment between two lattice nodes, and how
// worn it is (0..1, the busiest segment being 1).
export interface Wear {
  a: number;
  b: number;
  amount: number;
}

// Which streets are walked most: every pair of buildings people walk
// between, by their shortest walk. Worked out from the city alone, so it is
// the same on every device.
export function pathWear(grid: NavGrid, stops: readonly Stop[]): Wear[] {
  const doors = stops
    .map((s) => grid.doors.get(s.id)?.[0])
    .filter((d): d is number => d !== undefined);
  const counts = new Map<number, number>();
  const size = grid.cols * grid.rows;
  for (let i = 0; i < doors.length; i++) {
    for (let j = i + 1; j < doors.length; j++) {
      const path = findPath(grid, doors[i]!, doors[j]!);
      if (!path) continue;
      for (let k = 1; k < path.length; k++) {
        const a = Math.min(path[k - 1]!, path[k]!);
        const b = Math.max(path[k - 1]!, path[k]!);
        counts.set(a * size + b, (counts.get(a * size + b) ?? 0) + 1);
      }
    }
  }
  const most = Math.max(0, ...counts.values());
  return [...counts].map(([key, n]) => ({
    a: Math.floor(key / size),
    b: key % size,
    amount: n / most,
  }));
}

// One city's streets and what moves along them.
export interface Streets {
  // What stood where when `grid` was laid, and which buildings `wear`
  // counted.
  layout: string;
  visited: string;
  grid: NavGrid;
  stops: Stop[];
  walkers: Walker[];
  carts: Walker[];
  wear: Wear[];
}

const layoutOf = (buildings: readonly Stop[]) =>
  buildings.map((b) => `${b.id}:${b.x},${b.y}`).join("|");
const visitedOf = (stops: readonly Stop[]) => stops.map((s) => s.id).join("|");

export function layStreets(
  map: GameMap,
  plot: Plot,
  buildings: readonly Stop[],
): Streets {
  const grid = buildNavGrid(map, plot, buildings);
  const stops = destinations(buildings);
  return {
    layout: layoutOf(buildings),
    visited: visitedOf(stops),
    grid,
    stops,
    walkers: [],
    carts: [],
    wear: pathWear(grid, stops),
  };
}

// Brings a city's streets up to date. Only a building that goes up or comes
// down changes where people can walk, so only then do walkers and carts find
// a new way; a building that stops or starts leaves them be.
export function updateStreets(
  streets: Streets,
  map: GameMap,
  buildings: readonly Stop[],
) {
  // Output changes every tick, so the stops are always fresh.
  const stops = destinations(buildings);
  const layout = layoutOf(buildings);
  const visited = visitedOf(stops);
  const relaid = layout !== streets.layout;
  const rewear = relaid || visited !== streets.visited;
  streets.stops = stops;
  streets.layout = layout;
  streets.visited = visited;
  if (relaid) {
    streets.grid = buildNavGrid(map, streets.grid.plot, buildings);
    for (const w of streets.walkers) replan(w, streets.grid, stops);
    for (const cart of streets.carts) replan(cart, streets.grid, stops);
    clearArrived(streets.carts);
  }
  if (rewear) streets.wear = pathWear(streets.grid, stops);
}

// Takes away carts that have arrived and unloaded, or have no way left. In
// place, because it runs every frame.
export function clearArrived(carts: Walker[]) {
  let kept = 0;
  for (const cart of carts) {
    if (cart.state === "walk") carts[kept++] = cart;
  }
  carts.length = kept;
}
