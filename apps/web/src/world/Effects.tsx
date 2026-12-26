// Post-processing for the medium and high tiers (quality.ts): ambient
// occlusion where buildings and trees meet the ground and each other, a soft
// bloom on glowing windows and fires (high only), ACES filmic tone mapping
// and a faint vignette. Loaded as its own chunk, so low-tier devices never
// download it. No chromatic aberration, motion blur or depth of field: they
// blur small text and tiles on a projector.

import { useLayoutEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { N8AOPostPass } from "n8ao";
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from "postprocessing";
import { HalfFloatType } from "three";
import type { QualitySettings } from "./quality";

export default function Effects({
  settings,
  onActive,
}: {
  settings: QualitySettings;
  // Told true while these effects draw the map, false once they stop.
  onActive: (active: boolean) => void;
}) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const dpr = useThree((state) => state.viewport.dpr);
  const invalidate = useThree((state) => state.invalidate);
  const { ambientOcclusion, aoFast, bloom, multisampling } = settings;

  // Made and thrown away in an effect, not during render, so React's
  // development double-mount never draws with a disposed composer.
  const composer = useRef<EffectComposer | null>(null);
  useLayoutEffect(() => {
    const made = new EffectComposer(gl, {
      frameBufferType: HalfFloatType,
      multisampling,
    });
    made.addPass(new RenderPass(scene, camera));
    if (ambientOcclusion) {
      const ao = new N8AOPostPass(scene, camera, 1, 1);
      ao.setQualityMode(aoFast ? "Performance" : "Low");
      // In world units: a tile is 1 across, so the shade reaches a third of a
      // tile out from where a wall meets the ground.
      ao.configuration.aoRadius = 0.35;
      ao.configuration.distanceFalloff = 1;
      ao.configuration.intensity = 1.6;
      // Not halfRes: n8ao's half-resolution path builds its depth buffer
      // with a multi-target class three 0.187 no longer reads.
      ao.configuration.halfRes = false;
      // Water, smoke and dust are see-through and shouldn't cast shade; not
      // drawing them twice keeps the pass cheap.
      ao.configuration.transparencyAware = false;
      made.addPass(ao);
    }
    const effects = [];
    if (bloom) {
      // Only what glows (emissive windows, fires) passes the threshold;
      // sunlit roofs stay below it.
      effects.push(
        new BloomEffect({
          luminanceThreshold: 1.05,
          luminanceSmoothing: 0.2,
          intensity: 0.6,
          mipmapBlur: true,
          radius: 0.6,
        }),
      );
    }
    effects.push(
      new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }),
      new VignetteEffect({ offset: 0.4, darkness: 0.22 }),
    );
    made.addPass(new EffectPass(camera, ...effects));
    composer.current = made;
    return () => {
      composer.current = null;
      made.dispose();
      // The renderer still points at the last buffer the composer drew to;
      // three would go back to that disposed target on its next pass.
      gl.setRenderTarget(null);
    };
  }, [gl, scene, camera, ambientOcclusion, aoFast, bloom, multisampling]);

  useLayoutEffect(() => {
    composer.current?.setSize(size.width, size.height, false);
    invalidate();
  }, [size, dpr, invalidate, ambientOcclusion, aoFast, bloom, multisampling]);

  useLayoutEffect(() => {
    onActive(true);
    return () => onActive(false);
  }, [onActive]);

  // Priority 1 takes over drawing from react-three-fiber, after every other
  // frame callback (camera, labels) has run.
  useFrame(({ gl, scene, camera }, delta) => {
    if (composer.current) composer.current.render(delta);
    else gl.render(scene, camera);
  }, 1);

  return null;
}
