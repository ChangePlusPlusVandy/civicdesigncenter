import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { MapControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  Color,
  type DirectionalLight,
  type HemisphereLight,
  type Vector3,
} from "three";
import {
  getMap,
  type CityId,
  type CommonsView,
  type GameMap,
  type MapId,
  type Moment,
  type ProjectView,
  type PublicCity,
  type Tile,
} from "@cs/idle";
import {
  Badge,
  LabelLayer,
  LabelTracker,
  MapTag,
  Popup,
  type Label,
} from "./Labels";
import {
  ARRIVAL_SECONDS,
  arrivalFrom,
  BEAT_SECONDS,
  beatPose,
  easeInOutCubic,
  LIGHT_FADE_SECONDS,
  seasonLight,
  type SeasonLight,
  poseAt,
  type Pose,
} from "./cinematic";
import { Landmarks } from "./Landmarks";
import { LandFog, landLabels } from "./LandFog";
import { MomentMarker } from "./MomentMarker";
import { ProjectSites } from "./ProjectSites";
import { TileMarkers, type PlacementCell } from "./Markers";
import {
  frameloopFor,
  requestShadowRedraw,
  shadowsFollowMotion,
  useOnScreen,
} from "./renderLoop";
import {
  MapContext,
  MotionContext,
  toWorld,
  usePrefersReducedMotion,
} from "./scene";
import { Settlements } from "./Settlements";
import { Clouds, Terrain, type TileHandlers } from "./Terrain";

// Locked, angled orthographic camera: 45° around the map, 55° down. Steep
// enough that every tile stays easy to read and tap, shallow enough to show
// height, smoke and trees.
const PITCH = (55 * Math.PI) / 180;
const BASE_YAW = Math.PI / 4;
const RADIUS = 40;
const PAN_LIMIT = 8;
// Radians a second for the finale's orbit: a full turn in about two minutes.
const FINALE_TURN = 0.05;

function orbit(yaw: number, x = 0, z = 0): [number, number, number] {
  const flat = RADIUS * Math.cos(PITCH);
  return [
    x + flat * Math.sin(yaw),
    RADIUS * Math.sin(PITCH),
    z + flat * Math.cos(yaw),
  ];
}

// A slow cinematic orbit for page backgrounds.
function BackdropCamera() {
  const animate = useContext(MotionContext);
  const get = useThree((state) => state.get);
  const size = useThree((state) => state.size);
  const yaw = useRef(BASE_YAW);

  useLayoutEffect(() => {
    const { camera } = get();
    camera.zoom = Math.max(size.width / 27, size.height / 17);
    camera.updateProjectionMatrix();
  }, [get, size]);

  useFrame(({ camera }, delta) => {
    if (animate) yaw.current += delta * 0.04;
    camera.position.set(...orbit(yaw.current));
    camera.lookAt(0, 0, 0);
  });

  return null;
}

interface ControlsLike {
  target: Vector3;
  update(): void;
  addEventListener(type: "start", listener: () => void): void;
  removeEventListener(type: "start", listener: () => void): void;
}

