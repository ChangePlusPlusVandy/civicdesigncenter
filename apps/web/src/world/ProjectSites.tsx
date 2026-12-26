// Civic projects on the map. Each site shows its stage: a staked plot with a
// sign (shared projects only), a foundation, scaffolding with a crane and the
// building rising inside, then the finished landmark. The crane turns slowly
// and the tram glides, except with reduced motion.

import { useContext, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import { PROJECTS, type ProjectId, type ProjectView } from "@cs/idle";
import { constructionStage, risenShare } from "./construction";
import { Box, Cone, Cylinder, Roof } from "./parts";
import { MapContext, MotionContext, toWorld } from "./scene";
import { StaticBatch } from "./StaticBatch";
import { terrainOf } from "./terrainField";

const CONCRETE = "#c9c4b8";
const STONE = "#e6dcc6";
const STEEL = "#6c7780";
const CRANE = "#e2ad2c";
const WOOD = "#a57a4f";

// The finished building, scaled from the ground up while it's being built.
function Finished({ id, color }: { id: ProjectId; color: string }) {
  switch (id) {
    case "library":
      return <Library color={color} />;
    case "monument":
      return <Monument color={color} />;
    case "transit-line":
      return <TramStop />;
    case "water-treatment":
      return <TreatmentPlant />;
  }
}

// A small classical library: steps, columns and a pediment.
function Library({ color }: { color: string }) {
  return (
    <group>
      <Box size={[0.8, 0.06, 0.7]} color={CONCRETE} shadow={false} />
      <Box
        size={[0.66, 0.36, 0.44]}
        position={[0, 0.06, -0.06]}
        color={STONE}
      />
      {[-0.24, -0.08, 0.08, 0.24].map((x) => (
        <Cylinder
          key={x}
          radius={0.03}
          height={0.34}
          position={[x, 0.06, 0.2]}
          color="#ffffff"
          sides={6}
        />
      ))}
      <Box size={[0.72, 0.05, 0.58]} position={[0, 0.4, 0]} color={STONE} />
      <Roof width={0.62} height={0.16} position={[0, 0.45, 0]} color={color} />
      <Box
        size={[0.4, 0.04, 0.12]}
        position={[0, 0.06, 0.3]}
        color={CONCRETE}
      />
    </group>
  );
}

// A plinth with an obelisk and a ring of flowers.
function Monument({ color }: { color: string }) {
  return (
    <group>
      <Cylinder
        radius={0.38}
        height={0.04}
        color="#9fc48a"
        shadow={false}
        sides={12}
      />
      <Box size={[0.36, 0.14, 0.36]} position={[0, 0.04, 0]} color={STONE} />
      <Box size={[0.26, 0.1, 0.26]} position={[0, 0.18, 0]} color={STONE} />
      <Box size={[0.13, 0.7, 0.13]} position={[0, 0.28, 0]} color="#efe7d6" />
      <Cone
        radius={0.092}
        height={0.14}
        sides={4}
        position={[0, 0.98, 0]}
        rotation={[0, Math.PI / 4, 0]}
        color={color}
      />
    </group>
  );
}

// A tram stop with a canopy, a stretch of track and a tram that glides.
function TramStop() {
  const animate = useContext(MotionContext);
  const tram = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (tram.current)
      tram.current.position.x = animate
        ? Math.sin(clock.elapsedTime * 0.4) * 0.22
        : 0;
  });
  return (
    <group>
      {[-0.12, 0.12].map((z) => (
        <Box
          key={z}
          size={[0.96, 0.02, 0.03]}
          position={[0, 0, z + 0.12]}
          color={STEEL}
          shadow={false}
        />
      ))}
      <Box size={[0.8, 0.06, 0.2]} position={[0, 0, -0.22]} color={CONCRETE} />
      {[-0.3, 0.3].map((x) => (
        <Box
          key={x}
          size={[0.03, 0.28, 0.03]}
          position={[x, 0.06, -0.24]}
          color={STEEL}
        />
      ))}
      <Box
        size={[0.76, 0.03, 0.26]}
        position={[0, 0.34, -0.22]}
        color="#3f9a5a"
      />
      {/* Moving parts cast no shadow: the shadow map redraws only once a
          tick, so their shadow would lag behind them. */}
      <group ref={tram} position={[0, 0.02, 0.12]} userData-live>
        <Box size={[0.5, 0.2, 0.2]} color="#d9574a" shadow={false} />
        <Box
          size={[0.42, 0.07, 0.21]}
          position={[0, 0.1, 0]}
          color="#f4efe4"
          shadow={false}
        />
        <Box
          size={[0.02, 0.1, 0.02]}
          position={[0, 0.2, 0]}
          color={STEEL}
          shadow={false}
        />
      </group>
    </group>
  );
}

