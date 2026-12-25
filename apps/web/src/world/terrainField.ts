// The ground's shape and colour, worked out once per map from seeded noise.
// Pure: no WebGL, so it is unit tested. Tile kinds and positions come from
// the map and are never changed; noise only shapes what lies between tile
// centres, and every city plot and the skyline stay perfectly flat at y = 0
// so buildings, fences and markers sit where they always did.

import { Color } from "three";
import { MAP_HEIGHT, MAP_WIDTH, type GameMap, type TileKind } from "@cs/idle";
import { createNoise2D, fbm, seedFrom, type Noise2D } from "./noise";

// Quads per tile side.
export const SUBDIVISIONS = 4;
// Height of the water's surface; land tile tops sit at 0.
export const WATER_LEVEL = -0.14;
// The river bed under the middle of a water tile.
export const RIVER_BED = -0.42;
// Where the island's earth sides end.
const SKIRT_BOTTOM = -0.55;

const COLS = MAP_WIDTH * SUBDIVISIONS;
const ROWS = MAP_HEIGHT * SUBDIVISIONS;

export interface TerrainData {
  seed: number;
  // The seeded noise the terrain was made from.
  noise: Noise2D;
  // Land, as non-indexed triangles (x, y, z per vertex) with linear RGB
  // colours, one colour per triangle for the flat-shaded look.
  positions: Float32Array;
  colors: Float32Array;
  // The water's surface and its sides at the island's edge, as triangles.
  water: Float32Array;
  // Ground height at a world position.
  heightAt(x: number, z: number): number;
  // The highest ground on tile (x, y), in grid coordinates: where something
  // as wide as the tile must stand so no hill pokes through it.
  tileTop(x: number, y: number): number;
  // 1 on a city plot or the skyline, fading to 0 just outside it.
  flatness(x: number, z: number): number;
}

// How much the ground may rise and fall on each kind of tile.
const RELIEF: Record<TileKind, number> = {
  grass: 0.08,
  woods: 0.16,
  clay: 0.1,
  copper: 0.1,
  water: 0.08,
  downtown: 0,
};

// How far a plot's light and dark tiles are from its middle shade.
const CHECKER = 0.05;

const color = (hex: string) => new Color(hex);
const GROUND: Record<TileKind, Color> = {
  grass: color("#8dbb5a"),
  woods: color("#5e8c3c"),
  clay: color("#c48a5c"),
  copper: color("#9b9479"),
  water: color("#d8c693"),
  downtown: color("#b7b2a6"),
};
const LUSH = color("#78a94a");
const DRY = color("#b4b565");
const WOODS_DARK = color("#4c7a32");
const SAND = color("#d8c693");
const WET_SAND = color("#a8996c");
const MUD = color("#6f6a4c");
const ROCK = color("#8e8778");
const SOIL = color("#8b6a48");
const SOIL_DARK = color("#6d5137");

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
}

