// How much the 3D map draws on this device. School Chromebooks and older
// tablets get the plain look; laptops and desktops add soft shadows, ambient
// occlusion and bloom. Picked once per page from what the browser reports,
// so the map never flips between looks while a student plays.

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
  reducedMotion?: boolean;
  // navigator.connection.saveData: the user asked for lighter pages.
  saveData?: boolean;
}

// Low: 4 cores or fewer, 4 GB or less, a screen under 800 CSS px on its short
// side, or save-data. High: 8 cores or more and (if reported) 8 GB, on a
// screen that isn't a very dense phone panel. Everything else is medium.
// Reduced motion draws only when something changes, so a mid-range device
// can afford the high look.
export function pickQuality(hints: DeviceHints): Quality {
  const { cores, memory, dpr = 1, width, reducedMotion, saveData } = hints;
  if (saveData) return "low";
  if (cores !== undefined && cores <= 4) return "low";
  if (memory !== undefined && memory <= 4) return "low";
  if (width !== undefined && width < 800) return "low";

  const strong =
    cores !== undefined &&
    cores >= 8 &&
    (memory === undefined || memory >= 8) &&
    dpr < 3;
  if (strong || reducedMotion) return "high";
  return "medium";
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

export function readDeviceHints(): DeviceHints {
  const nav = navigator as Navigator & NavigatorHints;
  return {
    cores: nav.hardwareConcurrency || undefined,
    memory: nav.deviceMemory,
    dpr: window.devicePixelRatio || 1,
    width: Math.min(window.screen.width, window.screen.height) || undefined,
    reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)")
      .matches,
    saveData: nav.connection?.saveData,
  };
}

// This device's tier, read once when the map mounts.
export function useDeviceQuality(): Quality {
  const [quality] = useState(
    () => forcedQuality() ?? pickQuality(readDeviceHints()),
  );
  return quality;
}

// The tier the map is drawing at, for any component inside WorldCanvas.
export const QualityContext = createContext<Quality>("low");

export function useQuality(): Quality {
  return useContext(QualityContext);
}