// Two round settling tanks of clean water beside a pump house.
function TreatmentPlant() {
  return (
    <group>
      <Box size={[0.9, 0.04, 0.9]} color={CONCRETE} shadow={false} />
      {[
        [-0.2, -0.18],
        [0.2, 0.14],
      ].map(([x, z]) => (
        <group key={`${x}`} position={[x ?? 0, 0.04, z ?? 0]}>
          <Cylinder radius={0.22} height={0.14} color="#d8d3c8" sides={14} />
          <Cylinder
            radius={0.19}
            height={0.01}
            position={[0, 0.135, 0]}
            color="#5aa6c9"
            sides={14}
            shadow={false}
          />
        </group>
      ))}
      <Box
        size={[0.26, 0.24, 0.22]}
        position={[0.22, 0.04, -0.24]}
        color={STONE}
      />
      <Roof
        width={0.28}
        height={0.1}
        position={[0.22, 0.28, -0.24]}
        color="#4b76d1"
      />
      <Box
        size={[0.4, 0.04, 0.04]}
        position={[-0.25, 0.04, 0.3]}
        color={STEEL}
      />
    </group>
  );
}

// A staked-out plot with a little sign: something is planned here.
function Planned() {
  return (
    <group>
      {[
        [-0.38, -0.38],
        [0.38, -0.38],
        [-0.38, 0.38],
        [0.38, 0.38],
      ].map(([x, z]) => (
        <Box
          key={`${x},${z}`}
          size={[0.03, 0.12, 0.03]}
          position={[x ?? 0, 0, z ?? 0]}
          color={WOOD}
          shadow={false}
        />
      ))}
      <Box size={[0.03, 0.3, 0.03]} position={[0, 0, 0]} color={WOOD} />
      <Box size={[0.26, 0.16, 0.02]} position={[0, 0.24, 0]} color="#f4efe4" />
    </group>
  );
}

function Foundation() {
  return (
    <group>
      <Box size={[0.84, 0.08, 0.8]} color={CONCRETE} />
      {[-0.3, -0.1, 0.1, 0.3].map((x) => (
        <Box
          key={x}
          size={[0.02, 0.14, 0.02]}
          position={[x, 0.08, -0.3]}
          color={STEEL}
          shadow={false}
        />
      ))}
      {/* A pallet of bricks and a stack of planks waiting. */}
      <Box
        size={[0.16, 0.08, 0.12]}
        position={[0.3, 0.08, 0.26]}
        color="#b5654a"
      />
      <Box
        size={[0.2, 0.05, 0.08]}
        position={[-0.28, 0.08, 0.28]}
        color={WOOD}
      />
    </group>
  );
}

