import { expect, it } from "vitest";
import {
  Object3D,
  OrthographicCamera,
  Raycaster,
  Vector2,
  Vector3,
  type Intersection,
} from "three";
import { MAPS } from "@cs/idle";
import { toWorld } from "./scene";
import { WATER_LEVEL } from "./terrainField";
import { tileAtPoint, tilePicker } from "./tilePicker";

const PITCH = (55 * Math.PI) / 180;

// The map's camera at one of its four quarter turns (orbit in
// WorldCanvas.tsx).
function cameraAt(turn: number) {
  const yaw = Math.PI / 4 + (turn * Math.PI) / 2;
  const camera = new OrthographicCamera(-12, 12, 12, -12, 0.1, 200);
  camera.position.set(
    40 * Math.cos(PITCH) * Math.sin(yaw),
    40 * Math.sin(PITCH),
    40 * Math.cos(PITCH) * Math.cos(yaw),
  );
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
}

it.each(Object.values(MAPS))(
  "picks the tile drawn under the pointer on $name, from every side",
  (map) => {
    const raycaster = new Raycaster();
    const pick = tilePicker(map);
    for (let turn = 0; turn < 4; turn++) {
      const camera = cameraAt(turn);
      const toCamera = camera.position.clone().setY(0).normalize();
      for (const tile of map.tiles) {
        const [cx, cz] = toWorld(tile.x, tile.y);
        const wet = tile.kind === "water";
        for (const [dx, dz] of [
          [0, 0],
          [0.47, 0],
          [-0.47, 0],
          [0, 0.47],
          [0, -0.47],
        ] as const) {
          const point = new Vector3(cx + dx, wet ? WATER_LEVEL : 0, cz + dz);
          // The bank in front hides this bit of the river.
          const front = point.clone().addScaledVector(toCamera, 0.1);
          if (wet && tileAtPoint(map, front.x, front.z)?.kind !== "water")
            continue;
          const screen = point.clone().project(camera);
          raycaster.setFromCamera(new Vector2(screen.x, screen.y), camera);
          const hits: Intersection[] = [];
          pick.call(new Object3D() as never, raycaster, hits);
          const hit = hits[0]?.point;
          const picked = hit && tileAtPoint(map, hit.x, hit.z);
          expect(picked, `${tile.x},${tile.y} +${dx},${dz}`).toBe(tile);
        }
      }
    }
  },
);