// Pan and zoom only; rotation snaps in quarter turns so nobody gets lost.
// With `focus`, opens on the whole map and glides down into that city (the
// arrival shot); any drag, pinch or scroll takes over at once, and reduced
// motion starts in the city.
function InteractiveCamera({
  quarterTurns,
  focus,
  beat,
  visit,
  finale = false,
}: {
  quarterTurns: number;
  focus?: CityId;
  beat?: number;
  visit?: CityId | null;
  finale?: boolean;
}) {
  const map = useContext(MapContext);
  const animate = useContext(MotionContext);
  const get = useThree((state) => state.get);
  const size = useThree((state) => state.size);
  const invalidate = useThree((state) => state.invalidate);
  const controls = useThree((state) => state.controls) as ControlsLike | null;
  const yaw = useRef(BASE_YAW);
  const focused = useRef(false);
  const arrival = useRef<{ from: Pose; to: Pose; t: number } | null>(null);
  // The season beat: asked for when `beat` goes up, played from the pose the
  // camera has on the next frame.
  const lastBeat = useRef(beat);
  const beatAsked = useRef(false);
  const beatShot = useRef<{ base: Pose; t: number } | null>(null);
  // A tour stop: glide to `visit`'s city, or back to the whole map for null.
  const visitAsked = useRef<CityId | null | undefined>(undefined);
  // The finale: pull back over the whole region, then orbit slowly.
  const finaleStarted = useRef(false);
  // Leave room for the panels above and below the map.
  const fit = Math.min(size.width / 26, size.height / 22);

  // Sets the opening zoom once. When the window is resized, the view and any
  // running shot scale with it, so the camera keeps showing the same place.
  const lastFit = useRef<number | null>(null);
  useLayoutEffect(() => {
    const { camera } = get();
    if (lastFit.current === null) {
      camera.zoom = focus ? fit * (animate ? 0.9 : 1.9) : fit;
    } else {
      const scale = fit / lastFit.current;
      camera.zoom *= scale;
      for (const pose of [
        arrival.current?.from,
        arrival.current?.to,
        beatShot.current?.base,
      ]) {
        if (pose) pose.zoom *= scale;
      }
    }
    lastFit.current = fit;
    camera.updateProjectionMatrix();
  }, [get, fit, focus, animate]);

  useEffect(() => invalidate(), [quarterTurns, invalidate]);

  // The student takes the camera: the arrival shot stops where it is.
  useEffect(() => {
    if (!controls) return;
    const stop = () => {
      arrival.current = null;
      beatShot.current = null;
      beatAsked.current = false;
    };
    controls.addEventListener("start", stop);
    return () => controls.removeEventListener("start", stop);
  }, [controls]);

  useEffect(() => {
    const before = lastBeat.current;
    lastBeat.current = beat;
    if (animate && beat !== undefined && before !== undefined && beat > before)
      beatAsked.current = true;
  }, [beat, animate]);

  useEffect(() => {
    if (visit !== undefined) visitAsked.current = visit;
  }, [visit]);

  useEffect(() => {
    if (!finale) finaleStarted.current = false;
  }, [finale]);

  useFrame(({ camera }, delta) => {
    if (!controls) return;
    const { target } = controls;

    if (finale && !finaleStarted.current) {
      finaleStarted.current = true;
      visitAsked.current = null;
    }

    if (visitAsked.current !== undefined) {
      const city = visitAsked.current;
      visitAsked.current = undefined;
      let to: Pose = { x: 0, z: 0, zoom: fit, yaw: yaw.current };
      if (city) {
        const { plot } = map.cityInfo(city);
        const [x, z] = toWorld(
          plot.x + (plot.width - 1) / 2,
          plot.y + (plot.height - 1) / 2,
        );
        to = { x, z, zoom: fit * 1.6, yaw: yaw.current };
      }
      if (animate) {
        const from = {
          x: target.x,
          z: target.z,
          zoom: camera.zoom,
          yaw: yaw.current,
        };
        arrival.current = { from, to, t: 0 };
      } else {
        target.set(to.x, 0, to.z);
        camera.zoom = to.zoom;
        camera.updateProjectionMatrix();
        camera.position.set(...orbit(to.yaw, to.x, to.z));
        camera.lookAt(target);
        controls.update();
        invalidate();
      }
    }

    if (focus && !focused.current) {
      focused.current = true;
      const { plot } = map.cityInfo(focus);
      const [x, z] = toWorld(
        plot.x + (plot.width - 1) / 2,
        plot.y + (plot.height - 1) / 2,
      );
      if (animate) {
        const to = { x, z, zoom: fit * 1.9, yaw: yaw.current };
        arrival.current = { from: arrivalFrom(to, fit * 0.9), to, t: 0 };
      } else {
        target.set(x, 0, z);
        camera.position.set(...orbit(yaw.current, x, z));
        camera.lookAt(target);
        controls.update();
      }
    }

    const shot = arrival.current;
    if (shot) {
      shot.t += delta / ARRIVAL_SECONDS;
      const pose = poseAt(shot.from, shot.to, shot.t);
      yaw.current = pose.yaw;
      target.set(pose.x, 0, pose.z);
      camera.zoom = pose.zoom;
      camera.updateProjectionMatrix();
      camera.position.set(...orbit(pose.yaw, pose.x, pose.z));
      camera.lookAt(target);
      controls.update();
      if (shot.t >= 1) arrival.current = null;
      return;
    }

    if (finale && animate) {
      yaw.current += delta * FINALE_TURN;
      camera.position.set(...orbit(yaw.current, target.x, target.z));
      camera.lookAt(target);
      controls.update();
      return;
    }

    if (beatAsked.current) {
      beatAsked.current = false;
      beatShot.current = {
        base: { x: target.x, z: target.z, zoom: camera.zoom, yaw: yaw.current },
        t: 0,
      };
    }
    const beatNow = beatShot.current;
    if (beatNow) {
      beatNow.t += delta / BEAT_SECONDS;
      const done = beatNow.t >= 1;
      const pose = done ? beatNow.base : beatPose(beatNow.base, beatNow.t);
      yaw.current = pose.yaw;
      camera.zoom = pose.zoom;
      camera.updateProjectionMatrix();
      camera.position.set(...orbit(pose.yaw, target.x, target.z));
      camera.lookAt(target);
      controls.update();
      if (done) beatShot.current = null;
      return;
    }

    const x = Math.min(Math.max(target.x, -PAN_LIMIT), PAN_LIMIT);
    const z = Math.min(Math.max(target.z, -PAN_LIMIT), PAN_LIMIT);
    if (x !== target.x || z !== target.z) {
      camera.position.x += x - target.x;
      camera.position.z += z - target.z;
      target.set(x, target.y, z);
    }

    const goal = BASE_YAW + (quarterTurns * Math.PI) / 2;
    const remaining = goal - yaw.current;
    if (Math.abs(remaining) > 0.0005) {
      yaw.current = animate
        ? yaw.current + remaining * Math.min(1, delta * 8)
        : goal;
      camera.position.set(...orbit(yaw.current, target.x, target.z));
      camera.lookAt(target);
      controls.update();
      invalidate();
    }
  });

  return (
    <MapControls
      makeDefault
      enableRotate={false}
      enableDamping
      minZoom={fit * 0.8}
      maxZoom={fit * 3}
    />
  );
}

