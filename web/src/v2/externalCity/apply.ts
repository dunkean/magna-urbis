import defaults from '../cityCodeDefaults.json';
import type { V2Settings } from '../contracts';
import { validateSettings } from '../project';
import { settingsComposition } from '../appearance';
import { sizeForPop } from '../../gen/options';
import { TOPONYM_PROFILES } from '../../gen/names/profiles';
import { writeGenerationSeed } from '../../../../rust/bridge/generationSeed';
import { CLIMATE_ZONES, CLIMATE_ZONE_VALUES, type ClimateValues } from '../../../../rust/bridge/terrainClimate';
import { climateZoneBiome, isUnderdarkBiome, type BiomeName } from '../../gen/biomes';
import type { ExternalCityHints } from './types';
import { fmgCoastTrace, fmgPortShore, fmgShoreOffMap } from './fmgCoast';
import { applyFmgNetwork, FMG_RIVERS_ONLY, fmgTownRiver } from './fmgNetworkRecipe';
import { fmgFormSettings } from './fmgSettlementForm';
import { applyExternalCastle } from './landmarks';

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** Map width for one imported town, kept tight around it: 3 km at 2,500 inhabitants, about 4 km at
 * 5,000, 6 km at 12,000, 11.5 km at 50,000; rounded to 500 m within 1.5–40 km. */
export const importExtent = (population: number): number => clamp(Math.round((3000 * Math.pow(population / 2500, 0.45)) / 500) * 500, 1500, 40000);

/**
 * `region.farmlandShare` of a map cropped to `ratio` of the import extent: the window's share of the full map's area
 * (ratio², 0.16 at 0.4). The Rust land use scales the full map's field ceiling by it (landuse/rural.rs
 * `farmland_share`), so a cropped preview keeps the full map's field density. A 1/r falloff (share = ratio) asks for
 * more field than a 0.4 window holds and would change nothing; the fields a full map lays inside that window measure
 * about ratio^1.8 of its total (2,389 inhabitants). The garden and orchard belt round the town is always kept.
 * Rounded to the control's 0.01 step so share codes carry it exactly.
 */
export const croppedFarmlandShare = (ratio: number): number => Math.round(clamp(ratio * ratio, 0.05, 1) * 100) / 100;

/** Turns external city hints into V2 settings: a modified clone of `base`, validated. Absent hints keep `base`.
 * `crop` narrows the map to that fraction of the import extent (at least 1 km) before the FMG shore and network are laid. */
