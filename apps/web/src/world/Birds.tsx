import { useContext, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  MeshLambertMaterial,
  Object3D,
  type InstancedMesh,
} from "three";
import type { CommonsId, CommonsView, GameMap } from "@cs/idle";
import {
  BIRDS_PER_WOODS,
  birdsFor,
  createFlock,
  stepFlock,
  type Flock,
  type FlockBounds,
  type LifeTier,
} from "./boids";
import { MapContext, toWorld } from "./scene";

const WOODS: CommonsId[] = ["westWoods", "eastWoods"];

// A low-poly bird: a slim body and two wings raised in a V. Squashing it
// from +1 to -1 in height swings the wings from up to down, so each bird
// flaps by its instance matrix alone.
function birdGeometry(): BufferGeometry {
  // prettier-ignore
  const vertices = [
    // Body: nose to tail, a thin diamond.
    0, 0, 0.11,  -0.022, 0, 0,  0, 0.018, 0,
    0, 0, 0.11,  0, 0.018, 0,  0.022, 0, 0,
    -0.022, 0, 0,  0, 0, -0.1,  0, 0.018, 0,
    0, 0.018, 0,  0, 0, -0.1,  0.022, 0, 0,
    // Wings.
    -0.012, 0, 0.04,  -0.012, 0, -0.035,  -0.19, 0.075, -0.015,
    0.012, 0, 0.04,  0.19, 0.075, -0.015,  0.012, 0, -0.035,
  ];
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(vertices), 3),
  );
  geometry.computeVertexNormals();
  return geometry;
}

// Each woods' flock flies in a cylinder over its trees.
function boundsOf(map: GameMap, commons: CommonsId): FlockBounds | null {
  const points = map.tiles
    .filter((tile) => tile.commons === commons)
    .map((tile) => toWorld(tile.x, tile.y));
  if (points.length === 0) return null;
  const mx = points.reduce((sum, p) => sum + p[0], 0) / points.length;
  const mz = points.reduce((sum, p) => sum + p[1], 0) / points.length;
  // Circle over the woods tile nearest the middle, so an L-shaped woods
  // doesn't put the flock over a town.
  const [x, z] = points.reduce((best, p) =>
    Math.hypot(p[0] - mx, p[1] - mz) < Math.hypot(best[0] - mx, best[1] - mz)
      ? p
      : best,
  );
  const reach = Math.max(...points.map((p) => Math.hypot(p[0] - x, p[1] - z)));
  return {
    x,
    z,
    radius: Math.min(Math.max(reach * 0.5, 1), 2.2),
    minY: 1.3,
    maxY: 1.9,
  };
}

const dummy = new Object3D();
dummy.rotation.order = "YXZ";

// Birds circling over each woods (boids.ts). A healthy woods has a full
// flock; as it's cut down the birds thin out, and a collapsed woods has
// none, so the map shows the commons' health without a number. Not drawn
// with reduced motion.
export function Birds({
  commons,
  tier,
}: {
  commons: CommonsView[];
  tier: LifeTier;
}) {
  const map = useContext(MapContext);
  const mesh = useRef<InstancedMesh>(null);
  const size = BIRDS_PER_WOODS[tier];
  const flocks = useMemo(
    () =>
      WOODS.flatMap((id, i) => {
        const bounds = boundsOf(map, id);
        return bounds
          ? [{ id, flock: createFlock(size, bounds, 7 + i * 101) }]
          : [];
      }),
    [map, size],
  );
  const geometry = useMemo(() => birdGeometry(), []);
  const material = useMemo(
    () =>
      new MeshLambertMaterial({
        color: "#34393d",
        side: DoubleSide,
        flatShading: true,
      }),
    [],
  );
  useLayoutEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const active = (id: CommonsId) => {
    const view = commons.find((c) => c.id === id);
    return view ? birdsFor(view.health, view.collapsed, tier) : size;
  };

  useFrame((_, delta) => {
    const m = mesh.current;
    if (!m) return;
    const dt = Math.min(delta, 0.1);
    let i = 0;
    for (const { id, flock } of flocks) {
      const n = active(id);
      stepFlock(flock, dt, n);
      for (let b = 0; b < n; b++) i = place(m, i, flock, b);
    }
    m.count = i;
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={mesh}
      args={[geometry, material, size * WOODS.length]}
      frustumCulled={false}
      raycast={() => null}
    />
  );
}

function place(m: InstancedMesh, i: number, flock: Flock, b: number): number {
  const vx = flock.vx[b]!;
  const vy = flock.vy[b]!;
  const vz = flock.vz[b]!;
  const speed = Math.hypot(vx, vy, vz) || 1;
  dummy.position.set(flock.px[b]!, flock.py[b]!, flock.pz[b]!);
  // Face along the flight, nose down when diving, banked into the circle.
  dummy.rotation.set(
    -Math.asin(vy / speed),
    Math.atan2(vx, vz),
    -0.3 * flock.turn,
  );
  const flap = 0.2 + 0.8 * Math.sin(flock.flap[b]!);
  dummy.scale.set(1, flap, 1);
  dummy.updateMatrix();
  m.setMatrixAt(i, dummy.matrix);
  return i + 1;
}
