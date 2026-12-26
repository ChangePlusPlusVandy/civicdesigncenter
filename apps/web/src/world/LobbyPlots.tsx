// The projector's lobby: each city's plot glows softly in its colour, with a
// border, so the room sees where every town will grow while students join.
// The glow breathes slowly; with reduced motion it holds still.

import { useContext, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { MeshBasicMaterial } from "three";
import type { PublicCity } from "@cs/idle";
import { Box } from "./parts";
import { MapContext, MotionContext, toWorld } from "./scene";

// The fill's opacity: its middle, and how far it breathes either side.
const GLOW = 0.2;
const GLOW_SWING = 0.07;
// Seconds for one slow breath.
const GLOW_SECONDS = 5;
// The border's width and height, in world units.
const EDGE = 0.07;
const EDGE_HEIGHT = 0.035;

export function LobbyPlots({ cities }: { cities: PublicCity[] }) {
  const map = useContext(MapContext);
  const animate = useContext(MotionContext);
  const fills = useRef(new Map<string, MeshBasicMaterial>());

  useFrame(({ clock }) => {
    if (!animate) return;
    const opacity =
      GLOW +
      GLOW_SWING * Math.sin((2 * Math.PI * clock.elapsedTime) / GLOW_SECONDS);
    for (const fill of fills.current.values()) fill.opacity = opacity;
  });

  return (
    <group>
      {cities.map((city) => {
        const { plot } = map.cityInfo(city.id);
        const [x, z] = toWorld(
          plot.x + (plot.width - 1) / 2,
          plot.y + (plot.height - 1) / 2,
        );
        const w = plot.width;
        const d = plot.height;
        return (
          <group key={city.id} position={[x, 0.012, z]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
              <planeGeometry args={[w, d]} />
              <meshBasicMaterial
                ref={(fill) => {
                  if (fill) fills.current.set(city.id, fill);
                  else fills.current.delete(city.id);
                }}
                color={city.color}
                transparent
                opacity={GLOW}
                depthWrite={false}
              />
            </mesh>
            {(
              [
                [
                  [w, EDGE_HEIGHT, EDGE],
                  [0, 0, -d / 2],
                ],
                [
                  [w, EDGE_HEIGHT, EDGE],
                  [0, 0, d / 2],
                ],
                [
                  [EDGE, EDGE_HEIGHT, d],
                  [-w / 2, 0, 0],
                ],
                [
                  [EDGE, EDGE_HEIGHT, d],
                  [w / 2, 0, 0],
                ],
              ] as const
            ).map(([size, position], i) => (
              <Box
                key={i}
                size={[...size]}
                position={[...position]}
                color={city.color}
                shadow={false}
              />
            ))}
          </group>
        );
      })}
    </group>
  );
}
