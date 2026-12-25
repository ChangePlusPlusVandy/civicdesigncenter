// The map's mood: a slow day and night tied to the game's day counter, and
// weather for the teacher's surprise events (drought, flood). Looks only:
// neither changes a rule. Pure maths here, so it's tested without WebGL;
// Lights in WorldCanvas.tsx plays it frame by frame.

import { Color, Matrix3, Vector3 } from "three";
import type { EventKind } from "@cs/idle";
import type { SeasonLight } from "./cinematic";

// One day and night every 75 ticks: 2.5 minutes at ×1, so about two a
// season. The game's own "day" is one tick (2 s), far too quick to light.
export const DAY_CYCLE_TICKS = 75;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

export interface Daylight {
  // 0 at full day, 1 at the middle of the night.
  night: number;
  // The sun's turn from its usual place, in radians, east to west by day.
  sunTurn: number;
  // 0 near the horizon, 1 at noon.
  sunHeight: number;
}

// Where in the cycle tick `tick` falls, 0 to 1: the day runs from 0 (just
// after sunrise) to 0.6, dusk to 0.76, night to 0.86, then dawn. Every
// device on the same tick sees the same light, and the game opens in the
// morning.
export function dayPhase(tick: number): number {
  const p = (tick % DAY_CYCLE_TICKS) / DAY_CYCLE_TICKS;
  return p < 0 ? p + 1 : p;
}

const DAY_END = 0.7;
// The sun swings this far either side of its usual place over a day: enough
// to see shadows turn, little enough that they always fall the same way.
const SUN_SWING = (25 * Math.PI) / 180;

export function daylightAt(tick: number): Daylight {
  const p = dayPhase(tick);
  const night = smoothstep(0.6, 0.76, p) * (1 - smoothstep(0.86, 1, p));
  // By day the sun crosses from east to west; by night it slides back
  // unseen (dim moonlight) so morning starts in the east again.
  const day = Math.min(p / DAY_END, 1);
  const back = smoothstep(DAY_END, 1, p);
  const across = day * 2 - 1 - back * 2;
  return {
    night,
    sunTurn: SUN_SWING * across,
    sunHeight: Math.sin(Math.PI * day) * (1 - back),
  };
}

// The weather surprise events bring. A drought is in the game's running
// events while it lasts. A flood happens at once and is never a running
// event, so the map spots it in the event feed (flood.ts), and its rain
// falls for RAIN_SECONDS, then clears.
export interface Weather {
  rain: number;
  heat: number;
}

export const RAIN_SECONDS = 14;

export function droughtHeat(events: readonly EventKind[]): number {
  return events.includes("drought") ? 1 : 0;
}

// How hard the rain falls `seconds` after a flood began: full, then easing
// off over the last few seconds.
export function rainAfter(seconds: number): number {
  return 1 - smoothstep(RAIN_SECONDS - 4, RAIN_SECONDS, seconds);
}

// Everything the light needs at one moment.
export interface LightLook {
  sky: Color;
  ground: Color;
  ambient: number;
  sun: Color;
  sunIntensity: number;
  fog: Color;
  // How near the haze starts, as a share of its usual distance.
  fogNear: number;
}

export const lookOf = (light: SeasonLight): LightLook => ({
  sky: new Color(light.sky),
  ground: new Color(light.ground),
  ambient: light.ambient,
  sun: new Color(light.sun),
  sunIntensity: light.sunIntensity,
  fog: new Color(light.fog),
  fogNear: 1,
});

export function copyLook(to: LightLook, from: LightLook): LightLook {
  to.sky.copy(from.sky);
  to.ground.copy(from.ground);
  to.ambient = from.ambient;
  to.sun.copy(from.sun);
  to.sunIntensity = from.sunIntensity;
  to.fog.copy(from.fog);
  to.fogNear = from.fogNear;
  return to;
}

