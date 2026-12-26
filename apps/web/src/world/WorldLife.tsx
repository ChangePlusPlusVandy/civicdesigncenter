import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Vector3 } from "three";
import type { CityId, CommonsView, PublicCity } from "@cs/idle";
import {
  Ambience,
  ambienceMix,
  buildingSites,
  storedMute,
  untilAudioRuns,
  type Listener,
  type Point,
  type Soundscape,
} from "./ambience";
import { Birds } from "./Birds";
import { Crowds } from "./Crowds";
import { useQuality } from "./quality";
import { MapContext, MotionContext, toWorld } from "./scene";

export interface WorldLifeProps {
  cities: PublicCity[];
  commons: CommonsView[];
  // The viewer's city, whose mood the music follows; the class's average
  // without one (the projector).
  myCityId?: CityId;
  // The soundscape: true to play, false while muted, left out on pages
  // that have none. Only the student map and the projector use it, and it
  // stays silent until someone has clicked or pressed a key on the page.
  ambience?: boolean;
}

// What makes the map feel lived in: birds over the woods, people and carts
// in the streets and, where asked, the sound of the place. All of it
// follows the real game: more people means busier streets, producing
// buildings send goods to the hall, a cut-down woods loses its birds, and
// the music thins and darkens with the city.
export function WorldLife({
  cities,
  commons,
  myCityId,
  ambience,
}: WorldLifeProps) {
  const animate = useContext(MotionContext);
  const tier = useQuality() === "low" ? "low" : "high";
  return (
    <>
      {animate ? <Birds commons={commons} tier={tier} /> : null}
      <Crowds cities={cities} tier={tier} animate={animate} />
      {ambience !== undefined ? (
        <SoundOfThePlace
          on={ambience}
          cities={cities}
          commons={commons}
          myCityId={myCityId}
        />
      ) : null}
    </>
  );
}

const forward = new Vector3();
const right = new Vector3();
// Seconds between updates of the mix; Web Audio glides between them.
const MIX_EVERY = 0.2;
const MACHINES = new Set(["clay-pit", "copper-mine", "lumber-camp"]);

function SoundOfThePlace({
  on,
  cities,
  commons,
  myCityId,
}: {
  on: boolean;
  cities: PublicCity[];
  commons: CommonsView[];
  myCityId?: CityId;
}) {
  const map = useContext(MapContext);
  const size = useThree((state) => state.size);
  const engine = useMemo(() => new Ambience(), []);
  const since = useRef(MIX_EVERY);

  // Buildings that go up while the page is open, and when.
  const [known] = useState(
    () => new Set(cities.flatMap((c) => c.buildings.map((b) => b.id))),
  );
  const firstSeen = useRef(new Map<string, { at: number; point: Point }>());
  useEffect(() => {
    const now = performance.now() / 1000;
    for (const city of cities) {
      for (const b of city.buildings) {
        if (known.has(b.id) || firstSeen.current.has(b.id)) continue;
        firstSeen.current.set(b.id, { at: now, point: toWorld(b.x, b.y) });
      }
    }
  }, [cities, known]);

  const water = useMemo(
    () =>
      map.tiles
        .filter((tile) => tile.kind === "water")
        .map((tile) => toWorld(tile.x, tile.y)),
    [map],
  );
  const woods = useMemo(
    () =>
      (["westWoods", "eastWoods"] as const).map((id) => {
        const view = commons.find((c) => c.id === id);
        return {
          points: map.tiles
            .filter((tile) => tile.commons === id)
            .map((tile) => toWorld(tile.x, tile.y)),
          life: !view ? 1 : view.collapsed ? 0 : view.health / 100,
        };
      }),
    [map, commons],
  );
  const town = useMemo(() => {
    const all = cities.flatMap((c) => c.buildings);
    const mine = cities.find((c) => c.id === myCityId);
    const n = Math.max(cities.length, 1);
    const people = cities.reduce((sum, c) => sum + c.population, 0);
    return {
      parks: all.filter((b) => b.kind === "park").map((b) => toWorld(b.x, b.y)),
      machines: all
        .filter((b) => MACHINES.has(b.kind) && b.running)
        .map((b) => toWorld(b.x, b.y)),
      people,
      population: mine ? mine.population : people / n,
      happiness: mine
        ? mine.happiness
        : cities.reduce((sum, c) => sum + c.happiness, 0) / n,
    };
  }, [cities, myCityId]);

  // Starts on a click, tap or key press (browsers allow sound only inside
  // one), and follows the page's and the device's mute. Every gesture tries
  // again until audio is running: iPad Safari ignores pointerdown and audio
  // started outside a gesture, and unmuting may need a fresh gesture too.
  useEffect(() => {
    const play = on && !storedMute();
    // Browsers that remember an earlier click on the page (Chrome) allow it
    // straight away; the listeners stay until audio is really running.
    if (play && navigator.userActivation?.hasBeenActive) engine.start();
    engine.setOn(play);
    if (!play || engine.running) return;
    return untilAudioRuns(window, () => {
      engine.start();
      engine.setOn(on && !storedMute());
      return engine.running;
    });
  }, [engine, on]);

  useEffect(() => {
    const onVisibility = () => engine.setVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      engine.dispose();
    };
  }, [engine]);

  useFrame(({ camera }, delta) => {
    since.current += delta;
    if (since.current < MIX_EVERY || !engine.started) return;
    since.current = 0;
    // The ground point at the centre of the view.
    camera.getWorldDirection(forward);
    const t = forward.y < -1e-3 ? -camera.position.y / forward.y : 0;
    right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    right.y = 0;
    right.normalize();
    const listener: Listener = {
      x: camera.position.x + forward.x * t,
      z: camera.position.z + forward.z * t,
      rightX: right.x,
      rightZ: right.z,
      hear: size.width / 2 / Math.max(camera.zoom, 1e-3),
    };
    const scape: Soundscape = {
      water,
      woods,
      sites: buildingSites(firstSeen.current, performance.now() / 1000),
      ...town,
    };
    engine.apply(ambienceMix(listener, scape));
  });

  return null;
}
