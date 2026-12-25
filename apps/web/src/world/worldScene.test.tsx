// The map's pieces in a real scene graph, with a renderer that draws nothing.

import { act, createRoot, extend } from "@react-three/fiber";
import type { ReactElement } from "react";
import * as THREE from "three";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { PROJECT_IDS, getMap, type Building, type ProjectView } from "@cs/idle";
import { BuildingModel } from "./Buildings";
import { CoverageRings, setZoneMarks } from "./CoverageRings";
import type { Look } from "./houseModel";
import { TileMarkers } from "./Markers";
import { MomentMarker } from "./MomentMarker";
import { ProjectSites } from "./ProjectSites";
import { toWorld } from "./scene";
import { CitySmoke } from "./storySmoke";
import { terrainOf } from "./terrainField";
import { buildDemoWorld } from "./demoWorld";

beforeAll(() => {
  extend(THREE as unknown as Parameters<typeof extend>[0]);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // The haze paints its texture once.
  vi.stubGlobal("document", {
    createElement: () => ({ getContext: () => null }),
  });
});

const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
});

async function draw(element: ReactElement) {
  const canvas = {
    addEventListener() {},
    removeEventListener() {},
    style: {},
  } as unknown as HTMLCanvasElement;
  const gl = {
    domElement: canvas,
    render() {},
    setPixelRatio() {},
    setSize() {},
    dispose() {},
    shadowMap: {},
    xr: { addEventListener() {}, removeEventListener() {} },
  } as unknown as THREE.WebGLRenderer;
  const root = createRoot(canvas);
  roots.push(root);
  await root.configure({
    gl,
    frameloop: "never",
    dpr: 1,
    size: { width: 100, height: 100, top: 0, left: 0 },
  });
  let store: ReturnType<typeof root.render> | undefined;
  await act(async () => {
    store = root.render(element);
  });
  const { scene, advance } = store!.getState();
  const meshes = () => {
    const found: THREE.Mesh[] = [];
    scene.updateMatrixWorld();
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh) found.push(o);
    });
    return found;
  };
  return { meshes, advance };
}

const look: Look = {
  variant: 0,
  gloom: 0,
  soot: 0,
  fill: 1,
  litShare: 0.5,
  crowded: true,
  boarded: false,
  thriving: true,
};

it("draws a whole home in two draw calls at every level", async () => {
  for (const level of [1, 2, 3]) {
    const building: Building = {
      id: "b4",
      kind: "house",
      x: 5,
      y: 5,
      level,
      running: true,
      status: "ok",
      lastOutput: {},
    };
    const { meshes } = await draw(
      <BuildingModel building={building} color="#d9574a" look={look} />,
    );
    expect(meshes()).toHaveLength(2);
  }
});

it("draws the placement cells over the haze, in the same colours in any light", async () => {
  const city = buildDemoWorld("classic").cities[0]!;
  const { meshes } = await draw(
    <>
      <CitySmoke city={city} smog={1} fill={new Map()} />
      <TileMarkers placementCells={[{ x: 2, y: 2, ok: true }]} />
    </>,
  );
  const material = (mesh: THREE.Mesh) =>
    mesh.material as THREE.MeshBasicMaterial;
  const haze = meshes().find((mesh) => material(mesh).map)!;
  const cell = meshes().find((mesh) => mesh.geometry.type === "PlaneGeometry")!;
  expect(haze.renderOrder).toBeLessThan(cell.renderOrder);
  expect(material(cell).toneMapped).toBe(false);
  expect(material(cell).fog).toBe(false);
});

it("draws the help and hurt dots over the placement cells", async () => {
  setZoneMarks({ rings: [], spots: [{ x: 2, y: 2, tone: "good" }] });
  const { meshes } = await draw(
    <>
      <CoverageRings />
      <TileMarkers placementCells={[{ x: 2, y: 2, ok: true }]} />
    </>,
  );
  setZoneMarks(null);
  const [rim, dot, cell] = meshes() as [THREE.Mesh, THREE.Mesh, THREE.Mesh];
  // Solid things are drawn before every see-through one, whatever their order.
  for (const mesh of [rim, dot, cell])
    expect((mesh.material as THREE.Material).transparent).toBe(true);
  expect(cell.renderOrder).toBeLessThan(rim.renderOrder);
  expect(rim.renderOrder).toBeLessThan(dot.renderOrder);
});

it("keeps the hover highlight above every hill", async () => {
  const map = getMap("classic");
  const { heightAt } = terrainOf(map);
  for (const tile of map.tiles) {
    if (tile.kind === "water") continue;
    const { meshes } = await draw(<TileMarkers hovered={tile} />);
    const { y } = meshes()[0]!.position;
    const [x, z] = toWorld(tile.x, tile.y);
    for (let dx = -0.48; dx <= 0.48; dx += 0.12)
      for (let dz = -0.48; dz <= 0.48; dz += 0.12)
        expect(y).toBeGreaterThan(heightAt(x + dx, z + dz));
  }
});

// The game map's shadows are redrawn only when the world changes
// (shadowsFollowMotion).
it("lets nothing that moves at a project's site or a moment cast a shadow", async () => {
  const site = (id: ProjectView["id"], i: number, done: boolean) =>
    ({
      id,
      owner: null,
      site: { x: i, y: done ? 1 : 0 },
      progress: done ? 1 : 0.6,
      done,
    }) as unknown as ProjectView;
  const projects = PROJECT_IDS.flatMap((id, i) => [
    site(id, i, false),
    site(id, i, true),
  ]).map((project, i) => ({ ...project, owner: null, key: i }));
  for (const half of [false, true]) {
    const { meshes, advance } = await draw(
      <>
        <ProjectSites projects={projects.filter((p) => p.done === half)} />
        <MomentMarker
          moment={
            { kind: "trade-cart", x: 3, y: 3 } as Parameters<
              typeof MomentMarker
            >[0]["moment"]
          }
        />
      </>,
    );
    const casters = () =>
      meshes()
        .filter((mesh) => mesh.castShadow)
        .map((mesh) => mesh.matrixWorld.toArray());
    advance(1);
    const before = casters();
    const all = meshes().map((mesh) => mesh.matrixWorld.toArray());
    advance(3);
    expect(casters()).toEqual(before);
    // Something did move.
    expect(meshes().map((mesh) => mesh.matrixWorld.toArray())).not.toEqual(all);
  }
});
