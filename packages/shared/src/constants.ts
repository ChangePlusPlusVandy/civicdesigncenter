// Plain scenario constants with no zod import, so a client that only needs
// these does not download the schema library (REQ-102). scenario.ts
// re-exports them.

// City stats every scenario has. Buildings may change them through `output`.
export const STAT_IDS = ["population", "happiness", "pollution"] as const;
export type StatId = (typeof STAT_IDS)[number];

// The map character for a tile with no nature feature.
export const EMPTY_TILE = ".";
