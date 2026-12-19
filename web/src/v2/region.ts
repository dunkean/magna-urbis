import type { World, Settlement, Options, SiteArchetype, SiteLayer } from '../gen/types';
import type { SettlementOutput, RoadOutput, SettlementRaster, RoadSite } from '../../../rust/bridge/settlements';
import { CAVE_ROCK_DEPTH } from '../../../rust/bridge/settlements';
import { roadSitesOf } from '../../../rust/bridge/roadSites';
import type { TerrainData } from '../../../rust/bridge/terrain';
import { Rng } from '../gen/core/rng';
import { chooseSiteRust } from '../../../rust/bridge/siteNative';
import { sizeForPop } from '../gen/options';
import { circle, clipConvex, voronoiRegions } from '../gen/settlements/planner';
import { effectiveRegion, validateRegionSettings } from './regionSettings';
import { REGIONAL_EXIT_CLASSES } from './regionalExits';
import { replayRegionalRoads, type RoadPiece } from './roadOverrides';
import { replaceRoadPieces } from './networkEdits';
import type { V2Settings, ProgressCallback } from './contracts';
import type { SettlementEngine } from '../../../rust/bridge/settlementEngine';
import { loopbackServer } from './platform';
import { sampleGrid } from '../gen/core/grid';
import { stepSeed } from '../../../rust/bridge/generationSeed';
import { effectiveTerrainSettings } from './terrainSettings';
import { inMap, mapBounds } from './mapDimensions';
import type { ResourcePayload, ResourceSoilPayload } from '../../../rust/bridge/resources';
import { chooseIsolatedSites, regionalPopulation } from './regionalPopulation';
import { engineIdentityOf, retryNativeStage } from './runtimeChoices';
import { captureRequest, capturingRequests } from './requestCapture';
import { anchoredFmgBurg, clipFmgRoadOverrides, fmgBurgNeedsRelocation, planFmgBurgAccess } from './externalCity/fmgBurgSite';
import { routeFmgRoadGuides } from './externalCity/fmgRoadRouting';
import { runRoadWaypoints } from './roadRoute';

