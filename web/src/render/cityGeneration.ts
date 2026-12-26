/** Defaults and inputs for planning cities. */
import type { PlacementBatchSettings } from '../../../rust/bridge/urbanArchitecture';
import { defaultLayoutConfig } from '../../../rust/bridge/urbanConfig';
import { regionalStreets } from '../../../rust/bridge/urbanRoads';

/** Side of the settlement raster sent to the engine for city generation. */
export const CITY_RASTER_RESOLUTION = 1024;
/** Houses adapt their size to the lot unless the user turns it off (V2 field `houses.parcel_fit`). */
export const CITY_DEFAULT_PARCEL_FIT = true;
/** The native engine reads a missing `parcel_fit` as true (`parcel_fit == Some(false)` is the only refusal). */
export const parcelFitOf = (settings?: PlacementBatchSettings): boolean => settings?.parcel_fit !== false;

/** Maps wider than this plan on the native terrain side, not on the (coarser) display grid. */
const CITY_NATIVE_RASTER_MAP_SIZE = 40000;
/** Side of the settlement raster sent to the engine (V2 rule): the display grid side, or on a map above
 * 40 km with a grid under 1024 the native terrain side (at least 16, at most 1024). */
export const cityRasterSide = (o: { mapSize: number; gridSide: number; nativeSide?: number }): number => (o.mapSize > CITY_NATIVE_RASTER_MAP_SIZE && o.nativeSide && o.gridSide < CITY_RASTER_RESOLUTION ? Math.min(CITY_RASTER_RESOLUTION, Math.max(16, o.nativeSide)) : o.gridSide);

/** Reviewed v7 generation choices are the city defaults, not hidden sheet-only switches.
 * Explicit layout values (including false and zero) still override these defaults. */
export const CITY_LAYOUT_DEFAULTS = Object.freeze({ naturalCampApproaches: true, streetFrontage: true, alignEnclosedGrid: true, hideUnusedQuarters: true, organicBranchVariation: 0.5, ribbonWidthVariation: 0.5 });
export function defaultCityLayoutConfig(): import('../../../rust/bridge/urbanConfig').LayoutConfig {
  return { ...defaultLayoutConfig(), ...CITY_LAYOUT_DEFAULTS };
}

/** Regional roads sent with a town's quarters request (and drawn as its 3D bridges): the native road
 * segments split at their crossings (bridge, ford...) and ranked by class (highway 0, main 1, others 2). */
export const cityTownRoads = regionalStreets;
/** Site archetype of each town in the quarters request (layout `siteArchetypes`, read by urban/kinds.rs): an explicit
 * per-site rule, else the requested site type, else the archetype the placement chose. */
export function citySiteArchetypes(sites: readonly { key: string; siteType?: string; archetype?: string }[], explicit?: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    sites.flatMap(s => {
      const archetype = explicit?.[s.key] ?? (s.siteType && s.siteType !== 'auto' ? s.siteType : s.archetype);
      return archetype ? [[s.key, archetype]] : [];
    }),
  );
}

/** Manual foundation keys from placement records. */
export function cityFixedSites(sites: readonly { key: string; fixed?: boolean; position?: { x: number; y: number } | null; scores?: { manual?: boolean } }[]): string[] {
  return sites.filter(site => site.fixed || site.position != null || site.scores?.manual).map(site => site.key);
}

/** Quarter labels receive the same cultural place name on both pages. The corpus of place names is loaded only for a town that has none. */
export async function cityNamedSite<T extends { key: string; name?: string; culture: string }>(site: T, seed: string, language = 'auto'): Promise<T & { name: string }> {
  const given = site.name?.trim();
  if (given) return { ...site, name: given };
  const { generateToponymRecord } = await import('../gen/names/toponyms');
  return { ...site, name: generateToponymRecord({ seed, key: `settlement:${site.key}`, kind: 'town', culture: site.culture, language }).cultural };
}
