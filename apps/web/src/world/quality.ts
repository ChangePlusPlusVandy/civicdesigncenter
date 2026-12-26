// How much the 3D map draws on this device. School Chromebooks and older
// tablets get the plain look; laptops and desktops add softer shadows, ambient
// occlusion and bloom. Picked when the map opens from what the browser
// reports, and lowered only if the device can't keep up (TierWatch in
// WorldCanvas.tsx).

import { createContext, useContext, useState } from "react";

export type Quality = "low" | "medium" | "high";

export const QUALITIES: readonly Quality[] = ["low", "medium", "high"];

// What the browser tells us about the device. Any hint may be missing
// (Safari and Firefox report no memory, older browsers no cores).
export interface DeviceHints {
  // navigator.hardwareConcurrency: logical CPU cores.
  cores?: number;
  // navigator.deviceMemory: GB of RAM, rounded down and capped at 8.
  memory?: number;
  // window.devicePixelRatio.
  dpr?: number;
  // The screen's short side in CSS px.
  width?: number;
  // The graphics card's name, as WebGL reports it.
  gpu?: string;
  // navigator.connection.saveData: the user asked for lighter pages.
  saveData?: boolean;
}

// Graphics that can't carry more than the plain look: drawing on the CPU, and
// the chips in ARM Chromebooks and Android tablets, which often have 8 cores.
const WEAK_GPU =
  /swiftshader|llvmpipe|software|basic render|mali|adreno|powervr|videocore/i;
// Graphics known to be strong enough for the high look: separate cards and
// Apple's Mac chips ("Apple M2"; an iPad says only "Apple GPU").
const STRONG_GPU = /nvidia|geforce|quadro|\brtx\b|radeon (rx|pro)|apple m\d/i;

// Low: a weak graphics chip, 4 cores or fewer, 4 GB or less, a screen under
// 800 CSS px on its short side, or save-data. High: only a graphics card
// known to be strong, with 8 cores or more and (if reported) 8 GB, on a
// screen that isn't a very dense phone panel. Everything else, and a device
// that reports nothing, is medium.
export function pickQuality(hints: DeviceHints): Quality {
  const { cores, memory, dpr = 1, width, gpu = "", saveData } = hints;
  if (saveData) return "low";
  if (WEAK_GPU.test(gpu)) return "low";
  if (cores !== undefined && cores <= 4) return "low";
  if (memory !== undefined && memory <= 4) return "low";
  if (width !== undefined && width < 800) return "low";

  const strong =
    STRONG_GPU.test(gpu) &&
    cores !== undefined &&
    cores >= 8 &&
    (memory === undefined || memory >= 8) &&
    dpr < 3;
  return strong ? "high" : "medium";
}

// One step down, for a device that can't keep up with the tier it got.
export function lowerQuality(quality: Quality): Quality {
  return quality === "high" ? "medium" : "low";
}

export interface QualitySettings {
  // The canvas's device-pixel-ratio range.
  dpr: [number, number];
  // Sun shadow map, in texels a side.
  shadowMapSize: number;
  // Shadow softness: the PCF filter's radius in texels.
  shadowRadius: number;
  // Post-processing: ambient occlusion, plus bloom on high. Off on low.
  ambientOcclusion: boolean;
  // Fewer ambient-occlusion samples (cheaper, a little noisier).
  aoFast: boolean;
  bloom: boolean;
  // MSAA samples for the post-processing buffers.
  multisampling: number;
  // Raindrops during a flood (Rain.tsx).
  rainDrops: number;
}

export const QUALITY_SETTINGS: Record<Quality, QualitySettings> = {
  low: {
    dpr: [1, 1],
    shadowMapSize: 1024,
    shadowRadius: 2,
    ambientOcclusion: false,
    aoFast: true,
    bloom: false,
    multisampling: 0,
    rainDrops: 400,
  },
  medium: {
    dpr: [1, 1.25],
    shadowMapSize: 2048,
    shadowRadius: 3,
    ambientOcclusion: true,
    aoFast: true,
    bloom: false,
    multisampling: 2,
    rainDrops: 900,
  },
  high: {
    dpr: [1, 2],
    shadowMapSize: 4096,
    shadowRadius: 4,
    ambientOcclusion: true,
    aoFast: false,
    bloom: true,
    multisampling: 4,
    rainDrops: 1600,
  },
};

interface NavigatorHints {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
}

// `?quality=low|medium|high` in the address forces a tier, for testing a
// device's look on a laptop or lightening a slow projector.
function forcedQuality(): Quality | null {
  const asked = new URLSearchParams(window.location.search).get("quality");
  return QUALITIES.find((quality) => quality === asked) ?? null;
}

// The graphics card's name, from a throwaway WebGL context.
function readGpu(): string | undefined {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    if (!gl) return undefined;
    const names = gl.getExtension("WEBGL_debug_renderer_info");
    const gpu: unknown = gl.getParameter(
      names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER,
    );
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return typeof gpu === "string" ? gpu : undefined;
  } catch {
    return undefined;
  }
}

// `gpu`: the graphics card's name if already read, to skip another context.
export function readDeviceHints(gpu?: string): DeviceHints {
  const nav = navigator as Navigator & NavigatorHints;
  return {
    cores: nav.hardwareConcurrency || undefined,
    memory: nav.deviceMemory,
    dpr: window.devicePixelRatio || 1,
    width: Math.min(window.screen.width, window.screen.height) || undefined,
    gpu: gpu ?? readGpu(),
    saveData: nav.connection?.saveData,
  };
}

// The tier this tab has already had to drop to, so the next map (after the
// join page, or a reload) doesn't start too high again.
const LOWERED_KEY = "citysettlers:quality";

export function rememberLowered(quality: Quality): void {
  try {
    sessionStorage.setItem(LOWERED_KEY, quality);
  } catch {
    // Storage blocked: the next map finds out again.
  }
}

// What the device looks able to draw, or less if it already struggled.
export function startingQuality(hints: DeviceHints): Quality {
  const picked = pickQuality(hints);
  let lowered: string | null = null;
  try {
    lowered = sessionStorage.getItem(LOWERED_KEY);
  } catch {
    // Storage blocked.
  }
  const index = QUALITIES.findIndex((quality) => quality === lowered);
  if (index === -1) return picked;
  return QUALITIES[Math.min(index, QUALITIES.indexOf(picked))]!;
}

// This device's tier, read once when the map mounts, and how to drop it one
// step. A tier forced in the address isn't remembered for the tab.
export function useDeviceQuality(): [Quality, () => void] {
  const [forced] = useState(forcedQuality);
  const [quality, setQuality] = useState(
    () => forced ?? startingQuality(readDeviceHints()),
  );
  const lower = () => {
    const next = lowerQuality(quality);
    setQuality(next);
    if (!forced) rememberLowered(next);
  };
  return [quality, lower];
}

// The tier the map is drawing at, for any component inside WorldCanvas.
export const QualityContext = createContext<Quality>("low");

export function useQuality(): Quality {
  return useContext(QualityContext);
}
