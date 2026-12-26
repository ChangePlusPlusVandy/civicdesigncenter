import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Billboard } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import {
  BoxGeometry,
  Color,
  InstancedBufferAttribute,
  Matrix4,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Group,
  type InstancedMesh,
  type Mesh,
  type MeshStandardMaterial,
} from "three";
import { BUILDINGS, type PublicCity } from "@cs/idle";
import { BuildingModel, type Look } from "./Buildings";
import { LIGHT_FADE_SECONDS, easeInOutCubic } from "./cinematic";
import { PUFF_COUNT, PUFF_SECONDS, puffPart, secondsSince } from "./dust";
import { Box } from "./parts";
import { partMaterial } from "./partMaterials";
import { MapContext, MotionContext, hash, toWorld } from "./scene";
import { cityStory, homeFill, variantOf, windowGlow } from "./storyCues";
import { getWindowGlow, setWindowGlow } from "./storyLight";
import { CitySmoke } from "./storySmoke";
import { StaticBatch } from "./StaticBatch";
import { useBatchRefresh } from "./batchContext";
import { pointAt, walkPath } from "./walkers";

// Neighbouring cities' fences meet on the same line. Each sits a hair
// higher than the next city's (far too little to see), so where they
// overlap the same colour always shows, whatever order they are drawn in.
const FENCE_STEP = 0.0001;

function Fence({ city, rank }: { city: PublicCity; rank: number }) {
  const { plot } = useContext(MapContext).cityInfo(city.id);
  const [x0, z0] = toWorld(plot.x, plot.y);
  const left = x0 - 0.5;
  const top = z0 - 0.5;
  const right = left + plot.width;
  const bottom = top + plot.height;
  return (
    <group position-y={rank * FENCE_STEP}>
      {(
        [
          [(left + right) / 2, top, plot.width, 0.05],
          [(left + right) / 2, bottom, plot.width, 0.05],
          [left, (top + bottom) / 2, 0.05, plot.height],
          [right, (top + bottom) / 2, 0.05, plot.height],
        ] as const
      ).map(([x, z, w, d], i) => (
        <Box
          key={i}
          size={[w, 0.06, d]}
          position={[x, 0, z]}
          color={city.color}
          shadow={false}
        />
      ))}
      {(
        [
          [left, top],
          [right, top],
          [left, bottom],
          [right, bottom],
        ] as const
      ).map(([x, z], i) => (
        <Box
          key={i}
          size={[0.1, 0.22, 0.1]}
          position={[x, 0, z]}
          color={city.color}
        />
      ))}
    </group>
  );
}

// Scratch points for the walkers' frame loop.
const HERE: [number, number] = [0, 0];
const AHEAD: [number, number] = [0, 0];

// Citizens strolling along their city's fence. More people, more walkers.
// They cast no shadow, so the game map's shadows need no redraw every frame
// (shadowsFollowMotion). Every city's walkers are two instanced meshes (bodies
// in their city's colour, heads), so they cost two draw calls in all.
const WALKERS_PER_CITY = 10;
const MAX_CITIES = 5;
const WALKER_MAX = WALKERS_PER_CITY * MAX_CITIES;
const bodyGeometry = new BoxGeometry(0.06, 0.1, 0.05);
// A box whose bottom sits 0.02 above the walker's feet, as parts.tsx Box.
bodyGeometry.translate(0, 0.07, 0);
const headGeometry = new SphereGeometry(0.032, 6, 4);
headGeometry.translate(0, 0.16, 0);
const walkerMatrix = new Matrix4();
const walkerTurn = new Quaternion();
const walkerAt = new Vector3();
const walkerScale = new Vector3(1, 1, 1);
const Y_AXIS = new Vector3(0, 1, 0);
const walkerColor = new Color();

