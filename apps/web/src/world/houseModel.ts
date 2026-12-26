// What a home is made of: every wall, beam, window and flower box of a Houses
// tile, as plain data. Buildings.tsx draws all of it in two draw calls
// (Baked in baked.tsx), because a full map has dozens of homes and each
// separate mesh costs a school Chromebook CPU time. Pure, so it is tested
// without WebGL.

import type { Finish } from "./finishes";
import {
  chimneyOn,
  cottageTurn,
  cottages,
  turnY,
  type Vec3,
} from "./storyChimneys";
import { seeded, styleFor, tone } from "./storyCues";

// How one building should look in its city right now: its own colour
// variant and how its city is doing (cityStory in storyCues.ts).
export interface Look {
  variant: number;
  gloom: number;
  soot: number;
  // Share of this home's places taken, 0 to 1 (homeFill).
  fill: number;
  litShare: number;
  crowded: boolean;
  boarded: boolean;
  thriving: boolean;
}

// One solid of a baked model. `position` is the middle of its foot, like Box
// and Roof in parts.tsx; a "roof", "pole" or "parasol" is as wide as
// size[0] and size[2].
export interface Part {
  shape: "box" | "roof" | "pole" | "parasol";
  size: Vec3;
  position: Vec3;
  rotation?: Vec3;
  color: string;
  finish: Finish;
  // A lit window: drawn with the shared material that glows (storyLight.ts).
  lit?: boolean;
}

const WALL = "#f2e8d2";
const DARK_TIMBER = "#5c3b22";

export type Paint = (hex: string, vary?: boolean) => string;

// Colours for one building: walls and roofs get its variant, everything
// greys with its city's gloom and darkens with its soot.
export function painter(look: Look): Paint {
  return (hex, vary = false) =>
    tone(hex, vary ? look.variant : 0, look.gloom, look.soot);
}

function box(
  size: Vec3,
  position: Vec3,
  color: string,
  finish: Finish,
  rotation?: Vec3,
): Part {
  return { shape: "box", size, position, color, finish, rotation };
}

// Moves parts to where their cottage stands and turns them with it.
function placeParts(parts: Part[], at: Vec3, turn: number): Part[] {
  return parts.map((part) => {
    const [x, y, z] = turnY(part.position, turn);
    const [rx, ry, rz] = part.rotation ?? [0, 0, 0];
    return {
      ...part,
      position: [at[0] + x, at[1] + y, at[2] + z],
      // Euler order YXZ (bake.ts), so turning about y just adds up.
      rotation: [rx, ry + turn, rz],
    };
  });
}

export interface WindowSpot {
  // Which window of the building this is: its own roll of the dice.
  seed: number;
  // Which of the building's `count` homes it belongs to.
  home: number;
  count: number;
  size: [number, number];
  position: Vec3;
  turn?: number;
}

// A home's window: lit, dark glass, or, in a very unhappy city, about half
// the dark ones boarded over with two planks. It is lit when someone lives
// behind it and they're happy enough to be up, so an unhappy city has fewer
// lit windows.
export function windowParts(id: string, look: Look, spot: WindowSpot): Part[] {
  const { seed, home, count, size, position, turn = 0 } = spot;
  const [w, h] = size;
  const lit = look.fill > home / count && seeded(id, seed + 1) < look.litShare;
  if (look.boarded && !lit && seeded(id, seed + 40) < 0.55) {
    return placeParts(
      [0.35, -0.35].map((tilt) =>
        box(
          [w * 1.25, h * 0.32, 0.012],
          [0, h * 0.34, 0.004],
          "#8a7358",
          "wood",
          [0, 0, tilt],
        ),
      ),
      position,
      turn,
    );
  }
  return [
    {
      ...box([w, h, 0.01], position, "#5d7d8f", "glass", [0, turn, 0]),
      lit,
    },
  ];
}

// A café table under a parasol, set out on the square of a happy, clean city.
export function cafeTableParts([x, y, z]: Vec3, color: string): Part[] {
  return [
    {
      shape: "pole",
      size: [0.08, 0.06, 0.08],
      position: [x, y, z],
      color: "#f4efe6",
      finish: "metal",
    },
    {
      shape: "pole",
      size: [0.012, 0.16, 0.012],
      position: [x, y, z],
      color: "#5b5048",
      finish: "metal",
    },
    {
      shape: "parasol",
      size: [0.18, 0.05, 0.18],
      position: [x, y + 0.15, z],
      color,
      finish: "cloth",
    },
  ];
}