// A deterministic value in [0, 1) for integer coordinates.
function hash3(a: number, b: number, c: number): number {
  let h = Math.imul(a, 0x27d4eb2d) ^ Math.imul(b, 0x165667b1) ^ c;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

// Grid coordinates (u, v): tile (x, y) is centred on (x, y) and covers half a
// tile either side. World x = u - (MAP_WIDTH - 1) / 2.
const toGrid = (x: number, z: number): [number, number] => [
  x + (MAP_WIDTH - 1) / 2,
  z + (MAP_HEIGHT - 1) / 2,
];

class Field {
  readonly noise: Noise2D;
  private readonly flatRects: Rect[];
  private readonly land: Float32Array;
  private readonly relief: Float32Array;

  constructor(
    readonly map: GameMap,
    readonly seed: number,
  ) {
    this.noise = createNoise2D(seed);
    this.land = new Float32Array(MAP_WIDTH * MAP_HEIGHT);
    this.relief = new Float32Array(MAP_WIDTH * MAP_HEIGHT);
    for (const tile of map.tiles) {
      const index = tile.y * MAP_WIDTH + tile.x;
      this.land[index] = tile.kind === "water" ? 0 : 1;
      this.relief[index] = RELIEF[tile.kind];
    }
    const rect = (x: number, y: number, width: number, height: number) => ({
      x0: x - 0.5,
      y0: y - 0.5,
      x1: x + width - 0.5,
      y1: y + height - 0.5,
    });
    this.flatRects = [
      ...map.cities.map(({ plot }) =>
        rect(plot.x, plot.y, plot.width, plot.height),
      ),
      // Landmarks on land (the skyline); the bridge stands over water.
      ...map.landmarks
        .filter((landmark) => landmark.kind !== "bridge")
        .map((landmark) =>
          rect(landmark.x, landmark.y, landmark.width, landmark.height),
        ),
    ];
  }

  // Tile values blended between tile centres.
  private blend(values: Float32Array, u: number, v: number): number {
    const cu = Math.min(Math.max(u, 0), MAP_WIDTH - 1);
    const cv = Math.min(Math.max(v, 0), MAP_HEIGHT - 1);
    const i = Math.min(Math.floor(cu), MAP_WIDTH - 2);
    const j = Math.min(Math.floor(cv), MAP_HEIGHT - 2);
    const fu = cu - i;
    const fv = cv - j;
    const at = (x: number, y: number) => values[y * MAP_WIDTH + x]!;
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * fu;
    const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fu;
    return top + (bottom - top) * fv;
  }

  flatness(u: number, v: number): number {
    let flat = 0;
    for (const r of this.flatRects) {
      const dx = Math.max(r.x0 - u, 0, u - r.x1);
      const dy = Math.max(r.y0 - v, 0, v - r.y1);
      if (dx >= 0.35 || dy >= 0.35) continue;
      flat = Math.max(
        flat,
        1 - smoothstep(0, 0.35, Math.sqrt(dx * dx + dy * dy)),
      );
      if (flat === 1) break;
    }
    return flat;
  }

  // 1 on land, 0 over water, with a noisy shoreline between them. Tile
  // centres are never moved across the line: the noise is under half a tile.
  landness(u: number, v: number): number {
    return (
      this.blend(this.land, u, v) +
      0.26 * fbm(this.noise, u * 0.8 + 11.3, v * 0.8 + 3.7, 2)
    );
  }

  height(u: number, v: number): number {
    const shore = smoothstep(0.38, 0.68, this.landness(u, v));
    let bump =
      this.blend(this.relief, u, v) * fbm(this.noise, u * 0.45, v * 0.45, 4);
    // Hills stay low so tile markers aren't buried; dips never reach water.
    bump = bump > 0 ? bump * 0.7 : Math.max(bump, -0.09);
    // The island's rim rolls off a little.
    const edge = Math.min(
      u + 0.5,
      MAP_WIDTH - 0.5 - u,
      v + 0.5,
      MAP_HEIGHT - 0.5 - v,
    );
    bump -= (1 - smoothstep(0, 0.3, edge)) * 0.06;
    const h = RIVER_BED + (bump - RIVER_BED) * shore;
    const flat = this.flatness(u, v);
    return flat >= 1 ? 0 : h * (1 - flat);
  }

  faceColor(u: number, v: number, h: number, up: number, out: Color): Color {
    const { map, noise } = this;
    const flat = this.flatness(u, v);
    if (h < WATER_LEVEL) {
      const depth = smoothstep(WATER_LEVEL, RIVER_BED, h);
      return out.copy(WET_SAND).lerp(MUD, depth);
    }
    // Borders between kinds wander a little, except on flat ground.
    const wander = flat > 0 ? 0 : 0.16;
    const tx = Math.round(u + wander * noise(u * 1.9 + 40, v * 1.9 - 7));
    const ty = Math.round(v + wander * noise(u * 1.9 - 13, v * 1.9 + 29));
    const tile = map.tileAt(
      Math.min(Math.max(tx, 0), MAP_WIDTH - 1),
      Math.min(Math.max(ty, 0), MAP_HEIGHT - 1),
    );
    const kind = tile?.kind ?? "grass";
    out.copy(GROUND[kind]);
    if (kind === "grass") {
      const patch = fbm(noise, u * 0.3 + 5.1, v * 0.3 + 9.4, 2);
      out.lerp(LUSH, Math.max(-patch, 0) * 0.8 * (1 - flat));
      out.lerp(DRY, smoothstep(0.2, 0.6, patch) * 0.55 * (1 - flat));
    } else if (kind === "woods") {
      out.lerp(WOODS_DARK, (noise(u * 0.7 + 2, v * 0.7 - 5) + 1) * 0.35);
    }
    const city = tile && flat >= 1 ? map.cityAt(tile.x, tile.y) : undefined;
    if (city && tile) {
      out.lerp(SCRATCH.set(city.color), 0.12).offsetHSL(0, -0.05, 0.05);
      // Light and dark tiles like a chessboard, so students can count them.
      out.multiplyScalar((tile.x + tile.y) % 2 ? 1 + CHECKER : 1 - CHECKER);
    }
    // Rock shows on slopes, sand along the water.
    out.lerp(ROCK, smoothstep(0.05, 0.2, 1 - up) * 0.7);
    out.lerp(SAND, 1 - smoothstep(WATER_LEVEL + 0.01, WATER_LEVEL + 0.09, h));
    return out;
  }
}

const SCRATCH = new Color();

function buildTerrain(map: GameMap, seed: number): TerrainData {
  const field = new Field(map, seed);
  const stride = COLS + 1;
  const heights = new Float32Array(stride * (ROWS + 1));
  const xs = new Float32Array(heights.length);
  const zs = new Float32Array(heights.length);
  for (let j = 0; j <= ROWS; j++) {
    for (let i = 0; i <= COLS; i++) {
      const u = -0.5 + i / SUBDIVISIONS;
      const v = -0.5 + j / SUBDIVISIONS;
      const k = j * stride + i;
      heights[k] = field.height(u, v);
      // Uneven ground gets slightly uneven facets; flat pads and the
      // island's edge stay on the grid.
      const edge = i === 0 || j === 0 || i === COLS || j === ROWS;
      const wobble = edge || field.flatness(u, v) > 0 ? 0 : 0.045;
      xs[k] = u - (MAP_WIDTH - 1) / 2 + (hash3(i, j, seed) - 0.5) * 2 * wobble;
      zs[k] = v - (MAP_HEIGHT - 1) / 2 + (hash3(j, i, seed) - 0.5) * 2 * wobble;
    }
  }

  const skirtQuads = 2 * (COLS + ROWS);
  const triangles = COLS * ROWS * 2 + skirtQuads * 2;
  const positions = new Float32Array(triangles * 9);
  const colors = new Float32Array(triangles * 9);
  let p = 0;
  const shade = new Color();

  function pushTriangle(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    tint: Color,
  ) {
    const at = [ax, ay, az, bx, by, bz, cx, cy, cz] as const;
    for (let n = 0; n < 9; n++) positions[p + n] = at[n]!;
    for (let n = 0; n < 9; n += 3) {
      colors[p + n] = tint.r;
      colors[p + n + 1] = tint.g;
      colors[p + n + 2] = tint.b;
    }
    p += 9;
  }

  function face(a: number, b: number, c: number, faceIndex: number) {
    const ax = xs[a]!;
    const ay = heights[a]!;
    const az = zs[a]!;
    const bx = xs[b]!;
    const by = heights[b]!;
    const bz = zs[b]!;
    const cx = xs[c]!;
    const cy = heights[c]!;
    const cz = zs[c]!;
    // Upward part of the unit normal: 1 on level ground.
    const e1x = bx - ax;
    const e1y = by - ay;
    const e1z = bz - az;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const e2z = cz - az;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const up = Math.abs(ny) / Math.sqrt(nx * nx + ny * ny + nz * nz);
    const [u, v] = toGrid((ax + bx + cx) / 3, (az + bz + cz) / 3);
    field.faceColor(u, v, (ay + by + cy) / 3, up, shade);
    // Rough ground varies a little; plots stay even, so their tiles show.
    if (field.flatness(u, v) < 1)
      shade.multiplyScalar(1 + (hash3(faceIndex, 7, seed) - 0.5) * 0.07);
    pushTriangle(ax, ay, az, bx, by, bz, cx, cy, cz, shade);
  }

  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const a = j * stride + i;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      const q = (j * COLS + i) * 2;
      // Counter-clockwise from above, so faces point up.
      if (hash3(i, j, seed ^ 0x5bd1e995) < 0.5) {
        face(a, c, b, q);
        face(b, c, d, q + 1);
      } else {
        face(a, c, d, q);
        face(a, d, b, q + 1);
      }
    }
  }

  // The island's earth sides, facing outward.
  const sides: [number, number][] = [];
  for (let i = 0; i < COLS; i++) {
    sides.push([i, i + 1]); // north edge
    sides.push([ROWS * stride + i + 1, ROWS * stride + i]); // south
  }
  for (let j = 0; j < ROWS; j++) {
    sides.push([(j + 1) * stride, j * stride]); // west
    sides.push([j * stride + COLS, (j + 1) * stride + COLS]); // east
  }
  for (const [s, e] of sides) {
    const sx = xs[s]!;
    const sz = zs[s]!;
    const ex = xs[e]!;
    const ez = zs[e]!;
    const sh = heights[s]!;
    const eh = heights[e]!;
    shade.copy(SOIL).lerp(SOIL_DARK, hash3(s, e, seed) * 0.35);
    // Each edge is listed with the land on its right, seen from above, so
    // these triangles face out.
    pushTriangle(sx, sh, sz, ex, eh, ez, sx, SKIRT_BOTTOM, sz, shade);
    pushTriangle(ex, eh, ez, ex, SKIRT_BOTTOM, ez, sx, SKIRT_BOTTOM, sz, shade);
  }

  const water = waterSurface(heights, stride);

  function heightAt(x: number, z: number): number {
    const fi = Math.min(Math.max((x + MAP_WIDTH / 2) * SUBDIVISIONS, 0), COLS);
    const fj = Math.min(Math.max((z + MAP_HEIGHT / 2) * SUBDIVISIONS, 0), ROWS);
    const i = Math.min(Math.floor(fi), COLS - 1);
    const j = Math.min(Math.floor(fj), ROWS - 1);
    const du = fi - i;
    const dv = fj - j;
    const at = (a: number, b: number) => heights[b * stride + a]!;
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * du;
    const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * du;
    return top + (bottom - top) * dv;
  }

  function tileTop(x: number, y: number): number {
    let top = -Infinity;
    for (let j = y * SUBDIVISIONS; j <= (y + 1) * SUBDIVISIONS; j++)
      for (let i = x * SUBDIVISIONS; i <= (x + 1) * SUBDIVISIONS; i++)
        top = Math.max(top, heights[j * stride + i]!);
    return top;
  }

  return {
    seed,
    noise: field.noise,
    positions,
    colors,
    water,
    heightAt,
    tileTop,
    flatness: (x, z) => field.flatness(...toGrid(x, z)),
  };
}

