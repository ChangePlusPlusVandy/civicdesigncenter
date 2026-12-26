// Whether a decorative page background (the join page's map) draws live in
// WebGL or shows a still picture of it. Many school Chromebooks have graphics
// Chrome won't use, so WebGL runs on the CPU (SwiftShader); there a live
// backdrop holds the main thread for seconds and the join form stops
// answering. The play page's map is not decorative and never uses this.

import {
  QUALITIES,
  readDeviceHints,
  startingQuality,
  type Quality,
} from "./quality";

export type BackdropMode = "live" | "still";

export const BACKDROP_MODES: readonly BackdropMode[] = ["live", "still"];

// Renderer names of WebGL drawn on the CPU: Chrome's SwiftShader, Mesa's
// llvmpipe and softpipe, "Software" renderers and Windows' Microsoft Basic
// Render Driver.
const SOFTWARE_GPU = /swiftshader|llvmpipe|softpipe|software|basic render/i;

export interface BackdropHints {
  // `?backdrop=live|still` in the address, for testing.
  forced?: BackdropMode | null;
  reducedMotion: boolean;
  // A WebGL context could be made at all.
  webgl: boolean;
  // The browser refused a context with failIfMajorPerformanceCaveat: it
  // would draw much more slowly than a native one (software, or blocklisted
  // graphics).
  caveat: boolean;
  // The renderer's name (WEBGL_debug_renderer_info), if the browser gives it.
  gpu?: string;
  // The device's render tier (quality.ts).
  quality: Quality;
}

// Still on any sign of slow drawing (no WebGL, a performance caveat, a
// software renderer, or the low tier) and with reduced motion; live
// otherwise. A forced mode wins.
export function chooseBackdrop(hints: BackdropHints): BackdropMode {
  if (hints.forced) return hints.forced;
  if (hints.reducedMotion) return "still";
  if (!hints.webgl || hints.caveat) return "still";
  if (hints.gpu && SOFTWARE_GPU.test(hints.gpu)) return "still";
  if (hints.quality === "low") return "still";
  return "live";
}

function forcedFrom(search: string): {
  backdrop: BackdropMode | null;
  quality: Quality | null;
} {
  const params = new URLSearchParams(search);
  const backdrop = params.get("backdrop");
  const quality = params.get("quality");
  return {
    backdrop: BACKDROP_MODES.find((mode) => mode === backdrop) ?? null,
    quality: QUALITIES.find((tier) => tier === quality) ?? null,
  };
}

// One throwaway context, asked to fail if it would be slow. If it is made,
// it also names the renderer. Freed straight away.
function probeWebGL(): Pick<BackdropHints, "webgl" | "caveat" | "gpu"> {
  try {
    const fast = document
      .createElement("canvas")
      .getContext("webgl", { failIfMajorPerformanceCaveat: true });
    if (!fast) {
      const any = document.createElement("canvas").getContext("webgl");
      any?.getExtension("WEBGL_lose_context")?.loseContext();
      return { webgl: Boolean(any), caveat: true };
    }
    const names = fast.getExtension("WEBGL_debug_renderer_info");
    const gpu: unknown = fast.getParameter(
      names ? names.UNMASKED_RENDERER_WEBGL : fast.RENDERER,
    );
    fast.getExtension("WEBGL_lose_context")?.loseContext();
    return {
      webgl: true,
      caveat: false,
      gpu: typeof gpu === "string" ? gpu : undefined,
    };
  } catch {
    return { webgl: false, caveat: true };
  }
}

// Reads what the browser says and decides. Makes a WebGL context or two, so
// call it once, after the page has painted.
export function readBackdropMode(reducedMotion: boolean): BackdropMode {
  const forced = forcedFrom(window.location.search);
  if (forced.backdrop) return forced.backdrop;
  if (reducedMotion) return "still";
  const probe = probeWebGL();
  if (!probe.webgl || probe.caveat) return "still";
  const quality = forced.quality ?? startingQuality(readDeviceHints(probe.gpu));
  return chooseBackdrop({ reducedMotion, ...probe, quality });
}
