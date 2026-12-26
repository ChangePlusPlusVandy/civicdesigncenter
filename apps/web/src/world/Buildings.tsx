// Low-poly building models. Every kind has its own silhouette so students
// can tell them apart at a glance, and each grows visibly with its level.

import { useContext, useLayoutEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BoxGeometry,
  Color,
  Matrix4,
  Quaternion,
  Vector3,
  type Group,
  type InstancedMesh,
  type Mesh,
} from "three";
import type { Building } from "@cs/idle";
import { MapContext, MotionContext } from "./scene";
import { partMaterial } from "./partMaterials";
import { Ball, Box, Cone, Cylinder, Rock, Roof, Window } from "./parts";
import { chimneyOn, cottageTurn, cottages, type Vec3 } from "./storyChimneys";
import { seeded, styleFor, tone } from "./storyCues";

const WALL = "#f2e8d2";
const TIMBER = "#8b5a33";
const DARK_TIMBER = "#5c3b22";
const STONE = "#c9bfa8";

// How one building should look in its city right now: its own colour
// variant and how its city is doing (cityStory in storyCues.ts).
export interface Look {
  variant: number;
  gloom: number;
  soot: number;
  // Share of this home's places taken, 0 to 1 (homeFill).
  fill: number;
  litShare: number;
  crowded: boolean;
  boarded: boolean;
  thriving: boolean;
}

const PLAIN_LOOK: Look = {
  variant: 0,
  gloom: 0,
  soot: 0,
  fill: 0,
  litShare: 0,
  crowded: false,
  boarded: false,
  thriving: false,
};

function Spin({
  speed,
  axis = "y",
  enabled,
  position,
  children,
}: {
  speed: number;
  axis?: "x" | "y" | "z";
  enabled: boolean;
  position?: Vec3;
  children: React.ReactNode;
}) {
  const animate = useContext(MotionContext);
  const group = useRef<Group>(null);
  useFrame((_, delta) => {
    if (animate && enabled && group.current)
      group.current.rotation[axis] += delta * speed;
  });
  return (
    // Turning: drawn on its own, not merged with the still parts.
    <group ref={group} position={position} userData-live={animate && enabled}>
      {children}
    </group>
  );
}

type Paint = (hex: string, vary?: boolean) => string;

// Colours for one building: walls and roofs get its variant, everything
// greys with its city's gloom and darkens with its soot.
function painter(look: Look): Paint {
  return (hex, vary = false) =>
    tone(hex, vary ? look.variant : 0, look.gloom, look.soot);
}

// Window `i` of a home is lit when someone lives behind it and they're happy
// enough to be up: fewer lit windows in an unhappy city.
function litWindow(id: string, i: number, count: number, look: Look) {
  return look.fill > i / count && seeded(id, i + 1) < look.litShare;
}

// A home's window: lit, dark glass, or, in a very unhappy city, about half
// the dark ones boarded over with two planks.
function HomeWindow({
  id,
  i,
  count,
  look,
  size,
  position,
  rotation,
}: {
  id: string;
  i: number;
  count: number;
  look: Look;
  size: [number, number];
  position: Vec3;
  rotation?: Vec3;
}) {
  const lit = litWindow(id, i, count, look);
  if (look.boarded && !lit && seeded(id, i + 40) < 0.55) {
    const [w, h] = size;
    return (
      <group position={position} rotation={rotation}>
        {[0.35, -0.35].map((tilt) => (
          <Box
            key={tilt}
            size={[w * 1.25, h * 0.32, 0.012]}
            position={[0, h * 0.34, 0.004]}
            rotation={[0, 0, tilt]}
            color="#8a7358"
            finish="wood"
            shadow={false}
          />
        ))}
      </group>
    );
  }
  return (
    <Window size={size} position={position} rotation={rotation} lit={lit} />
  );
}

// A café table under a parasol, set out on the square of a happy, clean city.
function CafeTable({ position, color }: { position: Vec3; color: string }) {
  return (
    <group position={position}>
      <Cylinder
        radius={0.04}
        height={0.06}
        color="#f4efe6"
        sides={8}
        shadow={false}
        finish="metal"
      />
      <Cylinder
        radius={0.006}
        height={0.16}
        color="#5b5048"
        sides={4}
        shadow={false}
        finish="metal"
      />
      <Cone
        radius={0.09}
        height={0.05}
        sides={8}
        position={[0, 0.15, 0]}
        color={color}
        finish="cloth"
        shadow={false}
      />
    </group>
  );
}

