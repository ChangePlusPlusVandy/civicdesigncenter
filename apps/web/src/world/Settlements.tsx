import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Billboard } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import type { Group, Mesh, MeshStandardMaterial } from "three";
import { BUILDINGS, type PublicCity } from "@cs/idle";
import { BuildingModel, type Look } from "./Buildings";
import { LIGHT_FADE_SECONDS, easeInOutCubic } from "./cinematic";
import { PUFF_COUNT, PUFF_SECONDS, puffPart, secondsSince } from "./dust";
import { Ball, Box } from "./parts";
import { MapContext, MotionContext, hash, toWorld } from "./scene";
import { cityStory, homeFill, variantOf, windowGlow } from "./storyCues";
import { getWindowGlow, setWindowGlow } from "./storyLight";
import { CitySmoke } from "./storySmoke";

function Fence({ city }: { city: PublicCity }) {
  const { plot } = useContext(MapContext).cityInfo(city.id);
  const [x0, z0] = toWorld(plot.x, plot.y);
  const left = x0 - 0.5;
  const top = z0 - 0.5;
  const right = left + plot.width;
  const bottom = top + plot.height;
  return (
    <group>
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
// (shadowsFollowMotion).
function Walkers({ city }: { city: PublicCity }) {
  const animate = useContext(MotionContext);
  const walkers = useRef<(Group | null)[]>([]);
  const { plot } = useContext(MapContext).cityInfo(city.id);
  const count = Math.min(Math.max(Math.round(city.population / 2), 1), 10);
  const [x0, z0] = toWorld(plot.x, plot.y);
  const inset = 0.12;
  const minX = x0 - 0.5 + inset;
  const minZ = z0 - 0.5 + inset;
  const width = plot.width - inset * 2;
  const depth = plot.height - inset * 2;
  const perimeter = 2 * (width + depth);

  // Writes into `out`, so the frame loop makes no garbage.
  function pointAt(distance: number, out: [number, number]) {
    const d = ((distance % perimeter) + perimeter) % perimeter;
    if (d < width) {
      out[0] = minX + d;
      out[1] = minZ;
    } else if (d < width + depth) {
      out[0] = minX + width;
      out[1] = minZ + d - width;
    } else if (d < 2 * width + depth) {
      out[0] = minX + width - (d - width - depth);
      out[1] = minZ + depth;
    } else {
      out[0] = minX;
      out[1] = minZ + depth - (d - 2 * width - depth);
    }
    return out;
  }

  useFrame(({ clock }) => {
    const time = animate ? clock.elapsedTime : 0;
    walkers.current.forEach((walker, i) => {
      if (!walker) return;
      const direction = i % 2 ? -1 : 1;
      const speed = 0.2 + hash(i, plot.x, plot.y) * 0.14;
      const distance = (i / count) * perimeter + direction * speed * time;
      const [x, z] = pointAt(distance, HERE);
      const [ax, az] = pointAt(distance + direction * 0.05, AHEAD);
      walker.position.set(x, Math.abs(Math.sin(time * 9 + i)) * 0.02, z);
      walker.rotation.y = Math.atan2(ax - x, az - z);
    });
  });

  return (
    <group>
      {Array.from({ length: count }, (_, i) => (
        <group
          key={i}
          ref={(group) => {
            walkers.current[i] = group;
          }}
        >
          <Box
            size={[0.06, 0.1, 0.05]}
            position={[0, 0.02, 0]}
            color={city.color}
            shadow={false}
          />
          <Ball
            radius={0.032}
            detail={0}
            position={[0, 0.16, 0]}
            color="#f0c9a0"
            shadow={false}
          />
        </group>
      ))}
    </group>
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
  useFrame(({ clock, gl }) => {
    if (!enabled || done.current || !group.current) return;
    const t = Math.min(secondsSince(start, clock.elapsedTime) / 0.5, 1);
    group.current.scale.setScalar(Math.max(easeOutBack(t), 0.001));
    gl.shadowMap.needsUpdate = true;
    done.current = t >= 1;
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
    <group>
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
    <Billboard position={[0, 1.05, 0]}>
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

function City({ city, known }: { city: PublicCity; known: Set<string> }) {
  const animate = useContext(MotionContext);
  // What the city's numbers look like on the map (storyCues.ts).
  const story = useMemo(() => cityStory(city), [city]);
  const fill = useMemo(() => homeFill(city), [city]);

  return (
    <group>
      <Fence city={city} />
      <Walkers city={city} />
      <CitySmoke city={city} smog={story.smog} fill={fill} />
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
      {cities.map((city) => (
        <City key={city.id} city={city} known={known} />
      ))}
    </group>
  );
}
