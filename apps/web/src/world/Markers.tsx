import { useContext, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { MeshBasicMaterial, type Group } from "three";
import type { Tile } from "@cs/idle";
import { MotionContext, toWorld } from "./scene";
import { StaticBatch } from "./StaticBatch";

// Shared, so the pin's frame and the placement cells merge into a few draw
// calls (StaticBatch).
const PIN_EDGE = new MeshBasicMaterial({ color: "#f5c542" });
function cellMaterial(color: string, opacity: number) {
  return new MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
  });
}
const OPEN_CELL = cellMaterial("#3ddc84", 0.55);
const CLOSED_CELL = cellMaterial("#ef5b4f", 0.4);
const HOVER_CELL = cellMaterial("#ffffff", 0.4);

export interface PlacementCell {
  x: number;
  y: number;
  ok: boolean;
}

function surface(tile: Tile) {
  return tile.kind === "water" ? -0.13 : 0.015;
}

function Pin({ tile }: { tile: Tile }) {
  const animate = useContext(MotionContext);
  const pin = useRef<Group>(null);
  const [x, z] = toWorld(tile.x, tile.y);

  useFrame(({ clock }) => {
    if (!animate || !pin.current) return;
    pin.current.position.y = 1.35 + Math.sin(clock.elapsedTime * 3) * 0.08;
  });

  const edges: [number, number, number, number][] = [
    [0, -0.47, 0.98, 0.06],
    [0, 0.47, 0.98, 0.06],
    [-0.47, 0, 0.06, 0.98],
    [0.47, 0, 0.06, 0.98],
  ];

  return (
    <StaticBatch>
      <group position={[x, 0, z]}>
        {edges.map(([ex, ez, w, d], i) => (
          <mesh
            key={i}
            position={[ex, surface(tile) + 0.03, ez]}
            material={PIN_EDGE}
          >
            <boxGeometry args={[w, 0.05, d]} />
          </mesh>
        ))}
        <group ref={pin} position={[0, 1.35, 0]} userData-live>
          <mesh rotation-x={Math.PI}>
            <coneGeometry args={[0.14, 0.3, 4]} />
            <meshStandardMaterial
              color="#f5c542"
              emissive="#f5a742"
              emissiveIntensity={0.4}
              flatShading
            />
          </mesh>
        </group>
      </group>
    </StaticBatch>
  );
}

function Highlight({
  x,
  y,
  height,
  material,
}: {
  x: number;
  y: number;
  height: number;
  material: MeshBasicMaterial;
}) {
  const [wx, wz] = toWorld(x, y);
  return (
    <mesh
      position={[wx, height, wz]}
      rotation-x={-Math.PI / 2}
      material={material}
    >
      <planeGeometry args={[0.96, 0.96]} />
    </mesh>
  );
}

export function TileMarkers({
  hovered,
  selected,
  placementCells,
}: {
  hovered?: Tile | null;
  selected?: Tile | null;
  placementCells?: PlacementCell[];
}) {
  return (
    <group>
      {/* Flat cells side by side, never overlapping: safe to merge even
          though they are see-through. */}
      <StaticBatch transparent>
        {placementCells?.map(({ x, y, ok }) => (
          <Highlight
            key={`${x}-${y}`}
            x={x}
            y={y}
            height={0.02}
            material={ok ? OPEN_CELL : CLOSED_CELL}
          />
        ))}
      </StaticBatch>
      {hovered ? (
        <Highlight
          x={hovered.x}
          y={hovered.y}
          height={surface(hovered) + 0.01}
          material={HOVER_CELL}
        />
      ) : null}
      {selected ? <Pin tile={selected} /> : null}
    </group>
  );
}