function Hall({ id, color, look }: { id: string; color: string; look: Look }) {
  const animate = useContext(MotionContext);
  const flag = useRef<Mesh>(null);
  const paint = painter(look);
  useFrame(({ clock }) => {
    if (animate && flag.current)
      flag.current.rotation.y = Math.sin(clock.elapsedTime * 3) * 0.3;
  });
  return (
    <>
      {/* Cobbled square around the hall. */}
      <Box
        size={[0.98, 0.03, 0.98]}
        color={paint("#cfc6b0")}
        shadow={false}
        finish="stone"
      />
      <Box
        size={[0.62, 0.1, 0.62]}
        position={[0, 0.03, 0]}
        color={paint(STONE)}
        finish="stone"
      />
      <Box
        size={[0.5, 0.42, 0.5]}
        position={[0, 0.13, 0]}
        color={paint(WALL, true)}
        finish="plaster"
      />
      {[-1, 1].map((side, i) => (
        <HomeWindow
          key={side}
          id={id}
          i={i}
          count={2}
          look={look}
          size={[0.1, 0.14]}
          position={[side * 0.251, 0.26, 0]}
          rotation={[0, (side * Math.PI) / 2, 0]}
        />
      ))}
      {look.thriving ? (
        <>
          <CafeTable position={[-0.38, 0.03, 0.38]} color={color} />
          <CafeTable position={[0.38, 0.03, 0.38]} color="#f2c14e" />
        </>
      ) : null}
      {[-0.17, 0, 0.17].map((x) => (
        <Cylinder
          key={x}
          radius={0.03}
          height={0.36}
          position={[x, 0.13, 0.27]}
          color={paint("#ffffff")}
          sides={6}
          finish="stone"
        />
      ))}
      <Roof
        width={0.6}
        height={0.32}
        position={[0, 0.55, 0]}
        color={paint(color, true)}
      />
      <Cylinder
        radius={0.012}
        height={0.6}
        position={[0.24, 0.87, 0.24]}
        color="#5b5048"
        sides={5}
        shadow={false}
        finish="metal"
      />
      <group position={[0.24, 1.38, 0.24]} userData-live={animate}>
        <mesh ref={flag} position={[0.1, 0, 0]}>
          <boxGeometry args={[0.2, 0.12, 0.01]} />
          <meshStandardMaterial color={color} roughness={0.95} />
        </mesh>
      </group>
    </>
  );
}

// Washing hung out between two posts: shown when every home is full.
function Laundry({ paint }: { paint: Paint }) {
  return (
    <group position={[-0.06, 0, 0.43]}>
      {[-0.2, 0.2].map((x) => (
        <Box
          key={x}
          size={[0.015, 0.17, 0.015]}
          position={[x, 0, 0]}
          color={paint(DARK_TIMBER)}
          finish="wood"
          shadow={false}
        />
      ))}
      <Box
        size={[0.4, 0.004, 0.004]}
        position={[0, 0.16, 0]}
        color="#ddd8cc"
        shadow={false}
      />
      {(["#f4f1ea", "#d9685b", "#6b9bd1", "#f2c14e"] as const).map((c, i) => (
        <Box
          key={c}
          size={[0.06, 0.055 + (i % 2) * 0.015, 0.004]}
          position={[-0.13 + i * 0.085, 0.1 - (i % 2) * 0.015, 0]}
          color={paint(c)}
          finish="cloth"
          shadow={false}
        />
      ))}
    </group>
  );
}

// Wall colour and finish for each way a home is built (styleFor).
const HOME_WALLS = {
  timber: { color: WALL, finish: "plaster" },
  brick: { color: "#b8705a", finish: "brick" },
  glass: { color: "#e6e0d4", finish: "stone" },
} as const;