// Badges for every building in the viewer's city, plus a popup for each one
// that produced something on the last tick (re-keyed by tick to replay).
// Names floating over each city, the river and woods, and landmarks, so
// students know who they're trading with and what they share.
function mapLabels(map: GameMap, cities: PublicCity[]): Label[] {
  const labels: Label[] = cities.map((city) => {
    const { plot } = map.cityInfo(city.id);
    const [x, z] = toWorld(plot.x + (plot.width - 1) / 2, plot.y);
    return {
      id: `city-${city.id}`,
      position: [x, 0.1, z - 0.55],
      node: <MapTag text={city.name} color={city.color} />,
    };
  });
  for (const [id, spot] of Object.entries(map.commonsLabels)) {
    const [x, z] = toWorld(spot.x, spot.y);
    labels.push({
      id: `commons-${id}`,
      position: [x, 0.3, z],
      node: (
        <MapTag
          text={map.commonsNames[id as keyof GameMap["commonsNames"]]}
          kind="nature"
        />
      ),
    });
  }
  for (const [i, landmark] of map.landmarks.entries()) {
    if (!landmark.label) continue;
    const [x, z] = toWorld(
      landmark.x + (landmark.width - 1) / 2,
      landmark.y + (landmark.height - 1) / 2,
    );
    labels.push({
      id: `landmark-${i}`,
      position: [x, 3.6, z],
      node: <MapTag text={landmark.label} kind="landmark" />,
    });
  }
  return labels;
}

function cityLabels(
  cities: PublicCity[],
  myCityId: CityId | undefined,
  tick: number,
  animate: boolean,
): Label[] {
  const city = cities.find((c) => c.id === myCityId);
  if (!city) return [];
  return city.buildings.flatMap((building) => {
    const [x, z] = toWorld(building.x, building.y);
    const labels: Label[] = [
      {
        id: `${building.id}-badge`,
        position: [x, 1.15, z],
        node: <Badge building={building} />,
      },
    ];
    const produced = Object.values(building.lastOutput).some(
      (amount) => (amount ?? 0) > 0,
    );
    if (animate && produced) {
      labels.push({
        id: `${building.id}-popup`,
        position: [x, 0.7, z],
        node: <Popup key={tick} building={building} />,
      });
    }
    return labels;
  });
}

