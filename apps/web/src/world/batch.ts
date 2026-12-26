// Static batching: many small meshes that stand still are drawn as a few
// merged meshes, one per look (material settings and shadow flags), instead
// of one draw call each. Colours that differ only in their colour go into
// one merged mesh with the colour stored per vertex, so a whole city of
// low-poly parts costs a handful of draw calls. StaticBatch.tsx keeps the
// merged meshes in step with the scene; this file holds the pure parts.

import {
  BufferAttribute,
  BufferGeometry,
  Matrix3,
  Matrix4,
  type Material,
  type Mesh,
  MeshStandardMaterial,
  Object3D,
  Vector3,
} from "three";

// `userData` flags on objects inside a batch.
// - live: this object or something under it moves or changes every frame
//   (a spinning blade, a bobbing boat, a building popping up); it is drawn
//   on its own and never merged.
// - batchRoot: the root of another (nested) batch, which merges its own
//   subtree.
// Materials made by parts.tsx carry `userData.batchLook`: every setting but
// the colour, so parts that differ only in colour share a merged mesh.
export interface BatchFlags {
  live?: boolean;
  batchRoot?: boolean;
}

export interface BatchOptions {
  // Merge transparent meshes too. Merged transparent pieces are sorted as
  // one object, so only use it for flat pieces that never overlap each other.
  transparent?: boolean;
}

// One mesh to merge, with its transform from the batch's root.
export interface Piece {
  mesh: Mesh;
  matrix: Matrix4;
  key: string;
}

// Which merged mesh a mesh goes into, or null when it must be drawn on its
// own: anything that isn't a plain single-material mesh with no children,
// textures or pointer handlers.
export function batchKey(
  mesh: Mesh,
  options: BatchOptions = {},
): string | null {
  const special = mesh as Mesh & {
    isInstancedMesh?: boolean;
    isSkinnedMesh?: boolean;
    isBatchedMesh?: boolean;
  };
  if (
    !mesh.isMesh ||
    // InstancedMesh reports its type as "Mesh", so ask each kind directly.
    special.isInstancedMesh ||
    special.isSkinnedMesh ||
    special.isBatchedMesh ||
    mesh.children.length > 0 ||
    Array.isArray(mesh.material) ||
    !mesh.geometry.getAttribute("position") ||
    mesh.geometry.morphAttributes.position ||
    mesh.onBeforeRender !== Object3D.prototype.onBeforeRender
  )
    return null;
  const material = mesh.material as Material & { map?: unknown };
  if (material.map) return null;
  if (material.transparent && !options.transparent) return null;
  if (hasHandlers(mesh)) return null;
  const look =
    typeof material.userData.batchLook === "string"
      ? `look:${material.userData.batchLook}`
      : `material:${material.uuid}`;
  return `${look}|${mesh.castShadow ? 1 : 0}${mesh.receiveShadow ? 1 : 0}|${mesh.renderOrder}|${mesh.frustumCulled ? 1 : 0}|${mesh.layers.mask}`;
}

// react-three-fiber keeps pointer handlers on the object's instance.
function hasHandlers(object: Object3D): boolean {
  const handlers = (
    object as Object3D & { __r3f?: { handlers?: Record<string, unknown> } }
  ).__r3f?.handlers;
  return !!handlers && Object.keys(handlers).length > 0;
}

const tempMatrix = new Matrix4();

// Every mergeable mesh under `root` with its transform relative to `root`,
// skipping live and hidden subtrees, nested batches and the merged meshes
// themselves (`skip`). `hidden` are meshes this batch hid earlier: they still
// count. Transforms are worked out here from each object's own position,
// rotation and scale, not read from world matrices, which three stops
// updating for hidden parts (StaticBatch).
export function collectPieces(
  root: Object3D,
  options: BatchOptions,
  skip: ReadonlySet<Object3D>,
  hidden: ReadonlySet<Object3D>,
): Piece[] {
  const pieces: Piece[] = [];
  const walk = (object: Object3D, parent: Matrix4) => {
    for (const child of object.children) {
      if (skip.has(child)) continue;
      const flags = child.userData as BatchFlags;
      if (flags.live || flags.batchRoot) continue;
      if (!child.visible && !hidden.has(child)) continue;
      if (child.matrixAutoUpdate) child.updateMatrix();
      const matrix = new Matrix4().multiplyMatrices(parent, child.matrix);
      const mesh = child as Mesh;
      if (mesh.isMesh) {
        const key = batchKey(mesh, options);
        if (key !== null) {
          pieces.push({ mesh, matrix, key });
          continue;
        }
      }
      walk(child, matrix);
    }
  };
  walk(root, tempMatrix.identity());
  return pieces;
}

