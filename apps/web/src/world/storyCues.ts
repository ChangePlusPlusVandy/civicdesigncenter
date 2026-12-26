// How the map tells the story of a city's choices. Each cue is read from a
// number the students can also see in the panels, so they can connect what
// they did with what the city looks like (see "How the map shows the city" in
// docs/IDLE-PROTOTYPE.md). Pure maths here, so it is tested without WebGL;
// Settlements.tsx, Buildings.tsx and storySmoke.tsx draw it.

import {
  BUILDINGS,
  GROWTH_MIN_HAPPINESS,
  LEVEL_HOUSING,
  MAX_LEVEL,
  MAP_HEIGHT,
  MAP_WIDTH,
  type Building,
  type CityId,
  type Plot,
  type PublicCity,
} from "@cs/idle";
import { toWorld } from "./scene";

const clamp01 = (value: number) => Math.min(Math.max(value, 0), 1);

// Pollution at which smog starts: the advisor's pollution warning
// (sandbox/game/advisor.ts) uses the same number.
export const SMOG_START = 8;
// Pollution at which smog is thickest: the "Pollution" happiness factor stops
// growing at −40 (happinessFactors in packages/idle/src/economy.ts).
export const SMOG_FULL = 40;
// Below this happiness a city looks gloomy: people stop moving in
// (GROWTH_MIN_HAPPINESS in packages/idle/src/content.ts).
export const GLOOMY_BELOW = GROWTH_MIN_HAPPINESS;
// Below this a city looks very gloomy: the 🙁 face in the panels
// (happinessFace in sandbox/game/format.ts).
export const VERY_GLOOMY_BELOW = 25;
// From this happiness a clean city looks cared for: the 😄 face in the
// panels (happinessFace).
export const THRIVING_FROM = 75;

// One short line under a city's name, saying which number a cue shows.
export interface StoryHint {
  icon: string;
  text: string;
}

export interface CityStory {
  // 0 (clean) to 1 (thickest smog), from pollution.
  smog: number;
  // 0, 0.5 or 1: how grey the city's colours turn, from happiness. In steps,
  // so a city shares a few materials instead of one per happiness point.
  gloom: number;
  // 0, 0.5 or 1: soot darkening walls and roofs, from pollution.
  soot: number;
  // Very unhappy: some empty homes are boarded up.
  boarded: boolean;
  // Happy and clean: flower boxes, awnings and café tables come out.
  thriving: boolean;
  // Share of occupied homes with lit windows, from happiness.
  litShare: number;
  // People per home place, from population and the city's buildings.
  occupancy: number;
  // Every home is full: the "Crowded homes" happiness factor.
  crowded: boolean;
  hints: StoryHint[];
}

// How many people a building houses: housing() in
// packages/idle/src/economy.ts, for one building.
export function homePlaces(building: Pick<Building, "kind" | "level">) {
  const levelIndex = Math.min(Math.max(building.level, 1), MAX_LEVEL) - 1;
  return Math.round(
    (BUILDINGS[building.kind].housing ?? 0) * (LEVEL_HOUSING[levelIndex] ?? 1),
  );
}

export function smogLevel(pollution: number): number {
  return clamp01((pollution - SMOG_START) / (SMOG_FULL - SMOG_START));
}

export function gloomLevel(happiness: number): number {
  if (happiness < VERY_GLOOMY_BELOW) return 1;
  if (happiness < GLOOMY_BELOW) return 0.5;
  return 0;
}

export function sootLevel(pollution: number): number {
  const smog = smogLevel(pollution);
  if (smog >= 0.5) return 1;
  return smog > 0 ? 0.5 : 0;
}