interface LightLook {
  sky: Color;
  ground: Color;
  ambient: number;
  sun: Color;
  sunIntensity: number;
}

const lookOf = (light: SeasonLight): LightLook => ({
  sky: new Color(light.sky),
  ground: new Color(light.ground),
  ambient: light.ambient,
  sun: new Color(light.sun),
  sunIntensity: light.sunIntensity,
});

// The scene's light, which turns with the seasons (seasonLight): a cross-fade
// when a season changes, at once with reduced motion.
function Lights({ season = 1 }: { season?: number }) {
  const animate = useContext(MotionContext);
  const invalidate = useThree((state) => state.invalidate);
  const hemi = useRef<HemisphereLight>(null);
  const sun = useRef<DirectionalLight>(null);
  const shown = useRef<number | null>(null);
  const fade = useRef<{ from: LightLook; to: LightLook; t: number } | null>(
    null,
  );
  // The opening light only. Following `season` here would set the new light
  // at once, before the fade reads the old one.
  const [start] = useState(() => seasonLight(season));

  useEffect(() => {
    const h = hemi.current;
    const d = sun.current;
    if (!h || !d) return;
    const to = lookOf(seasonLight(season));
    const first = shown.current === null;
    shown.current = season;
    if (first || !animate) {
      fade.current = null;
      h.color.copy(to.sky);
      h.groundColor.copy(to.ground);
      h.intensity = to.ambient;
      d.color.copy(to.sun);
      d.intensity = to.sunIntensity;
      invalidate();
      return;
    }
    fade.current = {
      from: {
        sky: h.color.clone(),
        ground: h.groundColor.clone(),
        ambient: h.intensity,
        sun: d.color.clone(),
        sunIntensity: d.intensity,
      },
      to,
      t: 0,
    };
  }, [season, animate, invalidate]);

  useFrame((_, delta) => {
    const f = fade.current;
    const h = hemi.current;
    const d = sun.current;
    if (!f || !h || !d) return;
    f.t += delta / LIGHT_FADE_SECONDS;
    const k = easeInOutCubic(f.t);
    h.color.copy(f.from.sky).lerp(f.to.sky, k);
    h.groundColor.copy(f.from.ground).lerp(f.to.ground, k);
    h.intensity = f.from.ambient + (f.to.ambient - f.from.ambient) * k;
    d.color.copy(f.from.sun).lerp(f.to.sun, k);
    d.intensity =
      f.from.sunIntensity + (f.to.sunIntensity - f.from.sunIntensity) * k;
    if (f.t >= 1) fade.current = null;
  });

  return (
    <>
      <hemisphereLight
        ref={hemi}
        args={[start.sky, start.ground, start.ambient]}
      />
      <directionalLight
        ref={sun}
        position={[9, 16, 6]}
        color={start.sun}
        intensity={start.sunIntensity}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-13}
        shadow-camera-right={13}
        shadow-camera-top={13}
        shadow-camera-bottom={-13}
        shadow-camera-near={1}
        shadow-camera-far={45}
        shadow-bias={-0.0006}
        shadow-normalBias={0.02}
      />
    </>
  );
}

// Redraws the shadow map only when something that casts a shadow changed,
// not every frame (shadowsFollowMotion). Appear asks for more redraws while a
// new building pops up.
function StaticShadows({
  cities,
  commons,
}: {
  cities: PublicCity[];
  commons: CommonsView[];
}) {
  const get = useThree((state) => state.get);

  useLayoutEffect(() => {
    // three's own restore listener was added when the renderer was made, so
    // it runs first and swaps in a new shadow map (keeping autoUpdate off);
    // redraw reads gl.shadowMap afresh to reach that new one.
    const { domElement } = get().gl;
    const redraw = () => requestShadowRedraw(get);
    get().gl.shadowMap.autoUpdate = false;
    redraw();
    domElement.addEventListener("webglcontextrestored", redraw);
    return () => {
      get().gl.shadowMap.autoUpdate = true;
      domElement.removeEventListener("webglcontextrestored", redraw);
    };
  }, [get]);

  // Buildings, trees and their levels all arrive through these two props.
  useLayoutEffect(() => {
    requestShadowRedraw(get);
  }, [get, cities, commons]);

  return null;
}

