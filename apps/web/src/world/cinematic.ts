// Camera moves that tell the class a story: arriving in your city, the
// change of seasons. Pure maths here, so the timing is tested without WebGL;
// the components in WorldCanvas.tsx play them frame by frame.

// A camera pose on the map: where it looks, how close, which way round.
export interface Pose {
  x: number;
  z: number;
  zoom: number;
  yaw: number;
}

// Slow out of the start, slow into the end, like a crane shot.
export function easeInOutCubic(t: number): number {
  const p = Math.min(Math.max(t, 0), 1);
  return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// The pose a fraction `progress` (0 to 1) of the way through a move.
export function poseAt(from: Pose, to: Pose, progress: number): Pose {
  const t = easeInOutCubic(progress);
  return {
    x: mix(from.x, to.x, t),
    z: mix(from.z, to.z, t),
    zoom: mix(from.zoom, to.zoom, t),
    yaw: mix(from.yaw, to.yaw, t),
  };
}

// The arrival shot: the whole map, a little turned, then down into the
// student's city. Long enough to see where you live, short enough that
// nobody waits.
export const ARRIVAL_SECONDS = 2.6;
const ARRIVAL_TURN = -Math.PI / 5;

export function arrivalFrom(to: Pose, wideZoom: number): Pose {
  return { x: 0, z: 0, zoom: wideZoom, yaw: to.yaw + ARRIVAL_TURN };
}

// The season beat: the camera breathes out (pulls back and turns a little)
// and settles exactly where it was, while the season's title card shows.
export const BEAT_SECONDS = 2.8;
const BEAT_PULL = 0.18;
const BEAT_TURN = Math.PI / 10;

export function beatPose(base: Pose, progress: number): Pose {
  const p = Math.min(Math.max(progress, 0), 1);
  // 0 at both ends, 1 in the middle, with eased shoulders.
  const out = Math.sin(Math.PI * easeInOutCubic(p));
  return {
    x: base.x,
    z: base.z,
    zoom: base.zoom * (1 - BEAT_PULL * out),
    yaw: base.yaw + BEAT_TURN * out,
  };
}

// The projector's lobby, before the teacher starts: the camera drifts over
// the whole map, swaying a little either side of its usual angle and
// breathing out and back, so the room watches a living map while students
// join. It stays near the usual angle so the class finds each town where
// their own screens will show it, and so the hand-off into the game (an
// arrival-style glide, ARRIVAL_SECONDS) only has a little way to turn.
export const LOBBY_SWAY = Math.PI / 7;
export const LOBBY_SWAY_SECONDS = 72;
export const LOBBY_BREATH = 0.06;
export const LOBBY_BREATH_SECONDS = 47;
// The drift eases in from still over this long after the page opens.
export const LOBBY_EASE_SECONDS = 8;

// The lobby pose `seconds` into the drift. `base` frames the whole map; the
// camera looks `lift` world units toward itself from there, so the map's
// middle sits that much higher on screen (above the join card). Reduced
// motion holds the pose at 0 seconds: the framed map, still.
export function lobbyPose(base: Pose, seconds: number, lift = 0): Pose {
  const s = Math.max(seconds, 0);
  const ease = easeInOutCubic(s / LOBBY_EASE_SECONDS);
  const yaw =
    base.yaw +
    ease * LOBBY_SWAY * Math.sin((2 * Math.PI * s) / LOBBY_SWAY_SECONDS);
  // 0 to 1 and back: it only ever pulls back, so the map is never cropped.
  const out = (1 - Math.cos((2 * Math.PI * s) / LOBBY_BREATH_SECONDS)) / 2;
  return {
    x: base.x + lift * Math.sin(yaw),
    z: base.z + lift * Math.cos(yaw),
    zoom: base.zoom * (1 - LOBBY_BREATH * ease * out),
    yaw,
  };
}

// The light of each season, in turn: the first is the map's usual light, then
// bright, golden and cool, and round again. A mood, not a rule: the game has
// no weather.
export interface SeasonLight {
  sky: string;
  ground: string;
  ambient: number;
  sun: string;
  sunIntensity: number;
  // The haze far edges fade into, and the colour behind the map.
  fog: string;
}

export const SEASON_LIGHTS: readonly SeasonLight[] = [
  {
    sky: "#fff8e7",
    ground: "#6f8a52",
    ambient: 1.3,
    sun: "#ffffff",
    sunIntensity: 2.4,
    fog: "#e4ede7",
  },
  {
    sky: "#fffbea",
    ground: "#7a9652",
    ambient: 1.4,
    sun: "#fff5d6",
    sunIntensity: 2.6,
    fog: "#e9f1e1",
  },
  {
    sky: "#ffe8c8",
    ground: "#8a7448",
    ambient: 1.2,
    sun: "#ffd29c",
    sunIntensity: 2.3,
    fog: "#f0e7d8",
  },
  {
    sky: "#e6eeff",
    ground: "#7b8898",
    ambient: 1.25,
    sun: "#e2eaff",
    sunIntensity: 2.1,
    fog: "#dfe6ee",
  },
];

// The light for season `season` (1-based; anything below 1 gets the first).
export function seasonLight(season: number): SeasonLight {
  const index = Math.max(Math.floor(season) - 1, 0) % SEASON_LIGHTS.length;
  return SEASON_LIGHTS[index]!;
}

// How long the light takes to turn when a season changes.
export const LIGHT_FADE_SECONDS = 2.4;

// Camera trauma: a small, quickly fading shake when something big is built,
// so a landmark or an upgrade lands with weight. Trauma goes from 0 to 1;
// the shake's size is trauma squared, so small bumps barely move and big
// ones settle smoothly. Off with reduced motion (WorldCanvas.tsx).

// Seconds for full trauma to fade to nothing.
export const SHAKE_SECONDS = 0.6;
// How fast the shake wanders, in noise cells a second.
const SHAKE_FREQUENCY = 14;
// The largest offset, in world units (a fifth of a tile).
export const SHAKE_MAX_OFFSET = 0.2;

export function addTrauma(trauma: number, amount: number): number {
  return Math.min(Math.max(trauma + amount, 0), 1);
}

// Trauma after `dt` seconds: a straight fade, so the shake ends at the same
// time whatever the frame rate.
export function decayTrauma(trauma: number, dt: number): number {
  return Math.max(trauma - dt / SHAKE_SECONDS, 0);
}

// A lattice value in [-1, 1] for whole number `i`, the same on every device.
function lattice(i: number, seed: number): number {
  const value = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
  return (value - Math.floor(value)) * 2 - 1;
}

// Smooth 1D value noise in [-1, 1]: lattice values joined by a smoothstep,
// so the shake drifts instead of jittering.
export function smoothNoise(x: number, seed = 0): number {
  const i = Math.floor(x);
  const f = x - i;
  const s = f * f * (3 - 2 * f);
  return lattice(i, seed) + (lattice(i + 1, seed) - lattice(i, seed)) * s;
}

// The camera's offset across the screen (right, up) in world units for
// `trauma` at `time` seconds.
export function shakeOffset(
  trauma: number,
  time: number,
): { right: number; up: number } {
  if (trauma <= 0) return { right: 0, up: 0 };
  const size = SHAKE_MAX_OFFSET * trauma * trauma;
  const x = time * SHAKE_FREQUENCY;
  return { right: size * smoothNoise(x, 1), up: size * smoothNoise(x, 2) };
}

// Approaches `goal` from `value` at `rate` per second, the same at any frame
// rate (unlike `value += (goal - value) * rate * dt`).
export function approach(
  value: number,
  goal: number,
  rate: number,
  dt: number,
): number {
  return goal + (value - goal) * Math.exp(-rate * dt);
}
