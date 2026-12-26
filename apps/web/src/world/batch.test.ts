import { describe, expect, it } from "vitest";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DodecahedronGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Texture,
  Vector3,
} from "three";
import {
  batchKey,
  collectPieces,
  groupPieces,
  mergePieces,
  type Piece,
  sameSignature,
  signatureOf,
  tintedMaterial,
} from "./batch";
import { partMaterial } from "./partMaterials";

const box = new BoxGeometry(1, 1, 1);

function part(color: string, finish: "paint" | "wood" = "paint") {
  return new Mesh(box, partMaterial(color, { finish }));
}

function piece(mesh: Mesh, matrix = new Matrix4()): Piece {
  return { mesh, matrix, key: batchKey(mesh) ?? "none" };
}

describe("batchKey", () => {
  it("puts parts that differ only in colour together", () => {
    expect(batchKey(part("#ff0000"))).toBe(batchKey(part("#00ff00")));
    expect(batchKey(part("#ff0000"))).toMatch(/^look:/);
  });

  it("keeps finishes and shadow flags apart", () => {
    const plain = part("#ff0000");
    expect(batchKey(part("#ff0000", "wood"))).not.toBe(batchKey(plain));
    const caster = part("#ff0000");
    caster.castShadow = true;
    expect(batchKey(caster)).not.toBe(batchKey(plain));
    const lit = part("#ff0000");
    lit.receiveShadow = true;
    expect(batchKey(lit)).not.toBe(batchKey(plain));
  });

  it("groups other materials by the material itself", () => {
    const shared = new MeshStandardMaterial({ color: "#123456" });
    expect(batchKey(new Mesh(box, shared))).toBe(
      batchKey(new Mesh(box, shared)),
    );
    expect(batchKey(new Mesh(box, shared))).not.toBe(
      batchKey(new Mesh(box, new MeshStandardMaterial({ color: "#123456" }))),
    );
  });

  it("leaves out what can't be merged safely", () => {
    const instanced = new InstancedMesh(box, partMaterial("#ffffff"), 4);
    expect(batchKey(instanced)).toBeNull();
    const parent = part("#ffffff");
    parent.add(part("#ffffff"));
    expect(batchKey(parent)).toBeNull();
    const textured = new Mesh(
      box,
      new MeshBasicMaterial({ map: new Texture() }),
    );
    expect(batchKey(textured)).toBeNull();
    const tapped = part("#ffffff") as Mesh & { __r3f?: unknown };
    tapped.__r3f = { handlers: { onClick: () => {} } };
    expect(batchKey(tapped)).toBeNull();
    const hooked = part("#ffffff");
    hooked.onBeforeRender = () => {};
    expect(batchKey(hooked)).toBeNull();
  });

  it("merges see-through meshes only when asked", () => {
    const fog = new Mesh(box, partMaterial("#b9bfba", { opacity: 0.6 }));
    expect(batchKey(fog)).toBeNull();
    expect(batchKey(fog, { transparent: true })).toMatch(/^look:/);
  });
});

describe("collectPieces", () => {
  it("finds still meshes with their transform from the root", () => {
    const root = new Group();
    const building = new Group();
    building.position.set(2, 0, 3);
    const wall = part("#ffffff");
    wall.position.set(0, 1, 0);
    building.add(wall);
    root.add(building);
    const pieces = collectPieces(root, {}, new Set(), new Set());
    expect(pieces).toHaveLength(1);
    expect(new Vector3().setFromMatrixPosition(pieces[0]!.matrix)).toEqual(
      new Vector3(2, 1, 3),
    );
  });

  it("skips live, hidden and nested-batch subtrees and the merged meshes", () => {
    const root = new Group();
    const live = new Group();
    live.userData.live = true;
    live.add(part("#ffffff"));
    const nested = new Group();
    nested.userData.batchRoot = true;
    nested.add(part("#ffffff"));
    const hidden = part("#ffffff");
    hidden.visible = false;
    const merged = part("#ffffff");
    const kept = part("#ffffff");
    root.add(live, nested, hidden, merged, kept);
    const pieces = collectPieces(root, {}, new Set([merged]), new Set());
    expect(pieces.map((p) => p.mesh)).toEqual([kept]);
  });

  it("still counts parts the batch hid itself", () => {
    const root = new Group();
    const mine = part("#ffffff");
    mine.visible = false;
    root.add(mine);
    expect(collectPieces(root, {}, new Set(), new Set([mine]))).toHaveLength(1);
  });

  it("looks inside meshes it can't merge", () => {
    const root = new Group();
    const parent = part("#ffffff");
    parent.position.x = 1;
    const child = part("#ffffff");
    child.position.x = 1;
    parent.add(child);
    root.add(parent);
    const pieces = collectPieces(root, {}, new Set(), new Set());
    expect(pieces.map((p) => p.mesh)).toEqual([child]);
    expect(pieces[0]!.matrix.elements[12]).toBe(2);
  });
});