// Numbers that change whenever what the pieces draw changes: which mesh,
// geometry and material, the shadow flags and the transform.
export function signatureOf(pieces: readonly Piece[]): number[] {
  const out: number[] = [];
  for (const { mesh, matrix } of pieces) {
    const material = mesh.material as Material;
    out.push(
      mesh.id,
      mesh.geometry.id,
      material.id,
      material.version,
      mesh.castShadow ? 1 : 0,
      mesh.receiveShadow ? 1 : 0,
      mesh.renderOrder,
      ...matrix.elements,
    );
  }
  return out;
}

export function sameSignature(
  a: readonly number[],
  b: readonly number[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// Pieces grouped by key, in the order each key first appears.
export function groupPieces(pieces: readonly Piece[]): Map<string, Piece[]> {
  const groups = new Map<string, Piece[]>();
  for (const piece of pieces) {
    const group = groups.get(piece.key);
    if (group) group.push(piece);
    else groups.set(piece.key, [piece]);
  }
  return groups;
}

const position = new Vector3();
const normal = new Vector3();
const normalMatrix = new Matrix3();

// One geometry holding every piece, moved into place. With `colors`, each
// piece's material colour (linear, as three stores it) goes into a colour
// attribute, so a white material with vertex colours draws exactly what
// each piece's own material did. Pieces that are squashed flat (a zero
// scale) draw nothing and are left out.
export function mergePieces(
  pieces: readonly Piece[],
  colors: boolean,
): BufferGeometry {
  const used = pieces.filter(({ matrix }) => matrix.determinant() !== 0);
  let vertices = 0;
  let indices = 0;
  for (const { mesh } of used) {
    const g = mesh.geometry;
    const count = g.getAttribute("position").count;
    vertices += count;
    indices += g.index ? g.index.count : count;
  }
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  const tints = colors ? new Float32Array(vertices * 3) : null;
  const index =
    vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let v = 0;
  let n = 0;
  for (const { mesh, matrix } of used) {
    const g = mesh.geometry;
    const pos = g.getAttribute("position");
    const nor = g.getAttribute("normal");
    normalMatrix.getNormalMatrix(matrix);
    const color = (mesh.material as MeshStandardMaterial).color;
    for (let i = 0; i < pos.count; i++) {
      const at = (v + i) * 3;
      position.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      positions[at] = position.x;
      positions[at + 1] = position.y;
      positions[at + 2] = position.z;
      if (nor) {
        normal.fromBufferAttribute(nor, i).applyMatrix3(normalMatrix);
        normal.normalize();
        normals[at] = normal.x;
        normals[at + 1] = normal.y;
        normals[at + 2] = normal.z;
      }
      if (tints && color) {
        tints[at] = color.r;
        tints[at + 1] = color.g;
        tints[at + 2] = color.b;
      }
    }
    // A mirrored piece turns its triangles inside out; flip them back.
    const flip = matrix.determinant() < 0;
    const count = g.index ? g.index.count : pos.count;
    for (let i = 0; i < count; i += 3) {
      const a = g.index ? g.index.getX(i) : i;
      const b = g.index ? g.index.getX(i + 1) : i + 1;
      const c = g.index ? g.index.getX(i + 2) : i + 2;
      index[n + i] = v + a;
      index[n + i + 1] = v + (flip ? c : b);
      index[n + i + 2] = v + (flip ? b : c);
    }
    v += pos.count;
    n += count;
  }
  const merged = new BufferGeometry();
  merged.setAttribute("position", new BufferAttribute(positions, 3));
  merged.setAttribute("normal", new BufferAttribute(normals, 3));
  if (tints) merged.setAttribute("color", new BufferAttribute(tints, 3));
  merged.setIndex(new BufferAttribute(index, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

const tinted = new Map<string, MeshStandardMaterial>();

// The white, vertex-coloured twin of a parts.tsx material, shared by every
// batch: the same settings, with the colour taken from each vertex.
export function tintedMaterial(source: MeshStandardMaterial): Material {
  const look = String(source.userData.batchLook);
  let material = tinted.get(look);
  if (!material) {
    material = source.clone();
    material.color.setRGB(1, 1, 1);
    material.vertexColors = true;
    material.userData = { batchLook: look, tinted: true };
    tinted.set(look, material);
  }
  return material;
}