// A gentle night: moonlight and a blue sky, but bright enough that every
// tile, colour and label still reads on a classroom projector.
const MOON = new Color("#9fb3e8");
const NIGHT_SKY = new Color("#7d8fb8");
const NIGHT_FOG = new Color("#b4bfd2");
const NIGHT_SUN = 0.6;
const NIGHT_AMBIENT = 0.82;
// Dawn and dusk warm the sun as it nears the horizon.
const LOW_SUN = new Color("#ffc58f");

// Rain: grey sky, dimmer sun, mist closing in.
const RAIN_SKY = new Color("#c3cad3");
const RAIN_FOG = new Color("#b9c2cc");
const RAIN_SUN = 0.5;
// Drought: a hot, bleached sun and a warm haze.
const HEAT_SUN = new Color("#ffe2b0");
const HEAT_FOG = new Color("#efe0c4");
const HEAT_GROUND = new Color("#a08a55");

// The season's look under this time of day and weather, written into `out`.
export function moodLook(
  out: LightLook,
  season: LightLook,
  daylight: Pick<Daylight, "night" | "sunHeight">,
  weather: Weather,
): LightLook {
  copyLook(out, season);
  const { night } = daylight;
  const { rain, heat } = weather;

  const low = (1 - daylight.sunHeight) * (1 - night) * 0.35;
  out.sun.lerp(LOW_SUN, low);

  out.sun.lerp(HEAT_SUN, heat * 0.6);
  out.sunIntensity *= 1 + heat * 0.12;
  out.ground.lerp(HEAT_GROUND, heat * 0.5);
  out.fog.lerp(HEAT_FOG, heat * 0.7);
  out.fogNear *= 1 - heat * 0.12;

  out.sky.lerp(RAIN_SKY, rain * 0.6);
  out.sunIntensity *= 1 - rain * (1 - RAIN_SUN);
  out.fog.lerp(RAIN_FOG, rain * 0.6);
  out.fogNear *= 1 - rain * 0.15;

  out.sun.lerp(MOON, night);
  out.sunIntensity *= 1 - night * (1 - NIGHT_SUN);
  out.sky.lerp(NIGHT_SKY, night * 0.5);
  out.ambient *= 1 - night * (1 - NIGHT_AMBIENT);
  out.fog.lerp(NIGHT_FOG, night * 0.8);
  return out;
}

// three's ACES filmic tone mapping (ACESFilmicToneMapping in its
// tonemapping_pars_fragment shader), for a colour the GPU doesn't tone map.
// prettier-ignore
const ACES_IN = new Matrix3(
  0.59719, 0.35458, 0.04823,
  0.076, 0.90834, 0.01566,
  0.0284, 0.13383, 0.83777,
);
// prettier-ignore
const ACES_OUT = new Matrix3(
  1.60475, -0.53108, -0.07367,
  -0.10208, 1.10813, -0.00605,
  -0.00327, -0.07276, 1.07602,
);
const rgb = new Vector3();
const acesCurve = (v: number) =>
  (v * (v + 0.0245786) - 0.000090537) /
  (v * (0.983729 * v + 0.432951) + 0.238081);

export function toneMapped(color: Color, exposure: number): Color {
  rgb.set(color.r, color.g, color.b).multiplyScalar(exposure / 0.6);
  rgb.applyMatrix3(ACES_IN);
  rgb.set(acesCurve(rgb.x), acesCurve(rgb.y), acesCurve(rgb.z));
  rgb.applyMatrix3(ACES_OUT).clampScalar(0, 1);
  return color.setRGB(rgb.x, rgb.y, rgb.z);
}

// How brightly lit windows glow, 0 to 1, shared by every map on the page.
// Shaped like a shader uniform, so a material can use it directly
// (`shader.uniforms.uNight = nightGlow`) or read `nightGlow.value` in a
// frame callback. Lights in WorldCanvas.tsx sets it every frame; it stays 0
// with reduced motion, where the map keeps to daylight.
export const nightGlow = { value: 0 };
