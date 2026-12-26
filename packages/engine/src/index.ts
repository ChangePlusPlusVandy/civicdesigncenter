// Pure, deterministic game rules. No I/O, no Math.random, no Date.now.
// See docs/ARCHITECTURE.md.

export const ENGINE_VERSION = "0.0.0";

export { applyEvent } from "./apply.ts";
export { resourcesExhausted } from "./end.ts";
export { RULES } from "./permissions.ts";
export { reduce } from "./reduce.ts";
export { replay } from "./replay.ts";
export { forecast, project } from "./project.ts";
export { buildingDef, mapOf, placementError, usableFeatures } from "./build.ts";
export { adjacentCities } from "./resolve.ts";
export { wealthOf } from "./wealth.ts";
export { cityHistory, publicHistory } from "./history.ts";
export type { CityRound, PublicRound } from "./history.ts";
export type {
  ProjectorProjection,
  Projection,
  TeacherProjection,
  TeamProjection,
} from "./project.ts";
export { createInitialState } from "./state.ts";
export { nextFloat, nextInt, nextUint32, pick, seedRng } from "./rng.ts";
export type { RngState } from "./rng.ts";
export type * from "./types.ts";
export {
  adjacentFeatureIds,
  buildMap,
  inBounds,
  isOnPlot,
  isVisibleTo,
  neighbours,
  tileAt,
  visibleTiles,
} from "./map.ts";
export type { GameMap, Pos, Tile } from "./map.ts";