export interface RustRegionSnapshot {
  placement?: SettlementOutput;
  roads: RoadOutput | null;
}
let retainedEngine: { runtimeKey: string; terrainKey: string; engine: SettlementEngine } | undefined;
/** Routing resolution controls sampling, not the information content of an imported coarse heightmap. */
export function resampleRegionalRaster(source: SettlementRaster, n: number): SettlementRaster {
  if (source.n === n) return source;
  const width = source.width,
    cell = width / n,
    data = (values: Float32Array) => ({ w: source.n, h: source.n, cell: width / source.n, data: values });
  const height = new Float32Array(n * n),
    waterLevel = height.slice(),
    riverWidth = height.slice(),
    water = new Uint8Array(n * n),
    riverIds = new Int32Array(n * n);
  const rock = source.rock && new Uint8Array(n * n);
  const h = data(source.height),
    levels = data(source.waterLevel);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x,
        wx = (x + 0.5) * cell,
        wy = (y + 0.5) * cell;
      const j = Math.min(source.n - 1, Math.floor(((y + 0.5) * source.n) / n)) * source.n + Math.min(source.n - 1, Math.floor(((x + 0.5) * source.n) / n));
      height[i] = sampleGrid(h, wx, wy);
      if (rock) rock[i] = source.rock![j];
      // A rock cell carries a depth marker, never a lake level to interpolate across its wall.
      waterLevel[i] = rock?.[i] ? height[i] - CAVE_ROCK_DEPTH : source.rock ? source.waterLevel[j] : sampleGrid(levels, wx, wy);
      water[i] = source.water[j];
      riverIds[i] = source.riverIds[j];
      riverWidth[i] = source.riverWidth[j];
    }
  return { ...source, n, height, waterLevel, riverWidth, water, riverIds, rock };
}
async function regionalRaster(world: World, resolution: number, settings: V2Settings): Promise<SettlementRaster> {
  const native = (world.terrain as typeof world.terrain & { v2NativeTerrain?: TerrainData }).v2NativeTerrain;
  const raster = native ? (await import('../../../rust/bridge/settlements')).settlementRaster(native, resolution) : (await import('./rustUrban')).rustSettlementRaster(world);
  // Resource-model inputs (Rust `resources::RegionInput`): geology, soil, potentials and activity anchors derive from them.
  const effective = effectiveTerrainSettings(settings, world.mapSize),
    climate = effective.climateValues!;
  raster.region ??= { seed: settings.options.seed, temperature: climate.temperature, precipitation: climate.precipitation, biome: effective.climateZone ?? 'temperate', x: native?.x ?? 0, y: native?.y ?? 0 };
  return resampleRegionalRaster(raster, resolution);
}
const runtimeOf = (settings: V2Settings) => ({ profile: settings.runtime?.backend === 'native' ? 'local' : 'web', server: settings.runtime?.backend === 'native' ? loopbackServer(settings.runtime.localServer ?? 'http://127.0.0.1:8791') : 'http://127.0.0.1:8791' }) as const;
/** `engine`: the engine build (engineIdentityOf): a rebuilt or restarted-as-new engine gets a new handle and the raster again. */
async function engineFor(runtime: ReturnType<typeof runtimeOf>, engine: string): Promise<NonNullable<typeof retainedEngine>> {
  const runtimeKey = JSON.stringify([runtime, engine]);
  if (!retainedEngine || retainedEngine.runtimeKey !== runtimeKey) {
    retainedEngine?.engine.dispose?.();
    retainedEngine = undefined;
    retainedEngine = { runtimeKey, terrainKey: '', engine: await (await import('../../../rust/bridge/settlementEngine')).createSettlementEngine(runtime) };
  }
  return retainedEngine;
}
/** Compact resource payload of the retained terrain (view layers, rural soil): once per terrain, undefined without a Rust region. */
let retainedResources: { key: string; payload: ResourcePayload } | undefined;
let retainedSoil: { key: string; payload: ResourceSoilPayload } | undefined;
function resourceTerrainKey(world: World, settings: V2Settings): string {
  return JSON.stringify([world.stats['v2.terrainKey'] ?? null, world.stats['v2.waterEditRevision'] ?? 0, world.mapSize, effectiveRegion(settings).resolution]);
}
function resourceKey(terrainKey: string, settings: V2Settings): string {
  return JSON.stringify([runtimeOf(settings), engineIdentityOf(settings), terrainKey, settings.options.seed]);
}
/** Read the matching regional soil payload without starting the resource model. */
export function cachedRegionSoil(world: World, settings: V2Settings): ResourceSoilPayload | undefined {
  const key = resourceKey(resourceTerrainKey(world, settings), settings);
  if (retainedSoil?.key === key) return retainedSoil.payload;
  return retainedResources?.key === key ? retainedResources.payload : undefined;
}
export async function regionResources(world: World, settings: V2Settings): Promise<ResourcePayload | undefined> {
  if (!settings.runtime?.backend || settings.runtime.backend === 'typescript') return undefined;
  const { resolution } = effectiveRegion(settings),
    runtime = runtimeOf(settings);
  const identity = engineIdentityOf(settings),
    terrainKey = resourceTerrainKey(world, settings),
    key = resourceKey(terrainKey, settings);
  if (retainedResources?.key === key) return retainedResources.payload;
  const engine = await engineFor(runtime, identity);
  const raster = engine.terrainKey === terrainKey && world.stats['v2.terrainKey'] !== undefined ? undefined : await regionalRaster(world, resolution, settings);
  const response = await engine.engine.run({ id: 1, seed: stepSeed(settings.options.seed, 'settle-sites'), ...(raster ? { raster } : {}), roads: null, resources: true, runtime });
  // A failed run may leave the engine without this terrain: the next run sends the raster again.
  if ('error' in response) {
    engine.terrainKey = '';
    throw new Error(response.error);
  }
  engine.terrainKey = terrainKey;
  if (!response.resources) throw new Error('The engine returned no resource payload.');
  retainedResources = { key, payload: response.resources };
  return response.resources;
}
/** Main-town site fields (a whole-map Rust request) still in flight while the town stages run: see planRustRegion `deferSite`. */
let pendingSite: { token: string; site: Promise<SiteLayer> } | undefined;
const siteToken = (world: World): string => {
  const main = world.settlements?.find(s => s.main);
  return `${world.seed}|${main?.key}|${main?.center.x},${main?.center.y}|${world.stats['v2.terrainKey']}`;
};
/** Install the deferred site of this world (no-op when its site was chosen in planRustRegion). */
export async function settleRegionSite(world: World): Promise<void> {
  const pending = pendingSite;
  if (!pending) return;
  pendingSite = undefined;
  if (pending.token === siteToken(world)) world.site = await pending.site;
}
export async function planRustRegion(world: World, settings: V2Settings, onProgress?: ProgressCallback, roadsOnly = false, deferSite = false): Promise<World> {
  pendingSite = undefined;
  const t0 = performance.now(),
    { placement, roads: requested, resolution } = effectiveRegion(settings);
  validateRegionSettings({ placement: roadsOnly ? undefined : placement, roads: requested, resolution }, world.mapSize);
  const dimensions = world.options.mapDimensions;
  if (dimensions) placement.mapDimensions = [dimensions.width, dimensions.height];
  // The recipe already counts drawn/deleted boundary entries. Route the automatic share once.
  let edits = clipFmgRoadOverrides(world.terrain, settings.roadOverrides);
  let roads = requested;
  if (requested && edits?.exits) {
    const exits = { ...requested.exits };
    for (const { report, present } of Object.values(edits.exits)) {
      const cls = report.requested === 'trail' ? 'track' : report.requested;
      exits[cls] += present ? -1 : 1;
    }
    let remaining = 16;
    for (const cls of REGIONAL_EXIT_CLASSES) {
      exits[cls] = Math.min(remaining, Math.max(0, exits[cls]));
      remaining -= exits[cls];
    }
    roads = edits.fromDisabled && remaining === 16 ? null : { ...requested, exits };
  }
  const populationPlan = regionalPopulation(settings);
  if (!roadsOnly && placement.mode === 'list' && !placement.list.length) {
    world.settlements = [];
    world.roads = [];
    world.bridges = [];
    world.debug = { ...world.debug, v2RustRegion: { placement: { settlements: [], activities: [], warnings: [], requested: 0, usableKm2: 0, ms: 0 }, roads: null } satisfies RustRegionSnapshot };
    if (edits) Object.assign(world, replayRegionalRoads(world, edits));
    Object.assign(world.stats, { 'v2.stage': 'region', settlements: 0, 'settlements.requested': 0, 'v2.regionPopulation': 0, 'v2.requestedRegionPopulation': populationPlan.population });
    return world;
  }
  const runtime = runtimeOf(settings);
  const fmgBurg = anchoredFmgBurg(settings, placement);
  const walledFmg = fmgBurg && ['single', 'double', 'yes'].includes(settings.local.main?.walls ?? settings.options.walls);
  onProgress?.({ stage: roadsOnly ? 'roads' : 'sites', label: roadsOnly ? 'Routing roads between retained sites…' : 'Rust · placing the towns, then the villages around them…', completed: 0, total: 4 });
  if (roadsOnly && !world.settlements?.length) throw new Error('Place settlements before routing their roads.');
  const terrainKey = resourceTerrainKey(world, settings),
    soilKey = resourceKey(terrainKey, settings);
  const engine = await engineFor(runtime, engineIdentityOf(settings));
  // The worker serializes requests. A route-only change reuses both the sampled raster and the native/WASM handle.
  const raster = engine.terrainKey === terrainKey && world.stats['v2.terrainKey'] !== undefined ? undefined : await regionalRaster(world, resolution, settings);
  const placeSeed = stepSeed(settings.options.seed, 'settle-sites'),
    roadSeed = stepSeed(settings.options.seed, 'settle-roads');
  // Reroute: the retained settlements, then the retained activity sites' access points.
  const retainedPlacement = (world.debug?.v2RustRegion as RustRegionSnapshot | undefined)?.placement;
  const sites: RoadSite[] | undefined = roadsOnly
    ? [...world.settlements!.map(s => ({ key: s.key, population: s.population, culture: s.culture, center: s.center, radius: s.radius })), ...roadSitesOf({ settlements: [], warnings: [], requested: 0, usableKm2: 0, ms: 0, activities: retainedPlacement?.activities })]
    : undefined;
  // A failed run may leave the engine without this terrain: the next run sends the raster again.
  const failed = (error: string): Error => {
    engine.terrainKey = '';
    return new Error(error);
  };
  const sent = { seed: roadsOnly ? roadSeed : placeSeed, ...(sites ? { sites } : { place: placement, soil: retainedSoil?.key !== soilKey && retainedResources?.key !== soilKey }), roads: sites ? roads : null };
  const captured = capturingRequests() ? (raster ?? (await regionalRaster(world, resolution, settings))) : undefined;
  let access: RoadPiece[] = [];
  const fmgRoadWarnings: string[] = [];
  const roadsForSites = async (sites: RoadSite[]) => {
    const anchor = fmgBurg?.position;
    const town = anchor && sites.find(s => s.key === 'main');
    if (!roads || !town || !anchor || Object.hasOwn(edits?.routes ?? {}, 'draw:burg-access')) return roads;
    const moved = town.center.x !== anchor.x || town.center.y !== anchor.y;
    const connector = { ...roads, exits: { highway: 0, main: 0, local: 0, track: 0 }, density: 0, activityAccess: false, networkNodes: false };
    if (Object.keys(edits?.routes ?? {}).some(source => source.startsWith('draw:fmg-'))) {
      const roadRaster = raster ?? (await regionalRaster(world, resolution, settings));
      const fitted = await routeFmgRoadGuides(world, town, anchor, settings.roadOverrides, resolution, (points, cls) => runRoadWaypoints(engine.engine, roadRaster, connector, roadSeed, town.culture, points, runtime, cls, false), roadSeed);
      edits = fitted.edits;
      world.stats['fmg.routedRoads'] = fitted.routed;
      fmgRoadWarnings.push(...fitted.warnings);
    }
    const plan = await planFmgBurgAccess(world, town, edits?.routes ?? {}, resolution, !!walledFmg, moved, async sites => {
      const request = { seed: roadSeed, sites, roads: connector };
      captureRequest('roads', town.key, request, captured);
      const routed = await engine.engine.run({ id: 4, ...request, runtime });
      if ('error' in routed) throw failed(routed.error);
      return routed.roads;
    });
    access = plan.pieces;
    return walledFmg && !plan.reachesFrame && !edits?.exits && !Object.values(roads.exits).some(Boolean) ? { ...roads, exits: { ...roads.exits, local: 1 } } : roads;
  };
  captureRequest(roadsOnly ? 'roads' : 'sites', undefined, sent, captured);
  let response = await engine.engine.run({ id: 1, ...sent, ...(raster ? { raster } : {}), runtime });
  if ('error' in response) throw failed(response.error);
  if (sites) {
    const next = await roadsForSites(sites);
    if (next !== roads) {
      const request = { seed: roadSeed, sites, roads: next };
      captureRequest('roads', undefined, request, captured);
      const routed = await engine.engine.run({ id: 3, ...request, runtime });
      if ('error' in routed) throw failed(routed.error);
      response = routed;
    }
  } else {
    if (response.soil) retainedSoil = { key: soilKey, payload: response.soil };
    let placed = response.settlements;
    if (!placed) throw new Error('Missing retained settlement placement.');
    if (fmgBurg && fmgBurgNeedsRelocation(placed, fmgBurg)) {
      const unpinned = { ...placement, list: placement.list.map(place => (place === fmgBurg ? { ...place, position: undefined } : place)) };
      const retry = { seed: placeSeed, place: unpinned, roads: null };
      captureRequest('sites', undefined, retry, captured);
      const alternate = await engine.engine.run({ id: 2, ...retry, runtime });
      if ('error' in alternate) throw failed(alternate.error);
      if (!alternate.settlements?.settlements.some(s => s.key === fmgBurg.key && s.population === fmgBurg.population)) {
        throw new Error('No site on this map can hold the FMG burg at its imported population.');
      }
      placed = alternate.settlements;
    }
    placed.activities = chooseIsolatedSites(placed.activities ?? [], populationPlan.isolatedCount, settings.options.seed);
    // One routing request, in two phases (Rust `roads::plan`): the towns are linked among themselves, then the villages,
    // hamlets and farms join that network. Placement already drew the largest places first, so no village moved a town.
    onProgress?.({ stage: 'roads', label: 'Rust · roads between the towns, then to the villages…', completed: 1, total: 4 });
    const roadSites = roadSitesOf(placed);
    const routes = { seed: roadSeed, sites: roadSites, roads: await roadsForSites(roadSites) };
    captureRequest('roads', undefined, routes, captured);
    const routed = await engine.engine.run({ id: 3, ...routes, runtime });
    if ('error' in routed) throw failed(routed.error);
    response = { ...routed, settlements: placed };
  }
  if (!roadsOnly && response.settlements) response.settlements.activities = chooseIsolatedSites(response.settlements.activities ?? [], populationPlan.isolatedCount, settings.options.seed);
  engine.terrainKey = terrainKey;
  const output = roadsOnly ? retainedPlacement : response.settlements;
  if (response.roads?.nodes)
    response.roads.nodes = chooseIsolatedSites(
      response.roads.nodes.filter(node => inMap(world, node)),
      Math.max(0, populationPlan.isolatedCount - (output?.activities?.length ?? 0)),
      settings.options.seed,
    );
  if (!roadsOnly) {
    if (!output?.settlements.length) throw new Error('No settlement can be placed with this recipe. Adjust the constraints or use a manual list.');
    const regions = voronoiRegions(
      output.settlements.map(s => s.center),
      world.mapSize,
    );
    if (dimensions) {
      const { minX, minY, maxX, maxY } = mapBounds(world);
      const frame = [
        { x: minX, y: minY },
        { x: maxX, y: minY },
        { x: maxX, y: maxY },
        { x: minX, y: maxY },
      ];
      for (let i = 0; i < regions.length; i++) regions[i] = clipConvex(regions[i], frame);
    }
    world.settlements = output.settlements.map((s, index): Settlement => ({
      key: s.key,
      index,
      main: index === 0,
      cls: s.cls as Settlement['cls'],
      population: s.population,
      culture: s.culture,
      center: s.center,
      archetype: s.archetype as SiteArchetype,
      radius: s.radius,
      extent: clipConvex(circle(s.center, s.radius), regions[index]),
      region: regions[index],
      // FMG's roads are connected to the centre selected above. Even when an unsuitable source pin needed
      // another placement, the urban stage must keep that final foundation instead of moving it a second time.
      fixed: s.scores.manual || fmgBurg?.key === s.key,
      name: s.name || undefined,
      detail: index === 0 ? 'main' : s.cls === 'farmstead' ? 'farmstead' : 'lazy',
    }));
    const main = world.settlements[0],
      opts: Options = { ...settings.options, ...settings.local[main.key], population: main.population, culture: main.culture, size: sizeForPop(main.population), center: main.center, siteType: main.archetype, mapSize: world.mapSize };
    // Native placement owns the site and land use computes its own fields: only the display planes (dWater, hab) are requested.
    const site = retryNativeStage(
      settings,
      effective => chooseSiteRust(world.terrain, opts, world.mapSize, new Rng('magna-urbis:' + world.seed), runtimeOf(effective), true),
      (_effective, note) => onProgress?.({ stage: 'runtime-fallback', label: note, completed: 0, total: 0 }),
    ).then(site => {
      site.center = { ...main.center };
      site.archetype = main.archetype;
      site.reserveRadius = main.radius;
      return site;
    });
    if (deferSite && runtime.profile === 'local' && (settings.urban?.backend ?? settings.runtime?.backend) !== 'typescript') {
      // The native engine answers it on its own connection while the town stages run; finishTowns installs it.
      site.catch(() => undefined);
      pendingSite = { token: siteToken(world), site };
      world.site = { center: { ...main.center }, archetype: main.archetype, reserveRadius: main.radius, offers: {} } as unknown as SiteLayer;
    } else world.site = await site;
    for (const s of world.settlements) {
      world.stats['v2.population:' + s.key] = s.population;
      world.stats['v2.culture:' + s.key] = s.culture;
    }
  }
  onProgress?.({ stage: roadsOnly ? 'roads' : 'villages', label: 'Rust · projecting regional routes and crossings…', completed: 2, total: 4 });
  // Crossings are measured on routing cells: snap them once onto the drawn water, for every display and the towns.
  const drawnWater = (world.terrain as typeof world.terrain & { v2NativeTerrain?: TerrainData }).v2NativeTerrain?.water;
  if (response.roads && drawnWater) {
    const [{ drawnRiverClearance }, { snapRoadCrossings }] = await Promise.all([import('../ui/vectorWaterRender'), import('../render/cityBridges')]);
    response.roads = { ...response.roads, segments: snapRoadCrossings(response.roads.segments, drawnRiverClearance(drawnWater), (1.5 * world.mapSize) / resolution) };
  }
  world.roads = (response.roads?.segments ?? []).map(s => ({ path: s.path, width: s.width, kind: s.class === 'highway' || s.class === 'main' ? 'major' : s.class === 'local' ? 'minor' : 'track' }));
  world.bridges = (response.roads?.segments ?? []).flatMap(s => s.crossings.filter(c => c.kind === 'bridge').map(c => ({ a: c.path[0], b: c.path[c.path.length - 1], width: s.width })));
  world.debug = { ...world.debug, v2RustRegion: { placement: output, roads: response.roads } satisfies RustRegionSnapshot, v2BaseBridges: structuredClone(world.bridges), v2TownBridges: {} };
  if (edits) Object.assign(world, replayRegionalRoads(world, edits));
  if (access.length)
    Object.assign(
      world,
      replaceRoadPieces(
        world,
        [],
        access.map(piece => ({ ...piece, source: 'draw:burg-access' })),
      ),
    );
  delete world.stats['fmg.burgRelocation'];
  const main = fmgBurg && world.settlements?.find(site => site.key === fmgBurg.key);
  if (fmgBurg?.position && main && (main.center.x !== fmgBurg.position.x || main.center.y !== fmgBurg.position.y)) {
    world.stats['fmg.burgRelocation'] = Math.hypot(main.center.x - fmgBurg.position.x, main.center.y - fmgBurg.position.y);
  }
  // Dug road tunnels join the natural ones: the names and the 2D tunnel strokes read them there (replaced on every run).
  const caverns = world.terrain.caverns;
  if (caverns) {
    const dug = ((world.debug.v2RustRegion as RustRegionSnapshot).roads?.segments ?? []).flatMap(s => (s.tunnels ?? []).filter(t => t.path.length >= 2).map(t => ({ kind: 'dug' as const, path: t.path, halfWidth: s.width / 2 + 1 })));
    const tunnels = [...(caverns.tunnels ?? []).filter(t => t.kind !== 'dug'), ...dug];
    if (tunnels.length) caverns.tunnels = tunnels;
    else delete caverns.tunnels;
  }
  const warnings = [...(output?.warnings ?? []), ...(response.roads?.warnings ?? []), ...fmgRoadWarnings];
  Object.assign(world.stats, { 'v2.regionPopulation': world.settlements?.reduce((n, p) => n + p.population, 0) ?? 0, 'v2.requestedRegionPopulation': populationPlan.population, 'v2.requestedIsolatedSites': populationPlan.isolatedCount });
  Object.assign(world.stats, {
    'v2.stage': 'region',
    'v2.regionBackend': runtime.profile === 'local' ? 'rust-native-cpu' : 'rust-wasm-cpu',
    'v2.regionalRoads': world.roads.length,
    'v2.baseBridges': world.bridges.length,
    'v2.unreachable': response.roads?.unreachable.length ?? 0,
    settlements: world.settlements!.length,
    'settlements.requested': output?.requested ?? world.stats['settlements.requested'] ?? world.settlements!.length,
    'settlements.warning': warnings.join(' | '),
    'ms.region': Math.round(performance.now() - t0),
  });
  onProgress?.({ stage: 'network', label: 'Regional settlements and roads ready', completed: 4, total: 4 });
  return world;
}
