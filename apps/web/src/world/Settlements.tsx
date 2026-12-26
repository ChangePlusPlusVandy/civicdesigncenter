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
import { BuildingModel } from "./Buildings";
import { LIGHT_FADE_SECONDS, easeInOutCubic } from "./cinematic";
import { nightGlow } from "./daylight";
import { PUFF_COUNT, PUFF_SECONDS, puffPart, secondsSince } from "./dust";
import type { Look } from "./houseModel";
import { Box } from "./parts";
import { MapContext, MotionContext, toWorld } from "./scene";
import {
  cityStory,
  glowAfterDark,
  homeFill,
  variantOf,
  windowGlow,
} from "./storyCues";
import { setWindowGlow } from "./storyLight";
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
// once with reduced motion. They glow more at night (nightGlow).
function WindowGlow({ season }: { season?: number }) {
  const animate = useContext(MotionContext);
  const invalidate = useThree((state) => state.invalidate);
  const fade = useRef<{ from: number; to: number; t: number } | null>(null);
  // The season's glow, before the night's is added.
  const glow = useRef<number | null>(null);

  useEffect(() => {
    const to = windowGlow(season);
    if (glow.current === null || !animate) {
      fade.current = null;
      glow.current = to;
      invalidate();
      return;
    }
    fade.current = { from: glow.current, to, t: 0 };
  }, [season, animate, invalidate]);

  useFrame((_, delta) => {
    const f = fade.current;
    if (f) {
      f.t = Math.min(f.t + delta / LIGHT_FADE_SECONDS, 1);
      glow.current = f.from + (f.to - f.from) * easeInOutCubic(f.t);
      if (f.t >= 1) fade.current = null;
    }
    if (glow.current !== null)
      setWindowGlow(glowAfterDark(glow.current, nightGlow.value));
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
