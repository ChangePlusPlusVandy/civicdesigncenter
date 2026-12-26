import {
  lazy,
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { MapControls, PerformanceMonitor } from "@react-three/drei";
import { Canvas, type RootState, useFrame, useThree } from "@react-three/fiber";
import {
  Color,
  type DirectionalLight,
  type Fog,
  type HemisphereLight,
  Vector3,
} from "three";
import {
  getMap,
  type CityId,
  type CommonsView,
  type EventKind,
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
  LobbyTag,
  MapTag,
  Popup,
  type Label,
} from "./Labels";
import {
  addTrauma,
  approach,
  ARRIVAL_SECONDS,
  arrivalFrom,
  BEAT_SECONDS,
  beatPose,
  decayTrauma,
  easeInOutCubic,
  LIGHT_FADE_SECONDS,
  lobbyPose,
  seasonLight,
  poseAt,
  type Pose,
  shakeOffset,
} from "./cinematic";
import {
  copyLook,
  daylightAt,
  lookOf,
  type LightLook,
  moodLook,
  nightGlow,
  RAIN_SECONDS,
  rainAfter,
  type Weather,
  droughtHeat,
} from "./daylight";
import { Landmarks } from "./Landmarks";
import { LandFog, landLabels } from "./LandFog";
import { LobbyPlots } from "./LobbyPlots";
import { MomentMarker } from "./MomentMarker";
import { ProjectSites } from "./ProjectSites";
import { TileMarkers, type PlacementCell } from "./Markers";
import {
  AMBIENT_FPS,
  ambientDue,
  frameloopFor,
  requestShadowRedraw,
  tierBounds,
  shadowsFollowMotion,
  useOnScreen,
} from "./renderLoop";
import {
  lowerQuality,
  type Quality,
  QualityContext,
  QUALITY_SETTINGS,
  useDeviceQuality,
} from "./quality";
import {
  MapContext,
  MotionContext,
  toWorld,
  usePrefersReducedMotion,
} from "./scene";
import { Rain } from "./Rain";
import { Settlements } from "./Settlements";
import { CoverageRings } from "./CoverageRings";
import { Clouds, Terrain, type TileHandlers } from "./Terrain";
import { WorldLife } from "./WorldLife";
import { cityStory } from "./storyCues";

// Locked, angled orthographic camera: 45° around the map, 55° down. Steep
// enough that every tile stays easy to read and tap, shallow enough to show
// height, smoke and trees.
const PITCH = (55 * Math.PI) / 180;
const BASE_YAW = Math.PI / 4;
const RADIUS = 40;
const PAN_LIMIT = 8;
// Radians a second for the finale's orbit: a full turn in about two minutes.
const FINALE_TURN = 0.05;
// How quickly a quarter turn settles, per second (cinematic.ts approach).
const TURN_RATE = 8;
// Camera trauma (cinematic.ts) added when something big is built.
const BUILD_TRAUMA = 0.7;

// ACES filmic tone mapping (react-three-fiber's default once `flat` is off)
// rolls highlights off softly instead of clipping them; this exposure keeps
// the low-poly colours as bright as they were authored.
const EXPOSURE = 1.1;
// Distance haze, in camera depth: the camera sits RADIUS from what it looks
// at, so the near edge of the map is clear and the far edge fades a little
// into the sky colour, which gives the board depth.
const FOG_NEAR = RADIUS - 2;
const FOG_FAR = RADIUS + 30;

// The post-processing chunk, fetched only by medium and high tiers.
const Effects = lazy(() => import("./Effects"));

function orbit(yaw: number, x = 0, z = 0): [number, number, number] {
  const flat = RADIUS * Math.cos(PITCH);
  return [
    x + flat * Math.sin(yaw),
    RADIUS * Math.sin(PITCH),
    z + flat * Math.cos(yaw),
  ];
}

const RIGHT = new Vector3(1, 0, 0);
const UP = new Vector3(0, 1, 0);
const scratch = new Vector3();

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
// motion starts in the city. When `shake` goes up, the view gives a short,
// fading shake (camera trauma, cinematic.ts), not with reduced motion.
function InteractiveCamera({
  quarterTurns,
  focus,
  beat,
  visit,
  finale = false,
  lobby = false,
  insetBottom = 0,
  shake,
  insetTop = 0,
}: {
  quarterTurns: number;
  focus?: CityId;
  beat?: number;
  visit?: CityId | null;
  finale?: boolean;
  lobby?: boolean;
  insetBottom?: number;
  shake?: number;
  insetTop?: number;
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
  // The projector's lobby: seconds into its drift, whether someone took the
  // camera (it then stays where they left it), and the hand-off asked for
  // when the game begins.
  const lobbyClock = useRef(0);
  const lobbyTaken = useRef(false);
  const wasLobby = useRef(lobby);
  const handoffAsked = useRef(false);
  // Camera trauma, the shake's clock, and the offset drawn last frame (taken
  // off again before anything else moves the camera).
  const lastShake = useRef(shake);
  const trauma = useRef(0);
  const shakeTime = useRef(0);
  const shaken = useRef(new Vector3());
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

  // Panels drawn over the top of the map (the city strip and the tutorial
  // card on an upright iPad) hide part of it. Shift the picture down by
  // half their height, so whatever the camera looks at (the student's city,
  // a season beat, a tour stop, the finale) sits in the middle of what's
  // still visible. Taps and labels use the same projection, so they line up.
  useLayoutEffect(() => {
    const { camera } = get();
    const shift = Math.round(Math.min(insetTop, size.height * 0.45) / 2);
    if (shift > 0)
      camera.setViewOffset(
        size.width,
        size.height,
        0,
        -shift,
        size.width,
        size.height,
      );
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    invalidate();
  }, [get, insetTop, size.width, size.height, invalidate]);

  // The student takes the camera: the arrival shot stops where it is.
  useEffect(() => {
    if (!controls) return;
    const stop = () => {
      arrival.current = null;
      beatShot.current = null;
      beatAsked.current = false;
      lobbyTaken.current = true;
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

  // The game begins: glide from the lobby's drift onto the whole map (the
  // season beat and the tour follow), instead of cutting.
  useEffect(() => {
    const before = wasLobby.current;
    wasLobby.current = lobby;
    if (before && !lobby) handoffAsked.current = true;
    if (!lobby) lobbyTaken.current = false;
  }, [lobby]);

  // A still lobby (reduced motion) redraws when the join card's size changes.
  useEffect(() => invalidate(), [lobby, insetBottom, invalidate]);

  useEffect(() => {
    const before = lastShake.current;
    lastShake.current = shake;
    if (!animate) trauma.current = 0;
    else if (shake !== undefined && before !== undefined && shake > before)
      trauma.current = addTrauma(trauma.current, BUILD_TRAUMA);
  }, [shake, animate]);

  useFrame(({ camera }, delta) => {
    if (!controls) return;
    camera.position.sub(shaken.current);
    shaken.current.set(0, 0, 0);
    steer(camera, delta);
    if (trauma.current > 0) {
      shakeTime.current += delta;
      trauma.current = decayTrauma(trauma.current, delta);
      const { right, up } = shakeOffset(trauma.current, shakeTime.current);
      // Along the camera's own right and up axes: a flat shift on screen.
      shaken.current
        .copy(RIGHT)
        .applyQuaternion(camera.quaternion)
        .multiplyScalar(right)
        .add(
          scratch
            .copy(UP)
            .applyQuaternion(camera.quaternion)
            .multiplyScalar(up),
        );
      camera.position.add(shaken.current);
    }
    // The map draws on demand: a shot in progress or a shake asks for the
    // next frame at once instead of waiting for the ambient clock.
    if (
      arrival.current ||
      beatShot.current ||
      beatAsked.current ||
      visitAsked.current !== undefined ||
      handoffAsked.current ||
      (finale && animate) ||
      (lobby && animate && !lobbyTaken.current) ||
      trauma.current > 0
    )
      invalidate();
  });

  // Puts the camera at `pose` at once.
  function place(camera: RootState["camera"], pose: Pose) {
    if (!controls) return;
    yaw.current = pose.yaw;
    controls.target.set(pose.x, 0, pose.z);
    camera.zoom = pose.zoom;
    camera.updateProjectionMatrix();
    camera.position.set(...orbit(pose.yaw, pose.x, pose.z));
    camera.lookAt(controls.target);
    controls.update();
  }

  function steer(camera: RootState["camera"], delta: number) {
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

    if (handoffAsked.current) {
      handoffAsked.current = false;
      const to: Pose = {
        x: 0,
        z: 0,
        zoom: fit,
        yaw: BASE_YAW + (quarterTurns * Math.PI) / 2,
      };
      if (animate) {
        const from = {
          x: target.x,
          z: target.z,
          zoom: camera.zoom,
          yaw: yaw.current,
        };
        arrival.current = { from, to, t: 0 };
      } else {
        place(camera, to);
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

    if (lobby && !lobbyTaken.current) {
      if (animate) lobbyClock.current += delta;
      // The whole map, framed in what the join card leaves visible, its
      // middle lifted above the card (cinematic.ts lobbyPose).
      const covered = Math.min(insetBottom, size.height * 0.45);
      // A little closer than `fit`: nothing else shares the map yet.
      const zoom = Math.min(size.width / 24, (size.height - covered) / 20);
      const lift = covered / 2 / (zoom * Math.sin(PITCH));
      const base = {
        x: 0,
        z: 0,
        zoom,
        yaw: BASE_YAW + (quarterTurns * Math.PI) / 2,
      };
      place(camera, lobbyPose(base, lobbyClock.current, lift));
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
        ? approach(yaw.current, goal, TURN_RATE, delta)
        : goal;
      camera.position.set(...orbit(yaw.current, target.x, target.z));
      camera.lookAt(target);
      controls.update();
      invalidate();
    }
  }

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
// In the projector's lobby each city's tag is larger and carries its note
// ("3 joined") instead of story hints.
function mapLabels(
  map: GameMap,
  cities: PublicCity[],
  lobby: LobbyView | null,
): Label[] {
  const labels: Label[] = cities.map((city) => {
    const { plot } = map.cityInfo(city.id);
    const note = lobby?.notes[city.id];
    if (lobby) {
      // Over the middle of the plot, which glows beneath it (LobbyPlots).
      const [x, z] = toWorld(
        plot.x + (plot.width - 1) / 2,
        plot.y + (plot.height - 1) / 2,
      );
      return {
        id: `city-${city.id}`,
        position: [x, 0.6, z],
        front: true,
        node: (
          <LobbyTag
            text={city.name}
            color={city.color}
            note={note?.text ?? ""}
            value={note?.value ?? 0}
          />
        ),
      };
    }
    const [x, z] = toWorld(plot.x + (plot.width - 1) / 2, plot.y);
    return {
      id: `city-${city.id}`,
      position: [x, 0.1, z - 0.55],
      front: true,
      node: (
        <MapTag
          text={city.name}
          color={city.color}
          hints={cityStory(city).hints}
        />
      ),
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

// The bounce light's share of the sun: sunlight thrown back up off the
// grass onto the shaded sides of buildings, tinted the ground's colour.
const BOUNCE = 0.15;
// Where the sun sits at its usual place (shadows fall to the north-west).
const SUN_AT = new Vector3(9, 16, 6);
// How quickly night and weather settle toward their goal, per second
// (cinematic.ts approach): over a few seconds, never a jump.
const MOOD_RATE = 0.8;

interface LightRefs {
  hemi: HemisphereLight;
  sun: DirectionalLight;
  bounce: DirectionalLight;
  fog: Fog;
  background: Color;
}

function showLook(r: LightRefs, look: LightLook) {
  r.hemi.color.copy(look.sky);
  r.hemi.groundColor.copy(look.ground);
  r.hemi.intensity = look.ambient;
  r.sun.color.copy(look.sun);
  r.sun.intensity = look.sunIntensity;
  r.bounce.color.copy(look.ground);
  r.bounce.intensity = look.sunIntensity * BOUNCE;
  r.fog.color.copy(look.fog);
  r.fog.near = FOG_NEAR * look.fogNear;
  r.fog.far = FOG_FAR;
  r.background.copy(look.fog);
}

// The scene's light. It turns with the seasons (seasonLight: a cross-fade
// when a season changes), with a slow day and night from the game's tick,
// and with the weather of a drought or flood (daylight.ts); with reduced
// motion it changes at once and stays in daylight. A sky-and-ground
// hemisphere light and a weak bounce light stand in for light reflected off
// the land (a cheap global illumination); the sun casts soft PCF shadows
// sized by the device's tier (quality.ts). The haze and the colour behind
// the map follow the light, so the far edge always fades into the sky.
function Lights({
  season = 1,
  tick,
  events,
  flood,
  rainDrops,
  shadowMapSize,
  shadowRadius,
}: {
  season?: number;
  tick: number;
  events: readonly EventKind[];
  flood?: number;
  // Raindrops for a flood's rain (Rain.tsx); none with reduced motion.
  rainDrops: number;
  shadowMapSize: number;
  shadowRadius: number;
}) {
  const animate = useContext(MotionContext);
  const get = useThree((state) => state.get);
  const invalidate = useThree((state) => state.invalidate);
  const hemi = useRef<HemisphereLight>(null);
  const sun = useRef<DirectionalLight>(null);
  const bounce = useRef<DirectionalLight>(null);
  const fog = useRef<Fog>(null);
  const background = useRef<Color>(null);
  const shown = useRef<number | null>(null);
  // The opening light only. Following `season` here would set the new light
  // at once, before the fade reads the old one.
  const [start] = useState(() => seasonLight(season));
  // The season's light as shown now (mid-fade or settled), the fade, and
  // the light drawn after time of day and weather.
  const now = useRef<LightLook>(null);
  const mixed = useRef<LightLook>(null);
  const fade = useRef<{ from: LightLook; to: LightLook; t: number } | null>(
    null,
  );
  // Night and weather goals, eased toward over a few seconds; `snap` shows
  // them at once on the next frame (opening, reduced motion).
  const night = useRef(0);
  const nightGoal = useRef(0);
  const heatGoal = useRef(0);
  const rainGoal = useRef(0);
  const snap = useRef(true);
  // Seconds since the latest flood began, or null with no rain due.
  const rainClock = useRef<number | null>(null);
  const lastFlood = useRef(flood);
  const sunHeight = useRef(1);
  // Weather as shown now, read by Rain.
  const weather = useRef<Weather>({ rain: 0, heat: 0 });

  useEffect(() => {
    const to = lookOf(seasonLight(season));
    const first = shown.current === null;
    shown.current = season;
    if (first || !animate || !now.current) {
      fade.current = null;
      now.current = to;
      snap.current = true;
      invalidate();
      return;
    }
    fade.current = { from: copyLook(lookOf(start), now.current), to, t: 0 };
  }, [season, animate, start, invalidate]);

  // Time of day and weather. The sun moves once a tick, when the shadows
  // are redrawn anyway, so it costs no extra shadow passes.
  const drought = droughtHeat(events);
  useLayoutEffect(() => {
    const light = animate ? daylightAt(tick) : null;
    nightGoal.current = light?.night ?? 0;
    sunHeight.current = light?.sunHeight ?? 1;
    heatGoal.current = drought;
    if (!animate) snap.current = true;
    const d = sun.current;
    if (d) {
      d.position
        .copy(SUN_AT)
        .applyAxisAngle(Y_AXIS, light?.sunTurn ?? 0)
        .setY(SUN_AT.y * (0.75 + 0.25 * sunHeight.current));
      requestShadowRedraw(get);
    }
  }, [tick, drought, animate, get]);

  // A new flood (not the ones already in the feed when the map opened)
  // starts the rain. With reduced motion no rain falls.
  useEffect(() => {
    const before = lastFlood.current;
    lastFlood.current = flood;
    if (
      animate &&
      flood !== undefined &&
      before !== undefined &&
      flood > before
    )
      rainClock.current = 0;
  }, [flood, animate]);

  // A new tier changes the shadow map's size: three keeps the old map until
  // it is thrown away, then makes one at the new size on the next redraw.
  useLayoutEffect(() => {
    const d = sun.current;
    if (!d) return;
    d.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    d.shadow.radius = shadowRadius;
    const old = d.shadow.map;
    if (old && old.width !== shadowMapSize) {
      old.depthTexture?.dispose();
      old.dispose();
      d.shadow.map = null;
    }
    requestShadowRedraw(get);
  }, [shadowMapSize, shadowRadius, get]);

  useFrame((_, delta) => {
    const [h, d, b, f, c] = [
      hemi.current,
      sun.current,
      bounce.current,
      fog.current,
      background.current,
    ];
    const season = now.current;
    const w = weather.current;
    if (!h || !d || !b || !f || !c || !season) return;
    const fading = fade.current;
    if (fading) {
      fading.t += delta / LIGHT_FADE_SECONDS;
      const k = easeInOutCubic(fading.t);
      const { from, to } = fading;
      season.sky.copy(from.sky).lerp(to.sky, k);
      season.ground.copy(from.ground).lerp(to.ground, k);
      season.ambient = from.ambient + (to.ambient - from.ambient) * k;
      season.sun.copy(from.sun).lerp(to.sun, k);
      season.sunIntensity =
        from.sunIntensity + (to.sunIntensity - from.sunIntensity) * k;
      season.fog.copy(from.fog).lerp(to.fog, k);
      if (fading.t >= 1) fade.current = null;
    }
    if (rainClock.current !== null) {
      rainClock.current += delta;
      rainGoal.current = rainAfter(rainClock.current);
      if (rainClock.current > RAIN_SECONDS) rainClock.current = null;
    }
    if (snap.current) {
      snap.current = false;
      night.current = nightGoal.current;
      w.heat = heatGoal.current;
      w.rain = rainGoal.current;
    } else if (!fading && !animate) {
      return;
    } else {
      night.current = approach(
        night.current,
        nightGoal.current,
        MOOD_RATE,
        delta,
      );
      w.heat = approach(w.heat, heatGoal.current, MOOD_RATE, delta);
      w.rain = approach(w.rain, rainGoal.current, MOOD_RATE * 2, delta);
    }
    nightGlow.value = night.current;
    mixed.current ??= lookOf(start);
    showLook(
      { hemi: h, sun: d, bounce: b, fog: f, background: c },
      moodLook(
        mixed.current,
        season,
        { night: night.current, sunHeight: sunHeight.current },
        w,
      ),
    );
  });

  return (
    <>
      <color ref={background} attach="background" args={[start.fog]} />
      <fog ref={fog} attach="fog" args={[start.fog, FOG_NEAR, FOG_FAR]} />
      <hemisphereLight
        ref={hemi}
        args={[start.sky, start.ground, start.ambient]}
      />
      <directionalLight
        ref={sun}
        position={SUN_AT.toArray()}
        color={start.sun}
        intensity={start.sunIntensity}
        castShadow
        shadow-camera-left={-13}
        shadow-camera-right={13}
        shadow-camera-top={13}
        shadow-camera-bottom={-13}
        shadow-camera-near={1}
        shadow-camera-far={45}
        shadow-bias={-0.0006}
        shadow-normalBias={0.02}
      />
      <directionalLight
        ref={bounce}
        position={[-9, 3, -6]}
        color={start.ground}
        intensity={start.sunIntensity * BOUNCE}
      />
      {animate ? <Rain drops={rainDrops} weather={weather} /> : null}
    </>
  );
}

const Y_AXIS = new Vector3(0, 1, 0);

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

// The projector's lobby: the camera drifts slowly over the whole map
// (lobbyPose; still with reduced motion), each city's plot glows, and its
// tag carries a note ("3 joined") whose count pops when it goes up. When
// the lobby ends the camera glides onto the map instead of cutting.
export interface LobbyView {
  notes: Partial<Record<CityId, { text: string; value: number }>>;
  // CSS px of the map's bottom covered by the join card: the camera frames
  // the map above it.
  insetBottom: number;
}

export interface WorldCanvasProps extends TileHandlers {
  mode: "backdrop" | "interactive";
  // CSS px of the map's top hidden under panels; the camera centres what it
  // looks at in the rest (interactive only).
  insetTop?: number;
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
  // The projector's lobby, before the game starts; null once it has.
  lobby?: LobbyView | null;
  // The soundscape (WorldLife): true to play, false while muted.
  ambience?: boolean;
  // Goes up when something big is built: the view gives a short shake.
  shake?: number;
  // The surprise events running now, for a drought's heat (daylight.ts).
  events?: readonly EventKind[];
  // Goes up with each flood (latestFlood): rain falls for a while.
  flood?: number;
  // Civic projects' construction sites.
  projects?: ProjectView[];
  // The viewer's own moment to tap (students only), and what tapping does.
  moment?: Moment | null;
  onMomentTap?: () => void;
  onReady?: () => void;
}

const NO_EVENTS: readonly EventKind[] = [];

// Seconds after the map opens before a slow frame rate can lower the tier,
// so compiling shaders and loading the city don't count against the device.
const SETTLE_SECONDS = 5;

// Drops a tier (quality.ts) when the device can't hold a smooth frame rate,
// after the map has settled. Only measured while the map animates.
function TierWatch({ onDecline }: { onDecline: () => void }) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setSettled(true), SETTLE_SECONDS * 1000);
    return () => window.clearTimeout(id);
  }, []);
  return settled ? (
    <PerformanceMonitor bounds={tierBounds} onDecline={onDecline} />
  ) : null;
}

// With motion allowed, asks for a frame AMBIENT_FPS times a second, so the
// ambient life keeps moving without drawing every display frame.
function AmbientClock() {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    let last = -Infinity;
    let id = 0;
    const loop = (now: number) => {
      if (ambientDue(now, last, AMBIENT_FPS)) {
        last = now;
        invalidate();
      }
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [invalidate]);
  return null;
}

export function WorldCanvas({
  mode,
  insetTop,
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
  lobby = null,
  season,
  finale,
  ambience,
  shake,
  events = NO_EVENTS,
  flood,
  projects,
  moment,
  onMomentTap,
  onReady,
  onTileHover,
  onTileClick,
}: WorldCanvasProps) {
  const animate = !usePrefersReducedMotion();
  const deviceQuality = useDeviceQuality();
  const [quality, setQuality] = useState<Quality>(deviceQuality);
  const settings = QUALITY_SETTINGS[quality];
  const interactive = mode === "interactive";
  const container = useRef<HTMLDivElement>(null);
  const onScreen = useOnScreen(container);
  const labelElements = useRef(new Map<string, HTMLElement>());
  const map = getMap(mapId);
  const labels = useMemo(
    () => [
      ...(interactive ? mapLabels(map, cities, lobby) : []),
      ...cityLabels(cities, myCityId, tick, animate),
      ...landLabels(map, cities, myCityId),
    ],
    [map, interactive, cities, lobby, myCityId, tick, animate],
  );

  return (
    // A size container, so labels can size to the map (Labels.tsx LobbyTag).
    <div ref={container} className="@container relative h-full w-full">
      <Canvas
        orthographic
        // PCF shadows; three softens them with the light's shadow radius.
        shadows="percentage"
        dpr={settings.dpr}
        frameloop={frameloopFor(animate, onScreen)}
        gl={{ antialias: true }}
        camera={{ position: orbit(BASE_YAW), zoom: 40, near: 0.1, far: 200 }}
        style={
          interactive ? { touchAction: "none" } : { pointerEvents: "none" }
        }
        onCreated={({ gl }) => {
          gl.toneMappingExposure = EXPOSURE;
          onReady?.();
        }}
      >
        <MapContext.Provider value={map}>
          <MotionContext.Provider value={animate}>
            <QualityContext.Provider value={quality}>
              {animate && onScreen ? <AmbientClock /> : null}
              <Lights
                season={season}
                tick={tick}
                events={events}
                flood={flood}
                rainDrops={settings.rainDrops}
                shadowMapSize={settings.shadowMapSize}
                shadowRadius={settings.shadowRadius}
              />
              {settings.ambientOcclusion ? (
                <Suspense fallback={null}>
                  <Effects settings={settings} />
                </Suspense>
              ) : null}
              {quality !== "low" && animate ? (
                <TierWatch
                  onDecline={() =>
                    setQuality((current) => lowerQuality(current))
                  }
                />
              ) : null}
              {interactive ? (
                <InteractiveCamera
                  quarterTurns={quarterTurns}
                  focus={myCityId}
                  beat={beat}
                  visit={visit}
                  finale={finale}
                  lobby={lobby !== null}
                  insetBottom={lobby?.insetBottom}
                  shake={shake}
                  insetTop={insetTop}
                />
              ) : (
                <>
                  <BackdropCamera />
                  <Clouds />
                </>
              )}
              <Terrain
                cities={cities}
                commons={commons}
                onTileHover={interactive ? onTileHover : undefined}
                onTileClick={interactive ? onTileClick : undefined}
              />
              <Landmarks />
              <ProjectSites projects={projects ?? []} />
              <LandFog cities={cities} />
              {lobby && interactive ? <LobbyPlots cities={cities} /> : null}
              {moment ? (
                <MomentMarker moment={moment} onTap={onMomentTap} />
              ) : null}
              <Settlements cities={cities} season={season} />
              <WorldLife
                cities={cities}
                commons={commons}
                myCityId={myCityId}
                ambience={ambience}
              />
              {shadowsFollowMotion(mode) ? null : (
                <StaticShadows cities={cities} commons={commons} />
              )}
              <LabelTracker labels={labels} elements={labelElements} />
              {interactive ? <CoverageRings /> : null}
              {interactive ? (
                <TileMarkers
                  hovered={hovered}
                  selected={selected}
                  placementCells={placementCells}
                />
              ) : null}
            </QualityContext.Provider>
          </MotionContext.Provider>
        </MapContext.Provider>
      </Canvas>
      <LabelLayer labels={labels} elements={labelElements} />
    </div>
  );
}
