import type { World, Vec2, Settlement, SiteArchetype } from '../gen/types';
import type { SettlementOutput, SettlementSpec } from '../../../rust/bridge/settlements';
import type { V2Settings } from './contracts';
import { CULTURES, classOfPop } from '../gen/options';
import { circle, clipConvex, extentRadius, voronoiRegions } from '../gen/settlements/planner';
import { mapBounds } from './mapDimensions';
import { customPlacesOf } from './regionalPopulation';
import { withoutTownRoads } from './roadOverrides';
import { placementKey, regionKey } from './regionKeys';
import { generationValidityKeys } from './stageValidity';
import { stagesForAction } from './stageRegistry';

export const ADDED_SETTLEMENT_POPULATION = { min: 1, max: 5000000, initial: 500 } as const;

/** Records a place the user added (population, culture, position) as a custom place (`region.customPlaces`): a fixed
 * site that every later placement keeps, the automatic places being drawn around it. Returns its key. */
export function addSettlement(settings: V2Settings, world: World | undefined, place: { population: number; culture: string; position: Vec2; name?: string }): string {
  const population = Math.round(place.population);
  if (!Number.isFinite(population) || population < ADDED_SETTLEMENT_POPULATION.min || population > ADDED_SETTLEMENT_POPULATION.max) throw new Error('Invalid settlement population.');
  if (!(CULTURES as readonly string[]).includes(place.culture)) throw new Error('Unknown settlement culture.');
  if (!Number.isFinite(place.position.x) || !Number.isFinite(place.position.y)) throw new Error('Invalid settlement position.');
  const region = (settings.region ??= {}),
    custom = (region.customPlaces ??= []);
  const taken = new Set([...custom.map(p => p.key), ...(region.placement?.list ?? []).map(p => p.key), ...(world?.settlements ?? []).map(town => town.key), ...Object.keys(settings.roadOverrides?.places ?? {})]);
  let index = (world?.settlements?.length ?? 0) + 1;
  while (taken.has(`place-${index}`)) index++;
  const key = `place-${index}`,
    // Validation keeps positions strictly inside the map.
    bounds = world ? mapBounds(world) : { minX: 0, minY: 0, maxX: Infinity, maxY: Infinity };
  custom.push({
    key,
    name: place.name?.trim() ?? '',
    population,
    culture: place.culture,
    siteType: 'auto',
    sitePrefs: {},
    position: { x: Math.max(bounds.minX, Math.min(bounds.maxX - 0.01, place.position.x)), y: Math.max(bounds.minY, Math.min(bounds.maxY - 0.01, place.position.y)) },
  });
  return key;
}

function dropTownRoads(settings: V2Settings, keys: readonly string[]): void {
  const kept = withoutTownRoads(settings.roadOverrides, keys);
  if (kept) settings.roadOverrides = kept;
  else delete settings.roadOverrides;
}

/** A town the user moved becomes a custom place at its new position, with its current size and culture. */
export function keepMovedSettlement(settings: V2Settings, town: Settlement, position: Vec2): void {
  const region = (settings.region ??= {}),
    custom = (region.customPlaces ??= []);
  const spec: SettlementSpec = { key: town.key, name: town.name ?? '', population: town.population, culture: town.culture, siteType: town.archetype, sitePrefs: { ...town.options?.sitePrefs }, position: { ...position } };
  // Its recorded roads end at the old place: the router links it at the new one.
  dropTownRoads(settings, [town.key]);
  const index = custom.findIndex(p => p.key === town.key);
  if (index >= 0) custom[index] = { ...custom[index], position: { ...position } };
  else custom.push(spec);
}

/** Drops every custom place (the next placement draws all places automatically). Returns how many there were. */
export function discardCustomSettlements(settings: V2Settings): number {
  const count = settings.region?.customPlaces?.length ?? 0;
  dropTownRoads(settings, Object.keys(settings.roadOverrides?.places ?? {}));
  if (settings.region) delete settings.region.customPlaces;
  return count;
}

/** A place set down by hand, as the placement gives its own. */
export const placedByHand = (place: SettlementSpec): SettlementOutput['settlements'][number] =>
  ({
    key: place.key,
    cls: classOfPop(place.population),
    population: place.population,
    culture: place.culture,
    name: place.name,
    center: { ...place.position! },
    radius: extentRadius(place.population),
    archetype: place.siteType === 'auto' ? 'plain' : place.siteType,
    scores: { manual: true },
  }) as unknown as SettlementOutput['settlements'][number];

/** The custom place `key` added to the displayed world as it stands: the other places, their towns and the roads are
 * kept; the new place gets its own region cell and the size the placement gives that population. */