// A tower crane: a mast, a jib that slowly turns, and a hanging hook.
function Crane() {
  const animate = useContext(MotionContext);
  const jib = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (jib.current)
      jib.current.rotation.y = animate
        ? Math.sin(clock.elapsedTime * 0.25) * 0.9
        : 0.4;
  });
  return (
    <group position={[0.42, 0, 0.42]}>
      <Box size={[0.06, 1.25, 0.06]} color={CRANE} />
      {/* The jib turns, so it casts no lagging shadow (see the tram). */}
      <group ref={jib} position={[0, 1.25, 0]} userData-live>
        <Box
          size={[0.9, 0.05, 0.05]}
          position={[-0.3, 0, 0]}
          color={CRANE}
          shadow={false}
        />
        <Box
          size={[0.12, 0.1, 0.1]}
          position={[0.2, -0.02, 0]}
          color={STEEL}
          shadow={false}
        />
        <Box
          size={[0.08, 0.08, 0.08]}
          position={[0, 0.02, 0]}
          color="#f4efe4"
          shadow={false}
        />
        <Box
          size={[0.01, 0.4, 0.01]}
          position={[-0.6, -0.4, 0]}
          color={STEEL}
          shadow={false}
        />
        <Box
          size={[0.05, 0.04, 0.05]}
          position={[-0.6, -0.44, 0]}
          color={STEEL}
          shadow={false}
        />
      </group>
    </group>
  );
}

// Scaffolding poles and boards around the part of the building that stands.
// The poles are one unit tall and scaled to the height: a size that followed
// it would add a cached geometry for every payment into the project.
export function Scaffold({ height }: { height: number }) {
  const levels = Math.max(Math.ceil(height / 0.25), 1);
  const corners = [
    [-0.4, -0.38],
    [0.4, -0.38],
    [-0.4, 0.38],
    [0.4, 0.38],
  ] as const;
  return (
    <group>
      {corners.map(([x, z]) => (
        <group
          key={`${x},${z}`}
          position={[x, 0, z]}
          scale={[1, height + 0.1, 1]}
        >
          <Box size={[0.025, 1, 0.025]} color={STEEL} shadow={false} />
        </group>
      ))}
      {Array.from({ length: levels }, (_, i) => (
        <group key={i} position={[0, ((i + 1) * (height + 0.1)) / levels, 0]}>
          <Box
            size={[0.82, 0.02, 0.06]}
            position={[0, 0, -0.38]}
            color={WOOD}
            shadow={false}
          />
          <Box
            size={[0.82, 0.02, 0.06]}
            position={[0, 0, 0.38]}
            color={WOOD}
            shadow={false}
          />
        </group>
      ))}
    </group>
  );
}

// How tall each finished building is, so the scaffolding fits round it.
const HEIGHT: Record<ProjectId, number> = {
  library: 0.6,
  monument: 1.1,
  "transit-line": 0.4,
  "water-treatment": 0.4,
};

function Site({ project, color }: { project: ProjectView; color: string }) {
  const map = useContext(MapContext);
  const stage = constructionStage(project.progress, project.done);
  const [x, z] = toWorld(project.site.x, project.site.y);
  // Shared sites stand on open land, which the terrain shapes: sit on it.
  const ground = terrainOf(map).heightAt(x, z);
  // Town plots stay empty until their city starts paying; shared ones show
  // a sign from the start so the class knows something is planned.
  if (stage === "planned" && project.owner) return null;
  const risen = risenShare(project.progress);
  return (
    <group position={[x, ground, z]}>
      {stage === "planned" ? <Planned /> : null}
      {stage === "foundation" ? <Foundation /> : null}
      {stage === "scaffold" ? (
        <>
          <Box size={[0.84, 0.04, 0.8]} color={CONCRETE} shadow={false} />
          <group scale={[1, risen, 1]}>
            <Finished id={project.id} color={color} />
          </group>
          <Scaffold height={HEIGHT[project.id] * risen} />
          <Crane />
        </>
      ) : null}
      {stage === "done" ? <Finished id={project.id} color={color} /> : null}
    </group>
  );
}

export function ProjectSites({ projects }: { projects: ProjectView[] }) {
  const map = useContext(MapContext);
  // The tram and the crane's jib move (userData.live); the rest is merged.
  return (
    <StaticBatch>
      {projects.map((project) => (
        <Site
          key={`${project.id}:${project.owner ?? "all"}`}
          project={project}
          color={
            project.owner
              ? map.cityInfo(project.owner).color
              : PROJECTS[project.id].scope === "shared"
                ? "#4b76d1"
                : "#888888"
          }
        />
      ))}
    </StaticBatch>
  );
}
