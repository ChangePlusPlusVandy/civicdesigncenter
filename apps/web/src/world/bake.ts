// Joins the parts of a model (houseModel.ts) into one geometry. Each part
// keeps its own colour and finish, carried per vertex.

import {
  BoxGeometry,
  BufferAttribute,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { FINISHES } from "./finishes";
import type { Part } from "./houseModel";

// Each shape one unit wide and tall, about its middle.
const SHAPES: Record<Part["shape"], BufferGeometry> = {
  box: new BoxGeometry(1, 1, 1),
  // A pyramid turned to line up with boxes.
  roof: new ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4),
  pole: new CylinderGeometry(0.5, 0.5, 1, 6),
  parasol: new ConeGeometry(0.5, 1, 8),
};

export const bakedMaterial = new MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
});
// Roughness and metalness come from each part's finish.
bakedMaterial.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      "#include <common>\nattribute vec2 finish;\nvarying vec2 vFinish;",
    )
    .replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nvFinish = finish;",
    );
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying vec2 vFinish;")
    .replace(
      "#include <roughnessmap_fragment>",
      "float roughnessFactor = vFinish.x;",
    )
    .replace(
      "#include <metalnessmap_fragment>",
      "float metalnessFactor = vFinish.y;",
    );
};
bakedMaterial.customProgramCacheKey = () => "baked-finish";

const matrix = new Matrix4();
const place = new Vector3();
const turn = new Quaternion();
const euler = new Euler();
const size = new Vector3();
const color = new Color();

// The parts as one geometry, or null for none.
export function bake(parts: Part[]): BufferGeometry | null {
  if (parts.length === 0) return null;
  const shapes = parts.map((part) => {
    // Turned about its middle, as the meshes in parts.tsx are.
    const middle = part.size[1] / 2;
    euler.set(...(part.rotation ?? ([0, 0, 0] as const)), "YXZ");
    matrix.compose(
      place.set(...part.position).setY(part.position[1] + middle),
      turn.setFromEuler(euler),
      size.set(...part.size),
    );
    const shape = SHAPES[part.shape].clone().applyMatrix4(matrix);
    const count = shape.getAttribute("position").count;
    const { roughness, metalness } = FINISHES[part.finish];
    color.set(part.color);
    const colors = new Float32Array(count * 3);
    const finish = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      color.toArray(colors, i * 3);
      finish[i * 2] = roughness;
      finish[i * 2 + 1] = metalness;
    }
    shape.setAttribute("color", new BufferAttribute(colors, 3));
    shape.setAttribute("finish", new BufferAttribute(finish, 2));
    shape.deleteAttribute("uv");
    return shape;
  });
  return mergeGeometries(shapes);
}