// A flat sheet at WATER_LEVEL over every quad where the ground dips below
// it; the land pokes through along the shore. Where the river meets the
// island's edge, a side wall closes it off.
function waterSurface(heights: Float32Array, stride: number): Float32Array {
  const out: number[] = [];
  const y = WATER_LEVEL;
  const x = (i: number) => i / SUBDIVISIONS - MAP_WIDTH / 2;
  const z = (j: number) => j / SUBDIVISIONS - MAP_HEIGHT / 2;
  const wet = (i: number, j: number) =>
    i >= 0 &&
    j >= 0 &&
    i < COLS &&
    j < ROWS &&
    Math.min(
      heights[j * stride + i]!,
      heights[j * stride + i + 1]!,
      heights[(j + 1) * stride + i]!,
      heights[(j + 1) * stride + i + 1]!,
    ) < WATER_LEVEL;
  const bottom = RIVER_BED - 0.02;
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      if (!wet(i, j)) continue;
      const x0 = x(i);
      const x1 = x(i + 1);
      const z0 = z(j);
      const z1 = z(j + 1);
      out.push(x0, y, z0, x0, y, z1, x1, y, z0);
      out.push(x1, y, z0, x0, y, z1, x1, y, z1);
      if (j === 0)
        out.push(
          x0,
          y,
          z0,
          x1,
          y,
          z0,
          x0,
          bottom,
          z0,
          x1,
          y,
          z0,
          x1,
          bottom,
          z0,
          x0,
          bottom,
          z0,
        );
      if (j === ROWS - 1)
        out.push(
          x1,
          y,
          z1,
          x0,
          y,
          z1,
          x1,
          bottom,
          z1,
          x0,
          y,
          z1,
          x0,
          bottom,
          z1,
          x1,
          bottom,
          z1,
        );
      if (i === 0)
        out.push(
          x0,
          y,
          z1,
          x0,
          y,
          z0,
          x0,
          bottom,
          z1,
          x0,
          y,
          z0,
          x0,
          bottom,
          z0,
          x0,
          bottom,
          z1,
        );
      if (i === COLS - 1)
        out.push(
          x1,
          y,
          z0,
          x1,
          y,
          z1,
          x1,
          bottom,
          z0,
          x1,
          y,
          z1,
          x1,
          bottom,
          z1,
          x1,
          bottom,
          z0,
        );
    }
  }
  return new Float32Array(out);
}

const cache = new WeakMap<GameMap, TerrainData>();

// The terrain for a map, seeded by its id so it's the same on every device.
export function terrainOf(map: GameMap): TerrainData {
  let terrain = cache.get(map);
  if (!terrain) {
    terrain = buildTerrain(map, seedFrom(map.id));
    cache.set(map, terrain);
  }
  return terrain;
}

// Exposed for tests: the same map with a chosen seed.
export function terrainWithSeed(map: GameMap, seed: number): TerrainData {
  return buildTerrain(map, seed);
}
