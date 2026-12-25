// Which tile a pointer is over. Kept apart from Terrain.tsx so it is tested
// without WebGL.

import {
  Plane,
  Vector3,
  type Intersection,
  type Object3D,
  type Raycaster,
} from "three";
import { MAP_HEIGHT, MAP_WIDTH, type GameMap, type Tile } from "@cs/idle";
import { WATER_LEVEL } from "./terrainField";

export function tileAtPoint(
  map: GameMap,
  x: number,
  z: number,
): Tile | undefined {
  return map.tileAt(
    Math.round(x + (MAP_WIDTH - 1) / 2),
    Math.round(z + (MAP_HEIGHT - 1) / 2),
  );
}

const pickPlane = new Plane(new Vector3(0, 1, 0), 0);
const pickPoint = new Vector3();

// Tiles are picked on the flat planes of tile tops and the water's surface,
// not the ground's thousands of triangles: cheap on every pointer move, and a
// tap lands on the tile drawn under the finger.
export function tilePicker(map: GameMap) {
  return function pick(
    this: Object3D,
    raycaster: Raycaster,
    intersects: Intersection[],
  ) {
    const { ray } = raycaster;
    pickPlane.constant = 0;
    if (!ray.intersectPlane(pickPlane, pickPoint)) return;
    if (tileAtPoint(map, pickPoint.x, pickPoint.z)?.kind === "water") {
      pickPlane.constant = -WATER_LEVEL;
      if (!ray.intersectPlane(pickPlane, pickPoint)) return;
    }
    if (!tileAtPoint(map, pickPoint.x, pickPoint.z)) return;
    intersects.push({
      distance: ray.origin.distanceTo(pickPoint),
      point: pickPoint.clone(),
      object: this,
    });
  };
}
