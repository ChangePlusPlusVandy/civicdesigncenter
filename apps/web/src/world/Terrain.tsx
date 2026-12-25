import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  MeshStandardMaterial,
  Object3D,
  Plane,
  Vector3,
  type Group,
  type InstancedMesh,
  type Intersection,
  type Mesh,
  type Raycaster,
} from "three";
import {
  COMMONS,
  MAP_HEIGHT,
  MAP_WIDTH,
  type CommonsView,
  type GameMap,
  type PublicCity,
  type Tile,
} from "@cs/idle";
import { Ball } from "./parts";
import { MapContext, MotionContext, hash, toWorld } from "./scene";
import { WATER_LEVEL, terrainOf } from "./terrainField";
import {
  SCATTER_LIMITS,
  isLowEndDevice,
  occupiedTiles,
  scatterOf,
  visibleSpots,
  type ScatterSpot,
} from "./terrainScatter";

export interface TileHandlers {
  onTileHover?: (tile: Tile | null) => void;
  onTileClick?: (tile: Tile) => void;
}

const CLEAN_WATER = new Color("#4aa6cc");
const DIRTY_WATER = new Color("#7d7448");
const TREE_COLORS = ["#3f7a3a", "#4c8a3f", "#356b35", "#5d9746"];
const ROCK_COLORS = {
  clay: ["#b8693f", "#a65a35", "#cf8250"],
  copper: ["#3f9c84", "#c27a3e", "#5aae96"],
};
const palette = (hexes: string[]) => hexes.map((hex) => new Color(hex));
const TUFT_COLORS = palette(["#7fb04e", "#93c25e", "#6e9f44", "#a7bd60"]);
const SHRUB_COLORS = palette(["#4f8a3d", "#5f9a48", "#3f7a37", "#6f9f4a"]);
const STONE_COLORS = palette(["#9a958a", "#8a857a", "#aba59a", "#7f7a70"]);

interface TreeSpot {
  x: number;
  y: number;
  z: number;
  scale: number;
  color: string;
  commons: "westWoods" | "eastWoods";
  // Trees disappear in this order as the woods are cut down.
  rank: number;
}

interface Layout {
  deposits: Tile[];
  trees: TreeSpot[];
}

const layouts = new WeakMap<GameMap, Layout>();

// Which tiles hold deposits, and where the trees stand. Worked out once per
// map.
function layoutOf(map: GameMap): Layout {
  const cached = layouts.get(map);
  if (cached) return cached;
  const layout: Layout = {
    deposits: map.tiles.filter(
      (tile) => tile.kind === "clay" || tile.kind === "copper",
    ),
    trees: treesOf(map),
  };
  layouts.set(map, layout);
  return layout;
}

function treesOf(map: GameMap): TreeSpot[] {
  const terrain = terrainOf(map);
  return map.tiles
    .filter((tile) => tile.kind === "woods")
    .flatMap(({ x, y, commons }) => {
      const [cx, cz] = toWorld(x, y);
      const count = 2 + Math.round(hash(x, y, 1));
      return Array.from({ length: count }, (_, i) => {
        const tx = cx + (hash(x, y, 2 + i) - 0.5) * 0.6;
        const tz = cz + (hash(x, y, 6 + i) - 0.5) * 0.6;
        return {
          x: tx,
          y: terrain.heightAt(tx, tz),
          z: tz,
          scale: 0.75 + hash(x, y, 10 + i) * 0.55,
          color: TREE_COLORS[Math.floor(hash(x, y, 14 + i) * 4)] ?? "#4c8a3f",
          commons: commons === "eastWoods" ? "eastWoods" : "westWoods",
          rank: hash(x, y, 18 + i),
        };
      });
    });
}

const dummy = new Object3D();
const scratch = new Color();

function place(
  mesh: InstancedMesh,
  index: number,
  position: [number, number, number],
  scale = 1,
  rotationY = 0,
) {
  dummy.position.set(...position);
  dummy.rotation.set(0, rotationY, 0);
  dummy.scale.setScalar(scale);
  dummy.updateMatrix();
  mesh.setMatrixAt(index, dummy.matrix);
}

function finish(mesh: InstancedMesh) {
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
}

