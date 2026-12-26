import {
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  MeshLambertMaterial,
  Object3D,
  PlaneGeometry,
  type InstancedMesh,
} from "three";
import type { CityId, Good, PublicCity } from "@cs/idle";
import { mulberry32, type LifeTier, type Rng } from "./boids";
import {
  assignRoles,
  buildNavGrid,
  cartGap,
  CARTS_PER_CITY,
  destinations,
  mainGood,
  nodePoint,
  pathWear,
  replan,
  spawnCart,
  spawnWalker,
  stepWalker,
  walkersFor,
  WALKERS_PER_CITY,
  type NavGrid,
  type Stop,
  type Walker,
  type Wear,
} from "./paths";
import { MapContext, toWorld } from "./scene";

const SKIN = new Color("#f0c9a0");
const CART_WOOD = new Color("#7a5634");
// Each good's load, so students can tell what a cart carries.
const GOOD_COLORS: Record<Good, string> = {
  food: "#e6b93d",
  wood: "#9a6a3c",
  clay: "#c8643c",
  copper: "#3fa58a",
};
// Five city slots on every map.
const MAX_CITIES = 5;

type Part = [geometry: BufferGeometry, color: Color | null];

// Joins parts into one geometry for a single instanced draw call. A part
// with no colour is "tinted": it takes each instance's colour (aTint), the
// rest keep their own.
function joined(parts: Part[]): BufferGeometry {
  const flat = parts.map(
    ([g, c]) => [g.index ? g.toNonIndexed() : g, c] as const,
  );
  const count = flat.reduce((n, [g]) => n + g.attributes.position!.count, 0);
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const color = new Float32Array(count * 3);
  const tinted = new Float32Array(count);
  let offset = 0;
  for (const [g, c] of flat) {
    const n = g.attributes.position!.count;
    position.set(g.attributes.position!.array as Float32Array, offset * 3);
    normal.set(g.attributes.normal!.array as Float32Array, offset * 3);
    for (let i = 0; i < n; i++) {
      color.set(c ? [c.r, c.g, c.b] : [1, 1, 1], (offset + i) * 3);
      tinted[offset + i] = c ? 0 : 1;
    }
    offset += n;
    g.dispose();
  }
  for (const [g] of parts) g.dispose();
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("normal", new BufferAttribute(normal, 3));
  geometry.setAttribute("color", new BufferAttribute(color, 3));
  geometry.setAttribute("aTinted", new BufferAttribute(tinted, 1));
  return geometry;
}

// A little person: a body in the city's colour and a head.
function personGeometry(): BufferGeometry {
  const body = new BoxGeometry(0.055, 0.12, 0.045);
  body.translate(0, 0.06, 0);
  const head = new IcosahedronGeometry(0.032, 0);
  head.translate(0, 0.155, 0);
  return joined([
    [body, null],
    [head, SKIN],
  ]);
}

// A hand cart: a wooden bed on two wheels with its load on top, in the
// colour of the good it carries.
function cartGeometry(): BufferGeometry {
  const bed = new BoxGeometry(0.08, 0.035, 0.12);
  bed.translate(0, 0.05, 0);
  const wheels = new BoxGeometry(0.1, 0.045, 0.045);
  wheels.translate(0, 0.0225, -0.01);
  const load = new BoxGeometry(0.065, 0.045, 0.09);
  load.translate(0, 0.09, 0);
  return joined([
    [bed, CART_WOOD],
    [wheels, new Color("#3b3027")],
    [load, null],
  ]);
}

function tintedMaterial(): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float aTinted;\nattribute vec3 aTint;",
      )
      .replace(
        "#include <color_vertex>",
        "#include <color_vertex>\nvColor.rgb = mix(vColor.rgb, aTint, aTinted);",
      );
  };
  material.customProgramCacheKey = () => "world-life-tint";
  return material;
}

interface Cart extends Walker {
  color: Color;
}

interface CityCrowd {
  key: string;
  grid: NavGrid;
  stops: Stop[];
  walkers: Walker[];
  carts: Cart[];
  // Seconds until each producing building sends its next cart.
  dispatch: Map<string, number>;
  wear: Wear[];
  color: Color;
  rng: Rng;
}

function layoutKey(city: PublicCity): string {
  return city.buildings
    .map((b) => `${b.id}:${b.x},${b.y}:${b.running ? 1 : 0}${b.status}`)
    .join("|");
}

