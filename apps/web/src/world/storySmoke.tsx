// A city's smoke in one draw call: chimney plumes from its working kilns,
// mines and occupied homes, plus the smog hanging over it when pollution is
// high, and a faint haze tint over the whole plot. Everything comes from
// storyCues.ts; with reduced motion the puffs hold still.

import { useContext, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type InstancedMesh,
} from "three";
import type { Plot, PublicCity } from "@cs/idle";
import { chimneysOf } from "./storyChimneys";
import { useQuality } from "./quality";
import { MapContext, MotionContext, toWorld } from "./scene";
import {
  HAZE_ORDER,
  hazeRect,
  puffAt,
  puffBudget,
  puffsFor,
  smogClouds,
  smokeColor,
  type SmokeKind,
} from "./storyCues";

const puffGeometry = new SphereGeometry(1, 7, 5);
const puffMaterial = new MeshStandardMaterial({
  flatShading: true,
  roughness: 1,
  transparent: true,
  opacity: 0.72,
  depthWrite: false,
});
// The smog hanging over a city: lighter than chimney smoke, so the town
// still shows through.
const cloudMaterial = new MeshStandardMaterial({
  color: "#77716a",
  flatShading: true,
  roughness: 1,
  transparent: true,
  opacity: 0.4,
  depthWrite: false,
});
const MAX_CLOUDS = 8;

// A round, soft-edged alpha spot for the haze, drawn once.
let haze: CanvasTexture | null = null;
function hazeTexture(): CanvasTexture {
  if (haze) return haze;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.6, "rgba(255,255,255,0.55)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  haze = new CanvasTexture(canvas);
  return haze;
}

// The haze over a plot, flat on the ground: hazeRect, with the texture's
// middle on the plot's.
function hazeGeometry(plot: Plot): BufferGeometry {
  const { x0, x1, z0, z1, u0, u1, v0, v1 } = hazeRect(plot);
  const shape = new BufferGeometry();
  shape.setAttribute(
    "position",
    new Float32BufferAttribute([x0, 0, z0, x0, 0, z1, x1, 0, z0, x1, 0, z1], 3),
  );
  shape.setAttribute(
    "uv",
    new Float32BufferAttribute([u0, v0, u0, v1, u1, v0, u1, v1], 2),
  );
  shape.setIndex([0, 1, 2, 2, 1, 3]);
  return shape;
}

interface Stream {
  x: number;
  y: number;
  z: number;
  kind: SmokeKind;
  // Seconds for one puff to rise and vanish.
  life: number;
  start: number;
  count: number;
}

interface Layout {
  streams: Stream[];
  clouds: number;
  total: number;
  smog: number;
  centerX: number;
  centerZ: number;
  width: number;
  depth: number;
}

const matrix = new Matrix4();
const place = new Vector3();
const size = new Vector3();
const still = new Quaternion();
const color = new Color();

// Every puff's place and size at `time` seconds: the smog clouds circle
// slowly over the city, chimney puffs rise and fade on a loop.
function drawPuffs(
  mesh: InstancedMesh,
  sky: InstancedMesh | null,
  layout: Layout,
  time: number,
) {
  const { streams, clouds, smog } = layout;
  for (let i = 0; sky && i < clouds; i++) {
    const angle = time * 0.15 + (i / clouds) * Math.PI * 2;
    place.set(
      layout.centerX + Math.cos(angle) * layout.width * 0.32,
      1.3 + Math.sin(time * 0.5 + i) * 0.1 + (i % 3) * 0.12,
      layout.centerZ + Math.sin(angle) * layout.depth * 0.32,
    );
    size.setScalar(0.26 + (i % 3) * 0.08);
    sky.setMatrixAt(i, matrix.compose(place, still, size));
  }
  if (sky) {
    sky.count = clouds;
    sky.instanceMatrix.needsUpdate = true;
  }
  for (const stream of streams) {
    for (let i = 0; i < stream.count; i++) {
      const t = (time / stream.life + i / stream.count) % 1;
      const puff = puffAt(t, stream.kind, smog);
      place.set(stream.x + puff.x, stream.y + puff.y, stream.z + puff.z);
      size.setScalar(puff.scale);
      mesh.setMatrixAt(stream.start + i, matrix.compose(place, still, size));
    }
  }
  mesh.count = layout.total;
  mesh.instanceMatrix.needsUpdate = true;
}

// Room for the most puffs any tier draws, so a drop to the low tier keeps the
// same buffers.
const MOST_PUFFS = puffBudget(false);

