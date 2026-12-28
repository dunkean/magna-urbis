/** The recipe of a blank sheet: flat dry land where nothing stands that the user has not drawn. */
import type { V2Settings } from '../../contracts';
import { defaultSettings } from '../../settings';
import { setMapDimensions } from '../../mapDimensions';
import { POPULATION_CLASSES } from '../../regionalPopulation';
import { TERRAIN_EXTENT_MAX, TERRAIN_EXTENT_MIN } from '../../terrainSettings';
import { mapSizeOf } from './model';

/** Widest relief the engine makes itself, metres. */
const RELIEF_MAX = 100_000,
  LEVEL_CELLS = 200,
  /** Metres; between two contour lines. */
  LEVEL = 17.3,
  MAIN_NAME = 'settlement:main';

/** The shape of the land before the blank sheet, given back to the next one. */
let former: { options: Pick<V2Settings['options'], 'relief' | 'coast' | 'river'>; relief?: NonNullable<V2Settings['terrain']>['relief']; coastMask?: number } | undefined;

/** The look, the engine, the culture and the climate stay those of the page. */
export function blankSettings(now: V2Settings, size: { width: number; height: number }): V2Settings {
  const fresh = defaultSettings(),
    { places: _places, local: _local, features: _features, variations: _variations, labels: _labels, title: _title, rpgPins: _rpg, ...preferences } = now.naming ?? {},
    { seed, culture, biome } = now.options,
    underground = biome === 'underdark',
    blank: V2Settings = {
      ...fresh,
      options: { ...fresh.options, seed, culture, ...(biome && !underground ? { biome } : {}), relief: 'flat', coast: 'none', river: 'none' },
      terrain: {
        ...fresh.terrain,
        relief: 'flat',
        coastMask: 0,
        erosion: 0,
        refine: false,
        ...(now.terrain?.climate && !underground ? { climate: now.terrain.climate } : {}),
        // Water stands where it is painted and nowhere else.
        hydrology: { ...defaultSettings().terrain!.hydrology, enabled: true, main: 'none', density: 0, coastalStreams: 0, lakes: 'none' },
        forest: { enabled: false, density: 0 },
        // Even its flattest relief rolls: the level ground is given to it as a height map.
        sketch: { version: 1, resolution: LEVEL_CELLS, heights: new Array<number>(LEVEL_CELLS ** 2).fill(LEVEL), processing: 'surface' },
      },
      // Without a town the map would still carry the name of one.
      naming: { ...preferences, labels: { [MAIN_NAME]: { hidden: true } } },
      // No road leaves the map on its own; a town set down is joined to the roads and towns there (settlementAdd.ts).
      region: { demography: { counts: Object.fromEntries(POPULATION_CLASSES.map(id => [id, 0])), isolatedCount: 0, isolatedDensity: 0 }, roads: null },
      ...(now.appearance ? { appearance: structuredClone(now.appearance) } : {}),
      ...(now.scene ? { scene: { ...now.scene } } : {}),
      ...(now.runtime ? { runtime: { ...now.runtime, source: 'procedural' } } : {}),
      ...(now.tracing ? { tracing: { ...now.tracing } } : {}),
    };
  if (!isBlank(now)) former = { options: { relief: now.options.relief, coast: now.options.coast, river: now.options.river }, relief: now.terrain?.relief, coastMask: now.terrain?.coastMask };
  delete blank.options.mapSize;
  setMapDimensions(blank, size.width, size.height);
  return blank;
}

export const isBlank = ({ terrain }: V2Settings): boolean => terrain?.sketch?.resolution === LEVEL_CELLS && terrain.sketch.heights.every(height => height === LEVEL);
/** The recipe of a blank sheet is no preference: the next land drawn from it has its rivers, woods, towns and roads. */
export function revive(settings: V2Settings): void {
  const { region, terrain } = settings;
  if (!isBlank(settings) || !terrain) return;
  if (region) {
    const { counts: _none, isolatedCount: _count, isolatedDensity: _density, ...demography } = region.demography ?? {};
    region.demography = demography;
    delete region.roads;
  }
  terrain.hydrology = defaultSettings().terrain!.hydrology;
  for (const key of ['forest', 'erosion', 'refine', 'sketch', 'modification'] as const) delete terrain[key];
  delete settings.naming?.labels?.[MAIN_NAME];
  if (former && settings.options.relief === 'flat' && settings.options.coast === 'none') {
    Object.assign(settings.options, former.options);
    Object.assign(terrain, { relief: former.relief, coastMask: former.coastMask });
    former = undefined;
  }
  if (typeof settings.extent !== 'number' || settings.extent <= RELIEF_MAX) return;
  settings.extent = RELIEF_MAX;
  delete settings.options.mapDimensions;
}

/** The size of a blank sheet: the picture's once it is to scale, else the map width chosen on the page. */
export function blankSize({ tracing, extent, options }: V2Settings): { width: number; height: number } {
  if (tracing?.scaled) return mapSizeOf(tracing, TERRAIN_EXTENT_MIN, TERRAIN_EXTENT_MAX);
  if (options.mapDimensions) return { ...options.mapDimensions };
  const side = extent === 'auto' ? (options.mapSize ?? 40_000) : extent;
  return { width: side, height: side };
}