function seedOf(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

const dummy = new Object3D();
const goodColors = Object.fromEntries(
  Object.entries(GOOD_COLORS).map(([good, hex]) => [good, new Color(hex)]),
) as Record<Good, Color>;

// Writes one mover's matrix and tint.
function put(
  mesh: InstancedMesh,
  tint: InstancedBufferAttribute,
  i: number,
  w: Walker,
  color: Color,
  lane: number,
  lift: number,
) {
  const [x, z] = toWorld(w.x, w.y);
  dummy.position.set(
    x + Math.cos(w.heading) * lane,
    lift,
    z - Math.sin(w.heading) * lane,
  );
  dummy.rotation.set(0, w.heading, 0);
  dummy.scale.setScalar(1);
  dummy.updateMatrix();
  mesh.setMatrixAt(i, dummy.matrix);
  tint.setXYZ(i, color.r, color.g, color.b);
}

function useTinted(make: () => BufferGeometry, capacity: number) {
  const geometry = useMemo(() => {
    const g = make();
    g.setAttribute(
      "aTint",
      new InstancedBufferAttribute(new Float32Array(capacity * 3), 3),
    );
    return g;
  }, [make, capacity]);
  useLayoutEffect(() => () => geometry.dispose(), [geometry]);
  return geometry;
}

// Life in the streets, from the real city:
// - Citizens: one for every few people (walkersFor), so a growing city gets
//   busier. Each has a home and a job among the city's buildings and walks
//   between them along the streets between tiles (paths.ts), easing in and
//   out of each walk and stopping a while at each building.
// - Carts: goods wheeled from each building that produced on the last tick
//   to the town hall, more often the more it made, coloured by the good.
// - Worn footpaths along the streets walked most.
// None cast shadows, so the game map's shadows need no redraw every frame
// (shadowsFollowMotion). With reduced motion, citizens stand still at their
// homes and no carts run.
export function Crowds({
  cities,
  tier,
  animate,
}: {
  cities: PublicCity[];
  tier: LifeTier;
  animate: boolean;
}) {
  const map = useContext(MapContext);
  const invalidate = useThree((state) => state.invalidate);
  const people = useRef<InstancedMesh>(null);
  const carts = useRef<InstancedMesh>(null);
  const paths = useRef<InstancedMesh>(null);
  const crowds = useRef(new Map<CityId, CityCrowd>());
  const peopleMax = WALKERS_PER_CITY[tier] * MAX_CITIES;
  const cartMax = CARTS_PER_CITY[tier] * MAX_CITIES;
  // The 4×4 plot's lattice has 84 street segments.
  const pathMax = 84 * MAX_CITIES;
  const stride = useRef(new Float32Array(peopleMax));
  const personShape = useTinted(personGeometry, peopleMax);
  const cartShape = useTinted(cartGeometry, cartMax);
  const material = useMemo(() => tintedMaterial(), []);
  const pathShape = useMemo(() => {
    const g = new PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const pathMaterial = useMemo(
    () =>
      new MeshLambertMaterial({
        color: "#a08a5c",
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    [],
  );
  useLayoutEffect(
    () => () => {
      material.dispose();
      pathShape.dispose();
      pathMaterial.dispose();
    },
    [material, pathShape, pathMaterial],
  );

  const draw = useCallback(() => {
    const pm = people.current;
    const cm = carts.current;
    if (!pm || !cm) return;
    const pt = personShape.getAttribute("aTint") as InstancedBufferAttribute;
    const ct = cartShape.getAttribute("aTint") as InstancedBufferAttribute;
    let p = 0;
    let c = 0;
    for (const crowd of crowds.current.values()) {
      crowd.walkers.forEach((w, k) => {
        if (p >= peopleMax) return;
        const bob =
          w.state === "walk"
            ? Math.abs(Math.sin(stride.current[p]!)) * 0.018
            : 0;
        // Walkers keep to their own side of the street.
        put(pm, pt, p, w, crowd.color, ((k % 3) - 1) * 0.07, bob);
        p++;
      });
      for (const cart of crowd.carts) {
        if (c >= cartMax) break;
        put(cm, ct, c, cart, cart.color, 0, 0);
        c++;
      }
    }
    pm.count = p;
    cm.count = c;
    pm.instanceMatrix.needsUpdate = true;
    cm.instanceMatrix.needsUpdate = true;
    pt.needsUpdate = true;
    ct.needsUpdate = true;
  }, [personShape, cartShape, peopleMax, cartMax]);

  const drawPaths = useCallback(() => {
    const m = paths.current;
    if (!m) return;
    let i = 0;
    for (const crowd of crowds.current.values()) {
      for (const { a, b, amount } of crowd.wear) {
        // Only streets walked often show wear.
        if (amount < 0.25 || i >= pathMax) continue;
        const [ax, ay] = nodePoint(crowd.grid, a);
        const [bx, by] = nodePoint(crowd.grid, b);
        const [x, z] = toWorld((ax + bx) / 2, (ay + by) / 2);
        const along = ax !== bx;
        const width = 0.05 + 0.07 * amount;
        dummy.position.set(x, 0.006, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(along ? 0.56 : width, 1, along ? width : 0.56);
        dummy.updateMatrix();
        m.setMatrixAt(i, dummy.matrix);
        i++;
      }
    }
    m.count = i;
    m.instanceMatrix.needsUpdate = true;
  }, [pathMax]);

  // Keeps each city's walkers in step with its buildings and people.
  useLayoutEffect(() => {
    const seen = new Set<CityId>();
    for (const city of cities) {
      seen.add(city.id);
      const key = layoutKey(city);
      let crowd = crowds.current.get(city.id);
      const stops = destinations(city.buildings);
      if (!crowd || crowd.key !== key) {
        const { plot } = map.cityInfo(city.id);
        const grid = buildNavGrid(map, plot, city.buildings);
        if (crowd) {
          for (const w of crowd.walkers) replan(w, grid, stops);
          crowd.carts = [];
          crowd.key = key;
          crowd.grid = grid;
        } else {
          crowd = {
            key,
            grid,
            stops,
            walkers: [],
            carts: [],
            dispatch: new Map(),
            wear: [],
            color: new Color(city.color),
            rng: mulberry32(seedOf(`${city.id}#carts`)),
          };
          crowds.current.set(city.id, crowd);
        }
        crowd.wear = pathWear(grid, stops);
      }
      // Output changes every tick, so the stops are always fresh.
      crowd.stops = stops;
      const want = walkersFor(city.population, tier);
      if (crowd.walkers.length > want) crowd.walkers.length = want;
      while (crowd.walkers.length < want) {
        const index = crowd.walkers.length;
        const walker = spawnWalker(
          crowd.grid,
          stops,
          index,
          mulberry32(seedOf(`${city.id}#${index}`)),
        );
        if (!walker) break;
        crowd.walkers.push(walker);
      }
      crowd.walkers.forEach((w, k) => assignRoles(w, k, stops));
    }
    for (const id of crowds.current.keys()) {
      if (!seen.has(id)) crowds.current.delete(id);
    }
    draw();
    drawPaths();
    invalidate();
  }, [cities, map, tier, invalidate, draw, drawPaths]);

  useFrame((_, delta) => {
    if (!animate) return;
    // A long pause (the tab was hidden) doesn't throw everyone forward.
    const dt = Math.min(delta, 0.1);
    let p = 0;
    for (const crowd of crowds.current.values()) {
      for (const w of crowd.walkers) {
        stepWalker(w, crowd.grid, crowd.stops, dt);
        if (p < peopleMax)
          stride.current[p] = stride.current[p]! + w.speed * dt * 45;
        p++;
      }
      sendCarts(crowd, dt, CARTS_PER_CITY[tier]);
      for (const cart of crowd.carts)
        stepWalker(cart, crowd.grid, crowd.stops, dt);
      // A cart that has arrived has unloaded. Dropped in place, so the frame
      // makes no new array.
      let kept = 0;
      for (const cart of crowd.carts)
        if (cart.state === "walk") crowd.carts[kept++] = cart;
      crowd.carts.length = kept;
    }
    draw();
  });

  return (
    <>
      <instancedMesh
        ref={people}
        args={[personShape, material, peopleMax]}
        frustumCulled={false}
        raycast={() => null}
      />
      <instancedMesh
        ref={carts}
        args={[cartShape, material, cartMax]}
        frustumCulled={false}
        raycast={() => null}
      />
      <instancedMesh
        ref={paths}
        args={[pathShape, pathMaterial, pathMax]}
        frustumCulled={false}
        raycast={() => null}
        receiveShadow
      />
    </>
  );
}

// Counts down each producing building's timer and sends a cart to the hall
// when it runs out (cartGap).
function sendCarts(crowd: CityCrowd, dt: number, cap: number) {
  const hall = crowd.stops.find((s) => s.kind === "hall");
  if (!hall) return;
  for (const stop of crowd.stops) {
    const made = stop.id === hall.id ? null : mainGood(stop.lastOutput);
    if (!made) {
      crowd.dispatch.delete(stop.id);
      continue;
    }
    const gap = cartGap(made.amount);
    // A building starts part-way through its first wait, so carts from
    // different buildings don't leave together.
    const left = (crowd.dispatch.get(stop.id) ?? gap * crowd.rng()) - dt;
    if (left > 0) {
      crowd.dispatch.set(stop.id, left);
      continue;
    }
    crowd.dispatch.set(stop.id, gap);
    if (crowd.carts.length >= cap) continue;
    const cart = spawnCart(crowd.grid, stop, hall, crowd.rng);
    if (cart) crowd.carts.push({ ...cart, color: goodColors[made.good] });
  }
}
