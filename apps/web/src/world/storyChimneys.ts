// Where each cottage and chimney stands on a building's tile, shared by the
// models (Buildings.tsx) and the smoke drawn over them (storySmoke.tsx).

import type { Building } from "@cs/idle";
import type { SmokeKind } from "./storyCues";

export type Vec3 = [number, number, number];

export interface Cottage {
  pos: Vec3;
  w: number;
  d: number;
  h: number;
}

// The homes on a Houses tile: cottages that grow into townhouses as they're
// upgraded.
export function cottages(level: number): Cottage[] {
  return level >= 3
    ? [
        { pos: [-0.2, 0, -0.18], w: 0.32, d: 0.3, h: 0.62 },
        { pos: [0.2, 0, -0.16], w: 0.3, d: 0.3, h: 0.5 },
        { pos: [0, 0, 0.22], w: 0.42, d: 0.26, h: 0.4 },
      ]
    : level === 2
      ? [
          { pos: [-0.2, 0, -0.17], w: 0.3, d: 0.28, h: 0.38 },
          { pos: [0.21, 0, -0.12], w: 0.28, d: 0.28, h: 0.32 },
          { pos: [-0.02, 0, 0.22], w: 0.32, d: 0.26, h: 0.3 },
        ]
      : [
          { pos: [-0.18, 0, -0.14], w: 0.32, d: 0.3, h: 0.28 },
          { pos: [0.2, 0, 0.16], w: 0.3, d: 0.28, h: 0.24 },
        ];
}

// Neighbouring cottages face different ways.
export function cottageTurn(seed: number, i: number): number {
  return (seed + i) % 2 ? 0 : Math.PI / 2;
}

// A cottage's chimney: on the back of the roof, off to one side, in the
// cottage's own coordinates (its foot at the eaves).
export function chimneyOn({ w, d, h }: Cottage): Vec3 {
  return [w * 0.22, h, -d * 0.15];
}

// Turns a point about the y axis by `angle`, as three.js does.
export function turnY([x, y, z]: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [x * c + z * s, y, -x * s + z * c];
}

// A chimney's top, in the building's own coordinates, and what it burns.
export interface Chimney {
  position: Vec3;
  kind: SmokeKind;
}

// The chimneys smoking on a building right now: a working kiln, mine or
// lumber camp, and each occupied cottage, so more people means more chimneys
// (homeFill in storyCues.ts). Idle buildings send up nothing.
export function chimneysOf(building: Building, fill: number): Chimney[] {
  const working = building.running && building.status === "ok";
  switch (building.kind) {
    case "clay-pit":
      return working
        ? [{ position: [0.28, 0.52, -0.1], kind: "industry" }]
        : [];
    case "copper-mine":
      return working ? [{ position: [0.3, 0.62, 0], kind: "industry" }] : [];
    case "lumber-camp":
      return working ? [{ position: [-0.02, 0.54, -0.14], kind: "wood" }] : [];
    case "house": {
      const spots = cottages(building.level);
      const seed = building.x * 31 + building.y;
      return spots.flatMap((spot, i) => {
        if (fill <= i / spots.length) return [];
        const [cx, cy, cz] = turnY(chimneyOn(spot), cottageTurn(seed, i));
        const top: Vec3 = [spot.pos[0] + cx, cy + 0.17, spot.pos[2] + cz];
        return [{ position: top, kind: "home" as const }];
      });
    }
    default:
      return [];
  }
}