function Houses({
  id,
  color,
  level,
  seed,
  look,
}: {
  id: string;
  color: string;
  level: number;
  seed: number;
  look: Look;
}) {
  const paint = painter(look);
  const spots = cottages(level);
  const style = styleFor(level);
  const walls = HOME_WALLS[style];
  const n = spots.length;
  return (
    <>
      {spots.map((spot, i) => {
        const { pos, w, d, h } = spot;
        const [cx, cy, cz] = chimneyOn(spot);
        const front = d / 2 + 0.001;
        return (
          <group key={i} position={pos} rotation={[0, cottageTurn(seed, i), 0]}>
            <Box
              size={[w, h, d]}
              color={paint(walls.color, true)}
              finish={walls.finish}
            />
            {style === "timber" ? (
              // Timber framing: a sill beam and a beam under the eaves.
              <>
                <Box
                  size={[w + 0.01, 0.03, d + 0.01]}
                  color={paint(DARK_TIMBER)}
                  finish="wood"
                  shadow={false}
                />
                <Box
                  size={[w + 0.01, 0.025, d + 0.01]}
                  position={[0, h - 0.025, 0]}
                  color={paint(DARK_TIMBER)}
                  finish="wood"
                  shadow={false}
                />
              </>
            ) : null}
            {style === "glass" ? (
              // A steel cornice under the roof.
              <Box
                size={[w + 0.02, 0.025, d + 0.02]}
                position={[0, h - 0.025, 0]}
                color={paint("#8c949c")}
                finish="metal"
                shadow={false}
              />
            ) : null}
            <Box
              size={[0.07, 0.12, 0.01]}
              position={[0, 0, d / 2]}
              color={paint("#6b4a2e")}
              finish="wood"
              shadow={false}
            />
            {style === "glass" ? (
              // A wide glazed front on the upper floors.
              <HomeWindow
                id={id}
                i={i}
                count={n}
                look={look}
                size={[w * 0.72, h * 0.32]}
                position={[0, h * 0.45, front]}
              />
            ) : (
              <>
                <HomeWindow
                  id={id}
                  i={i}
                  count={n}
                  look={look}
                  size={[0.07, 0.06]}
                  position={[w * 0.28, h * 0.45, front]}
                />
                {h > 0.3 ? (
                  <HomeWindow
                    id={id}
                    i={i + 7}
                    count={n}
                    look={look}
                    size={[0.08, 0.07]}
                    position={[0, h * 0.62, front]}
                  />
                ) : null}
              </>
            )}
            {look.thriving ? (
              // Cared for: a flower box under the window and, on bigger
              // homes, an awning over the door.
              <>
                <Box
                  size={[0.09, 0.025, 0.03]}
                  position={[w * 0.28, h * 0.45 - 0.03, front + 0.015]}
                  color="#7a5232"
                  finish="wood"
                  shadow={false}
                />
                <Box
                  size={[0.08, 0.02, 0.02]}
                  position={[w * 0.28, h * 0.45 - 0.005, front + 0.015]}
                  color={i % 2 ? "#e86a8a" : "#f2c14e"}
                  finish="foliage"
                  shadow={false}
                />
                {level >= 2 ? (
                  <Box
                    size={[0.12, 0.012, 0.05]}
                    position={[0, 0.13, front + 0.025]}
                    rotation={[0.25, 0, 0]}
                    color={color}
                    finish="cloth"
                    shadow={false}
                  />
                ) : null}
              </>
            ) : null}
            <Box
              size={[0.045, 0.14, 0.045]}
              position={[cx, cy + 0.03, cz]}
              color={paint("#9a6b52")}
              finish="brick"
            />
            <Roof
              width={Math.max(w, d) + 0.04}
              height={0.18}
              position={[0, h, 0]}
              color={paint(color, true)}
              finish={style === "glass" ? "metal" : "tile"}
            />
          </group>
        );
      })}
      {look.crowded ? <Laundry paint={paint} /> : null}
    </>
  );
}

