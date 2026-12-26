import { buildDemoWorld } from "./demoWorld";
import { WebGLBoundary } from "./WebGLBoundary";
import { WorldCanvas } from "./WorldCanvas";

// Nashville is the first city this game is built for. backdrop.webp is a
// picture of this same world (apps/web/scripts/render-backdrop.mjs).
const DEMO = buildDemoWorld("nashville");

// The live 3D map behind a page. Use it through Backdrop.tsx, which decides
// whether this device should draw it at all.
export function WorldBackdrop({
  paused,
  onReady,
}: {
  paused: boolean;
  onReady: () => void;
}) {
  return (
    <WebGLBoundary>
      <WorldCanvas
        mode="backdrop"
        mapId={DEMO.mapId}
        cities={DEMO.cities}
        commons={DEMO.commons}
        tick={DEMO.tick}
        paused={paused}
        onReady={onReady}
      />
    </WebGLBoundary>
  );
}