function Walkers({ cities }: { cities: PublicCity[] }) {
  const animate = useContext(MotionContext);
  const map = useContext(MapContext);
  const bodies = useRef<InstancedMesh>(null);
  const heads = useRef<InstancedMesh>(null);
  // White bodies, tinted per walker by the instance colour.
  const bodyMaterial = useMemo(() => partMaterial("#ffffff"), []);
  const headMaterial = useMemo(() => partMaterial("#f0c9a0"), []);
  const paths = useMemo(
    () =>
      cities
        .slice(0, MAX_CITIES)
        .map((city) =>
          walkPath(map.cityInfo(city.id).plot, city.population, city.color),
        ),
    [cities, map],
  );

  // Body colours change only when the cities do.
  useLayoutEffect(() => {
    const b = bodies.current;
    if (!b) return;
    let n = 0;
    for (const path of paths) {
      walkerColor.set(path.color);
      for (let i = 0; i < path.count; i++) b.setColorAt(n++, walkerColor);
    }
    if (b.instanceColor) b.instanceColor.needsUpdate = true;
  }, [paths]);

  useFrame(({ clock }) => {
    const b = bodies.current;
    const h = heads.current;
    if (!b || !h) return;
    const time = animate ? clock.elapsedTime : 0;
    let n = 0;
    for (const path of paths) {
      for (let i = 0; i < path.count; i++) {
        const direction = i % 2 ? -1 : 1;
        const speed = 0.2 + hash(i, path.seedX, path.seedY) * 0.14;
        const distance =
          (i / path.count) * path.perimeter + direction * speed * time;
        const [x, z] = pointAt(path, distance, HERE);
        const [ax, az] = pointAt(path, distance + direction * 0.05, AHEAD);
        walkerAt.set(x, Math.abs(Math.sin(time * 9 + i)) * 0.02, z);
        walkerTurn.setFromAxisAngle(Y_AXIS, Math.atan2(ax - x, az - z));
        walkerMatrix.compose(walkerAt, walkerTurn, walkerScale);
        b.setMatrixAt(n, walkerMatrix);
        h.setMatrixAt(n, walkerMatrix);
        n++;
      }
    }
    b.count = n;
    h.count = n;
    b.instanceMatrix.needsUpdate = true;
    h.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh
        ref={(m) => {
          bodies.current = m;
          if (m && !m.instanceColor)
            m.instanceColor = new InstancedBufferAttribute(
              new Float32Array(WALKER_MAX * 3),
              3,
            );
        }}
        args={[bodyGeometry, bodyMaterial, WALKER_MAX]}
        frustumCulled={false}
        receiveShadow
        raycast={() => null}
      />
      <instancedMesh
        ref={heads}
        args={[headGeometry, headMaterial, WALKER_MAX]}
        frustumCulled={false}
        raycast={() => null}
      />
    </>
  );
}

function easeOutBack(t: number) {
  const c = 1.7;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
}

// Pops a newly built building up out of the ground, redrawing its shadow as
// it grows.
function Appear({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  const group = useRef<Group>(null);
  const start = useRef<number | null>(null);
  const done = useRef(false);
  const refresh = useBatchRefresh();
  // Drawn on its own while it grows, then merged into its city (StaticBatch).
  useLayoutEffect(() => {
    if (group.current) group.current.userData.live = enabled && !done.current;
  }, [enabled]);
  useFrame(({ clock, gl }) => {
    if (!enabled || done.current || !group.current) return;
    const t = Math.min(secondsSince(start, clock.elapsedTime) / 0.5, 1);
    group.current.scale.setScalar(Math.max(easeOutBack(t), 0.001));
    gl.shadowMap.needsUpdate = true;
    done.current = t >= 1;
    if (done.current) {
      group.current.userData.live = false;
      refresh();
    }
  });
  return (
    <group ref={group} scale={enabled ? 0.001 : 1}>
      {children}
    </group>
  );
}

// The dust thrown up as a new building lands; gone after PUFF_SECONDS.
function DustPuff() {
  const parts = useRef<(Mesh | null)[]>([]);
  const start = useRef<number | null>(null);
  // Frames can run before the re-render that removes the puff; the ref
  // stops them from asking for it again and again.
  const finished = useRef(false);
  const [done, setDone] = useState(false);
  useFrame(({ clock }) => {
    if (finished.current) return;
    const t = secondsSince(start, clock.elapsedTime);
    if (t >= PUFF_SECONDS) {
      finished.current = true;
      setDone(true);
      return;
    }
    parts.current.forEach((mesh, i) => {
      const part = puffPart(t, i);
      if (!mesh || !part) return;
      mesh.position.set(part.x, part.y, part.z);
      mesh.scale.setScalar(part.scale);
      (mesh.material as MeshStandardMaterial).opacity = part.opacity;
    });
  });
  if (done) return null;
  return (
    <group userData-live>
      {Array.from({ length: PUFF_COUNT }, (_, i) => (
        <mesh
          key={i}
          ref={(mesh) => {
            parts.current[i] = mesh;
          }}
          scale={0.001}
        >
          <sphereGeometry args={[1, 8, 6]} />
          <meshStandardMaterial
            color="#e9dcc3"
            transparent
            opacity={0}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}

function PausedSign() {
  return (
    <Billboard position={[0, 1.05, 0]} userData-live>
      <mesh rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.13, 0.13, 0.02, 8]} />
        <meshBasicMaterial color="#d6453b" />
      </mesh>
      <mesh position={[0, 0, 0.012]}>
        <boxGeometry args={[0.15, 0.04, 0.005]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
    </Billboard>
  );
}

// Lit windows glow brighter in the golden and cool seasons' light
// (windowGlow), turning with the light's own fade (LIGHT_FADE_SECONDS), at
// once with reduced motion.
function WindowGlow({ season }: { season?: number }) {
  const animate = useContext(MotionContext);
  const invalidate = useThree((state) => state.invalidate);
  const fade = useRef<{ from: number; to: number; t: number } | null>(null);
  const first = useRef(true);

  useEffect(() => {
    const to = windowGlow(season);
    if (first.current || !animate) {
      first.current = false;
      fade.current = null;
      setWindowGlow(to);
      invalidate();
      return;
    }
    fade.current = { from: getWindowGlow(), to, t: 0 };
  }, [season, animate, invalidate]);

  useFrame((_, delta) => {
    const f = fade.current;
    if (!f) return;
    f.t = Math.min(f.t + delta / LIGHT_FADE_SECONDS, 1);
    setWindowGlow(f.from + (f.to - f.from) * easeInOutCubic(f.t));
    if (f.t >= 1) fade.current = null;
  });
  return null;
}

function City({
  city,
  rank,
  known,
}: {
  city: PublicCity;
  // Higher fences win where two cities' fences meet (Fence).
  rank: number;
  known: Set<string>;
}) {
  const animate = useContext(MotionContext);
  // What the city's numbers look like on the map (storyCues.ts).
  const story = useMemo(() => cityStory(city), [city]);
  const fill = useMemo(() => homeFill(city), [city]);

  return (
    <group>
      <CitySmoke city={city} smog={story.smog} fill={fill} />
      {/* The fence and every building's still parts in a few draw calls. */}
      <StaticBatch>
        <Fence city={city} rank={rank} />
        {city.buildings.map((building) => {
          const [x, z] = toWorld(building.x, building.y);
          const hasWorkers = BUILDINGS[building.kind].workers > 0;
          const look: Look = {
            variant: variantOf(building.id),
            gloom: story.gloom,
            soot: story.soot,
            boarded: story.boarded,
            thriving: story.thriving,
            fill: fill.get(building.id) ?? 0,
            litShare: story.litShare,
            crowded: story.crowded,
          };
          return (
            <group key={building.id} position={[x, 0, z]}>
              <Appear enabled={animate && !known.has(building.id)}>
                <BuildingModel
                  building={building}
                  color={city.color}
                  look={look}
                />
              </Appear>
              {animate && !known.has(building.id) ? <DustPuff /> : null}
              {hasWorkers && !building.running ? <PausedSign /> : null}
            </group>
          );
        })}
      </StaticBatch>
    </group>
  );
}

export function Settlements({
  cities,
  season,
}: {
  cities: PublicCity[];
  // For the windows' glow (windowGlow); the first season's light without it.
  season?: number;
}) {
  // Buildings already on the map when we first drew it don't pop in.
  const [known] = useState(
    () => new Set(cities.flatMap((c) => c.buildings.map((b) => b.id))),
  );

  return (
    <group>
      <WindowGlow season={season} />
      <Walkers cities={cities} />
      {cities.map((city, i) => (
        <City
          key={city.id}
          city={city}
          rank={cities.length - 1 - i}
          known={known}
        />
      ))}
    </group>
  );
}
