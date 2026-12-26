// A building landing on the SVG map (REQ-039): a scale pop and a puff of
// dust, drawn with CSS animations (REQ-102 keeps WebGL off this map). The
// dust follows the same maths as the 3D world's puff in world/dust.ts.

import { useEffect, useState, type CSSProperties } from "react";
import { PUFF_COUNT, PUFF_SECONDS, puffPart } from "../world/dust";

export { PUFF_COUNT, PUFF_SECONDS };

// The ids that are new since the map was first drawn. Buildings already there
// on the first draw (a page opened mid-game) are in `known` and do not land.
// A reconnect keeps the map, so what was placed meanwhile does land.
export function landingIds(
  known: ReadonlySet<string>,
  ids: readonly string[],
): Set<string> {
  return new Set(ids.filter((id) => !known.has(id)));
}

// The ids that should land: new since the first draw, and only while they are
// landing. A landing that is over must be forgotten: the city view moves its
// map when the round resolves, and that restarts every CSS animation on it.
export function useLandingIds(ids: readonly string[]): Set<string> {
  const [known, setKnown] = useState<ReadonlySet<string>>(() => new Set(ids));
  // A building taken off the map lands again when it is placed again.
  const still = [...known].filter((id) => ids.includes(id));
  if (still.length < known.size) setKnown(new Set(still));
  const landing = landingIds(known, ids);
  const key = [...landing].join(" ");
  useEffect(() => {
    if (!key) return;
    const timer = setTimeout(
      () => setKnown((old) => new Set([...old, ...key.split(" ")])),
      PUFF_SECONDS * 1000 + 100,
    );
    return () => clearTimeout(timer);
  }, [key]);
  return landing;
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