export interface WorldCanvasProps extends TileHandlers {
  mode: "backdrop" | "interactive";
  cities: PublicCity[];
  commons: CommonsView[];
  tick: number;
  mapId: MapId;
  // The viewer's own city: badges and popups, and the camera starts there.
  myCityId?: CityId;
  hovered?: Tile | null;
  selected?: Tile | null;
  placementCells?: PlacementCell[];
  quarterTurns?: number;
  // Goes up when the camera should mark a moment (a new season).
  beat?: number;
  // The season, for the scene's light (seasonLight).
  season?: number;
  // The game is over: the camera pulls back over the region and orbits.
  finale?: boolean;
  // A city for the camera to glide to (the projector's tour); null for the
  // whole map.
  visit?: CityId | null;
  // Civic projects' construction sites.
  projects?: ProjectView[];
  // The viewer's own moment to tap (students only), and what tapping does.
  moment?: Moment | null;
  onMomentTap?: () => void;
  onReady?: () => void;
}

export function WorldCanvas({
  mode,
  mapId,
  cities,
  commons,
  tick,
  myCityId,
  hovered,
  selected,
  placementCells,
  quarterTurns = 0,
  beat,
  visit,
  season,
  finale,
  projects,
  moment,
  onMomentTap,
  onReady,
  onTileHover,
  onTileClick,
}: WorldCanvasProps) {
  const animate = !usePrefersReducedMotion();
  const interactive = mode === "interactive";
  const container = useRef<HTMLDivElement>(null);
  const onScreen = useOnScreen(container);
  const labelElements = useRef(new Map<string, HTMLElement>());
  const map = getMap(mapId);
  const labels = useMemo(
    () => [
      ...(interactive ? mapLabels(map, cities) : []),
      ...cityLabels(cities, myCityId, tick, animate),
      ...landLabels(map, cities, myCityId),
    ],
    [map, interactive, cities, myCityId, tick, animate],
  );

  return (
    <div ref={container} className="relative h-full w-full">
      <Canvas
        orthographic
        shadows
        flat
        dpr={[1, 1.5]}
        frameloop={frameloopFor(animate, onScreen)}
        gl={{ antialias: true, alpha: true }}
        camera={{ position: orbit(BASE_YAW), zoom: 40, near: 0.1, far: 200 }}
        style={
          interactive ? { touchAction: "none" } : { pointerEvents: "none" }
        }
        onCreated={() => onReady?.()}
      >
        <MapContext.Provider value={map}>
          <MotionContext.Provider value={animate}>
            <Lights season={season} />
            {interactive ? (
              <InteractiveCamera
                quarterTurns={quarterTurns}
                focus={myCityId}
                beat={beat}
                visit={visit}
                finale={finale}
              />
            ) : (
              <>
                <BackdropCamera />
                <Clouds />
              </>
            )}
            <Terrain
              commons={commons}
              onTileHover={interactive ? onTileHover : undefined}
              onTileClick={interactive ? onTileClick : undefined}
            />
            <Landmarks />
            <ProjectSites projects={projects ?? []} />
            <LandFog cities={cities} />
            {moment ? (
              <MomentMarker moment={moment} onTap={onMomentTap} />
            ) : null}
            <Settlements cities={cities} />
            {shadowsFollowMotion(mode) ? null : (
              <StaticShadows cities={cities} commons={commons} />
            )}
            <LabelTracker labels={labels} elements={labelElements} />
            {interactive ? (
              <TileMarkers
                hovered={hovered}
                selected={selected}
                placementCells={placementCells}
              />
            ) : null}
          </MotionContext.Provider>
        </MapContext.Provider>
      </Canvas>
      <LabelLayer labels={labels} elements={labelElements} />
    </div>
  );
}