export function cityStory(
  city: Pick<PublicCity, "pollution" | "happiness" | "population"> & {
    buildings: Pick<Building, "kind" | "level">[];
  },
): CityStory {
  const places = city.buildings.reduce((sum, b) => sum + homePlaces(b), 0);
  const smog = smogLevel(city.pollution);
  const gloom = gloomLevel(city.happiness);
  // Same test as the "Crowded homes" factor (happinessFactors).
  const crowded = places > 0 && city.population >= places;
  const boarded = city.happiness < VERY_GLOOMY_BELOW;
  const thriving = city.happiness >= THRIVING_FROM && smog === 0;
  const hints: StoryHint[] = [];
  if (smog > 0)
    hints.push({ icon: "💨", text: "Smog and soot: high pollution" });
  if (boarded)
    hints.push({ icon: "🪵", text: "Boarded windows: very low happiness" });
  else if (gloom > 0)
    hints.push({ icon: "🌑", text: "Dim windows: low happiness" });
  if (thriving)
    hints.push({ icon: "🌷", text: "Flower boxes: happy and clean" });
  if (crowded) hints.push({ icon: "🧺", text: "Washing out: homes are full" });
  return {
    smog,
    gloom,
    soot: sootLevel(city.pollution),
    boarded,
    thriving,
    litShare: clamp01(city.happiness / 100),
    occupancy: places > 0 ? city.population / places : 0,
    crowded,
    hints,
  };
}

// The one hint a city's name tag shows: the most pressing, and only for the
// viewer's own city, so labels don't cover the map. The teacher console and
// the projector have no city of their own and show none.
export function tagHint(
  city: Parameters<typeof cityStory>[0] & { id: CityId },
  myCityId: CityId | undefined,
): StoryHint | undefined {
  return city.id === myCityId ? cityStory(city).hints[0] : undefined;
}

// How far the haze reaches past the plot, as a share of the plot's size.
const HAZE_SPREAD = 1.35;
// The haze's draw order: after solid things, before every other see-through
// one (0).
export const HAZE_ORDER = -1;

// The haze's rectangle in world units and the part of its round texture (0
// to 1) that falls on it, cut off at the map's edge.
export function hazeRect(plot: Plot) {
  const [left, top] = toWorld(plot.x, plot.y);
  const cut = (start: number, length: number, mapLength: number) => {
    const reach = (length * HAZE_SPREAD) / 2;
    const middle = start + (length - 1) / 2;
    const from = Math.max(middle - reach, -mapLength / 2);
    const to = Math.min(middle + reach, mapLength / 2);
    const share = (at: number) => (at - middle + reach) / (2 * reach);
    return [from, to, share(from), share(to)] as const;
  };
  const [x0, x1, u0, u1] = cut(left, plot.width, MAP_WIDTH);
  const [z0, z1, v0, v1] = cut(top, plot.height, MAP_HEIGHT);
  return { x0, x1, z0, z1, u0, u1, v0, v1 };
}

// How full each home is, 0 to 1, by building id. People fill the city's homes
// in the order they were built, so a growing city lights up house by house.
export function homeFill(
  city: Pick<PublicCity, "population"> & {
    buildings: Pick<Building, "id" | "kind" | "level">[];
  },
): Map<string, number> {
  const fill = new Map<string, number>();
  let left = city.population;
  for (const building of city.buildings) {
    const places = homePlaces(building);
    if (places === 0) continue;
    fill.set(building.id, clamp01(left / places));
    left = Math.max(left - places, 0);
  }
  return fill;
}

