// When the 3D map draws, and when its shadows are redrawn. School
// Chromebooks and iPads have weak GPUs, so the map skips work nobody sees.

import { useEffect, useState, type RefObject } from "react";

export type Frameloop = "always" | "demand" | "never";

// A map scrolled out of view (the teacher console) draws nothing. On screen it
// draws on demand: on every change, and with motion allowed also on the
// ambient clock (AMBIENT_FPS) and every frame of a camera shot, drag or
// pinch. Reduced motion draws only on change.
export function frameloopFor(_animate: boolean, onScreen: boolean): Frameloop {
  return onScreen ? "demand" : "never";
}

// Birds, walkers, smoke, water and the day's light keep moving at this many
// frames a second when nothing else moves, to save iPad batteries and
// Chromebook CPUs. Camera shots, drags, pinches and the camera shake ask for
// every frame themselves.
export const AMBIENT_FPS = 30;

// Whether the ambient clock is due to draw at `now` (ms), `last` being when
// it last drew. A little early is fine: display frames arrive in steps of
// 1000/60 or 1000/120 ms.
export function ambientDue(now: number, last: number, fps: number): boolean {
  return now - last >= 1000 / fps - 4;
}

// The tier watch (WorldCanvas's TierWatch) steps a device down when the map
// can't hold most of the ambient rate.
export function tierBounds(): [number, number] {
  return [AMBIENT_FPS * 0.8, Infinity];
}

// The backdrop's drifting clouds cast moving shadows, so its shadow map is
// redrawn every frame. On the game map every shadow caster stands still
// between updates (walkers, crop rows and boats cast none), so its shadow
// map is redrawn only when the world changes or a new building pops up.
export function shadowsFollowMotion(mode: "backdrop" | "interactive"): boolean {
  return mode === "backdrop";
}

// The parts of the react-three-fiber store a shadow redraw touches.
export interface ShadowStore {
  gl: { shadowMap: { needsUpdate: boolean } };
  invalidate: () => void;
}

// Asks for one shadow-map redraw and a frame to draw it in (frameloop
// "demand" draws nothing otherwise). Reads gl.shadowMap at call time: three
// replaces the renderer's shadow map when a lost GPU context is restored, so
// a shadow map captured earlier may no longer be the one that draws.
export function requestShadowRedraw(get: () => ShadowStore): void {
  const { gl, invalidate } = get();
  gl.shadowMap.needsUpdate = true;
  invalidate();
}

// True while any part of the element is inside the viewport. Browsers
// without IntersectionObserver count it as always on screen.
export function useOnScreen(ref: RefObject<Element | null>): boolean {
  const [onScreen, setOnScreen] = useState(true);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setOnScreen(entry.isIntersecting);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  return onScreen;
}
