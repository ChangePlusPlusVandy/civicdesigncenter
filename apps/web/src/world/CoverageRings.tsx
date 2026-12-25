import { useSyncExternalStore } from "react";
import { toWorld } from "./scene";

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

// A flat dot over the placement cells. Those are see-through, so they draw
// after every solid thing and would cover a solid dot: `order` puts it after
// them.
function Dot({
  radius,
  color,
  order,
}: {
  radius: number;
  color: string;
  order: number;
}) {
  return (
    <mesh renderOrder={order}>
      <circleGeometry args={[radius, 20]} />
      <meshBasicMaterial
        color={color}
        transparent
        depthWrite={false}
        toneMapped={false}
        fog={false}
      />
    </mesh>
  );
}

export function CoverageRings() {
  const { rings, spots } = useSyncExternalStore(subscribe, () => marks);
  return (
    <group>
      {rings.map(({ x, y, reach }) => {
        const [wx, wz] = toWorld(x, y);
        // A four-sided ring lying flat is a diamond: every cell centre within
        // `reach` steps sits inside it.
        return (
          <mesh
            key={`ring-${x}-${y}`}
            position={[wx, 0.05, wz]}
            rotation-x={-Math.PI / 2}
          >
            <ringGeometry args={[reach + 0.38, reach + 0.5, 4]} />
            <meshBasicMaterial
              color="#38bdf8"
              transparent
              opacity={0.85}
              depthWrite={false}
              toneMapped={false}
              fog={false}
            />
          </mesh>
        );
      })}
      {spots.map(({ x, y, tone }) => {
        const [wx, wz] = toWorld(x, y);
        return (
          <group
            key={`spot-${x}-${y}`}
            position={[wx, 0.06, wz]}
            rotation-x={-Math.PI / 2}
          >
            <Dot radius={0.2} color="#ffffff" order={1} />
            <Dot
              radius={0.15}
              color={tone === "good" ? "#15803d" : "#f97316"}
              order={2}
            />
          </group>
        );
      })}
    </group>
  );
}