function Park({ level, look }: { level: number; look: Look }) {
  const paint = painter(look);
  const trees: Vec3[] = [
    [-0.28, 0, -0.26],
    [0.27, 0, -0.24],
    [-0.26, 0, 0.27],
    ...(level >= 2 ? ([[0.28, 0, 0.26]] as Vec3[]) : []),
  ];
  return (
    <>
      <Box
        size={[0.94, 0.03, 0.94]}
        color={paint("#7fbf5a")}
        shadow={false}
        finish="foliage"
      />
      {trees.map((pos, i) => (
        <group key={i} position={pos}>
          <Cylinder
            radius={0.03}
            height={0.16}
            color="#6e4b2c"
            sides={5}
            finish="wood"
          />
          <Ball
            radius={0.13}
            detail={0}
            position={[0, 0.25, 0]}
            color={paint(i % 2 ? "#4c9a45" : "#5fb04f")}
            finish="foliage"
          />
        </group>
      ))}
      <Cylinder
        radius={0.16}
        height={0.06}
        position={[0, 0.03, 0]}
        color={paint(STONE)}
        sides={10}
        finish="stone"
      />
      <Cylinder
        radius={0.13}
        height={0.02}
        position={[0, 0.09, 0]}
        color="#6fc3e0"
        sides={10}
        shadow={false}
        finish="water"
      />
      {level >= 3 ? (
        <Cylinder
          radius={0.03}
          height={0.18}
          position={[0, 0.09, 0]}
          color="#bfe8f5"
          sides={6}
          finish="water"
        />
      ) : null}
      <Box
        size={[0.2, 0.04, 0.06]}
        position={[0, 0.06, 0.3]}
        color={paint(TIMBER)}
        finish="wood"
      />
    </>
  );
}

const ROW_Z = [-0.32, -0.16, 0, 0.16];
const ROW_HEIGHT = 0.1;
// A crop row, centred so it sways about its middle.
const rowGeometry = new BoxGeometry(0.56, ROW_HEIGHT, 0.08);
const rowMaterial = partMaterial("#ffffff", { finish: "foliage" });
const rowMatrix = new Matrix4();
const rowAt = new Vector3();
const rowScale = new Vector3();
const rowTurn = new Quaternion();
const rowColor = new Color();

function placeRows(mesh: InstancedMesh, time: number | null) {
  for (let i = 0; i < ROW_Z.length; i++) {
    rowAt.set(-0.12, 0.04 + ROW_HEIGHT / 2, ROW_Z[i]!);
    rowScale.set(1, time === null ? 1 : 1 + Math.sin(time * 2 + i) * 0.2, 1);
    mesh.setMatrixAt(i, rowMatrix.compose(rowAt, rowTurn, rowScale));
  }
  mesh.instanceMatrix.needsUpdate = true;
}

// A farm's four crop rows in one draw call (an instanced mesh, each row in
// its own colour). They sway every frame while the farm works, so they cast
// no shadow: the game map's shadows are redrawn only when the world changes
// (shadowsFollowMotion).
function CropRows({ running, colors }: { running: boolean; colors: string[] }) {
  const animate = useContext(MotionContext);
  const mesh = useRef<InstancedMesh>(null);
  const key = colors.join();
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    key.split(",").forEach((hex, i) => m.setColorAt(i, rowColor.set(hex)));
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [key]);
  useLayoutEffect(() => {
    if (mesh.current) placeRows(mesh.current, null);
  }, []);
  useFrame(({ clock }) => {
    if (!animate || !running || !mesh.current) return;
    placeRows(mesh.current, clock.elapsedTime);
  });
  return (
    <instancedMesh
      ref={mesh}
      args={[rowGeometry, rowMaterial, ROW_Z.length]}
      receiveShadow
    />
  );
}

function Farm({
  level,
  running,
  look,
}: {
  level: number;
  running: boolean;
  look: Look;
}) {
  const paint = painter(look);
  return (
    <>
      <Box
        size={[0.92, 0.04, 0.92]}
        color={paint("#8a6338")}
        shadow={false}
        finish="earth"
      />
      <CropRows
        running={running}
        colors={ROW_Z.map((_, i) =>
          paint(running ? (i % 2 ? "#e0bf4f" : "#8cb850") : "#a39270"),
        )}
      />
      <group position={[0.3, 0, 0.26]}>
        <Box
          size={[0.26, 0.22, 0.24]}
          color={paint("#b4473a", true)}
          finish="wood"
        />
        <Box
          size={[0.08, 0.12, 0.01]}
          position={[0, 0, 0.12]}
          color={paint(WALL)}
          shadow={false}
          finish="wood"
        />
        <Roof
          width={0.3}
          height={0.14}
          position={[0, 0.22, 0]}
          color={paint("#6e3a2f")}
        />
      </group>
      {level >= 2 ? (
        <group position={[0.34, 0, -0.18]}>
          <Cylinder
            radius={0.08}
            height={0.42}
            color={paint("#d8d4ca")}
            sides={10}
            finish="metal"
          />
          <Ball
            radius={0.08}
            position={[0, 0.42, 0]}
            color={paint("#a9a59c")}
            finish="metal"
          />
        </group>
      ) : null}
      {level >= 3 ? (
        <group position={[0.12, 0, 0.3]}>
          <Cylinder
            radius={0.07}
            height={0.36}
            color={paint("#d8d4ca")}
            sides={10}
            finish="metal"
          />
          <Ball
            radius={0.07}
            position={[0, 0.36, 0]}
            color={paint("#a9a59c")}
            finish="metal"
          />
        </group>
      ) : null}
    </>
  );
}