export function applyExternalCity(hints: ExternalCityHints, base: V2Settings, crop = 1): V2Settings {
  const settings = structuredClone(base);
  const o = settings.options;
  if (hints.season !== undefined) {
    settings.appearance ??= { style: o.style };
    settings.appearance.composition = settingsComposition(settings);
    settings.appearance.composition.effects.season = hints.season;
    delete settings.scene;
  }
  o.seed = writeGenerationSeed({ base: hints.seed, variations: {} });
  if (hints.population !== undefined && Number.isFinite(hints.population) && hints.population > 0) {
    o.population = Math.round(clamp(hints.population, 1, 5e6));
    o.size = sizeForPop(o.population);
  }
  if (hints.river) o.river = hints.river;
  if (hints.coast) o.coast = hints.coast;
  if (hints.biome && defaults.biomes.includes(hints.biome)) o.biome = hints.biome;
  if (hints.climateZone && (CLIMATE_ZONES as readonly string[]).includes(hints.climateZone)) {
    // As the V2 climate control: the zone, plus custom values when the source gives temperature or rain.
    const zone = hints.climateZone;
    settings.terrain ??= {};
    settings.terrain.climate = zone;
    delete settings.terrain.climateValues;
    const values: Partial<ClimateValues> = {};
    if (hints.temperature !== undefined && Number.isFinite(hints.temperature)) values.temperature = Math.round(clamp(hints.temperature, -30, 40) * 10) / 10;
    if (hints.precipitation !== undefined && Number.isFinite(hints.precipitation)) values.precipitation = Math.round(clamp(hints.precipitation, 0, 6000));
    if (Object.keys(values).length) settings.terrain.climateValues = { ...CLIMATE_ZONE_VALUES[zone], ...values };
    // The zone brings its classic biome unless the source names one.
    if (!(hints.biome && defaults.biomes.includes(hints.biome)) && !isUnderdarkBiome(String(o.biome))) o.biome = (climateZoneBiome[zone] ?? 'temperate') as BiomeName as typeof o.biome;
  }
  if (hints.culture && defaults.cultures.includes(hints.culture)) o.culture = hints.culture;
  if (hints.language && TOPONYM_PROFILES.some(p => p.id === hints.language)) o.language = hints.language;
  if (hints.sprawl !== undefined && Number.isFinite(hints.sprawl)) o.sprawl = clamp(hints.sprawl, 0.5, 2);
  // FMG burgs: their own village and spread-town bands, or the form the user forced (fmgSettlementForm.ts).
  const form = hints.source === 'azgaar-burg' ? fmgFormSettings(hints, hints.form) : undefined;
  if (form?.sprawl !== undefined) o.sprawl = clamp(form.sprawl, 0.5, 2);
  if (form?.kind) settings.urban = { ...settings.urban, layout: { ...settings.urban?.layout, settlementForm: form.kind } };
  if (hints.walls !== undefined || hints.source === 'azgaar-burg') {
    o.walls = hints.walls ? 'single' : 'none';
    settings.urban = { ...settings.urban, layout: { ...settings.urban?.layout, fortification: hints.walls ? (hints.palisade ? 'palisade' : 'wall') : 'none' } };
  }
  if (hints.walls !== false && hints.palisade) o.wallStyle = 'palisade';
  if (hints.citadel || hints.urbanCastle) o.castle = 'yes';
  else if (hints.citadel === false) o.castle = 'no';
  applyExternalCastle(settings, hints);
  // Only positive landmark flags force a building; a missing one in the source stays automatic.
  if (hints.temple) o.cathedral = 'yes';
  if (hints.capital) o.palace = 'yes';
  if (hints.port) o.port = 'yes';
  if (hints.shantytown !== undefined) o.shantytowns = hints.shantytown ? 'some' : 'none';
  // Magna Urbis reads 0 road exits as automatic, so an isolated source town keeps the automatic exits.
  if (hints.roads !== undefined && Number.isFinite(hints.roads)) o.roads = Math.round(clamp(hints.roads, 0, 20));
  if (hints.relief && defaults.reliefs.includes(hints.relief)) {
    if (hints.relief !== o.relief) {
      settings.terrain ??= {};
      settings.terrain.relief = hints.relief as NonNullable<V2Settings['terrain']>['relief'];
    } else if (settings.terrain) delete settings.terrain.relief;
  }
  const name = hints.name?.trim().slice(0, 200);
  if (name) {
    settings.naming ??= {};
    settings.naming.places = { ...settings.naming.places, main: name };
  }
  // Keep the source town and population fixed. FMG uses the ordinary countryside site planner in
  // both the preview and studio, so the same rural destinations give the town the same road inputs.
  // The compact preview only skips drawing/building the surroundings; it must not change their recipe.
  const countryside = hints.source === 'azgaar-burg' && form?.kind !== 'garrison-fort';
  const population = o.population > 0 ? o.population : 2500;
  const riverfront = hints.source === 'azgaar-burg' && !!hints.river && hints.river !== 'none';
  const full = importExtent(population);
  // A cropped map keeps the extra room a looser form needs (a street village's ribbon, a spread town).
  const room = crop >= 1 ? 1 : Math.min(1, crop * (form?.room ?? 1)) / crop;
  const extent = (settings.extent = crop === 1 ? full : Math.max(1000, Math.round((full * crop * room) / 100) * 100));
  delete settings.options.mapDimensions;
  // The shore is laid for the map actually generated. A measured shore beyond it leaves a town that is not a port inland.
  const offMap = !!hints.shore && !hints.port && fmgShoreOffMap(hints.shore, extent);
  if (offMap) o.coast = 'none';
  const shore = hints.shore ?? (hints.source === 'azgaar-burg' && hints.port ? fmgPortShore(o.coast, hints.shoreBearing) : undefined);
  const coastTrace = shore && !offMap ? fmgCoastTrace(shore, extent, !!hints.port) : undefined;
  // The shore FMG drew is the only one: no bay, headland or islet of the engine's own.
  if (coastTrace) settings.terrain = { ...settings.terrain, coastTrace, coastMask: 0, coastProfile: { ...settings.terrain?.coastProfile, variability: 0, ...(hints.shore && { roughness: 0 }) } };
  const harbor = hints.port && o.coast !== 'none';
  if (harbor && coastTrace) settings.terrain = { ...settings.terrain, harbourApron: { x: extent / 2, y: extent / 2, radius: clamp(Math.sqrt(population) * 9, 350, 1200) } };
  settings.region = {
    ...settings.region,
    placement: {
      ...settings.region?.placement,
      mode: 'list',
      farmDensity: countryside ? 1 : 0,
      remotePlaces: countryside ? 1 : 0,
      list: [{ key: 'main', name: name ?? '', population, culture: o.culture, siteType: harbor ? 'harbor' : riverfront ? (form?.kind === 'street-village' ? 'bridge' : 'meander') : 'auto', sitePrefs: {}, ...(coastTrace ? { position: { x: extent / 2, y: extent / 2 } } : {}) }],
    },
    // An imported culture is the source's choice: the environment must not re-pick it.
    demography: { ...settings.region?.demography, isolatedCount: countryside ? undefined : 0, ...(hints.culture && o.culture === hints.culture ? { followCulture: false } : {}) },
  };
  if (extent < full) settings.region.farmlandShare = croppedFarmlandShare(extent / full);
  else delete settings.region.farmlandShare;
  if (hints.network) applyFmgNetwork(settings, hints.network, extent, riverfront);
  // A flat link only says that the town has a river: the terrain engine draws none unless it is given a course.
  if (riverfront && !settings.terrain?.importedRiver) {
    const side = { E: 0, N: 0.5, W: 1, S: 1.5 }[o.coast as string];
    applyFmgNetwork(settings, { river: fmgTownRiver(String(hints.seed ?? name ?? ''), o.river === 'major', o.coast === 'none' ? undefined : (hints.shoreBearing ?? side)) }, extent, true);
  }
  const fmgPosition = settings.region.placement?.list?.[0]?.position;
  if (hints.source === 'azgaar-burg' && fmgPosition) settings.region.fmgAnchor = { ...fmgPosition };
  else delete settings.region.fmgAnchor;
  // A town the source gives no river keeps none: the terrain engine adds no stream of its own.
  if (hints.river === 'none' && !settings.terrain?.importedRiver) settings.terrain = { ...settings.terrain, hydrology: { ...settings.terrain?.hydrology, ...FMG_RIVERS_ONLY } };
  // The receiver's engine choice is not part of the source: start on Automatic.
  if (settings.runtime) settings.runtime.autoBackend = true;
  validateSettings(settings);
  return settings;
}