describe("signatureOf", () => {
  it("changes when a piece moves, changes material or goes", () => {
    const a = part("#ff0000");
    const b = part("#00ff00");
    const before = signatureOf([piece(a), piece(b)]);
    expect(sameSignature(before, signatureOf([piece(a), piece(b)]))).toBe(true);
    expect(
      sameSignature(
        before,
        signatureOf([
          piece(a),
          piece(b, new Matrix4().makeTranslation(1, 0, 0)),
        ]),
      ),
    ).toBe(false);
    b.material = partMaterial("#0000ff");
    expect(sameSignature(before, signatureOf([piece(a), piece(b)]))).toBe(
      false,
    );
    expect(sameSignature(before, signatureOf([piece(a)]))).toBe(false);
  });
});

describe("groupPieces", () => {
  it("groups by key in the order keys first appear", () => {
    const red = piece(part("#ff0000"));
    const wood = piece(part("#ff0000", "wood"));
    const green = piece(part("#00ff00"));
    const groups = groupPieces([red, wood, green]);
    expect([...groups.values()]).toEqual([[red, green], [wood]]);
  });
});

describe("mergePieces", () => {
  it("moves every piece into place and keeps each one's triangles", () => {
    const a = part("#ff0000");
    const b = part("#00ff00");
    const merged = mergePieces(
      [piece(a), piece(b, new Matrix4().makeTranslation(5, 0, 0))],
      true,
    );
    const count = box.getAttribute("position").count;
    expect(merged.getAttribute("position").count).toBe(count * 2);
    expect(merged.index?.count).toBe(box.index!.count * 2);
    // The second piece's first vertex, moved 5 along x.
    const first = new Vector3().fromBufferAttribute(
      box.getAttribute("position") as BufferAttribute,
      0,
    );
    const moved = new Vector3().fromBufferAttribute(
      merged.getAttribute("position") as BufferAttribute,
      count,
    );
    expect(moved).toEqual(first.add(new Vector3(5, 0, 0)));
    // Index entries of the second piece point at its own vertices.
    expect(merged.index!.getX(box.index!.count)).toBe(
      box.index!.getX(0) + count,
    );
    merged.computeBoundingBox();
    expect(merged.boundingBox!.max.x).toBeCloseTo(5.5);
  });

  it("stores each piece's linear colour per vertex", () => {
    const merged = mergePieces(
      [piece(part("#ff8800")), piece(part("#0088ff"))],
      true,
    );
    const colors = merged.getAttribute("color");
    const count = box.getAttribute("position").count;
    const orange = new Color("#ff8800");
    const blue = new Color("#0088ff");
    expect([colors.getX(0), colors.getY(0), colors.getZ(0)]).toEqual([
      Math.fround(orange.r),
      Math.fround(orange.g),
      Math.fround(orange.b),
    ]);
    expect(colors.getY(count)).toBe(Math.fround(blue.g));
  });

  it("leaves colours out for pieces sharing one material", () => {
    const shared = new MeshStandardMaterial();
    const merged = mergePieces(
      [piece(new Mesh(box, shared)), piece(new Mesh(box, shared))],
      false,
    );
    expect(merged.getAttribute("color")).toBeUndefined();
  });

  it("turns mirrored pieces' triangles back the right way round", () => {
    const flat = new BufferGeometry();
    flat.setAttribute(
      "position",
      new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
    );
    flat.setIndex([0, 1, 2]);
    const mesh = new Mesh(flat, partMaterial("#ffffff"));
    const merged = mergePieces(
      [piece(mesh), piece(mesh, new Matrix4().makeScale(-1, 1, 1))],
      false,
    );
    expect(Array.from(merged.index!.array)).toEqual([0, 1, 2, 3, 5, 4]);
  });

  it("drops pieces squashed flat and handles unindexed shapes", () => {
    const rock = new Mesh(new DodecahedronGeometry(1, 0), partMaterial("#888"));
    const merged = mergePieces(
      [piece(rock), piece(rock, new Matrix4().makeScale(1, 0, 1))],
      false,
    );
    const count = rock.geometry.getAttribute("position").count;
    expect(merged.getAttribute("position").count).toBe(count);
    expect(merged.index!.count).toBe(count);
  });
});

describe("tintedMaterial", () => {
  it("is the same look in white, coloured per vertex, shared per look", () => {
    const source = partMaterial("#aa3300", { finish: "wood" });
    const tinted = tintedMaterial(source) as MeshStandardMaterial;
    expect(tinted.vertexColors).toBe(true);
    expect(tinted.color.getHex()).toBe(0xffffff);
    expect(tinted.roughness).toBe(source.roughness);
    expect(tinted.metalness).toBe(source.metalness);
    expect(tinted.flatShading).toBe(source.flatShading);
    expect(tintedMaterial(partMaterial("#0033aa", { finish: "wood" }))).toBe(
      tinted,
    );
    expect(tintedMaterial(partMaterial("#0033aa"))).not.toBe(tinted);
  });
});
