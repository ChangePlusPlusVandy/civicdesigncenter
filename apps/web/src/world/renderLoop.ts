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

// A decorative page background (the join page's map) is slower still: its
// camera turns slowly under an overlay, and the page's form matters more
// than its frames.
export const BACKDROP_FPS = 15;
// It also draws fewer pixels than the low tier's pixel ratio of 1.
export const BACKDROP_DPR: [number, number] = [0.75, 0.75];

// Whether the ambient clock is due to draw at `now` (ms), `last` being when
// it last drew. A little early is fine: display frames arrive in steps of
// 1000/60 or 1000/120 ms.
export function ambientDue(now: number, last: number, fps: number): boolean {
  return now - last >= 1000 / fps - 4;
}

// Slower than this and the map drops a render tier (quality.ts). The ambient
// clock can only draw on a display frame, so a 48 or 50 Hz screen makes 24 or
// 25 a second of it: this sits below both.
export const SLOW_FPS = 22;
// How long the map is timed for each verdict. One frame counts for at most
// LONGEST_MS of it, so a pause (the page hidden, the map off screen) can't
// stand in for the frames a verdict needs.
const JUDGE_MS = 2500;
const LONGEST_MS = 250;

// Decides whether the map draws too slowly, from the time of each frame. It
// only means something while frames are asked for without a pause: always
// with motion allowed (`steady`). Without it, `wantsFrames` asks for them
// until there is one verdict, and later frames count for nothing, so a map
// that stands still is never taken for a slow one.
export class TierJudge {
  private last: number | null = null;
  private times: number[] = [];
  private total = 0;
  private done = false;

  constructor(private readonly steady: boolean) {}

  get wantsFrames(): boolean {
    return !this.steady && !this.done;
  }

  // Call for each frame drawn, with the time in ms. True when it's too slow.
  frame(now: number): boolean {
    if (this.done) return false;
    const time = this.last === null ? null : now - this.last;
    this.last = now;
    if (time === null) return false;
    this.times.push(time);
    this.total += Math.min(time, LONGEST_MS);
    if (this.total < JUDGE_MS) return false;
    // The middle frame, so a hitch or a pause doesn't count against
    // the device.
    const middle = this.times.sort((a, b) => a - b)[this.times.length >> 1]!;
    this.times = [];
    this.total = 0;
    this.done = !this.steady;
    return middle > 1000 / SLOW_FPS;
  }
}

// The parts of the react-three-fiber store a shadow redraw touches.
export interface ShadowStore {
  gl: { shadowMap: { needsUpdate: boolean } };
  invalidate: () => void;
}

// Every shadow caster stands still between updates: what moves (walkers,
// clouds, crop rows, boats) casts none. So the shadow map is redrawn only when
// the world changes or a new building pops up, not every frame (StaticShadows
// in WorldCanvas.tsx).
//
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

// False while the browser tab is hidden (another tab, a minimised window, a
// sleeping iPad).
export function usePageVisible(): boolean {
  const [visible, setVisible] = useState(
    () => typeof document === "undefined" || !document.hidden,
  );

  useEffect(() => {
    const onChange = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  return visible;
}
