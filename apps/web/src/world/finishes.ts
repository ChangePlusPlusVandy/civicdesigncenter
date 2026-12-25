// Surface finishes for physically based shading: how rough a surface is (how
// wide its highlight) and how metallic. The map has no reflections to show, so
// metals stay mostly dielectric and read by their tight highlight.
export type Finish =
  | "paint"
  | "plaster"
  | "wood"
  | "stone"
  | "brick"
  | "tile"
  | "metal"
  | "glass"
  | "foliage"
  | "water"
  | "earth"
  | "cloth";

export const FINISHES: Record<
  Finish,
  { roughness: number; metalness: number }
> = {
  paint: { roughness: 0.85, metalness: 0 },
  plaster: { roughness: 0.9, metalness: 0 },
  wood: { roughness: 0.82, metalness: 0 },
  stone: { roughness: 0.95, metalness: 0 },
  brick: { roughness: 0.88, metalness: 0 },
  tile: { roughness: 0.62, metalness: 0.02 },
  metal: { roughness: 0.38, metalness: 0.35 },
  glass: { roughness: 0.12, metalness: 0.05 },
  foliage: { roughness: 0.8, metalness: 0 },
  water: { roughness: 0.18, metalness: 0 },
  earth: { roughness: 1, metalness: 0 },
  cloth: { roughness: 0.95, metalness: 0 },
};