const WATER_DIRECTIONS: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function FishingDock({
  x,
  y,
  level,
  running,
  look,
}: {
  x: number;
  y: number;
  level: number;
  running: boolean;
  look: Look;
}) {
  const animate = useContext(MotionContext);
  const map = useContext(MapContext);
  const paint = painter(look);
  // The boats bob every frame, so they cast no shadow (shadowsFollowMotion).
  const boats = useRef<(Group | null)[]>([]);
  const [dx, dz] = WATER_DIRECTIONS.find(
    ([ox, oy]) => map.tileAt(x + ox, y + oy)?.kind === "water",
  ) ?? [1, 0];
  const along = dx !== 0;
  const length = 0.5 + level * 0.12;

  useFrame(({ clock }) => {
    if (!animate || !running) return;
    boats.current.forEach((boat, i) => {
      if (!boat) return;
      boat.position.y = -0.16 + Math.sin(clock.elapsedTime * 2 + i) * 0.02;
      boat.rotation.z = Math.sin(clock.elapsedTime * 1.5 + i) * 0.08;
    });
  });

  return (
    <>
      <group position={[-dx * 0.14, 0, -dz * 0.14]}>
        <Box
          size={[0.36 + level * 0.04, 0.26, 0.34]}
          color={paint("#d2b07a", true)}
          finish="wood"
        />
        <Roof
          width={0.42 + level * 0.04}
          height={0.18}
          position={[0, 0.26, 0]}
          color={paint("#5f87a3", true)}
          finish="metal"
        />
      </group>
      <Box
        size={along ? [length, 0.04, 0.16] : [0.16, 0.04, length]}
        position={[dx * (0.25 + length / 2), -0.06, dz * (0.25 + length / 2)]}
        color={paint("#9a7348")}
        finish="wood"
      />
      {Array.from({ length: Math.min(level, 2) }, (_, i) => (
        <group
          key={i}
          ref={(boat) => {
            boats.current[i] = boat;
          }}
          position={[
            dx * (0.75 + i * 0.1) + (along ? 0 : 0.24) * (i ? -1 : 1),
            -0.16,
            dz * (0.75 + i * 0.1) + (along ? 0.24 : 0) * (i ? -1 : 1),
          ]}
          rotation={[0, along ? 0 : Math.PI / 2, 0]}
          userData-live={animate && running}
        >
          <Box
            size={[0.3, 0.07, 0.13]}
            color={paint("#c0533c")}
            shadow={false}
            finish="paint"
          />
          <Cylinder
            radius={0.01}
            height={0.22}
            position={[0.02, 0.07, 0]}
            color="#5b5048"
            sides={4}
            shadow={false}
            finish="wood"
          />
        </group>
      ))}
    </>
  );
}

