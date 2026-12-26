// The materials every low-poly part uses, cached by colour and finish so
// hundreds of pieces share a handful of GPU objects.

import { MeshStandardMaterial } from "three";

const materials = new Map<string, MeshStandardMaterial>();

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

const FINISHES: Record<Finish, { roughness: number; metalness: number }> = {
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

interface MaterialOptions {
  flat?: boolean;
  emissive?: string;
  opacity?: number;
  finish?: Finish;
}

export function partMaterial(
  color: string,
  options: MaterialOptions = {},
): MeshStandardMaterial {
  const finish = options.finish ?? "paint";
  // Every setting but the colour: parts with the same look are merged into
  // one draw call with per-vertex colours (batch.ts).
  const look = `${options.flat ? 1 : 0}|${options.emissive ?? ""}|${options.opacity ?? 1}|${finish}`;
  const key = `${color}|${look}`;
  let cached = materials.get(key);
  if (!cached) {
    cached = new MeshStandardMaterial({
      color,
      flatShading: options.flat ?? true,
      ...FINISHES[finish],
      emissive: options.emissive ?? "#000000",
      emissiveIntensity: options.emissive ? 1.2 : 0,
      transparent: options.opacity !== undefined,
      opacity: options.opacity ?? 1,
      depthWrite: options.opacity === undefined,
    });
    cached.userData.batchLook = look;
    materials.set(key, cached);
  }
  return cached;
}
