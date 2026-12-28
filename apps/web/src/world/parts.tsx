// Small building blocks for the low-poly models. Geometries and materials are
// cached by their parameters, so hundreds of pieces share a handful of GPU
// objects instead of each mesh creating its own.

import { forwardRef } from "react";
import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  MeshStandardMaterial,
  SphereGeometry,
  type BufferGeometry,
  type Mesh,
} from "three";
import { glassWindow, litWindow } from "./storyLight";

type Vec3 = [number, number, number];

const geometries = new Map<string, BufferGeometry>();
const materials = new Map<string, MeshStandardMaterial>();

function geometry(key: string, make: () => BufferGeometry): BufferGeometry {
  let cached = geometries.get(key);
  if (!cached) {
    cached = make();
    geometries.set(key, cached);
  }
  return cached;
}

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

function material(
  color: string,
  options: MaterialOptions = {},
): MeshStandardMaterial {
  const finish = options.finish ?? "paint";
  const key = `${color}|${options.flat ? 1 : 0}|${options.emissive ?? ""}|${options.opacity ?? 1}|${finish}`;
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
    materials.set(key, cached);
  }
  return cached;
}

// A flat window pane on a wall, facing +z, its bottom at position.y.
export function Window({
  size,
  position = [0, 0, 0],
  rotation,
  lit,
}: {
  size: [number, number];
  position?: Vec3;
  rotation?: Vec3;
  lit: boolean;
}) {
  const [w, h] = size;
  return (
    <mesh
      geometry={geometry(
        `box${w},${h},0.01`,
        () => new BoxGeometry(w, h, 0.01),
      )}
      material={lit ? litWindow : glassWindow}
      position={[position[0], position[1] + h / 2, position[2]]}
      rotation={rotation}
    />
  );
}

interface PartProps {
  position?: Vec3;
  rotation?: Vec3;
  color: string;
  shadow?: boolean;
  emissive?: string;
  opacity?: number;
  finish?: Finish;
}

// A box whose bottom sits at position.y (easier to stack than centered boxes).
export const Box = forwardRef<Mesh, PartProps & { size: Vec3 }>(function Box(
  {
    size,
    position = [0, 0, 0],
    rotation,
    color,
    shadow = true,
    emissive,
    opacity,
    finish,
  },
  ref,
) {
  const [w, h, d] = size;
  return (
    <mesh
      ref={ref}
      geometry={geometry(`box${w},${h},${d}`, () => new BoxGeometry(w, h, d))}
      material={material(color, { emissive, opacity, finish })}
      position={[position[0], position[1] + h / 2, position[2]]}
      rotation={rotation}
      castShadow={shadow}
      receiveShadow
    />
  );
});

// A pyramid roof (4-sided cone turned to line up with boxes).
export function Roof({
  width,
  height,
  position = [0, 0, 0],
  color,
  finish = "tile",
}: {
  width: number;
  height: number;
  position?: Vec3;
  color: string;
  finish?: Finish;
}) {
  const radius = (width / 2) * Math.SQRT2;
  return (
    <mesh
      geometry={geometry(
        `roof${radius},${height}`,
        () => new ConeGeometry(radius, height, 4),
      )}
      material={material(color, { finish })}
      position={[position[0], position[1] + height / 2, position[2]]}
      rotation={[0, Math.PI / 4, 0]}
      castShadow
    />
  );
}

export const Cone = forwardRef<
  Mesh,
  PartProps & { radius: number; height: number; sides?: number }
>(function Cone(
  {
    radius,
    height,
    sides = 6,
    position = [0, 0, 0],
    rotation,
    color,
    shadow = true,
    emissive,
    finish,
  },
  ref,
) {
  return (
    <mesh
      ref={ref}
      geometry={geometry(
        `cone${radius},${height},${sides}`,
        () => new ConeGeometry(radius, height, sides),
      )}
      material={material(color, { emissive, finish })}
      position={[position[0], position[1] + height / 2, position[2]]}
      rotation={rotation}
      castShadow={shadow}
    />
  );
});

export const Cylinder = forwardRef<
  Mesh,
  PartProps & { radius: number; height: number; top?: number; sides?: number }
>(function Cylinder(
  {
    radius,
    top,
    height,
    sides = 8,
    position = [0, 0, 0],
    rotation,
    color,
    shadow = true,
    emissive,
    finish,
  },
  ref,
) {
  return (
    <mesh
      ref={ref}
      geometry={geometry(
        `cyl${top ?? radius},${radius},${height},${sides}`,
        () => new CylinderGeometry(top ?? radius, radius, height, sides),
      )}
      material={material(color, { emissive, finish })}
      position={[position[0], position[1] + height / 2, position[2]]}
      rotation={rotation}
      castShadow={shadow}
      receiveShadow
    />
  );
});

export const Ball = forwardRef<
  Mesh,
  PartProps & { radius: number; detail?: number }
>(function Ball(
  {
    radius,
    detail = 1,
    position = [0, 0, 0],
    color,
    shadow = true,
    opacity,
    finish,
  },
  ref,
) {
  return (
    <mesh
      ref={ref}
      geometry={geometry(
        `ball${radius},${detail}`,
        () => new SphereGeometry(radius, 6 + detail * 4, 4 + detail * 3),
      )}
      material={material(color, { opacity, finish })}
      position={position}
      castShadow={shadow}
    />
  );
});

export function Rock({
  radius,
  position = [0, 0, 0],
  color,
  finish = "stone",
}: {
  radius: number;
  position?: Vec3;
  color: string;
  finish?: Finish;
}) {
  return (
    <mesh
      geometry={geometry(
        `rock${radius}`,
        () => new DodecahedronGeometry(radius, 0),
      )}
      material={material(color, { finish })}
      position={[position[0], position[1] + radius * 0.7, position[2]]}
      castShadow
    />
  );
}