function LumberCamp({
  level,
  running,
  look,
}: {
  level: number;
  running: boolean;
  look: Look;
}) {
  const paint = painter(look);
  const piles: Vec3[] = [
    [0.2, 0, 0.18],
    ...(level >= 2 ? ([[0.2, 0, -0.08]] as Vec3[]) : []),
    ...(level >= 3 ? ([[-0.25, 0, 0.3]] as Vec3[]) : []),
  ];
  return (
    <>
      <group position={[-0.14, 0, -0.14]}>
        <Box
          size={[0.42, 0.26, 0.36]}
          color={paint(TIMBER, true)}
          finish="wood"
        />
        <Roof
          width={0.46}
          height={0.18}
          position={[0, 0.26, 0]}
          color={paint(DARK_TIMBER)}
          finish="wood"
        />
        <Cylinder
          radius={0.03}
          height={0.16}
          position={[0.12, 0.36, 0]}
          color="#6b625a"
          sides={5}
          finish="metal"
        />
      </group>
      {piles.map((pos, p) => (
        <group key={p} position={pos}>
          {[
            [0, 0, -0.06],
            [0, 0, 0.06],
            [0, 0.09, 0],
          ].map(([lx = 0, ly = 0, lz = 0], i) => (
            <Cylinder
              key={i}
              radius={0.045}
              height={0.34}
              position={[lx, ly + 0.05, lz]}
              rotation={[0, 0, Math.PI / 2]}
              color={paint(i === 2 ? "#c08a50" : "#b07a45")}
              finish="wood"
            />
          ))}
        </group>
      ))}
      {/* A saw blade that spins while the camp runs. */}
      <Spin speed={8} axis="z" enabled={running} position={[0.3, 0.16, -0.28]}>
        <Cylinder
          radius={0.11}
          height={0.015}
          rotation={[Math.PI / 2, 0, 0]}
          position={[0, -0.0075, 0]}
          color="#c7cbd1"
          sides={12}
          finish="metal"
        />
      </Spin>
      <Box
        size={[0.03, 0.16, 0.03]}
        position={[0.3, 0, -0.28]}
        color={paint(DARK_TIMBER)}
        finish="wood"
      />
    </>
  );
}

function HuntingLodge({
  level,
  running,
  look,
}: {
  level: number;
  running: boolean;
  look: Look;
}) {
  const animate = useContext(MotionContext);
  const paint = painter(look);
  const flame = useRef<Mesh>(null);
  useFrame(({ clock }) => {
    if (animate && flame.current)
      flame.current.scale.y = 1 + Math.sin(clock.elapsedTime * 12) * 0.25;
  });
  const tents: Vec3[] = [
    [-0.2, 0, -0.16],
    ...(level >= 2 ? ([[0.18, 0, -0.24]] as Vec3[]) : []),
    ...(level >= 3 ? ([[-0.26, 0, 0.22]] as Vec3[]) : []),
  ];
  return (
    <>
      {tents.map((pos, i) => (
        <Cone
          key={i}
          radius={0.22}
          height={0.38}
          sides={4}
          position={pos}
          rotation={[0, 0.4 + i, 0]}
          color={paint(i % 2 ? "#8a9a55" : "#7d8f4c", true)}
          finish="cloth"
        />
      ))}
      <Cylinder
        radius={0.09}
        height={0.03}
        position={[0.18, 0, 0.18]}
        color="#6b625a"
        sides={7}
        finish="stone"
      />
      {running ? (
        <group userData-live={animate}>
          <Cone
            ref={flame}
            radius={0.06}
            height={0.15}
            sides={5}
            position={[0.18, 0.03, 0.18]}
            color="#ff9a3c"
            emissive="#ff6a1a"
            shadow={false}
          />
        </group>
      ) : null}
      <Box
        size={[0.24, 0.02, 0.02]}
        position={[0.2, 0.22, -0.02]}
        color={paint(TIMBER)}
        finish="wood"
      />
      <Box
        size={[0.02, 0.22, 0.02]}
        position={[0.09, 0, -0.02]}
        color={paint(TIMBER)}
        finish="wood"
      />
      <Box
        size={[0.02, 0.22, 0.02]}
        position={[0.31, 0, -0.02]}
        color={paint(TIMBER)}
        finish="wood"
      />
    </>
  );
}

function ClayPit({
  level,
  running,
  look,
}: {
  level: number;
  running: boolean;
  look: Look;
}) {
  const paint = painter(look);
  return (
    <>
      <Box
        size={[0.5, 0.02, 0.42]}
        position={[-0.18, 0, 0.18]}
        color={paint("#7a5232")}
        shadow={false}
        finish="earth"
      />
      <Box
        size={[0.4, 0.03, 0.32]}
        position={[-0.18, 0, 0.18]}
        color={paint("#a8673d")}
        shadow={false}
        finish="earth"
      />
      {/* The kiln: a brick dome with a chimney, its mouth glowing while it
          fires. */}
      <group position={[0.2, 0, -0.16]}>
        <Cylinder
          radius={0.2}
          height={0.12}
          color={paint("#b5603a", true)}
          sides={10}
          finish="brick"
        />
        <Ball
          radius={0.2}
          position={[0, 0.12, 0]}
          color={paint("#c46c42", true)}
          finish="brick"
        />
        <Box
          size={[0.08, 0.07, 0.02]}
          position={[0, 0.02, 0.19]}
          color={running ? "#ffb05a" : "#3b2a22"}
          emissive={running ? "#ff7a1f" : undefined}
          shadow={false}
        />
        <Cylinder
          radius={0.04}
          height={0.3}
          position={[0.08, 0.2, 0.06]}
          color={paint("#8f4a2d")}
          sides={6}
          finish="brick"
        />
      </group>
      {Array.from({ length: level + 1 }, (_, i) => (
        <Box
          key={i}
          size={[0.16, 0.08, 0.1]}
          position={[-0.28 + (i % 2) * 0.18, Math.floor(i / 2) * 0.08, -0.26]}
          color={paint("#d07a4a")}
          finish="brick"
        />
      ))}
    </>
  );
}

