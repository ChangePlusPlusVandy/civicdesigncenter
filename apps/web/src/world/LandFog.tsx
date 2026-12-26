// Locked land on the map: each city's outer fields stay greyed out, with a
// padlock, until they open. The viewer's own city also gets a tag saying
// what opens each field.

import { useContext } from "react";
import {
  LAND_FIELDS,
  fieldTiles,
  type CityId,
  type GameMap,
  type PublicCity,
} from "@cs/idle";
import { MapTag, type Label } from "./Labels";
import { Box, Cylinder } from "./parts";
import { MapContext, toWorld } from "./scene";
import { StaticBatch } from "./StaticBatch";

const FIELDS = [1, 2] as const;

// The middle of a field, in world units, for its lock and tag.
function centre(tiles: { x: number; y: number }[]): [number, number] {
  const x = tiles.reduce((sum, t) => sum + t.x, 0) / tiles.length;
  const y = tiles.reduce((sum, t) => sum + t.y, 0) / tiles.length;
  return toWorld(x, y);
}

function Padlock({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <Box size={[0.2, 0.16, 0.08]} color="#7c847e" />
      <Cylinder
        radius={0.06}
        height={0.1}
        position={[0, 0.16, 0]}
        rotation={[Math.PI / 2, 0, 0]}
        color="#7c847e"
        sides={8}
        shadow={false}
      />
    </group>
  );
}

export function LandFog({ cities }: { cities: PublicCity[] }) {
  const map = useContext(MapContext);
  // The padlocks in a couple of draw calls; each field's see-through tiles
  // merged on their own, so they are still sorted field by field.
  return (
    <StaticBatch>
      {cities.flatMap((city) =>
        FIELDS.filter((field) => field > city.land).map((field) => {
          const tiles = fieldTiles(map, city.id, field);
          if (!tiles.length) return null;
          const [cx, cz] = centre(tiles);
          return (
            <group key={`${city.id}-${field}`}>
              <StaticBatch transparent>
                {tiles.map(({ x, y }) => {
                  const [wx, wz] = toWorld(x, y);
                  return (
                    <Box
                      key={`${x},${y}`}
                      size={[0.98, 0.03, 0.98]}
                      position={[wx, 0.005, wz]}
                      color="#b9bfba"
                      opacity={0.6}
                      shadow={false}
                    />
                  );
                })}
              </StaticBatch>
              <Padlock position={[cx, 0.03, cz]} />
            </group>
          );
        }),
      )}
    </StaticBatch>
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