function tileAtPoint(map: GameMap, x: number, z: number): Tile | undefined {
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
function tilePicker(map: GameMap) {
  return function pick(
    this: Mesh,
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

function tileEvents(map: GameMap, { onTileHover, onTileClick }: TileHandlers) {
  if (!onTileHover && !onTileClick) return {};
  const pick = (event: ThreeEvent<PointerEvent | MouseEvent>) =>
    tileAtPoint(map, event.point.x, event.point.z);
  return {
    raycast: tilePicker(map),
    onPointerMove: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation();
      const tile = pick(event);
      if (tile) onTileHover?.(tile);
    },
    onPointerOut: () => onTileHover?.(null),
    onClick: (event: ThreeEvent<MouseEvent>) => {
      event.stopPropagation();
      // A drag that pans the map should not also select a tile.
      if (event.delta > 6) return;
      const tile = pick(event);
      if (tile) onTileClick?.(tile);
    },
  };
}

// A geometry made once per map and freed with the component.
function useMapGeometry(
  map: GameMap,
  build: (map: GameMap) => BufferGeometry,
): BufferGeometry {
  const geometry = useMemo(() => build(map), [map, build]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return geometry;
}

function groundGeometry(map: GameMap): BufferGeometry {
  const { positions, colors } = terrainOf(map);
  const ground = new BufferGeometry();
  ground.setAttribute("position", new BufferAttribute(positions, 3));
  ground.setAttribute("color", new BufferAttribute(colors, 3));
  ground.computeVertexNormals();
  ground.computeBoundingSphere();
  return ground;
}

function waterGeometry(map: GameMap): BufferGeometry {
  const water = new BufferGeometry();
  water.setAttribute("position", new BufferAttribute(terrainOf(map).water, 3));
  water.computeVertexNormals();
  water.computeBoundingSphere();
  return water;
}

// The ground: one mesh for the whole map, shaped and coloured by
// terrainField.
function Ground({ onTileHover, onTileClick }: TileHandlers) {
  const map = useContext(MapContext);
  const geometry = useMapGeometry(map, groundGeometry);
  const events = useMemo(
    () => tileEvents(map, { onTileHover, onTileClick }),
    [map, onTileHover, onTileClick],
  );
  return (
    <mesh geometry={geometry} receiveShadow {...events}>
      <meshStandardMaterial vertexColors flatShading roughness={0.95} />
    </mesh>
  );
}

// Small waves, moved on the GPU: three overlapping ripples lift the
// surface's vertices, and flat shading turns them into glinting facets. The
// water's sides at the island's edge keep their bottom still.
const WAVES = /* glsl */ `
  float surface = step(-0.2, position.y);
  transformed.y += surface * (
    sin(position.x * 2.3 + uTime * 1.1) * 0.011 +
    sin(position.z * 3.1 - uTime * 0.8) * 0.009 +
    sin((position.x - position.z) * 6.0 + uTime * 1.9) * 0.004);
`;

// The water's material, and a function that moves its waves on by `seconds`.
function waterMaterial(): {
  material: MeshStandardMaterial;
  advance: (seconds: number) => void;
} {
  const time = { value: 0 };
  const material = new MeshStandardMaterial({
    color: CLEAN_WATER,
    roughness: 0.25,
    metalness: 0.1,
    transparent: true,
    opacity: 0.86,
    flatShading: true,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = `uniform float uTime;\n${shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>\n${WAVES}`,
    )}`;
  };
  material.customProgramCacheKey = () => "terrain-water";
  return {
    material,
    advance: (seconds) => {
      time.value += seconds;
    },
  };
}

// The river's surface. Waves move with frame time (dt), so they keep the same
// pace at any frame rate; with reduced motion they hold still.
function Water({ murk }: { murk: number }) {
  const animate = useContext(MotionContext);
  const map = useContext(MapContext);
  const invalidate = useThree((state) => state.invalidate);
  const [{ material, advance }] = useState(waterMaterial);
  const geometry = useMapGeometry(map, waterGeometry);

  useEffect(() => () => material.dispose(), [material]);

  useLayoutEffect(() => {
    material.color
      .copy(CLEAN_WATER)
      .lerp(DIRTY_WATER, Math.min(Math.max(murk, 0), 1));
    invalidate();
  }, [murk, material, invalidate]);

  useFrame((_, delta) => {
    // A long pause (a hidden tab) shouldn't make the waves jump.
    if (animate) advance(Math.min(delta, 0.1));
  });

  return <mesh geometry={geometry} material={material} receiveShadow />;
}

// Trees thin out as their woods are cut, in 10% steps.
function Trees({
  fullness,
}: {
  fullness: Record<"westWoods" | "eastWoods", number>;
}) {
  const TREES = layoutOf(useContext(MapContext)).trees;
  const trunks = useRef<InstancedMesh>(null);
  const crowns = useRef<InstancedMesh>(null);
  const west = Math.round(fullness.westWoods * 10) / 10;
  const east = Math.round(fullness.eastWoods * 10) / 10;

  useLayoutEffect(() => {
    const trunkMesh = trunks.current;
    const crownMesh = crowns.current;
    if (!trunkMesh || !crownMesh) return;
    TREES.forEach((tree, i) => {
      const share = tree.commons === "westWoods" ? west : east;
      const scale = tree.rank < share + 0.05 ? tree.scale : 0;
      place(trunkMesh, i, [tree.x, tree.y + 0.12 * tree.scale, tree.z], scale);
      place(
        crownMesh,
        i,
        [tree.x, tree.y + 0.52 * tree.scale, tree.z],
        scale,
        tree.scale * 9,
      );
      crownMesh.setColorAt(i, scratch.set(tree.color));
    });
    finish(trunkMesh);
    finish(crownMesh);
  }, [west, east, TREES]);

  return (
    <group>
      <instancedMesh
        ref={trunks}
        args={[undefined, undefined, TREES.length]}
        castShadow
      >
        <cylinderGeometry args={[0.035, 0.055, 0.24, 5]} />
        <meshStandardMaterial color="#6e4b2c" />
      </instancedMesh>
      <instancedMesh
        ref={crowns}
        args={[undefined, undefined, TREES.length]}
        castShadow
        receiveShadow
      >
        <coneGeometry args={[0.25, 0.6, 7]} />
        <meshStandardMaterial flatShading roughness={0.9} />
      </instancedMesh>
    </group>
  );
}

function Rocks() {
  const map = useContext(MapContext);
  const DEPOSITS = layoutOf(map).deposits;
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const terrain = terrainOf(map);
    DEPOSITS.forEach((tile, t) => {
      const [cx, cz] = toWorld(tile.x, tile.y);
      const colors =
        tile.kind === "clay" ? ROCK_COLORS.clay : ROCK_COLORS.copper;
      for (let i = 0; i < 3; i++) {
        const scale = 0.7 + hash(tile.x, tile.y, 20 + i) * 0.6;
        const x = cx + (hash(tile.x, tile.y, 23 + i) - 0.5) * 0.55;
        const z = cz + (hash(tile.x, tile.y, 26 + i) - 0.5) * 0.55;
        place(
          mesh,
          t * 3 + i,
          [x, terrain.heightAt(x, z) + 0.08 * scale, z],
          scale,
          hash(tile.x, tile.y, 29 + i) * Math.PI,
        );
        mesh.setColorAt(t * 3 + i, scratch.set(colors[i] ?? "#999999"));
      }
    });
    finish(mesh);
  }, [DEPOSITS, map]);
  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, DEPOSITS.length * 3]}
      castShadow
      receiveShadow
    >
      <dodecahedronGeometry args={[0.17, 0]} />
      <meshStandardMaterial flatShading roughness={0.8} />
    </instancedMesh>
  );
}

// A grass tuft: three thin blades leaning out from the middle.
function tuftGeometry(): BufferGeometry {
  const points: number[] = [];
  for (let k = 0; k < 3; k++) {
    const angle = (k * Math.PI * 2) / 3 + 0.4;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const lean = 0.05 + k * 0.008;
    points.push(
      dx * 0.016 - dz * 0.022,
      0,
      dz * 0.016 + dx * 0.022,
      dx * 0.016 + dz * 0.022,
      0,
      dz * 0.016 - dx * 0.022,
      dx * lean,
      0.14 + k * 0.015,
      dz * lean,
    );
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(points), 3),
  );
  geometry.computeVertexNormals();
  return geometry;
}

// One instanced mesh (one draw call) per kind of decoration. Spots on a plot
// tile disappear when something is built there.
function Scattered({
  spots,
  limit,
  occupied,
  colors,
  lift,
  squash,
  castShadow = false,
  children,
}: {
  spots: readonly ScatterSpot[];
  limit: number;
  occupied: ReadonlySet<number> | null;
  colors: Color[];
  lift: number;
  squash: number;
  castShadow?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<InstancedMesh>(null);
  const capacity = Math.max(Math.min(limit, spots.length), 1);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const shown = visibleSpots(spots, limit, occupied);
    shown.forEach((spot, i) => {
      dummy.position.set(spot.x, spot.y + lift * spot.scale, spot.z);
      dummy.rotation.set(0, spot.turn, 0);
      dummy.scale.set(spot.scale, spot.scale * squash, spot.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      const color = colors[Math.floor(spot.shade * colors.length)];
      if (color) mesh.setColorAt(i, color);
    });
    mesh.count = shown.length;
    finish(mesh);
  }, [spots, limit, occupied, colors, lift, squash]);
  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, capacity]}
      castShadow={castShadow}
    >
      {children}
    </instancedMesh>
  );
}

function Scatter({ occupied }: { occupied: ReadonlySet<number> | null }) {
  const map = useContext(MapContext);
  const [low] = useState(isLowEndDevice);
  const limits = SCATTER_LIMITS[low ? "low" : "full"];
  const spots = scatterOf(map);
  const [tuft] = useState(tuftGeometry);
  useEffect(() => () => tuft.dispose(), [tuft]);
  return (
    <group>
      <Scattered
        spots={spots.tufts}
        limit={limits.tufts}
        occupied={occupied}
        colors={TUFT_COLORS}
        lift={0}
        squash={1}
      >
        <primitive object={tuft} attach="geometry" />
        <meshStandardMaterial side={DoubleSide} flatShading roughness={1} />
      </Scattered>
      <Scattered
        spots={spots.shrubs}
        limit={limits.shrubs}
        occupied={occupied}
        colors={SHRUB_COLORS}
        lift={0.05}
        squash={0.8}
        castShadow
      >
        <icosahedronGeometry args={[0.1, 0]} />
        <meshStandardMaterial flatShading roughness={0.9} />
      </Scattered>
      <Scattered
        spots={spots.stones}
        limit={limits.stones}
        occupied={occupied}
        colors={STONE_COLORS}
        lift={0.012}
        squash={0.6}
      >
        <dodecahedronGeometry args={[0.065, 0]} />
        <meshStandardMaterial flatShading roughness={0.85} />
      </Scattered>
    </group>
  );
}

// Only on the join-page backdrop: soft clouds drifting high above the map.
const CLOUDS = Array.from({ length: 5 }, (_, i) => ({
  x: -13 + i * 6 + hash(i, 1) * 3,
  y: 7 + hash(i, 2),
  z: -8 + hash(i, 3) * 16,
  speed: 0.2 + hash(i, 4) * 0.15,
  scale: 0.55 + hash(i, 5) * 0.3,
}));

export function Clouds() {
  const animate = useContext(MotionContext);
  const refs = useRef<(Group | null)[]>([]);
  useFrame(({ clock }) => {
    if (!animate) return;
    refs.current.forEach((cloud, i) => {
      const spec = CLOUDS[i];
      if (cloud && spec) {
        cloud.position.x =
          ((spec.x + clock.elapsedTime * spec.speed + 15) % 30) - 15;
      }
    });
  });
  return (
    <group>
      {CLOUDS.map((cloud, i) => (
        <group
          key={i}
          ref={(group) => {
            refs.current[i] = group;
          }}
          position={[cloud.x, cloud.y, cloud.z]}
          scale={cloud.scale}
        >
          {(
            [
              [0, 0, 0, 0.6],
              [0.55, -0.1, 0.1, 0.45],
              [-0.5, -0.12, -0.05, 0.42],
            ] as const
          ).map(([x, y, z, r], j) => (
            <Ball
              key={j}
              radius={r}
              detail={0}
              position={[x, y, z]}
              color="#ffffff"
              opacity={0.85}
              shadow={false}
            />
          ))}
        </group>
      ))}
    </group>
  );
}

export function Terrain({
  commons,
  cities,
  ...handlers
}: {
  commons: CommonsView[];
  // Where buildings stand, so decoration clears their tiles. Without it, no
  // decoration grows inside city plots.
  cities?: PublicCity[];
} & TileHandlers) {
  const river = commons.find((c) => c.id === "river");
  const fullness = useMemo(() => {
    const share = (id: "westWoods" | "eastWoods") =>
      (commons.find((c) => c.id === id)?.stocks.wood ?? 0) /
      (COMMONS[id].stocks.wood?.cap ?? 1);
    return { westWoods: share("westWoods"), eastWoods: share("eastWoods") };
  }, [commons]);
  // Changes only when a building goes up or comes down.
  const builtKey = cities
    ? [...occupiedTiles(cities.flatMap((city) => city.buildings))]
        .sort((a, b) => a - b)
        .join(",")
    : null;
  const occupied = useMemo(
    () =>
      builtKey === null
        ? null
        : new Set(builtKey ? builtKey.split(",").map(Number) : []),
    [builtKey],
  );

  return (
    <group>
      {/* The island the map sits on. */}
      <mesh position={[0, -0.95, 0]} receiveShadow>
        <boxGeometry args={[MAP_WIDTH + 0.3, 1.4, MAP_HEIGHT + 0.3]} />
        <meshStandardMaterial color="#8b6a48" roughness={1} />
      </mesh>
      <mesh position={[0, -1.9, 0]}>
        <boxGeometry args={[MAP_WIDTH - 0.8, 0.6, MAP_HEIGHT - 0.8]} />
        <meshStandardMaterial color="#6d5137" roughness={1} />
      </mesh>
      <Ground {...handlers} />
      <Water murk={(river?.pollution ?? 0) / 40} />
      <Trees fullness={fullness} />
      <Rocks />
      <Scatter occupied={occupied} />
    </group>
  );
}
