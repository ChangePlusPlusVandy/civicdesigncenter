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