function CopperMine({
  level,
  running,
  look,
}: {
  level: number;
  running: boolean;
  look: Look;
}) {
  const paint = painter(look);
  const height = 0.5 + level * 0.12;
  return (
    <>
      {/* Headframe: the tall tower over the mine shaft. */}
      <group position={[-0.14, 0, -0.12]}>
        {[
          [-0.12, -0.12],
          [0.12, -0.12],
          [-0.12, 0.12],
          [0.12, 0.12],
        ].map(([px = 0, pz = 0], i) => (
          <Box
            key={i}
            size={[0.035, height, 0.035]}
            position={[px * (1 - 0.3), 0, pz * (1 - 0.3)]}
            color={paint("#5a4a3c")}
            finish="wood"
          />
        ))}
        <Box
          size={[0.24, 0.04, 0.24]}
          position={[0, height, 0]}
          color={paint("#4d3f33")}
          finish="wood"
        />
        <Spin
          speed={3}
          axis="x"
          enabled={running}
          position={[0, height + 0.12, 0]}
        >
          <Cylinder
            radius={0.11}
            height={0.03}
            rotation={[0, 0, Math.PI / 2]}
            position={[-0.015, 0, 0]}
            color="#c27a3e"
            sides={10}
            finish="metal"
          />
        </Spin>
      </group>
      <group position={[0.22, 0, 0.1]}>
        <Box
          size={[0.32, 0.26, 0.34]}
          color={paint("#7a746c", true)}
          finish="stone"
        />
        <Box
          size={[0.36, 0.04, 0.38]}
          position={[0, 0.26, 0]}
          color={paint("#4f4a45")}
          finish="metal"
        />
        <Cylinder
          radius={0.045}
          height={0.3}
          position={[0.08, 0.3, -0.1]}
          color={paint("#5a524b")}
          sides={6}
          finish="metal"
        />
      </group>
      {/* Ore cart full of copper. */}
      <group position={[-0.2, 0, 0.28]}>
        <Box
          size={[0.2, 0.08, 0.13]}
          position={[0, 0.04, 0]}
          color="#6b6158"
          finish="metal"
        />
        <Rock radius={0.06} position={[-0.03, 0.1, 0]} color="#3f9c84" />
        <Rock
          radius={0.05}
          position={[0.05, 0.1, 0.02]}
          color="#c27a3e"
          finish="metal"
        />
      </group>
    </>
  );
}

export function BuildingModel({
  building,
  color,
  look = PLAIN_LOOK,
}: {
  building: Building;
  color: string;
  look?: Look;
}) {
  const { id, kind, level, running, x, y } = building;
  const working = running && building.status === "ok";
  switch (kind) {
    case "hall":
      return <Hall id={id} color={color} look={look} />;
    case "house":
      return (
        <Houses
          id={id}
          color={color}
          level={level}
          seed={x * 31 + y}
          look={look}
        />
      );
    case "park":
      return <Park level={level} look={look} />;
    case "farm":
      return <Farm level={level} running={working} look={look} />;
    case "fishing-dock":
      return (
        <FishingDock x={x} y={y} level={level} running={working} look={look} />
      );
    case "lumber-camp":
      return <LumberCamp level={level} running={working} look={look} />;
    case "hunting-lodge":
      return <HuntingLodge level={level} running={working} look={look} />;
    case "clay-pit":
      return <ClayPit level={level} running={working} look={look} />;
    case "copper-mine":
      return <CopperMine level={level} running={working} look={look} />;
  }
}