export function CitySmoke({
  city,
  smog,
  fill,
}: {
  city: PublicCity;
  smog: number;
  fill: Map<string, number>;
}) {
  const animate = useContext(MotionContext);
  // The low render tier draws half the puffs.
  const low = useQuality() === "low";
  const invalidate = useThree((state) => state.invalidate);
  const { plot } = useContext(MapContext).cityInfo(city.id);
  const mesh = useRef<InstancedMesh>(null);
  const sky = useRef<InstancedMesh>(null);
  const clock = useRef(0);
  const [x0, z0] = toWorld(plot.x, plot.y);
  const centerX = x0 + (plot.width - 1) / 2;
  const centerZ = z0 + (plot.height - 1) / 2;

  const hazeShape = useMemo(() => hazeGeometry(plot), [plot]);
  useEffect(() => () => hazeShape.dispose(), [hazeShape]);

  const layout = useMemo((): Layout => {
    const all: Stream[] = [];
    for (const building of city.buildings) {
      const [bx, bz] = toWorld(building.x, building.y);
      for (const chimney of chimneysOf(building, fill.get(building.id) ?? 0)) {
        all.push({
          x: bx + chimney.position[0],
          y: chimney.position[1],
          z: bz + chimney.position[2],
          kind: chimney.kind,
          life: chimney.kind === "industry" ? 2.6 : 3.4,
          start: 0,
          count: puffsFor(chimney.kind, smog, low),
        });
      }
    }
    // Industry first, so a city over its puff budget drops home smoke first.
    all.sort(
      (a, b) => Number(b.kind === "industry") - Number(a.kind === "industry"),
    );
    const clouds = Math.min(smogClouds(smog, low), MAX_CLOUDS);
    const budget = puffBudget(low);
    const streams: Stream[] = [];
    let used = 0;
    for (const stream of all) {
      if (used + stream.count > budget) continue;
      streams.push({ ...stream, start: used });
      used += stream.count;
    }
    return {
      streams,
      clouds,
      total: used,
      smog,
      centerX,
      centerZ,
      width: plot.width,
      depth: plot.height,
    };
  }, [
    city.buildings,
    fill,
    smog,
    low,
    centerX,
    centerZ,
    plot.width,
    plot.height,
  ]);

  // Colours and resting places change only when the city does.
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    for (const stream of layout.streams) {
      color.set(smokeColor(stream.kind, layout.smog));
      for (let i = 0; i < stream.count; i++)
        m.setColorAt(stream.start + i, color);
    }
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    drawPuffs(m, sky.current, layout, clock.current);
    invalidate();
  }, [layout, invalidate]);

  // Delta time, so plumes rise at the same speed at any frame rate. With
  // reduced motion the clock stays put and the puffs hold still.
  useFrame((_, delta) => {
    if (!animate || !mesh.current) return;
    if (layout.total === 0 && layout.clouds === 0) return;
    clock.current += Math.min(delta, 0.1);
    drawPuffs(mesh.current, sky.current, layout, clock.current);
  });

  if (layout.total === 0 && smog <= 0) return null;
  return (
    <>
      <instancedMesh
        ref={(m) => {
          mesh.current = m;
          if (!m || m.instanceColor) return;
          m.instanceMatrix.setUsage(DynamicDrawUsage);
          m.instanceColor = new InstancedBufferAttribute(
            new Float32Array(MOST_PUFFS * 3),
            3,
          );
        }}
        args={[puffGeometry, puffMaterial, MOST_PUFFS]}
        frustumCulled={false}
      />
      {layout.clouds > 0 ? (
        <instancedMesh
          ref={(m) => {
            sky.current = m;
            m?.instanceMatrix.setUsage(DynamicDrawUsage);
          }}
          args={[puffGeometry, cloudMaterial, MAX_CLOUDS]}
          frustumCulled={false}
        />
      ) : null}
      {smog > 0 ? (
        // The haze: a soft grey-brown smudge over the city's ground, darker
        // as pollution grows, so a smoggy town reads as one from across the
        // room. The buildings carry the soot (storyCues sootLevel).
        <mesh
          position-y={0.07}
          geometry={hazeShape}
          // Drawn before the placement cells and paths, which then show
          // through it at full strength.
          renderOrder={HAZE_ORDER}
        >
          <meshBasicMaterial
            map={hazeTexture()}
            color="#6e6556"
            transparent
            opacity={0.25 + smog * 0.45}
            depthWrite={false}
          />
        </mesh>
      ) : null}
    </>
  );
}