// Washing hung out between two posts: shown when every home is full.
function laundryParts(paint: Paint): Part[] {
  const [x, z] = [-0.06, 0.43];
  return [
    ...[-0.2, 0.2].map((dx) =>
      box([0.015, 0.17, 0.015], [x + dx, 0, z], paint(DARK_TIMBER), "wood"),
    ),
    box([0.4, 0.004, 0.004], [x, 0.16, z], "#ddd8cc", "paint"),
    ...["#f4f1ea", "#d9685b", "#6b9bd1", "#f2c14e"].map((c, i) =>
      box(
        [0.06, 0.055 + (i % 2) * 0.015, 0.004],
        [x - 0.13 + i * 0.085, 0.1 - (i % 2) * 0.015, z],
        paint(c),
        "cloth",
      ),
    ),
  ];
}

// Wall colour and finish for each way a home is built (styleFor).
const HOME_WALLS = {
  timber: { color: WALL, finish: "plaster" },
  brick: { color: "#b8705a", finish: "brick" },
  glass: { color: "#e6e0d4", finish: "stone" },
} as const;

export function houseParts({
  id,
  color,
  level,
  seed,
  look,
}: {
  id: string;
  color: string;
  level: number;
  seed: number;
  look: Look;
}): Part[] {
  const paint = painter(look);
  const spots = cottages(level);
  const style = styleFor(level);
  const walls = HOME_WALLS[style];
  const count = spots.length;
  const parts = spots.flatMap((spot, i) => {
    const { pos, w, d, h } = spot;
    const [cx, cy, cz] = chimneyOn(spot);
    const front = d / 2 + 0.001;
    const roofWidth = Math.max(w, d) + 0.04;
    const cottage: Part[] = [
      box([w, h, d], [0, 0, 0], paint(walls.color, true), walls.finish),
      box([0.07, 0.12, 0.01], [0, 0, d / 2], paint("#6b4a2e"), "wood"),
      box([0.045, 0.14, 0.045], [cx, cy + 0.03, cz], paint("#9a6b52"), "brick"),
      {
        shape: "roof",
        size: [roofWidth, 0.18, roofWidth],
        position: [0, h, 0],
        color: paint(color, true),
        finish: style === "glass" ? "metal" : "tile",
      },
    ];
    if (style === "timber") {
      // Timber framing: a sill beam and a beam under the eaves.
      const beam = paint(DARK_TIMBER);
      cottage.push(
        box([w + 0.01, 0.03, d + 0.01], [0, 0, 0], beam, "wood"),
        box([w + 0.01, 0.025, d + 0.01], [0, h - 0.025, 0], beam, "wood"),
      );
    }
    if (style === "glass") {
      // A steel cornice under the roof, and a wide glazed front on the upper
      // floors.
      cottage.push(
        box(
          [w + 0.02, 0.025, d + 0.02],
          [0, h - 0.025, 0],
          paint("#8c949c"),
          "metal",
        ),
        ...windowParts(id, look, {
          seed: i,
          home: i,
          count,
          size: [w * 0.72, h * 0.32],
          position: [0, h * 0.45, front],
        }),
      );
    } else {
      cottage.push(
        ...windowParts(id, look, {
          seed: i,
          home: i,
          count,
          size: [0.07, 0.06],
          position: [w * 0.28, h * 0.45, front],
        }),
      );
      if (h > 0.3)
        cottage.push(
          ...windowParts(id, look, {
            seed: i + 7,
            home: i,
            count,
            size: [0.08, 0.07],
            position: [0, h * 0.62, front],
          }),
        );
    }
    if (look.thriving) {
      // Cared for: a flower box under the window and, on bigger homes, an
      // awning over the door.
      cottage.push(
        box(
          [0.09, 0.025, 0.03],
          [w * 0.28, h * 0.45 - 0.03, front + 0.015],
          "#7a5232",
          "wood",
        ),
        box(
          [0.08, 0.02, 0.02],
          [w * 0.28, h * 0.45 - 0.005, front + 0.015],
          i % 2 ? "#e86a8a" : "#f2c14e",
          "foliage",
        ),
      );
      if (level >= 2)
        cottage.push(
          box(
            [0.12, 0.012, 0.05],
            [0, 0.13, front + 0.025],
            color,
            "cloth",
            [0.25, 0, 0],
          ),
        );
    }
    return placeParts(cottage, pos, cottageTurn(seed, i));
  });
  return look.crowded ? [...parts, ...laundryParts(paint)] : parts;
}
