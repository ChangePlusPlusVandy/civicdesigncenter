// Locked land on the map: each city's outer fields stay greyed out, with a
// padlock, until they open. The viewer's own city also gets a tag saying
// what opens each field.

import {
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { Object3D, type InstancedMesh } from "three";
import {
  LAND_FIELDS,
  fieldTiles,
  type CityId,
  type GameMap,
  type PublicCity,
} from "@cs/idle";
import { MapTag, type Label } from "./Labels";
import { MapContext, toWorld } from "./scene";

const FIELDS = [1, 2] as const;
const LOCK = "#7c847e";
const SHACKLE_Y = 0.24;

// The middle of a field, in world units, for its lock and tag.
function centre(tiles: { x: number; y: number }[]): [number, number] {
  const x = tiles.reduce((sum, t) => sum + t.x, 0) / tiles.length;
  const y = tiles.reduce((sum, t) => sum + t.y, 0) / tiles.length;
  return toWorld(x, y);
}

type Spot = [x: number, y: number, z: number];

const dummy = new Object3D();

// One shape at many spots, drawn in a single call. A new city greys out a lot
// of cells, and a mesh for each would slow small laptops down.
function Copies({
  spots,
  tilt = 0,
  children,
}: {
  spots: Spot[];
  tilt?: number;
  children: ReactNode;
}) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    spots.forEach((spot, i) => {
      dummy.position.set(...spot);
      dummy.rotation.set(tilt, 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [spots, tilt]);
  if (!spots.length) return null;
  return (
    <instancedMesh
      key={spots.length}
      ref={ref}
      args={[undefined, undefined, spots.length]}
      receiveShadow
    >
      {children}
    </instancedMesh>
  );
}

export function LandFog({ cities }: { cities: PublicCity[] }) {
  const map = useContext(MapContext);
  // Projections arrive every tick; land opens a few times a game.
  const locked = cities
    .flatMap((city) =>
      FIELDS.filter((field) => field > city.land).map(
        (field) => `${city.id}-${field}`,
      ),
    )
    .join(" ");
  const { cells, bodies, shackles } = useMemo(() => {
    const fields = locked
      .split(" ")
      .filter(Boolean)
      .map((key) => {
        const [id, field] = key.split("-");
        return fieldTiles(map, id as CityId, Number(field) as 1 | 2);
      })
      .filter((tiles) => tiles.length);
    const locks = fields.map(centre);
    return {
      cells: fields.flat().map(({ x, y }): Spot => {
        const [wx, wz] = toWorld(x, y);
        return [wx, 0.02, wz];
      }),
      bodies: locks.map(([x, z]): Spot => [x, 0.11, z]),
      shackles: locks.map(([x, z]): Spot => [x, SHACKLE_Y, z]),
    };
  }, [locked, map]);
  return (
    <group>
      <Copies spots={cells}>
        <boxGeometry args={[0.98, 0.03, 0.98]} />
        <meshStandardMaterial
          color="#b9bfba"
          roughness={0.85}
          transparent
          opacity={0.6}
          depthWrite={false}
        />
      </Copies>
      <Copies spots={bodies}>
        <boxGeometry args={[0.2, 0.16, 0.08]} />
        <meshStandardMaterial color={LOCK} roughness={0.85} flatShading />
      </Copies>
      <Copies spots={shackles} tilt={Math.PI / 2}>
        <cylinderGeometry args={[0.06, 0.06, 0.1, 8]} />
        <meshStandardMaterial color={LOCK} roughness={0.85} flatShading />
      </Copies>
    </group>
  );
}

// Tags over the viewer's locked fields: "🔒 8 people or 40 coins".
export function landLabels(
  map: GameMap,
  cities: PublicCity[],
  myCityId: CityId | undefined,
): Label[] {
  const city = cities.find((c) => c.id === myCityId);
  if (!city) return [];
  return FIELDS.filter((field) => field > city.land).flatMap((field) => {
    const tiles = fieldTiles(map, city.id, field);
    const rule = LAND_FIELDS[field - 1];
    if (!tiles.length || !rule) return [];
    const [x, z] = centre(tiles);
    const text =
      field === city.land + 1
        ? `🔒 ${rule.people} people or ${rule.cost} coins`
        : `🔒 ${rule.people} people`;
    return [
      {
        id: `land-${field}`,
        position: [x, 0.45, z] as [number, number, number],
        node: <MapTag text={text} kind="landmark" />,
      },
    ];
  });
}
