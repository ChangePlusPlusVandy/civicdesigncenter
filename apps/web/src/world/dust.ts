// A puff of dust when a building goes up: a ring of small clouds that spread
// out, rise a little and fade. Pure maths here, so it is tested without
// WebGL; DustPuff in Settlements.tsx draws it.

export const PUFF_SECONDS = 0.9;
export const PUFF_COUNT = 7;

export interface PuffPart {
  x: number;
  y: number;
  z: number;
  scale: number;
  opacity: number;
}

// Where cloud `index` of `count` is at `t` seconds, or null once it's gone.
export function puffPart(
  t: number,
  index: number,
  count = PUFF_COUNT,
): PuffPart | null {
  const p = t / PUFF_SECONDS;
  if (p < 0 || p >= 1) return null;
  // Fast out, then drifting: the dust is thrown out and slows down.
  const out = 1 - (1 - p) ** 3;
  const angle = (index / count) * Math.PI * 2;
  const radius = 0.15 + 0.45 * out;
  return {
    x: Math.cos(angle) * radius,
    y: 0.04 + 0.18 * out,
    z: Math.sin(angle) * radius,
    // Swells, then shrinks away as it thins.
    scale: 0.06 + 0.1 * Math.sin(Math.PI * p),
    opacity: 0.7 * (1 - p),
  };
}

// Seconds since an animation's first frame, kept in `start`. The scene clock
// restarts at 0 when the map comes back on screen; the animation then starts
// again instead of waiting for the clock to catch up.
export function secondsSince(
  start: { current: number | null },
  now: number,
): number {
  if (start.current === null || now < start.current) start.current = now;
  return now - start.current;
}
