// Birds flocking over the woods (boids): each bird steers away from close
// neighbours (separation), turns with the birds it can see (alignment) and
// drifts toward their middle (cohesion), while a soft pull keeps the flock
// circling over its woods and a little wander keeps it from looking
// mechanical. Pure and stepped by delta time, so it flies at the same speed
// at any frame rate and is tested without WebGL; Birds.tsx draws it.

// A small seeded random number generator (mulberry32), so a flock flies the
// same way on every device and in tests.
export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Where a flock may fly: a cylinder over its woods, in world units.
export interface FlockBounds {
  x: number;
  z: number;
  radius: number;
  minY: number;
  maxY: number;
}

export interface Flock {
  // Birds in the pool; stepFlock moves only the first `active` of them.
  size: number;
  px: Float32Array;
  py: Float32Array;
  pz: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  vz: Float32Array;
  // Wing-beat phase, in radians, and each bird's own beat rate.
  flap: Float32Array;
  flapRate: Float32Array;
  // Scratch space for each step's accelerations, so stepping makes no garbage.
  ax: Float32Array;
  ay: Float32Array;
  az: Float32Array;
  bounds: FlockBounds;
  // 1 circles anticlockwise seen from above, -1 clockwise.
  turn: number;
  rng: Rng;
}

// Steering weights and limits, in world units and seconds.
export const BOIDS = {
  minSpeed: 0.55,
  maxSpeed: 1.15,
  // How far a bird sees its flockmates, and how close is too close.
  sight: 1.4,
  space: 0.4,
  separation: 2.4,
  alignment: 1.1,
  cohesion: 0.45,
  // Pull back over the woods, per unit past `edge` (a share of the radius).
  // It starts well inside, and is strong enough to turn a bird at full speed
  // over the smallest woods, so flocks don't drift over the river.
  bounds: 8,
  edge: 0.7,
  // Sideways push around the flock's centre, so it circles.
  circling: 0.35,
  wander: 0.5,
  // A long frame (a tab coming back) is cut into steps no longer than this.
  maxStep: 1 / 30,
  // Wing beats a second, in radians.
  flapRate: 9,
};

export function createFlock(
  size: number,
  bounds: FlockBounds,
  seed: number,
): Flock {
  const rng = mulberry32(seed);
  const flock: Flock = {
    size,
    px: new Float32Array(size),
    py: new Float32Array(size),
    pz: new Float32Array(size),
    vx: new Float32Array(size),
    vy: new Float32Array(size),
    vz: new Float32Array(size),
    flap: new Float32Array(size),
    flapRate: new Float32Array(size),
    ax: new Float32Array(size),
    ay: new Float32Array(size),
    az: new Float32Array(size),
    bounds,
    turn: rng() < 0.5 ? -1 : 1,
    rng,
  };
  for (let i = 0; i < size; i++) {
    const angle = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * bounds.radius * 0.8;
    flock.px[i] = bounds.x + Math.cos(angle) * r;
    flock.pz[i] = bounds.z + Math.sin(angle) * r;
    flock.py[i] = bounds.minY + rng() * (bounds.maxY - bounds.minY);
    // Start already circling, at cruising speed.
    const speed = (BOIDS.minSpeed + BOIDS.maxSpeed) / 2;
    flock.vx[i] = -Math.sin(angle) * speed * flock.turn;
    flock.vz[i] = Math.cos(angle) * speed * flock.turn;
    flock.flap[i] = rng() * Math.PI * 2;
    flock.flapRate[i] = BOIDS.flapRate * (0.8 + rng() * 0.4);
  }
  return flock;
}

// Moves the first `active` birds on by `dt` seconds.
export function stepFlock(flock: Flock, dt: number, active = flock.size) {
  if (!(dt > 0)) return;
  const steps = Math.ceil(dt / BOIDS.maxStep);
  const h = dt / steps;
  const n = Math.min(active, flock.size);
  for (let s = 0; s < steps; s++) step(flock, h, n);
}

