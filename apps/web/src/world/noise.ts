// Seeded, deterministic noise for the 3D world's terrain and scatter. The same
// seed gives the same world on every device, so the projector and every
// student see one landscape. Never uses Math.random().

// A 32-bit seed from text (FNV-1a), such as a map id.
export function seedFrom(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// A small, fast seeded PRNG (mulberry32): numbers in [0, 1).
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Noise2D = (x: number, y: number) => number;

// Gradient directions for 2D simplex noise, as x, y pairs.
const GRADIENTS = new Float64Array([
  1, 1, -1, 1, 1, -1, -1, -1, 1, 0, -1, 0, 1, 0, -1, 0, 0, 1, 0, -1, 0, 1, 0,
  -1,
]);
const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

// 2D simplex noise (after Stefan Gustavson's public-domain version) with a
// permutation shuffled by `seed`. Returns values in about [-1, 1].
export function createNoise2D(seed: number): Noise2D {
  const random = seededRandom(seed);
  const table = new Uint8Array(256);
  for (let i = 0; i < 256; i++) table[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const swap = table[i]!;
    table[i] = table[j]!;
    table[j] = swap;
  }
  const perm = new Uint8Array(512);
  const gradient = new Uint8Array(512);
  for (let i = 0; i < 512; i++) {
    perm[i] = table[i & 255]!;
    gradient[i] = (perm[i]! % 12) * 2;
  }

  function corner(index: number, x: number, y: number): number {
    let t = 0.5 - x * x - y * y;
    if (t <= 0) return 0;
    const g = gradient[index]!;
    t *= t;
    return t * t * (GRADIENTS[g]! * x + GRADIENTS[g + 1]! * y);
  }

  return (xin, yin) => {
    const s = (xin + yin) * F2;
    const i = Math.floor(xin + s);
    const j = Math.floor(yin + s);
    const t = (i + j) * G2;
    const x0 = xin - (i - t);
    const y0 = yin - (j - t);
    const i1 = x0 > y0 ? 1 : 0;
    const j1 = 1 - i1;
    const ii = i & 255;
    const jj = j & 255;
    return (
      70 *
      (corner(ii + perm[jj]!, x0, y0) +
        corner(ii + i1 + perm[jj + j1]!, x0 - i1 + G2, y0 - j1 + G2) +
        corner(ii + 1 + perm[jj + 1]!, x0 - 1 + 2 * G2, y0 - 1 + 2 * G2))
    );
  };
}

// Fractal Brownian motion: `octaves` layers of noise, each twice as fine and
// half as strong as the last. Returns values in about [-1, 1].
export function fbm(noise: Noise2D, x: number, y: number, octaves = 4): number {
  let sum = 0;
  let amplitude = 1;
  let frequency = 1;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x * frequency, y * frequency) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }
  return sum / total;
}
