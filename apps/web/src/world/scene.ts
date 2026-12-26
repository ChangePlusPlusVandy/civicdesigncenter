import { createContext, useEffect, useState } from "react";
import { MAP_HEIGHT, MAP_WIDTH, getMap, type GameMap } from "@cs/idle";

// Grid cell (x, y) -> world (x, z). The map is centered on the origin and the
// top of every land tile sits at y = 0.
export function toWorld(x: number, y: number): [number, number] {
  return [x - (MAP_WIDTH - 1) / 2, y - (MAP_HEIGHT - 1) / 2];
}

// How far, in pixels, a pointer may move between press and release and still
// count as a tap. Further is a drag that pans the map, and should not also
// select a tile or claim a moment.
export const DRAG_PX = 6;

export function wasDrag(event: { delta: number }): boolean {
  return event.delta > DRAG_PX;
}

// False when the viewer asked for reduced motion: the world renders, but
// nothing drifts, walks or puffs.
export const MotionContext = createContext(true);

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => window.matchMedia(REDUCED_MOTION).matches,
  );

  useEffect(() => {
    const query = window.matchMedia(REDUCED_MOTION);
    const onChange = () => setReduced(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  return reduced;
}

// Deterministic per-tile noise, so the map looks the same on every device.
export function hash(x: number, y: number, salt = 0): number {
  const value = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453;
  return value - Math.floor(value);
}

// The map being drawn. Provided by WorldCanvas inside and outside the canvas.
export const MapContext = createContext<GameMap>(getMap("classic"));
