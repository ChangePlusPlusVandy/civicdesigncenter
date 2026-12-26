// Small building blocks for the low-poly models. Geometries and materials are
// cached by their parameters, so hundreds of pieces share a handful of GPU
// objects instead of each mesh creating its own.

import { forwardRef } from "react";
import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  SphereGeometry,
  type BufferGeometry,
  type Mesh,
} from "three";
import { type Finish, partMaterial } from "./partMaterials";
import { glassWindow, litWindow } from "./storyLight";

type Vec3 = [number, number, number];

const geometries = new Map<string, BufferGeometry>();

function geometry(key: string, make: () => BufferGeometry): BufferGeometry {
  let cached = geometries.get(key);
  if (!cached) {
    cached = make();
    geometries.set(key, cached);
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
      material={partMaterial(color, { emissive, opacity, finish })}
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
      material={partMaterial(color, { finish })}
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
      material={partMaterial(color, { emissive, finish })}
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
      material={partMaterial(color, { emissive, finish })}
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
      material={partMaterial(color, { opacity, finish })}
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
      material={partMaterial(color, { finish })}
      position={[position[0], position[1] + radius * 0.7, position[2]]}
      castShadow
    />
  );
}