// A number from 0 to 1 that is always the same for the same text and salt,
// so every device draws the same city (no Math.random).
export function seeded(text: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

// One of four small colour shifts for a building, so two houses side by side
// are never quite the same paint.
export const VARIANTS = 4;
export function variantOf(id: string): number {
  return Math.floor(seeded(id) * VARIANTS);
}

function toRgb(hex: string): [number, number, number] {
  const value = parseInt(hex.replace("#", "").slice(0, 6), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function toHex([r, g, b]: [number, number, number]): string {
  const channel = (v: number) =>
    Math.round(Math.min(Math.max(v, 0), 255))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

// A colour turned by a building's variant (a touch lighter or darker, warmer
// or cooler), greyed by its city's gloom and darkened by its soot.
export function tone(hex: string, variant = 0, gloom = 0, soot = 0): string {
  const [r, g, b] = toRgb(hex);
  const shift = [-0.05, -0.018, 0.018, 0.05][variant % VARIANTS] ?? 0;
  const warm = variant % 2 ? 4 : -4;
  let rgb: [number, number, number] = [
    r * (1 + shift) + warm,
    g * (1 + shift),
    b * (1 + shift) - warm,
  ];
  if (gloom > 0) {
    const grey = rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11;
    const k = gloom * 0.6;
    const dim = 1 - gloom * 0.12;
    rgb = rgb.map((v) => (v + (grey - v) * k) * dim) as typeof rgb;
  }
  if (soot > 0) {
    // Towards a brown-grey grime, not black, so the model still reads.
    const grime: [number, number, number] = [74, 68, 60];
    const k = soot * 0.28;
    rgb = rgb.map((v, i) => v + ((grime[i] ?? 0) - v) * k) as typeof rgb;
  }
  return toHex(rgb);
}

// How brightly lit windows glow in each season's light, in the order of
// SEASON_LIGHTS in cinematic.ts: the usual light, bright, golden and cool.
// Golden and cool light read as evening and winter, so windows glow most.
export const WINDOW_GLOW = [0.45, 0.25, 0.85, 1.1] as const;
export function windowGlow(season = 1): number {
  const index = Math.max(Math.floor(season) - 1, 0) % WINDOW_GLOW.length;
  return WINDOW_GLOW[index] ?? WINDOW_GLOW[0];
}

// The same after dark: `night` is 0 by day and 1 at midnight (nightGlow in
// daylight.ts).
export const NIGHT_WINDOW_GLOW = 0.9;
export function glowAfterDark(glow: number, night: number): number {
  return glow + NIGHT_WINDOW_GLOW * night;
}

// How a home is built at each level, so an upgrade shows (the ★ on its
// badge): timber-framed plaster, then brick with more storeys, then stone
// with big glass windows and a metal roof.
export type Style = "timber" | "brick" | "glass";
export function styleFor(level: number): Style {
  if (level >= 3) return "glass";
  return level === 2 ? "brick" : "timber";
}

// Chimney smoke. "industry" is a kiln or mine (darker and bigger with
// pollution), "home" an occupied house, "wood" the lumber camp's stove.
export type SmokeKind = "industry" | "home" | "wood";

export interface Puff {
  x: number;
  y: number;
  z: number;
  scale: number;
}

// Where a puff is at `t` (0 to 1 through its life): it rises and drifts
// downwind, swells, then shrinks away at the top.
export function puffAt(t: number, kind: SmokeKind, smog: number): Puff {
  const p = clamp01(t);
  const rise = kind === "industry" ? 1.05 + smog * 0.9 : 0.75;
  const size =
    kind === "industry"
      ? (0.06 + p * 0.15) * (1 + smog)
      : (0.04 + p * 0.09) * (kind === "wood" ? 1.1 : 1);
  return {
    x: p * (0.3 + smog * 0.2),
    y: p * rise,
    z: p * 0.1,
    scale: Math.max(size * (1 - p ** 4), 0.001),
  };
}

// Puffs per chimney. More pollution, a longer plume; weak devices draw half.
export function puffsFor(kind: SmokeKind, smog: number, lowEnd: boolean) {
  const full = kind === "industry" ? 4 + Math.round(smog * 4) : 3;
  return lowEnd ? Math.max(Math.ceil(full / 2), 2) : full;
}

// The most chimney puffs one city draws.
export function puffBudget(lowEnd: boolean): number {
  return lowEnd ? 24 : 56;
}

// Smog clouds hanging over a city: none when clean, up to 8 at the worst.
export function smogClouds(smog: number, lowEnd: boolean): number {
  if (smog <= 0) return 0;
  const count = Math.round(3 + smog * 5);
  return lowEnd ? Math.ceil(count / 2) : count;
}

export function smokeColor(kind: SmokeKind, smog: number): string {
  if (kind === "industry") {
    const [r, g, b] = toRgb("#a29c93");
    const k = smog * 0.55;
    return toHex([r * (1 - k), g * (1 - k), b * (1 - k)]);
  }
  return kind === "home" ? "#ece8e0" : "#e2ddd4";
}
