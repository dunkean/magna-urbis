import type { Point, RoadConfig, SettlementConfig, SettlementSpec } from '../../../rust/bridge/settlements';
import type { V2Settings } from './contracts';
import { CULTURES, SITE_ARCHETYPES, SIZE_SHORTCUT } from '../gen/options';
import { TERRAIN_RELIEFS } from './terrainSettings';
import { POPULATION_CLASSES, customPlacesOf, regionalPopulation, withCustomPlaces, type RegionalDemography } from './regionalPopulation';
import { effectiveRegionalExits, REGIONAL_EXIT_CLASSES } from './regionalExits';
import { validFmgRegionSource, type FmgRegionSource } from './fmg/fmgRegionSource';

export interface V2RegionSettings {
  demography?: RegionalDemography;
  placement?: Partial<SettlementConfig>;
  /** Position of the FMG burg on the imported map. Only this imported pin can move if its terrain is unsuitable. */
  fmgAnchor?: Point;
  /** Source identity and census markers of a .map crop, independent of placement. */
  fmgSource?: FmgRegionSource;
  /** Places the user added or moved: fixed sites every placement keeps, the automatic places being drawn around them.
   * Each one has a position. A manual `placement.list` entry with the same key gives way to it. */
  customPlaces?: SettlementSpec[];
  /** null disables regional roads. */
  roads?: (Omit<Partial<RoadConfig>, 'exits'> & { exits?: Partial<RoadConfig['exits']> }) | null;
  resolution?: number;
  /** Farmland beyond subsistence: cultivated budget = settled people x base ha per head x (1 + cropSurplus). 0 = subsistence, ~2 = export farming. */
  cropSurplus?: number;
  /** Share of the main town's farmland that lies on this map (0.05–1, absent = 1): a map cropped from a larger extent
   * (FMG previews) shows only the fields near the town, so the land use sizes them for that share of its people. */
  farmlandShare?: number;
  /** 0 = scattered farms, 100 = continuous farmland. Absent = seeded regional choice. */
  farmingIntensity?: number;
  /** Secondary places up to this population are built in the background after the main town (0 = never). Display only: no stage depends on it. */
  autoBuildPopulation?: number;
}
/** Native: a 500-inhabitant village costs ~0.8 s of urban work plus the shared land-use update; see smallPlaces.ts. */
export const DEFAULT_AUTO_BUILD_POPULATION = 500;
/** The regional recipe that generation depends on: the background build limit is a scheduling choice, not a product input. */
export function generationRegion(region: V2RegionSettings | undefined): V2RegionSettings | undefined {
  if (!region || (region.autoBuildPopulation === undefined && region.fmgSource === undefined)) return region;
  const { autoBuildPopulation: _limit, fmgSource: _source, ...rest } = region;
  return rest;
}
export const regionSpec = (key = 'main', population = 300): SettlementSpec => ({ key, name: '', population, culture: 'european-organic', siteType: 'auto', sitePrefs: {} });
export const DEFAULT_CROP_SURPLUS = 0.2;
export function effectiveRegion(settings: V2Settings): { placement: SettlementConfig; roads: RoadConfig | null; resolution: number; cropSurplus: number; farmlandShare: number; farmingIntensity?: number; autoBuildPopulation: number } {
  const o = settings.options,
    p = settings.region?.placement,
    local = settings.local.main ?? {};
  const manualList = p?.mode === 'list' || (!p?.mode && !!p?.list?.length);
  const secondary = Math.max(0, settings.settlementCount - 1),
    village = Math.ceil((secondary * 2) / 3);
  const placement: SettlementConfig = {
    mode: settings.settlementCount ? 'counts' : 'auto',
    distribution: 'classes',
    main: regionSpec(),
    counts: { city: 0, town: 0, village, hamlet: secondary - village, farmstead: 0 },
    list: [],
    relief: settings.terrain?.relief ?? o.relief,
    density: 1,
    zipfExponent: 1.1,
    minPopulation: 8,
    populationJitter: 0.25,
    spread: 1.3,
    smallTop: 0.35,
    mainClear: 2.5,
    clustering: 0,
    edgeMargin: 0.03,
    flatnessWeight: 1,
    buildableWeight: 1,
    freshWaterWeight: 1,
    riverWeight: 1,
    coastWeight: 1,
    floodWeight: 1,
    defenseWeight: 0,
    elevation: 0,
    variationWeight: 1,
    siteWeights: {},
    farmDensity: 1,
    remotePlaces: 1,
    ...p,
  };
  // The list fixes the regional site. A history cursor changes the urban
  // population only, otherwise opening at another date can move the town.
  const listedMain = manualList && settings.urban?.local?.main?.growth ? p?.list?.find(spec => spec.key === 'main') : undefined;
  const mainPopulation = listedMain?.population ?? local.population ?? (o.population > 0 ? o.population : SIZE_SHORTCUT[o.size]);
  placement.main = { ...regionSpec('main', mainPopulation), culture: o.culture, siteType: o.siteType ?? 'auto', position: o.center, sitePrefs: o.sitePrefs ?? {}, ...p?.main, key: 'main' };
  if (local.population !== undefined || listedMain) placement.main.population = mainPopulation;
  if (local.culture !== undefined) placement.main.culture = local.culture;
  if (local.siteType !== undefined) placement.main.siteType = local.siteType;
  if (local.center !== undefined) placement.main.position = local.center;
  if (local.sitePrefs !== undefined) placement.main.sitePrefs = { ...placement.main.sitePrefs, ...local.sitePrefs, weights: { ...placement.main.sitePrefs.weights, ...local.sitePrefs.weights } };
  placement.counts = { city: 0, town: 0, village, hamlet: secondary - village, farmstead: 0, ...p?.counts };
  const custom = new Set((settings.region?.customPlaces ?? []).map(place => place.key));
  placement.list = (p?.list ?? []).map((spec, index) => {
    const overrides = settings.local[spec.key] ?? {};
    return {
      ...regionSpec(index ? 'place-' + index : 'main'),
      ...spec,
      ...(overrides.center ? { position: overrides.center } : {}),
      ...(overrides.population !== undefined && !settings.urban?.local?.[spec.key]?.growth ? { population: overrides.population } : {}),
      ...(overrides.culture ? { culture: overrides.culture } : {}),
      ...(overrides.siteType ? { siteType: overrides.siteType } : {}),
      ...(overrides.sitePrefs ? { sitePrefs: { ...spec.sitePrefs, ...overrides.sitePrefs, weights: { ...spec.sitePrefs?.weights, ...overrides.sitePrefs.weights } } } : {}),
    };
  });
  if (manualList) {
    placement.mode = 'list';
    placement.list = withCustomPlaces(placement.list, customPlacesOf(settings));
  }
  if (!manualList) {
    const plan = regionalPopulation(settings);
    placement.mode = 'list';
    const first = placement.main;
    // The plan holds the custom places already, at their own positions.
    placement.list = plan.places.map(spec =>
      custom.has(spec.key)
        ? spec
        : {
            ...spec,
            ...(spec.key === 'main' ? { name: first.name, siteType: first.siteType, position: first.position, sitePrefs: first.sitePrefs } : {}),
            ...(settings.local[spec.key]?.center ? { position: settings.local[spec.key].center } : {}),
            ...(settings.local[spec.key]?.culture ? { culture: settings.local[spec.key].culture! } : {}),
            ...(settings.local[spec.key]?.siteType ? { siteType: settings.local[spec.key].siteType! } : {}),
            ...(settings.local[spec.key]?.sitePrefs ? { sitePrefs: settings.local[spec.key].sitePrefs! } : {}),
          },
    );
    placement.main = placement.list[0] ?? regionSpec('main', 1);
    placement.counts = plan.counts;
    placement.farmDensity = 0;
    placement.remotePlaces = plan.isolatedCount ? Math.min(10, plan.isolatedDensity) : 0;
  }
  const roads: RoadConfig | null =
    settings.region?.roads === null ? null : { level: 'rural', surface: 'auto', culture: 'auto', density: 0.5, gradeWeight: 1, maxGrade: 0, crossingCost: 1, wobble: 1, sharing: 0.7, ...settings.region?.roads, exits: effectiveRegionalExits(settings) };
  return {
    placement,
    roads,
    resolution: settings.region?.resolution ?? (typeof settings.extent === 'number' && settings.extent > 40000 ? 1024 : 512),
    cropSurplus: settings.region?.cropSurplus ?? DEFAULT_CROP_SURPLUS,
    farmlandShare: settings.region?.farmlandShare ?? 1,
    farmingIntensity: settings.region?.farmingIntensity,
    autoBuildPopulation: settings.region?.autoBuildPopulation ?? DEFAULT_AUTO_BUILD_POPULATION,
  };
}
/** Mirrors core/settlements/mod.rs::validate and roads/mod.rs::validate. */
export function validateRegionSettings(value: unknown, width = 100000): void {
  const object = (item: unknown, name: string): Record<string, unknown> => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`Invalid ${name}.`);
    return item as Record<string, unknown>;
  };
  const fields = (item: Record<string, unknown>, allowed: readonly string[], name: string) => {
    for (const key of Object.keys(item)) if (!allowed.includes(key)) throw new Error(`Unknown ${name} parameter: ${key}.`);
  };
  const number = (entry: unknown, name: string, min: number, max: number, integer = false) => {
    if (typeof entry !== 'number' || !Number.isFinite(entry) || entry < min || entry > max || (integer && !Number.isInteger(entry))) throw new Error(`${name} must be ${integer ? 'an integer' : 'a number'} in ${min}–${max}.`);
  };
  const enumeration = (entry: unknown, allowed: readonly unknown[], name: string) => {
    if (entry !== undefined && !allowed.includes(entry)) throw new Error(`Unknown ${name}.`);
  };
  const text = (entry: unknown, name: string, max = 300) => {
    if (entry !== undefined && (typeof entry !== 'string' || entry.length > max)) throw new Error(`Invalid ${name}.`);
  };
  const weights = (entry: unknown, name: string, max = 10) => {
    const map = object(entry, name);
    fields(map, SITE_ARCHETYPES, name);
    for (const [key, weight] of Object.entries(map)) number(weight, `${name}.${key}`, 0, max);
  };
  const spec = (entry: unknown, name: string, partial: boolean) => {
    const s = object(entry, name);
    fields(s, ['key', 'name', 'population', 'culture', 'siteType', 'position', 'sitePrefs'], name);
    if (!partial || s.key !== undefined) if (typeof s.key !== 'string' || !/^[\w:-]{1,80}$/.test(s.key)) throw new Error('Place keys must be stable identifiers.');
    if (!partial || s.population !== undefined) number(s.population, `${name}.population`, 1, 5000000, true);
    text(s.name, `${name}.name`);
    enumeration(s.culture, [...CULTURES, 'medieval'], `${name} culture`);
    enumeration(s.siteType, ['auto', ...SITE_ARCHETYPES], `${name} site archetype`);
    if (s.position !== undefined) {
      const p = object(s.position, `${name}.position`);
      fields(p, ['x', 'y'], 'position');
      if (p.x === undefined || p.y === undefined) throw new Error('A manual place position needs both X and Y.');
      number(p.x, `${name}.position.x`, 0, width);
      number(p.y, `${name}.position.y`, 0, width);
      if ((p.x as number) >= width || (p.y as number) >= width) throw new Error('A manual place position must be inside the map.');
    }
    if (s.sitePrefs !== undefined) {
      const prefs = object(s.sitePrefs, `${name}.sitePrefs`);
      fields(prefs, ['mountainFace', 'woodland', 'weights'], 'site preferences');
      for (const key of ['mountainFace', 'woodland']) if (prefs[key] !== undefined) number(prefs[key], key, 0, 10);
      if (prefs.weights !== undefined) weights(prefs.weights, `${name}.sitePrefs.weights`);
    }
  };
  const region = object(value, 'regional settings');
  fields(region, ['demography', 'placement', 'fmgAnchor', 'fmgSource', 'customPlaces', 'roads', 'resolution', 'cropSurplus', 'farmlandShare', 'farmingIntensity', 'autoBuildPopulation'], 'region');
  if (region.fmgSource !== undefined && !validFmgRegionSource(region.fmgSource)) throw new Error('Invalid Azgaar source identity.');
  if (region.fmgAnchor !== undefined) {
    const anchor = object(region.fmgAnchor, 'FMG burg anchor');
    fields(anchor, ['x', 'y'], 'FMG burg anchor');
    number(anchor.x, 'FMG burg anchor X', 0, width);
    number(anchor.y, 'FMG burg anchor Y', 0, width);
    if ((anchor.x as number) >= width || (anchor.y as number) >= width) throw new Error('The FMG burg anchor must be inside the map.');
  }
  if (region.customPlaces !== undefined) {
    if (!Array.isArray(region.customPlaces) || region.customPlaces.length > 1000) throw new Error('Invalid custom places.');
    const keys = new Set<string>();
    region.customPlaces.forEach((entry, index) => {
      spec(entry, `customPlaces[${index}]`, false);
      const place = entry as SettlementSpec;
      if (!place.position) throw new Error('A custom place needs a position.');
      if (keys.has(place.key)) throw new Error('Custom place keys must be unique.');
      keys.add(place.key);
    });
  }
  if (region.demography !== undefined) {
    const d = object(region.demography, 'demography');
    fields(d, ['density', 'population', 'counts', 'dispersion', 'isolatedDensity', 'isolatedCount', 'followCulture'], 'demography');
    if (d.density !== undefined) number(d.density, 'Regional density', 0, 10000);
    if (d.population !== undefined) number(d.population, 'Regional population', 0, 100000000, true);
    if (d.isolatedDensity !== undefined) number(d.isolatedDensity, 'Isolated building density', 0, 10);
    if (d.isolatedCount !== undefined) number(d.isolatedCount, 'Isolated buildings', 0, 1000, true);
    if (d.followCulture !== undefined && typeof d.followCulture !== 'boolean') throw new Error('Invalid demography.followCulture.');
    if (d.dispersion !== undefined) {
      const dispersion = object(d.dispersion, 'population dispersion');
      fields(dispersion, POPULATION_CLASSES, 'population dispersion');
      for (const n of Object.values(dispersion)) number(n, 'Population dispersion', 0, 100, true);
    }
    if (d.counts !== undefined) {
      const counts = object(d.counts, 'demographic counts');
      fields(counts, POPULATION_CLASSES, 'demographic counts');
      let total = 0;
      for (const n of Object.values(counts)) {
        number(n, 'Settlement count', 0, 1000, true);
        total += n as number;
      }
      if (total > 1000) throw new Error('At most 1000 settlements can be requested.');
    }
  }
  if (region.resolution !== undefined) number(region.resolution, 'Regional raster resolution', 64, 1024, true);
  if (region.autoBuildPopulation !== undefined) number(region.autoBuildPopulation, 'Automatic small-place population', 0, 5000, true);
  if (region.cropSurplus !== undefined) number(region.cropSurplus, 'Crop surplus', 0, 3);
  if (region.farmlandShare !== undefined) number(region.farmlandShare, 'Farmland share', 0.05, 1);
  if (region.farmingIntensity !== undefined) number(region.farmingIntensity, 'Farming intensity', 0, 100);
  if (region.placement !== undefined) {
    const p = object(region.placement, 'placement settings');
    const limits: Record<string, readonly [number, number]> = {
      density: [0, 10],
      zipfExponent: [0.3, 3],
      minPopulation: [1, 100000],
      populationJitter: [0, 1],
      spread: [0.1, 100],
      smallTop: [0, 1],
      mainClear: [0, 100],
      clustering: [0, 100],
      edgeMargin: [0, 0.3],
      flatnessWeight: [0, 100],
      buildableWeight: [0, 100],
      freshWaterWeight: [0, 100],
      riverWeight: [0, 100],
      coastWeight: [0, 100],
      floodWeight: [0, 100],
      defenseWeight: [0, 100],
      elevation: [-1, 1],
      variationWeight: [0, 100],
      farmDensity: [0, 10],
      remotePlaces: [0, 10],
    };
    fields(p, ['mode', 'distribution', 'main', 'counts', 'list', 'relief', 'siteWeights', ...Object.keys(limits)], 'placement');
    enumeration(p.mode, ['auto', 'counts', 'list'], 'regional composition');
    enumeration(p.distribution, ['classes', 'zipf'], 'population distribution');
    enumeration(p.relief, TERRAIN_RELIEFS, 'regional relief');
    for (const [key, range] of Object.entries(limits)) if (p[key] !== undefined) number(p[key], `placement.${key}`, ...range, key === 'minPopulation');
    if (p.main !== undefined) spec(p.main, 'main settlement', true);
    if (p.siteWeights !== undefined) weights(p.siteWeights, 'placement.siteWeights', 100);
    if (p.counts !== undefined) {
      const counts = object(p.counts, 'settlement counts');
      fields(counts, ['city', 'town', 'village', 'hamlet', 'farmstead'], 'counts');
      let total = 0;
      for (const count of Object.values(counts)) {
        number(count, 'Class count', 0, 1000, true);
        total += count as number;
      }
      if (total > 1000) throw new Error('Regional class counts support up to 1000 secondary places in total.');
    }
    if (p.list !== undefined) {
      if (!Array.isArray(p.list) || p.list.length > 1000) throw new Error('A regional list supports up to 1000 places.');
      const keys = new Set<unknown>();
      for (const entry of p.list) {
        spec(entry, 'manual settlement', false);
        const key = (entry as SettlementSpec).key;
        if (keys.has(key)) throw new Error('Place keys must be unique stable identifiers.');
        keys.add(key);
      }
    }
  }
  if (region.roads !== undefined && region.roads !== null) {
    const r = object(region.roads, 'road settings');
    const limits: Record<string, readonly [number, number]> = { density: [0, 1], gradeWeight: [0, 10], maxGrade: [0, 1], crossingCost: [0.05, 10], wobble: [0, 5], sharing: [0, 1] };
    fields(r, ['level', 'surface', 'culture', 'activityAccess', 'exits', 'land', ...Object.keys(limits)], 'roads');
    if (r.activityAccess !== undefined && typeof r.activityAccess !== 'boolean') throw new Error('Invalid roads.activityAccess.');
    enumeration(r.level, ['primitive', 'rural', 'developed', 'imperial'], 'road level');
    enumeration(r.surface, ['auto', 'dirt', 'gravel', 'paved', 'flagstone'], 'road surface');
    enumeration(r.culture, ['auto', 'medieval', 'roman', 'east-asian', 'caravan', 'andean', 'mesoamerican', 'tribal', 'elven', 'dwarven'], 'road construction profile');
    for (const [key, range] of Object.entries(limits)) if (r[key] !== undefined) number(r[key], `roads.${key}`, ...range);
    const exitCounts = (value: unknown): void => {
      const exits = object(value, 'road exits');
      fields(exits, REGIONAL_EXIT_CLASSES, 'road exits');
      let total = 0;
      for (const [cls, count] of Object.entries(exits))
        if (count !== undefined) {
          number(count, `roads.exits.${cls}`, 0, 16, true);
          total += count as number;
        }
      if (total > 16) throw new Error('At most 16 regional road exits can be requested.');
    };
    if (r.exits !== undefined) exitCounts(r.exits);
    if (r.land !== undefined) {
      const land = object(r.land, 'land roads');
      fields(land, ['culture', 'exits', 'frame'], 'land roads');
      enumeration(land.culture ?? null, [...CULTURES, 'medieval'], 'land road culture');
      exitCounts(land.exits);
    }
  }
}
