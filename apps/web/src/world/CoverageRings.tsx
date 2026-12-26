import { useSyncExternalStore } from "react";
import { MeshBasicMaterial } from "three";
import { toWorld } from "./scene";
import { StaticBatch } from "./StaticBatch";

// Shared by every ring and spot, so each kind merges into one draw call
// (StaticBatch).
const RING = new MeshBasicMaterial({
  color: "#38bdf8",
  transparent: true,
  opacity: 0.85,
  depthWrite: false,
});
const GOOD_SPOT = new MeshBasicMaterial({
  color: "#22c55e",
  depthWrite: false,
});
const BAD_SPOT = new MeshBasicMaterial({
  color: "#f97316",
  depthWrite: false,
});

// What the map should show about where buildings help each other: the
// diamond each park reaches (coverage) and, while placing, the spots that
// would help (+) or hurt (−) their neighbors (adjacency). The play page sets
// it with setZoneMarks; the canvas draws it without new props.
export interface ZoneMarks {
  // Centers of coverage diamonds, and how many steps each reaches.
  rings: { x: number; y: number; reach: number }[];
  spots: { x: number; y: number; tone: "good" | "bad" }[];
}

const EMPTY: ZoneMarks = { rings: [], spots: [] };
let marks = EMPTY;
const listeners = new Set<() => void>();

export function setZoneMarks(next: ZoneMarks | null) {
  marks = next ?? EMPTY;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function CoverageRings() {
  const { rings, spots } = useSyncExternalStore(subscribe, () => marks);
  return (
    <StaticBatch>
      {/* Rings are one colour, so where two overlap the order they are
          blended in makes no difference. */}
      <StaticBatch transparent>
        {rings.map(({ x, y, reach }) => {
          const [wx, wz] = toWorld(x, y);
          // A four-sided ring lying flat is a diamond: every cell centre within
          // `reach` steps sits inside it.
          return (
            <mesh
              key={`ring-${x}-${y}`}
              position={[wx, 0.05, wz]}
              rotation-x={-Math.PI / 2}
              material={RING}
            >
              <ringGeometry args={[reach + 0.38, reach + 0.5, 4]} />
            </mesh>
          );
        })}
      </StaticBatch>
      {spots.map(({ x, y, tone }) => {
        const [wx, wz] = toWorld(x, y);
        return (
          <mesh
            key={`spot-${x}-${y}`}
            position={[wx, 0.06, wz]}
            rotation-x={-Math.PI / 2}
            material={tone === "good" ? GOOD_SPOT : BAD_SPOT}
          >
            <circleGeometry args={[0.16, 16]} />
          </mesh>
        );
      })}
    </StaticBatch>
  );
}
