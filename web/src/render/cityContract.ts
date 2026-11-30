/** City architecture modes and plan renderer selection. */
import { ambienceLook } from './style/ambience';
import { cityPaletteLook } from './style/cityPalette';
import type { ResolvedAppearance } from './appearanceRecipe';
import { cityGlBlocker, type RenderMode } from './renderMode';
import { groundRoadLook } from './composition';

/** Building architecture: city volumes raised by `urban/massing.rs` (silhouettes),
 * or native house plans from the houses crate (compact plans, detailed houses). */
export const CITY_ARCHITECTURES = ['silhouette', 'compact', 'detailed'] as const;
export type CityArchitecture = (typeof CITY_ARCHITECTURES)[number];
/** City volumes follow the city silhouette and draw windows in 3D. */
export const DEFAULT_CITY_ARCHITECTURE: CityArchitecture = 'silhouette';
export const cityArchitectureOf = (value: unknown): CityArchitecture => (CITY_ARCHITECTURES.includes(value as CityArchitecture) ? (value as CityArchitecture) : DEFAULT_CITY_ARCHITECTURE);

/** Building plans drawn by the native house renderer (houses crate: compact, detailed). City volumes
 * (`generator_version: 'silhouette'`) are plan silhouettes with roof pans and shadows (cityMassing.ts),
 * drawn by cityGl or on the Canvas 2D path by drawCity. */
export const usesNativeHouseRenderer = (scene: { generator_version?: string } | undefined): boolean => !!scene && scene.generator_version !== 'silhouette';

/** The 2D city engine rule (`render=auto|gpu|cpu`). WebGL2 (cityGl) draws the plan and
 * the city volumes unless this returns why Canvas 2D (drawCity) must draw the frame instead. */
export function cityGlBlockReason(o: { mode: RenderMode; appearance: ResolvedAppearance; palette: string; ready: boolean; compare?: boolean }): string | null {
  const base = cityGlBlocker({ mode: o.mode, compare: !!o.compare, parchment: !!cityPaletteLook(o.palette).engravedPlan, ready: o.ready });
  if (base) return base;
  const r = o.appearance,
    c = r.composition;
  if (c.landuse.urban !== 'off') return 'urban-landuse';
  if (groundRoadLook(c.networks.roads.look)) return 'natural-roads';
  if (r.city.buildingStyle !== 'cartographic') return 'building-style';
  if (r.city.painted) return 'painted';
  if (r.underdark || ambienceLook(c.ambience).moonlight) return 'night';
  return null;
}

const NO_REGIONAL_STREETS: readonly import('../../../rust/bridge/urban').Street[] = Object.freeze([]);
/** Hidden roads keep a stable input identity: they must not rebuild bridges and ground tiles on every refresh. */
export function cityRegionalStreets(appearance: ResolvedAppearance, roads: readonly import('../../../rust/bridge/urban').Street[]) {
  return appearance.composition.networks.roads.visible ? roads : NO_REGIONAL_STREETS;
}
