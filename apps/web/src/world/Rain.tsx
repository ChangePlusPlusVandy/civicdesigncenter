// Rain over the map during a flood (daylight.ts). Streaks fall in the vertex
// shader from one time value, so the CPU touches no buffers per frame, and
// the drop count follows the device's tier (quality.ts). Not drawn with
// reduced motion.

import { type RefObject, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BufferAttribute,
  BufferGeometry,
  type LineSegments,
  ShaderMaterial,
} from "three";
import type { Weather } from "./daylight";
import { hash } from "./scene";

// The box the rain fills, in world units: a little past the 16×16 map.
const SPREAD = 22;
const TOP = 12;
const FALL = 14;
const STREAK = 0.45;

const vertexShader = /* glsl */ `
  attribute float tail;
  uniform float time;
  void main() {
    vec3 p = position;
    // Each drop falls at its own speed from its own start, round and round.
    float speed = ${FALL.toFixed(1)} * (0.8 + 0.4 * fract(p.x * 7.13 + p.z * 3.71));
    p.y = mod(p.y - time * speed, ${TOP.toFixed(1)}) - 1.0;
    p.y += tail * ${STREAK.toFixed(2)};
    p.x -= tail * 0.08;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform float amount;
  void main() {
    gl_FragColor = vec4(0.82, 0.88, 0.96, 0.55 * amount);
  }
`;

export function Rain({
  drops,
  weather,
}: {
  drops: number;
  weather: RefObject<Weather>;
}) {
  const lines = useRef<LineSegments>(null);

  const geometry = useMemo(() => {
    const position = new Float32Array(drops * 6);
    const tail = new Float32Array(drops * 2);
    for (let i = 0; i < drops; i++) {
      const x = (hash(i, 1, 11) - 0.5) * SPREAD;
      const y = hash(i, 2, 11) * TOP;
      const z = (hash(i, 3, 11) - 0.5) * SPREAD;
      position.set([x, y, z, x, y, z], i * 6);
      tail[i * 2 + 1] = 1;
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(position, 3));
    g.setAttribute("tail", new BufferAttribute(tail, 1));
    return g;
  }, [drops]);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: { time: { value: 0 }, amount: { value: 0 } },
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  // Made here rather than by JSX, so free them here too: when the drop
  // count changes (a new tier) and when the rain goes away.
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame((_, delta) => {
    const mesh = lines.current;
    if (!mesh) return;
    const { rain } = weather.current;
    mesh.visible = rain > 0.01;
    if (!mesh.visible) return;
    const { uniforms } = mesh.material as ShaderMaterial;
    uniforms.time!.value += delta;
    uniforms.amount!.value = rain;
  });

  return (
    <lineSegments
      ref={lines}
      geometry={geometry}
      material={material}
      frustumCulled={false}
      visible={false}
    />
  );
}
