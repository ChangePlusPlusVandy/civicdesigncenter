// Draws a whole model (houseModel.ts) as one mesh, plus one for its lit
// windows.

import { useEffect, useMemo } from "react";
import { bake, bakedMaterial } from "./bake";
import type { Part } from "./houseModel";
import { litWindow } from "./storyLight";

export function Baked({ parts }: { parts: Part[] }) {
  // Cities arrive as new objects every tick, so rebuild only when a part
  // really changed.
  const key = JSON.stringify(parts);
  const [solid, lit] = useMemo(() => {
    const all = JSON.parse(key) as Part[];
    return [
      bake(all.filter((part) => !part.lit)),
      bake(all.filter((part) => part.lit)),
    ];
  }, [key]);
  useEffect(
    () => () => {
      solid?.dispose();
      lit?.dispose();
    },
    [solid, lit],
  );
  return (
    <>
      {solid ? (
        <mesh
          geometry={solid}
          material={bakedMaterial}
          castShadow
          receiveShadow
        />
      ) : null}
      {lit ? <mesh geometry={lit} material={litWindow} /> : null}
    </>
  );
}
