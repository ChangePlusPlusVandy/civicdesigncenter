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

// The debrief: when the game ends, the projector tells the story of the
// valley in short chapters while the camera moves over the map, then holds
// on a summary (sandbox/game/DebriefShow.tsx). Each chapter's length in
// seconds; after the last comes the summary, which stays.
export type DebriefChapter =
  "title" | "chart" | "river" | "woods" | "paid" | "change" | "summary";

export const DEBRIEF_CHAPTERS: readonly {
  id: Exclude<DebriefChapter, "summary">;
  seconds: number;
}[] = [
  { id: "title", seconds: 5 },
  { id: "chart", seconds: 10 },
  { id: "river", seconds: 6 },
  { id: "woods", seconds: 6 },
  { id: "paid", seconds: 7 },
  { id: "change", seconds: 7 },
];

// The whole sequence before the summary.
export const DEBRIEF_SECONDS = DEBRIEF_CHAPTERS.reduce(
  (sum, chapter) => sum + chapter.seconds,
  0,
);

// The chapter `seconds` into the debrief, and how far through it (0 to 1).
// The summary's progress is always 1.
export function debriefChapterAt(seconds: number): {
  id: DebriefChapter;
  progress: number;
} {
  let start = 0;
  for (const chapter of DEBRIEF_CHAPTERS) {
    if (seconds < start + chapter.seconds)
      return {
        id: chapter.id,
        progress: Math.max(seconds - start, 0) / chapter.seconds,
      };
    start += chapter.seconds;
  }
  return { id: "summary", progress: 1 };
}

// Where the camera goes in each chapter: over the river, over the woods
// (`woods`, the one that changed most), or the whole region (null).
export function debriefShot<W>(
  chapter: DebriefChapter,
  woods: W,
): "river" | W | null {
  if (chapter === "river") return "river";
  if (chapter === "woods") return woods;
  return null;
}

// The cell of a set (a river or a woods) nearest its middle, in grid
// cells, for the camera to look at. Nearest, not the average, so a woods
// that wraps round a corner of the map is still looked at, not the land
// inside the corner.
export function cellsCentre(
  cells: readonly { x: number; y: number }[],
): { x: number; y: number } | null {
  if (!cells.length) return null;
  const mean = cells.reduce((a, c) => ({ x: a.x + c.x, y: a.y + c.y }), {
    x: 0,
    y: 0,
  });
  const mx = mean.x / cells.length;
  const my = mean.y / cells.length;
  let best = cells[0]!;
  for (const cell of cells)
    if (
      (cell.x - mx) ** 2 + (cell.y - my) ** 2 <
      (best.x - mx) ** 2 + (best.y - my) ** 2
    )
      best = cell;
  return { x: best.x, y: best.y };
}
