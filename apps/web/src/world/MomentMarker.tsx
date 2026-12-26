// A moment on the viewer's own map, such as a trade cart passing by: a small
// model with a bobbing marker that can be tapped. The same moment is a
// button beside the map, for keyboards and screen readers.

import { useContext, useRef } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import type { Group } from "three";
import type { Moment } from "@cs/idle";
import { Box, Cone, Cylinder } from "./parts";
import { MotionContext, toWorld, wasDrag } from "./scene";

function Cart() {
  return (
    <group>
      <Box size={[0.34, 0.14, 0.22]} position={[0, 0.08, 0]} color="#a57a4f" />
      <Box size={[0.3, 0.08, 0.18]} position={[0, 0.22, 0]} color="#e2ad2c" />
      {[-0.12, 0.12].map((x) => (
        <Cylinder
          key={x}
          radius={0.07}
          height={0.03}
          position={[x, 0.07, 0.12]}
          rotation={[Math.PI / 2, 0, 0]}
          color="#5c3b22"
          sides={10}
        />
      ))}
    </group>
  );
}

function Basket() {
  return (
    <group>
      <Cylinder
        radius={0.14}
        top={0.17}
        height={0.16}
        color="#c9a26b"
        sides={10}
      />
      <Box
        size={[0.08, 0.08, 0.08]}
        position={[-0.05, 0.14, 0]}
        color="#d9574a"
      />
      <Box
        size={[0.08, 0.08, 0.08]}
        position={[0.05, 0.14, 0.03]}
        color="#e2ad2c"
      />
    </group>
  );
}

export function MomentMarker({
  moment,
  onTap,
}: {
  moment: Moment;
  onTap?: () => void;
}) {
  const animate = useContext(MotionContext);
  const marker = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (marker.current)
      marker.current.position.y = animate
        ? 0.75 + Math.sin(clock.elapsedTime * 3) * 0.06
        : 0.75;
  });
  const [x, z] = toWorld(moment.x, moment.y);
  const tap = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    // Panning the map across the moment should not claim it.
    if (wasDrag(event)) return;
    onTap?.();
  };
  return (
    <group position={[x + 0.25, 0, z + 0.25]} onClick={tap}>
      {moment.kind === "trade-cart" ? <Cart /> : <Basket />}
      {/* It bobs, so it casts no shadow: the shadow map redraws only once a
          tick, and the shadow would lag behind. */}
      <group ref={marker}>
        <Cone
          radius={0.09}
          height={0.16}
          rotation={[Math.PI, 0, 0]}
          position={[0, 0, 0]}
          color="#e2ad2c"
          emissive="#8a5a00"
          sides={4}
          shadow={false}
        />
      </group>
      {/* A larger, invisible target so a finger can hit it. */}
      <mesh position={[0, 0.3, 0]} visible={false}>
        <boxGeometry args={[0.7, 0.8, 0.7]} />
      </mesh>
    </group>
  );
}
