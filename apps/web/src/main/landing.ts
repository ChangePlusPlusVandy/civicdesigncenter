// A building landing on the SVG map (REQ-039): a scale pop and a puff of
// dust, drawn with CSS animations (REQ-102 keeps WebGL off this map). The
// dust follows the same maths as the 3D world's puff in world/dust.ts.

import { useState, type CSSProperties } from "react";
import { PUFF_COUNT, PUFF_SECONDS, puffPart } from "../world/dust";

export { PUFF_COUNT, PUFF_SECONDS };

// The ids that are new since the map was first drawn. Buildings already there
// on the first draw (a page opened mid-game, or a reconnect) are in `known`
// and never land again.
export function landingIds(
  known: ReadonlySet<string>,
  ids: readonly string[],
): Set<string> {
  return new Set(ids.filter((id) => !known.has(id)));
}

// The ids that should land: remembers the ids on the first draw.
export function useLandingIds(ids: readonly string[]): Set<string> {
  const [known] = useState(() => new Set(ids));
  return landingIds(known, ids);
}

// Where a cloud is at the start, middle and end of the puff, as the CSS
// variables the dust-puff keyframes in index.css read. The ground is the
// map's plane; the height a cloud rises lifts it up the screen.
const STOPS = [0, 0.5, 0.999] as const;

export function puffStyle(index: number, count = PUFF_COUNT): CSSProperties {
  const style: Record<string, string> = {
    animationDuration: `${PUFF_SECONDS}s`,
  };
  STOPS.forEach((p, stop) => {
    const part = puffPart(p * PUFF_SECONDS, index, count)!;
    style[`--x${stop}`] = `${round(part.x)}px`;
    style[`--y${stop}`] = `${round(part.z - part.y)}px`;
    style[`--s${stop}`] = `${round(part.scale)}`;
    style[`--o${stop}`] = `${round(part.opacity)}`;
  });
  return style as CSSProperties;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