function step(flock: Flock, dt: number, n: number) {
  const { px, py, pz, vx, vy, vz, ax, ay, az, bounds, rng } = flock;
  const sight2 = BOIDS.sight * BOIDS.sight;
  const space2 = BOIDS.space * BOIDS.space;
  // Accelerations first, from where everyone is now, then move everyone.
  for (let i = 0; i < n; i++) {
    let seen = 0;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    let mx = 0;
    let my = 0;
    let mz = 0;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const dx = px[j]! - px[i]!;
      const dy = py[j]! - py[i]!;
      const dz = pz[j]! - pz[i]!;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > sight2) continue;
      seen++;
      cx += dx;
      cy += dy;
      cz += dz;
      mx += vx[j]!;
      my += vy[j]!;
      mz += vz[j]!;
      if (d2 < space2 && d2 > 1e-8) {
        // Stronger the closer they are.
        const push =
          (BOIDS.space - Math.sqrt(d2)) / BOIDS.space / Math.sqrt(d2);
        sx -= dx * push;
        sy -= dy * push;
        sz -= dz * push;
      }
    }
    let fx = sx * BOIDS.separation;
    let fy = sy * BOIDS.separation;
    let fz = sz * BOIDS.separation;
    if (seen > 0) {
      fx +=
        (cx / seen) * BOIDS.cohesion + (mx / seen - vx[i]!) * BOIDS.alignment;
      fy +=
        (cy / seen) * BOIDS.cohesion + (my / seen - vy[i]!) * BOIDS.alignment;
      fz +=
        (cz / seen) * BOIDS.cohesion + (mz / seen - vz[i]!) * BOIDS.alignment;
    }

    // Keep over the woods, circling, between the two heights.
    const ox = px[i]! - bounds.x;
    const oz = pz[i]! - bounds.z;
    const r = Math.hypot(ox, oz);
    const edge = bounds.radius * BOIDS.edge;
    if (r > edge) {
      const out = (r - edge) / r;
      fx -= ox * out * BOIDS.bounds;
      fz -= oz * out * BOIDS.bounds;
    }
    if (r > 1e-6) {
      fx += (-oz / r) * BOIDS.circling * flock.turn;
      fz += (ox / r) * BOIDS.circling * flock.turn;
    }
    if (py[i]! < bounds.minY) fy += (bounds.minY - py[i]!) * BOIDS.bounds;
    if (py[i]! > bounds.maxY) fy -= (py[i]! - bounds.maxY) * BOIDS.bounds;

    fx += (rng() * 2 - 1) * BOIDS.wander;
    fy += (rng() * 2 - 1) * BOIDS.wander * 0.3;
    fz += (rng() * 2 - 1) * BOIDS.wander;
    ax[i] = fx;
    ay[i] = fy;
    az[i] = fz;
  }

  for (let i = 0; i < n; i++) {
    let x = vx[i]! + ax[i]! * dt;
    // Birds glide more than they climb.
    let y = (vy[i]! + ay[i]! * dt) * 0.98;
    let z = vz[i]! + az[i]! * dt;
    const speed = Math.hypot(x, y, z);
    const clamped = Math.min(Math.max(speed, BOIDS.minSpeed), BOIDS.maxSpeed);
    if (speed > 1e-6) {
      x *= clamped / speed;
      y *= clamped / speed;
      z *= clamped / speed;
    } else {
      x = BOIDS.minSpeed;
    }
    vx[i] = x;
    vy[i] = y;
    vz[i] = z;
    px[i] = px[i]! + x * dt;
    py[i] = py[i]! + y * dt;
    pz[i] = pz[i]! + z * dt;
    // Climbing takes harder beats; gliding down, almost none.
    const effort = 0.35 + Math.min(Math.max(y * 2 + 0.6, 0), 1);
    flock.flap[i] =
      (flock.flap[i]! + flock.flapRate[i]! * effort * dt) % (Math.PI * 2);
  }
}

export type LifeTier = "high" | "low";

// Weaker devices (school Chromebooks, small tablets) get fewer birds,
// walkers and carts.
// Low with 4 or fewer CPU cores or a screen under 700 px on its short side.
export function lifeTier(
  cores = navigator.hardwareConcurrency || 8,
  short = Math.min(window.screen?.width ?? 1024, window.screen?.height ?? 768),
): LifeTier {
  return cores <= 4 || short < 700 ? "low" : "high";
}

// Birds over a woods: a full flock over healthy woods, fewer as the woods
// are cut down, none once they have collapsed (the commons' health, 0-100).
export const BIRDS_PER_WOODS: Record<LifeTier, number> = { high: 18, low: 4 };

export function birdsFor(
  health: number,
  collapsed: boolean,
  tier: LifeTier,
): number {
  if (collapsed) return 0;
  const share = Math.min(Math.max(health / 100, 0), 1);
  return Math.round(BIRDS_PER_WOODS[tier] * share);
}
