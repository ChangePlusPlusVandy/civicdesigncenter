// @cs/idle: the idle-builder prototype's rules. Pure and deterministic, no
// I/O. See docs/IDLE-PROTOTYPE.md.

export * from "./catalog.ts";
export * from "./content.ts";
export * from "./economy.ts";
export * from "./land.ts";
export * from "./map.ts";
export * from "./news.ts";
export * from "./policies.ts";
export * from "./moments.ts";
export * from "./migrate.ts";
export * from "./projects.ts";
export * from "./projectView.ts";
export * from "./research.ts";
export * from "./researchView.ts";
export * from "./modifiers.ts";
export * from "./projection.ts";
export * from "./protocol.ts";
export * from "./text.ts";
export * from "./zoning.ts";
export { createGame, reduce, snapshot } from "./rules.ts";
export {
  forecastDay,
  type BuildingGroupLedger,
  type DayLedger,
  type GroupEffect,
} from "./tick.ts";
export type * from "./types.ts";