export function insertSettlement(world: World, settings: V2Settings, key: string): World {
  const spec = customPlacesOf(settings).find(p => p.key === key);
  if (!spec?.position) throw new Error('Unknown custom place.');
  const towns = world.settlements ?? [],
    center = { ...spec.position },
    radius = extentRadius(spec.population),
    region = voronoiRegions([...towns.map(town => town.center), center], world.mapSize)[towns.length],
    cls = classOfPop(spec.population);
  const place: Settlement = {
    key,
    index: towns.length,
    main: !towns.length,
    cls,
    population: spec.population,
    culture: spec.culture,
    center,
    archetype: (spec.siteType === 'auto' ? 'plain' : spec.siteType) as SiteArchetype,
    radius,
    extent: clipConvex(circle(center, radius), region),
    region,
    fixed: true,
    name: spec.name || undefined,
    detail: !towns.length ? 'main' : cls === 'farmstead' ? 'farmstead' : 'lazy',
  };
  const settlements = [...towns, place],
    debug = { ...world.debug };
  // The countryside around the towns reads their placement; a map that only had roads has none yet.
  const regional = debug.v2RustRegion as { placement?: SettlementOutput } | undefined;
  if (towns.length && regional?.placement) debug.v2RustRegion = { ...regional, placement: { ...regional.placement, settlements: [...regional.placement.settlements.filter(other => other.key !== key), placedByHand(spec)] } };
  if (!towns.length) debug.v2RustRegion = { ...(debug.v2RustRegion as object), placement: { settlements: [placedByHand(spec)], activities: [], warnings: [], requested: 1, usableKm2: 0, ms: 0 } satisfies SettlementOutput };
  return { ...world, debug, settlements, stats: { ...world.stats, [`v2.population:${key}`]: spec.population, [`v2.culture:${key}`]: spec.culture, settlements: settlements.length, 'v2.regionPopulation': settlements.reduce((n, p) => n + p.population, 0) } };
}

/** The place `key` leaves the recipe and the displayed world; the other places, their towns, the land and the roads stay.
 * The first place left takes over from a main town removed; with none left, the map waits for its first town again. */
export function withoutSettlement(world: World, settings: V2Settings, key: string): World {
  if (settings.region?.customPlaces) settings.region.customPlaces = settings.region.customPlaces.filter(place => place.key !== key);
  if (!settings.region?.customPlaces?.length) delete settings.region?.customPlaces;
  if (settings.region?.placement?.list) settings.region.placement.list = settings.region.placement.list.filter(place => place.key !== key);
  delete settings.local[key];
  if (settings.urban?.local) delete settings.urban.local[key];
  const removed = world.settlements?.find(place => place.key === key),
    own = `:${key}`,
    stats = Object.fromEntries(Object.entries(world.stats).filter(([name]) => !name.endsWith(own))),
    debug = { ...world.debug },
    cities = { ...(debug.v2RustCities as Record<string, unknown> | undefined) },
    bridges = { ...(debug.v2TownBridges as Record<string, NonNullable<World['bridges']>> | undefined) };
  delete cities[key];
  delete bridges[key];
  debug.v2RustCities = cities;
  debug.v2TownBridges = bridges;
  const settlements = (world.settlements ?? []).filter(place => place.key !== key),
    next: World = {
      ...world,
      debug,
      stats: { ...stats, settlements: settlements.length, 'v2.regionPopulation': settlements.reduce((n, place) => n + place.population, 0) },
      settlements,
      bridges: [...((debug.v2BaseBridges as World['bridges']) ?? []), ...Object.values(bridges).flat()],
      names: world.names && {
        ...world.names,
        entries: world.names.entries.filter(entry => !(removed?.main && entry.id.startsWith('urban:main:')) && !entry.id.startsWith(`urban:${encodeURIComponent(key)}:`) && entry.id !== `settlement:${key}` && entry.sub !== `settlement:${key}`),
      },
    };
  const region = debug.v2RustRegion as { placement?: SettlementOutput } | undefined;
  if (region?.placement) debug.v2RustRegion = { ...region, placement: { ...region.placement, settlements: region.placement.settlements.filter(place => place.key !== key) } };
  if (!removed?.main) return next;
  delete next.urban;
  if (!settlements.length) {
    delete next.site;
    next.stats['v2.stage'] = 'region';
    return next;
  }
  const main = { ...settlements[0], main: true, detail: 'main' as const };
  settlements[0] = main;
  if (main.urban) next.urban = main.urban;
  if (world.site) next.site = { ...world.site, center: { ...main.center }, archetype: main.archetype, reserveRadius: main.radius };
  return next;
}

/** After a direct placement edit, the world matches the edited recipe: its placement keys and the validity of the
 * placement (and of its roads when `roads`) and of the towns already built are recorded again, so no stage is rerun. */
export function acceptPlacementEdit(world: World, settings: V2Settings, roads: boolean): World {
  const stats: World['stats'] = { ...world.stats, 'v2.planKey': regionKey(settings), 'v2.placementKey': placementKey(settings) },
    next = { ...world, stats };
  const keys = generationValidityKeys(settings, next),
    roadStages = new Set(stagesForAction('roads'));
  for (const stage of stagesForAction('region')) {
    const key = keys.get(stage);
    if (key !== undefined && (roads || !roadStages.has(stage))) stats[`v2.valid:${stage}`] = key;
  }
  const towns = new Map<string, Map<string, string>>();
  for (const name of Object.keys(stats)) {
    const match = /^v2\.valid:(city-[a-z-]+):(.+)$/.exec(name);
    if (!match) continue;
    if (!towns.has(match[2])) towns.set(match[2], generationValidityKeys(settings, next, match[2]));
    const key = towns.get(match[2])!.get(match[1]);
    if (key !== undefined) stats[name] = key;
  }
  return next;
}
