// Light from inside the city's homes. Every lit window shares one material,
// so the season's glow (setWindowGlow) is a single uniform change, not a
// change to hundreds of meshes.

import { MeshStandardMaterial } from "three";

export const glassWindow = new MeshStandardMaterial({
  color: "#5d7d8f",
  flatShading: true,
  roughness: 0.12,
  metalness: 0.05,
});

export const litWindow = new MeshStandardMaterial({
  color: "#ffe2a8",
  flatShading: true,
  roughness: 0.12,
  metalness: 0.05,
  emissive: "#ffb24a",
  emissiveIntensity: 0.45,
});

export function setWindowGlow(intensity: number): void {
  litWindow.emissiveIntensity = intensity;
}

export function getWindowGlow(): number {
  return litWindow.emissiveIntensity;
}
