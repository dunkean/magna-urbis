import { cityNamedSite } from '../render/cityGeneration';
import { defaultCityLayoutConfig as defaultLayoutConfig } from '../render/cityGeneration';
import polygonClipping from 'polygon-clipping';
import { springPoints } from '../../../rust/bridge/urbanGeography';
import type { World, UrbanLayer, UrbanBuilding, PolyH, UrbanZone, StreetRole, Options } from '../gen/types';
import type { Claim, Layout, Partition, UrbanResponse, Street, UrbanEngine } from '../../../rust/bridge/urban';
import { nameNeighbourWarning, neighbourClaimsOf, neighbourFingerprint, townPopulationAndRadius } from './townNeighbours';
import type { LayoutConfig, ParcelConfig } from '../../../rust/bridge/urbanConfig';
import { defaultParcelConfig, normalizeLayoutConfig, normalizeParcelConfig } from '../../../rust/bridge/urbanConfig';
import { CAVE_ROCK_DEPTH, settlementRaster, type SettlementRaster, type SettlementRegion } from '../../../rust/bridge/settlements';
import { effectiveTerrainSettings } from './terrainSettings';
import { cityRasterSide, citySiteArchetypes, cityFixedSites, cityTownRoads } from '../render/cityGeneration';
import type { RustRegionSnapshot } from './region';
import type { PlacementBatch, PlacementRequest, PlacementBatchSettings } from '../../../rust/bridge/urbanArchitecture';
import type { HouseConfig } from '../../../rust/bridge/housesContract';
import { carryUrbanOpenDeficits } from '../../../rust/bridge/urbanOpenDeficits';
import type { V2Settings, V2TownStage, ProgressCallback, V2Progress, V2UrbanControls, V2UrbanSettings } from './contracts';
import { forCellsNearPolyline } from '../gen/core/field';
import { layoutFortification } from '../gen/options';
import { differenceS } from '../gen/geo/bool';
import { ribbon } from '../gen/geo/offset';
import { pointInRing } from '../gen/geo/poly';
import { streetSeedConfig, urbanSeed } from './urbanSeeds';
import { engineIdentityOf } from './runtimeChoices';
import type { CityGroundRaster } from '../render/cityGround';
import { cityArchitectureOf } from '../render/cityContract';
import { siteVisualScene, type CityPlacementRequest } from '../ui/urbanSilhouettes';
import { projectUrbanSite, type UrbanSiteVisual } from '../ui/urbanSiteStore';
import type { UrbanBuildingSiteQuery } from '../../../rust/bridge/urbanBuildingSite';
import { partitionsFromPack } from '../../../rust/bridge/urbanParcelPack';
import { geometryConfigs, localArchitectureSettings, scopedHouseEdit, siteQuarter, siteBlock, applyHouseEdit, refusedUse, requireHouseEditSuccess, isMassingEdit, massingEditApplied } from '../../../rust/bridge/urbanHouseEdits';
import { urbanParentControls } from './generationEdits';
import { runtimeBlockEdits, partitionLayout } from '../../../rust/bridge/urbanBlockEdits';
import { replayUrbanRoadEdits, type UrbanStreetEdit, type UrbanRoadSources, type RoadChanges } from './urbanRoadEditing';
import { roadBlockScope } from './urbanRoadBlocks';
import { rasterizeSea } from './terrainProjection';
import { captureRequest, capturingRequests } from './requestCapture';
import { extentRadius } from '../gen/settlements/planner';
import { fingerprintBytes } from './terrainFingerprint';
import { GROWTH_ENGINE_ERROR, GROWTH_IMPORTED_ERROR, GROWTH_INDEXED_EDITS_ERROR, GROWTH_POPULATION_ERROR, GROWTH_STREET_SEED_ERROR, validTownGrowth } from './townGrowth';
import { destinationSketch, type TownSketch } from './townPreview';
import { planWithEvents, datedParcelUses } from './townEvents';
import { historyAt, rememberOrigin, timelineAnchor, type TownMilestone } from './townTimeline';

type TownGrowthSource = NonNullable<LayoutConfig['growthBase']> & { key: string; digest: string; bytes?: number; steps?: TownMilestone[]; destination?: TownSketch };

export interface RustTownSnapshot {
  backend: 'rust-wasm-cpu' | 'rust-native-cpu';
  stage: V2TownStage;
  layoutKey: string;
  compositionKey?: string;
  compositionLayouts?: Layout[];
  /** Immutable historical origin, stored separately from the active layouts and portable across engine sessions. */
  growthSource?: TownGrowthSource;
  declineCounts?: import('./townDecline').TownDeclineState['counts'];
  parcelKey?: string;
  /** `parcelKey` without the parcel/block overrides, and the runtime overrides the retained cadastre applied: an
   * block override change regenerates just the blocks it touches (`scopedBlockEdit`). */
  parcelBaseKey?: string;
  parcelEdits?: ParcelConfig['overrides'];
  programmeKey?: string;
  /** Architecture settings the retained sites were generated with: a scoped change regenerates only its sites' blocks. */
  siteProfile?: PlacementBatchSettings;
  /** Late quarter fields (`splitQuarterEdits`) the retained cadastre was cut with (zones) and the retained sites were
   * generated with (house settings): a change of one quarter's value regenerates that quarter's blocks only. */
  quarterZones?: Record<string, unknown>;
  siteQuarterHouses?: Record<string, unknown>;
  /** City-volume building seeds (house rerolls) the retained sites were generated with, by site id (`siteSeedsOf`). */
  siteSeeds?: Record<string, string>;
  /** Local edits this snapshot was generated with: the next local edit keeps everything outside its target (`urbanEditMerge`). */
  editState?: import('./urbanEditMerge').TownEditState;
  requestKey?: string;
  siteBaseKey?: string;
  buildingKey?: string;
  /** Reconciled native programme evidence for this exact retained house scene. */
  capacityKey?: string;
  /** Compact capacity facts and programme signature `partitions` were reconciled from (`urbanCapacityDelta`): data, so
   * it survives clones, worker transfers and the local-edit merge; a programme that no longer matches ignores it. */
  capacityBasis?: import('./urbanCapacityDelta').CapacityBasis;
  layouts: Layout[];
  /** Surveyed streets and the cadastral area served by them. Reruns retain this source plan. */
  importedLayout?: Layout;
  /** Persistent manual streets, replayed before cadastral/building generation. */
  streetEdits?: UrbanStreetEdit[];
  roadSources?: UrbanRoadSources[];
  pendingRoadChanges?: RoadChanges;
  partitions?: Partition[];
  cadastralPartitions?: Partition[];
  programmePartitions?: Partition[];
  /** Complete placement requests: only for the houses crate (compact/detailed architecture); the city volumes need none. */
  requests?: PlacementRequest[];
  /** Display projection of the building sites (drawn surface, function, programme, entrance) in site order. */
  sites?: UrbanSiteVisual[];
  /** Native descriptor to read one complete site by offset/id while the engine retains this snapshot. */
  siteQuery?: UrbanBuildingSiteQuery;
  scene?: PlacementBatch;
  houseSettingsKey?: string;
  houseOverrides?: Record<string, Partial<HouseConfig>>;
  /** Earlier hand-made house changes and given uses this plan could not carry: their lots keep the buildings of the plan. */
  unkeptEdits?: string[];
  lastBuildingRequests?: number;
  houseBaseline?: { key: string; originals: Record<string, Pick<PlacementBatch, 'buildings' | 'refusals' | 'open_spaces'> & { parcelId: string }> };
  /** Projection indexes refer to the actual native placement ids, not an invented TS house recipe. */
  buildingIds: string[];
  warnings: string[];
  /** Wall time (ms) of each stage request of the run that made this snapshot (quarters, parcels, programme, buildingSites,
   * builtCapacity, siteProjection, townProjection); a stage reused from the previous snapshot has none. */
  timings?: Record<string, number>;
}
export interface RustTownResult {
  urban: UrbanLayer;
  snapshot: RustTownSnapshot;
  stats: Record<string, string | number>;
}
/** `layouts`/`partitions`: the products the native engine session holds (the last quarters, parcels or programme reply),
 * by identity; a later stage that reads exactly these sends their handle instead of re-uploading the geometry. `cut`: the
 * layouts those parcels were cut from, which a quarter edit finishes in the page and uploads: they are not the last quarters reply. */
const engines = new Map<string, { build: string; engine: Promise<UrbanEngine>; terrainKey?: string; priming?: Promise<void>; layouts?: Layout[]; cut?: Layout[]; partitions?: Partition[]; source?: import('../../../rust/bridge/urban').UrbanSourceHandle }>();
interface RasterCacheEntry {
  width: number;
  cell: number;
  height: World['terrain']['height']['data'];
  water: World['terrain']['water'];
  filled: World['terrain']['filled'];
  seaLevel: number;
  physical?: Float32Array;
  physicalFloor?: number;
  physicalInterpolation?: 'bspline';
  coastline: World['terrain']['coastline'];
  islands: World['terrain']['islands'];
  lakes: World['terrain']['lakes'];
  rivers: { path: World['terrain']['rivers'][number]['path']; width: World['terrain']['rivers'][number]['width']; id: number | undefined }[];
  raster: SettlementRaster;
}
/** Parcels kept only engine-side (`reply: 'handle'`): a unique empty marker per reply, never uploaded. */
const heldPartitions = new WeakSet<Partition[]>();
/** WASM: complete requests of a site projection, kept in the urban worker and never sent to the page. */
const wasmSiteRequests = new WeakMap<UrbanSiteVisual[], PlacementRequest[]>();
type SiteResponse = UrbanResponse & { sites?: UrbanSiteVisual[]; siteQuery?: UrbanBuildingSiteQuery };
const physicalRasters = new WeakMap<World['terrain']['height'], RasterCacheEntry>();
/** Native stage products are immutable. Transitions replace only changed
 * containers; old snapshots, geometry and compressed plans remain exact. */
export function cloneRustTownSnapshot(snapshot: RustTownSnapshot): RustTownSnapshot {
  return { ...snapshot };
}

function merge<T>(...sources: unknown[]): T {
  const out: Record<string, unknown> = {};
  for (const source of sources)
    if (source && typeof source === 'object')
      for (const [key, value] of Object.entries(source)) {
        out[key] = value && typeof value === 'object' && !Array.isArray(value) && !ArrayBuffer.isView(value) ? merge(out[key], value) : value;
      }
  return out as T;
}
function fingerprint(value: unknown): string {
  return JSON.stringify(value, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map(key => [key, value[key]]),
        )
      : value,
  );
}
const roadFingerprints = new WeakMap<Street[], string>();
/** Roads are immutable regional products: digested once. A town keeps about ten keys built from this one, so the roads
 * of a large region written out in full weighed several megabytes per town. */
export function townCompositionFingerprint(before: unknown[], roads: Street[] | SavedRoads, after: unknown[] = []): string {
  if (typeof roads === 'string') return '[' + [fingerprint(before).slice(1, -1), JSON.stringify(roads), fingerprint(after).slice(1, -1)].filter(Boolean).join(',') + ']';
  let retained = roadFingerprints.get(roads);
  if (retained === undefined) {
    retained = JSON.stringify('roads:' + fingerprintBytes(new TextEncoder().encode(fingerprint(roads))));
    roadFingerprints.set(roads, retained);
  }
  return '[' + [fingerprint(before).slice(1, -1), retained, fingerprint(after).slice(1, -1)].filter(Boolean).join(',') + ']';
}
type SavedRoads = `roads:${string}`;
/** What a town's plan was drawn around, read back from its key (`townCompositionFingerprint`). */
interface PlanSituation {
  ground: PlanGround;
  build: string;
  center: { x: number; y: number };
  fixedSites: LayoutConfig['fixedSites'];
  roads: SavedRoads;
  neighbours: string[];
}
/** The terrain of a plan and its revision after a sculpt stroke, a river edit or an undo (absent on a map never edited). */
type PlanGround = readonly (string | number | null | undefined)[];
/** `lead`: the entries of the key before the ground. */
function planSituation(compositionKey: string, lead: number): PlanSituation | undefined {
  let parts: unknown;
  try {
    parts = JSON.parse(compositionKey);
  } catch {
    /* An unrecognised provenance requires regeneration. */
  }
  if (!Array.isArray(parts)) return;
  const ground = parts.slice(lead, typeof parts[lead + 1] === 'number' ? lead + 2 : lead + 1);
  // The ground is followed by the town's key and its backend.
  const [build, , center, , , , plan, roads, neighbours] = parts.slice(lead + ground.length + 2);
  if (typeof build !== 'string' || typeof center?.x !== 'number' || !plan || typeof roads !== 'string' || !roads.startsWith('roads:')) return;
  return { ground, build, center, fixedSites: plan.fixedSites, roads: roads as SavedRoads, neighbours: typeof neighbours === 'string' ? [neighbours] : [] };
}
export function urbanBackend(settings: V2Settings): 'typescript' | 'rust' | 'native' {
  return settings.urban?.backend ?? settings.runtime?.backend ?? 'typescript';
}

/** Retain cell-centred physical metres and the existing vector geography; never rerun terrain. */
export function rustSettlementRaster(world: World): SettlementRaster {
  const terrain = world.terrain,
    grid = terrain.height;
  // A world opened from a saved decor keeps the decor's own raster: placement, roads and towns all read the same ground.
  const decor = (terrain as typeof terrain & { v2DecorRaster?: SettlementRaster }).v2DecorRaster;
  if (decor && decor.width === world.mapSize) return decor;
  const native = (terrain as typeof terrain & { v2NativeTerrain?: import('../../../rust/bridge/terrain').TerrainData }).v2NativeTerrain;
  const n = cityRasterSide({ mapSize: world.mapSize, gridSide: grid.w, nativeSide: native?.physical?.n });
  const cell = world.mapSize / n;
  const source = native?.physical,
    field = native?.field && source && native.field.n === source.n ? native.field : undefined;
  const sameHeight = !field && source?.n === grid.w && source.height.length === grid.data.length && source.height.every((h, i) => h === grid.data[i]);
  const physical: SettlementRaster['physical'] = field ? { n: field.n, height: field.data, interpolation: 'bspline', floor: field.floor } : source && !sameHeight ? { n: source.n, height: source.height } : undefined;
  if (grid.w !== grid.h) throw new Error('Le moteur urbain Rust requiert une grille carrée.');
  const cached = physicalRasters.get(grid);
  if (
    cached &&
    cached.width === world.mapSize &&
    cached.cell === cell &&
    cached.raster.n === n &&
    cached.height === grid.data &&
    cached.physical === physical?.height &&
    cached.physicalFloor === physical?.floor &&
    cached.physicalInterpolation === physical?.interpolation &&
    cached.water === terrain.water &&
    cached.filled === terrain.filled &&
    cached.seaLevel === terrain.seaLevel &&
    cached.coastline === terrain.coastline &&
    cached.islands === terrain.islands &&
    cached.lakes === terrain.lakes &&
    cached.rivers.length === terrain.rivers.length &&
    cached.rivers.every((river, i) => river.path === terrain.rivers[i].path && river.width === terrain.rivers[i].width && river.id === terrain.rivers[i].id)
  )
    return cached.raster;
  const shore = native?.field;
  const useShore = native && shore && !(shore.floor > 0) && shore.data.length === shore.n ** 2 && !native.caveMask.length && !shore.cave?.length;
  // Both planning resolutions use the retained shore. Seed the alternate grid before laying its rivers.
  const planning = n !== grid.w ? settlementRaster(native!, n, false, useShore ? (water, side, cell) => rasterizeSea([...terrain.coastline, ...(terrain.islands ?? [])], side, cell, water) : undefined) : undefined;
  // Projection marks cave rock as class 4, which Rust rejects: send it as class 2 at ground level and keep the rock mask JS-side.
  const projectedRock = !planning && terrain.water.includes(4);
  const rock = planning?.rock ?? (projectedRock ? Uint8Array.from(terrain.water, v => (v === 4 ? 1 : 0)) : undefined);
  const height = planning?.height ?? grid.data,
    waterMask = planning?.water ?? (projectedRock ? Uint8Array.from(terrain.water, v => (v === 4 ? 2 : v)) : terrain.water);
  const waterLevel = planning?.waterLevel ?? new Float32Array(n * n),
    riverWidth = planning?.riverWidth ?? new Float32Array(n * n),
    riverIds = planning?.riverIds ?? new Int32Array(n * n).fill(-1);
  if (!planning) for (let i = 0; i < waterLevel.length; i++) if (terrain.water[i]) waterLevel[i] = terrain.water[i] === 1 ? terrain.seaLevel : terrain.water[i] === 4 ? grid.data[i] - CAVE_ROCK_DEPTH : Math.max(grid.data[i], terrain.filled[i]);
  if (!planning)
    for (const [index, river] of terrain.rivers.entries())
      for (let j = 1; j < river.path.length; j++) {
        const width = Math.max(river.width[j - 1] ?? 1, river.width[j] ?? 1);
        forCellsNearPolyline([river.path[j - 1], river.path[j]], n, n, cell, Math.max(cell * 0.8, width / 2), i => {
          if (waterMask[i] === 3 && width >= riverWidth[i]) {
            riverWidth[i] = width;
            riverIds[i] = river.id ?? index;
          }
        });
      }
  const square = [
    { x: 0, y: 0 },
    { x: world.mapSize, y: 0 },
    { x: world.mapSize, y: world.mapSize },
    { x: 0, y: world.mapSize },
  ];
  const seaWater = terrain.coastline.map(outer => ({ outer, holes: (terrain.islands ?? []).filter(island => island.length && pointInRing(outer, island[0])) }));
  const water: PolyH[] = [...seaWater];
  // Native geometry uses closed water domains, including the measured width of each river segment.
  // Raster river widths remain authoritative when a vector ribbon is absent.
  for (const river of terrain.rivers) if (river.path.length > 1) water.push({ outer: ribbon(river.path, river.width), holes: [] });
  // The land envelope excludes the sea;
  // lakes/rivers remain separate water constraints instead of a second expensive polygon boolean.
  const land = seaWater.length ? differenceS(square, seaWater) : [{ outer: square, holes: [] }];
  const raster: SettlementRaster = {
    width: world.mapSize,
    n,
    height,
    water: waterMask,
    waterLevel,
    riverWidth,
    riverIds,
    ...(rock ? { rock } : {}),
    ...(physical ? { physical } : {}),
    geometry: {
      land: land.flatMap(p => [p.outer, ...p.holes]),
      // Lakes are one even-odd ring group, as drawn; islands stay dry.
      water: [...water.map(p => [p.outer, ...p.holes]), ...(terrain.lakes.length ? [terrain.lakes] : [])],
      springs: springPoints(native?.water, native?.hydrology),
    },
  };
  physicalRasters.set(grid, {
    width: world.mapSize,
    cell,
    height: grid.data,
    physical: physical?.height,
    physicalFloor: physical?.floor,
    physicalInterpolation: physical?.interpolation,
    water: terrain.water,
    filled: terrain.filled,
    seaLevel: terrain.seaLevel,
    coastline: terrain.coastline,
    islands: terrain.islands,
    lakes: terrain.lakes,
    rivers: terrain.rivers.map(river => ({ path: river.path, width: river.width, id: river.id })),
    raster,
  });
  return raster;
}

/** Climate of the map for the town engine (Rust `resources::RegionInput`): its zone decides which rivers carry boats (`harbours.json` `navigation`). */
function townRegion(settings: V2Settings, world: World): SettlementRegion {
  const effective = effectiveTerrainSettings(settings, world.mapSize),
    climate = effective.climateValues!,
    native = (world.terrain as typeof world.terrain & { v2NativeTerrain?: import('../../../rust/bridge/terrain').TerrainData }).v2NativeTerrain;
  return { seed: settings.options.seed, temperature: climate.temperature, precipitation: climate.precipitation, biome: effective.climateZone ?? 'temperate', x: native?.x ?? 0, y: native?.y ?? 0 };
}

const townRasters = new WeakMap<SettlementRaster, { region: string; raster: SettlementRaster }>();
/** The terrain of the town engine. Towns generated together send the same object: the native engine then receives and
 * prepares it once for all its sessions (`uploadNativeRaster`). */
function townRaster(settings: V2Settings, world: World): SettlementRaster {
  const planning = rustSettlementRaster(world),
    region = townRegion(settings, world),
    key = JSON.stringify(region);
  let held = townRasters.get(planning);
  if (held?.region !== key) townRasters.set(planning, (held = { region: key, raster: { ...planning, region } }));
  return held.raster;
}

type CityGroundTerrain = World['terrain'] & { v2CityGround?: CityGroundRaster };
/** The engine worker retains the display ground of the native cities (water mask and closed water
 * domains, river ribbons included) on the terrain it ships, so the page never rebuilds the
 * settlement raster: it is the worker's cached raster, without its heights and river planes. */
export function retainCityGround(world: World): void {
  const raster = rustSettlementRaster(world);
  (world.terrain as CityGroundTerrain).v2CityGround = { width: raster.width, n: raster.n, water: raster.water, ...(raster.geometry ? { geometry: { water: raster.geometry.water } } : {}) };
}
/** Display ground of the native cities: the retained engine product, rebuilt only for a world that has none (an imported project). */
export function cityGroundOf(world: World): CityGroundRaster {
  return (world.terrain as CityGroundTerrain).v2CityGround ?? rustSettlementRaster(world);
}

/** Regional roads of a V2 town, for its generation and its 3D bridges: the retained native network split at its
 * crossings and ranked by class (`cityTownRoads`). A TypeScript region has no
 * native network and keeps its projected roads. */
const townRoads = new WeakMap<object, Street[]>();
const NO_ROADS: NonNullable<World['roads']> = [];
export function townRoadStreets(world: World): Street[] {
  const native = (world.debug?.v2RustRegion as RustRegionSnapshot | undefined)?.roads;
  if (native) {
    let streets = townRoads.get(native);
    if (!streets) townRoads.set(native, (streets = cityTownRoads({ ...native, segments: native.segments.filter((_, i) => !world.roads?.[i]?.urban) })));
    return streets;
  }
  const roads = world.roads ?? NO_ROADS;
  let streets = townRoads.get(roads);
  // Cached per road list: the 3D ground ledges compare this array by identity.
  if (!streets) townRoads.set(roads, (streets = roads.filter(r => !r.urban).map(road => ({ path: road.path, widths: road.path.map(() => road.width), rank: road.kind === 'major' ? 1 : road.kind === 'minor' ? 2 : 3, role: 'regional' }))));
  return streets;
}
/** Site archetype of a V2 town (layout `siteArchetypes`), from its native placement record. */
export function townSiteArchetypes(world: World, key: string, explicit?: Record<string, string>): Record<string, string> {
  const placed = (world.debug?.v2RustRegion as RustRegionSnapshot | undefined)?.placement?.settlements.find(s => s.key === key);
  const place = world.settlements?.find(s => s.key === key);
  return citySiteArchetypes([placed ?? { key, archetype: place?.archetype }], explicit);
}

export function resolveRustUrbanControls(settings: V2Settings, key: string, options: Options): { layout: LayoutConfig; parcels: ParcelConfig; houses: PlacementBatchSettings } {
  const base: Partial<V2UrbanSettings> = settings.urban ?? {},
    local: V2UrbanControls = base.local?.[key] ?? {};
  const parent = urbanParentControls(base, local, key) ?? {};
  if (options.plan) throw new Error('Le plan personnalisé TypeScript ne peut pas être traduit fidèlement vers Rust. Utilisez les paramètres Rust layout.phaseOverrides, ou le moteur urbain TypeScript.');
  const layout = normalizeLayoutConfig(
    merge<LayoutConfig>(
      defaultLayoutConfig(),
      {
        culture: options.culture,
        density: 1 / (options.sprawl ?? 1),
        radiusScale: Math.sqrt(options.sprawl ?? 1),
        ...(options.population >= 1500 ? { programme: { quarterInfillVariation: 0.1 } } : {}),
        ...layoutFortification(options),
        suburbs: options.suburbs === 'some' ? 'few' : options.suburbs,
        ...(options.cultureMix ? { mixCulture: options.cultureMix.id, mixMode: options.cultureMix.mode, mixShare: options.cultureMix.t } : {}),
      },
      parent.layout,
      local.layout,
    ),
  );
  const parcels = normalizeParcelConfig(merge<ParcelConfig>(defaultParcelConfig(), { culture: local.layout?.culture ?? options.culture }, parent.parcels, local.parcels));
  return { layout, parcels, houses: merge<PlacementBatchSettings>(local.layout?.culture ? { culture: local.layout.culture } : undefined, parent.houses, local.houses) };
}
function required<T>(response: UrbanResponse, field: keyof UrbanResponse): T {
  if (response.error) throw new Error(response.error);
  if (response[field] === undefined) throw new Error(`Le moteur Rust n’a pas renvoyé ${field}.`);
  return response[field] as T;
}
function surfaceBounds(surface: import('../../../rust/bridge/housesContract').Surface): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const piece of surface)
    for (const p of piece.outer) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y);
      y1 = Math.max(y1, p.y);
    }
  return { x0, y0, x1, y1 };
}
type RetainedOccupation = { building: PlacementBatch['buildings'][number]; occupation: import('../../../rust/bridge/housesContract').Surface; bounds: ReturnType<typeof surfaceBounds>; height: number };
const retainedOccupations = new WeakMap<PlacementBatch['buildings'][number], RetainedOccupation>();
function retainedOccupation(building: PlacementBatch['buildings'][number]): RetainedOccupation {
  let record = retainedOccupations.get(building);
  if (!record) {
    const occupation = [...building.footprint, ...building.courtyards, ...building.circulation, ...building.structural_features.flatMap(feature => feature.surface)];
    record = { building, occupation, bounds: surfaceBounds(occupation), height: Math.max(0, ...building.volumes.map(volume => volume.z_m + volume.wall_height_m + volume.roof_height_m - building.ground_z_m)) };
    retainedOccupations.set(building, record);
  }
  return record;
}
/** Keep all other retained occupations binding when a single native house is regenerated. */
export function withRetainedNeighbors(requests: PlacementRequest[], kept: PlacementBatch['buildings']): PlacementRequest[] {
  if (!requests.length) return requests;
  const neighbors = kept.map(retainedOccupation);
  return requests.map(request => {
    const bounds = surfaceBounds(request.cadastral);
    return {
      ...request,
      neighbors: [
        ...request.neighbors,
        ...neighbors.filter(({ bounds: b }) => b.x0 <= bounds.x1 + 2 && b.x1 >= bounds.x0 - 2 && b.y0 <= bounds.y1 + 2 && b.y1 >= bounds.y0 - 2).map(({ building, occupation, height }) => ({ id: `v2-retained:${building.id}`, footprint: occupation, height_m: height })),
      ],
    };
  });
}
export function mergeHouseDelta(previous: PlacementBatch, delta: PlacementBatch, changedParcels: Set<string>): PlacementBatch {
  if (previous.generator_version !== delta.generator_version) throw new Error('Le moteur maisons a changé de version. Régénérez les maisons du lieu avant une modification individuelle.');
  const materials = new Map([...(previous.materials ?? []), ...(delta.materials ?? [])].map(material => [material.id, material]));
  return {
    ...delta,
    buildings: [...previous.buildings.filter(building => !changedParcels.has(building.parcel_id)), ...delta.buildings],
    refusals: [...previous.refusals.filter(refusal => !changedParcels.has(refusal.parcel_id)), ...delta.refusals],
    open_spaces: [...previous.open_spaces.filter(space => !changedParcels.has(space.parcel_id)), ...delta.open_spaces],
    materials: [...materials.values()],
    plan_archives: { ...previous.plan_archives, ...delta.plan_archives },
  };
}
export { projectRustTown } from './rustTownProjection';
import { projectRustTown } from './rustTownProjection';

/** Execute only invalidated native stages; house edits do not rerun terrain, layouts or cadastral partition. */
/** Towns a run generates at once on the shared WASM engine (`townLanes.ts`): their quarters requests form one batch. */
let urbanQuartersWave = 1;
export function setUrbanQuartersWave(towns: number): void {
  urbanQuartersWave = towns;
}
/** Free the dedicated native sessions of the concurrent city lanes (one raster each). */
export async function releaseUrbanLanes(): Promise<void> {
  const lanes = [...engines.entries()].filter(([name]) => name.includes('|lane'));
  for (const [name] of lanes) engines.delete(name);
  await Promise.all(
    lanes.map(async ([name, retained]) => {
      try {
        await (await retained.engine).release?.({ profile: 'local', server: name.split('|')[1] });
      } catch {
        /* best effort */
      }
    }),
  );
}
// One reusable, unweathered snapshot for the current descending branch.
// Never serialize it or feed a damaged building back into the engine.
const peaks = new WeakMap<Layout, RustTownSnapshot>();

export async function generateRustTown(
  world: World,
  settings: V2Settings,
  key: string,
  onProgress?: ProgressCallback,
  through?: V2TownStage | { localEdit: V2TownStage },
  lane?: number,
  /** Claims of the earlier neighbouring towns; read from the world's retained towns when absent (`townNeighbours`). */
  neighbourClaims?: readonly Claim[],
  retainedLayouts?: Layout[],
): Promise<RustTownResult> {
  const place = world.settlements?.find(s => s.key === key);
  if (!place) throw new Error(`Lieu inconnu : ${key}`);
  const backend = urbanBackend(settings);
  if (backend === 'typescript') throw new Error('Sélectionnez le moteur urbain Rust pour ses étapes indépendantes.');
  const growth = settings.urban?.local?.[key]?.growth;
  if (growth && !validTownGrowth(growth)) throw new Error(GROWTH_POPULATION_ERROR);
  const history = growth && historyAt(growth);
  const selected = townPopulationAndRadius(world, settings, place);
  const population = history?.peak ?? selected.population;
  const radius = population === selected.population ? selected.radius : townPopulationAndRadius(world, settings, place, true).radius;
  // An Underdark outpost stands on its flood-safe shelf (`settlements/cave_outposts.rs`): the town sees that floor as its land.
  const floor = (world.debug?.v2RustRegion as RustRegionSnapshot | undefined)?.placement?.settlements.find(s => s.key === key)?.scores?.outpostFloor;
  const shelfKey = floor?.length ? '/cave-shelf/' + JSON.stringify(floor) : '';
  const options = { ...settings.options, ...settings.local[key], culture: settings.local[key]?.culture ?? String(world.stats['v2.culture:' + key] ?? place.culture), population };
  const resolved = resolveRustUrbanControls(settings, key, options),
    local = settings.urban?.local?.[key];
  // kinds.rs uses the placed archetype for the village form and defences.
  const geometry = geometryConfigs(resolved.layout, resolved.parcels);
  const config = { ...resolved, ...geometry, layout: { ...geometry.layout, siteArchetypes: townSiteArchetypes(world, key, resolved.layout.siteArchetypes), fixedSites: cityFixedSites([place]) } };
  const target = (typeof through === 'object' ? through.localEdit : through) ?? local?.through ?? settings.urban?.through ?? 'buildings';
  const stageIndex = ['layout', 'parcels', 'programme', 'buildings'].indexOf(target);
  if (stageIndex < 0) throw new Error('Étape urbaine inconnue.');
  const runtime = backend === 'native' ? { profile: 'local' as const, server: settings.runtime?.localServer ?? 'http://127.0.0.1:8791' } : undefined;
  // The last stage label: a request that shows the engine loading or the terrain upload restores it afterwards.
  let shown: V2Progress | undefined;
  const report = (stage: string, label: string, completed: number, total = 5): void => {
    shown = { stage, label, completed, total };
    onProgress?.(shown);
  };
  const shownPlan = (world.debug?.v2RustCities as Record<string, RustTownSnapshot> | undefined)?.[key];
  const previous = shownPlan?.declineCounts && shownPlan.growthSource ? (peaks.get(shownPlan.growthSource.layout) ?? { ...shownPlan, layoutKey: '', compositionKey: undefined, editState: undefined }) : shownPlan;
  const importedLayout = previous?.importedLayout;
  const roads = townRoadStreets(world);
  const seed = urbanSeed(settings, key, 'composition'),
    streetSeed = urbanSeed(settings, key, 'streets');
  // A town is regenerated when the claims of its neighbours change; a town without neighbours keeps its key and payload.
  const neighbours = [...(neighbourClaims ?? neighbourClaimsOf(world, settings, key))];
  // Quarter fields the plan never reads (zone, building culture, house settings) stay out of its key: their edit keeps
  // every street and block and regenerates the quarter's lots or buildings only.
  const editScope = await import('./urbanEditScope');
  const { plan: planLayout, late: quarterLate } = editScope.splitQuarterEdits(config.layout);
  const quarterZones = editScope.quarterField(quarterLate, 'zone'),
    quarterHouses = editScope.quarterField(quarterLate, 'houseConfig');
  const lead = [...(shelfKey ? [shelfKey] : []), 'household-mix-1', ...(importedLayout ? ['osm-streets'] : [])],
    ground: PlanGround = [world.stats['v2.terrainKey'], ...(world.stats['v2.waterEditRevision'] ? [world.stats['v2.waterEditRevision']] : [])],
    prefix = [...lead, ...ground, key, backend];
  const saved = typeof through === 'object' && previous?.compositionKey ? planSituation(previous.compositionKey, lead.length) : undefined;
  const activeBuild = engineIdentityOf(settings, backend);
  // Reuse one terrain handle for this ordered request chain, not one copy for each urban step.
  let engine: UrbanEngine | undefined;
  // Wall time of each stage request of this run as this realm sees it (engine, transfer, decode): the snapshot's `timings`.
  const stageMs: Record<string, number> = {};
  let wasmMode: string | undefined;
  /** How this run reconciled built capacity (`reused|delta|full:<parcels>`), when it did. */
  let capacityMode: string | undefined;
  const request = async (kind: 'quarters' | 'parcels' | 'programme' | 'buildingSites' | 'builtCapacity', extras: Record<string, unknown>): Promise<SiteResponse> => {
    const t0 = performance.now();
    try {
      const response = await stageRequest(kind, extras);
      if (response.wasm) wasmMode = `${response.wasm.mode}:${response.wasm.threads}`;
      return response;
    } finally {
      stageMs[kind] = (stageMs[kind] ?? 0) + performance.now() - t0;
    }
  };
  const stageRequest = async (kind: 'quarters' | 'parcels' | 'programme' | 'buildingSites' | 'builtCapacity', extras: Record<string, unknown>): Promise<SiteResponse> => {
    let raster: SettlementRaster | undefined;
    const engineKey = `${backend}|${runtime?.server ?? ''}${lane === undefined ? '' : `|lane${lane}`}`;
    let retained = engines.get(engineKey);
    let resume: V2Progress | undefined;
    if (!retained || retained.build !== activeBuild) {
      resume = shown;
      report('urban-engine', backend === 'native' ? 'Loading the native Rust urban engine…' : 'Loading the Rust/WASM urban engine…', 0);
      // Set before any await: towns started together share one engine (one terrain, one quarters batch).
      retained = { build: activeBuild, engine: import('../../../rust/bridge/urban').then(m => m.createUrbanEngine(runtime)) };
      engines.set(engineKey, retained);
    }
    try {
      engine ??= await retained.engine;
    } catch (error) {
      engines.delete(engineKey);
      throw error;
    }
    const terrainKey = String(world.stats['v2.terrainKey']) + (world.stats['v2.waterEditRevision'] ? `/water-edit/${world.stats['v2.waterEditRevision']}` : '') + shelfKey;
    // Concurrent cities: exactly one request uploads the terrain; the others wait for it (or take over if it failed).
    let primed: (() => void) | undefined;
    while (retained.terrainKey !== terrainKey) {
      if (retained.priming) {
        await retained.priming;
        continue;
      }
      raster = townRaster(settings, world);
      if (floor?.length) {
        const strips = floor.map(([x, y, end, top]): polygonClipping.Polygon => [
          [
            [x, y],
            [end, y],
            [end, top],
            [x, top],
            [x, y],
          ],
        ]);
        const land = polygonClipping.union(strips[0], ...strips.slice(1)).flatMap(polygon => polygon.map(ring => ring.slice(0, -1).map(([x, y]) => ({ x, y }))));
        raster = { ...raster, geometry: { water: [], ...raster.geometry, land } };
      }
      retained.priming = new Promise<void>(resolve => {
        primed = resolve;
      });
      break;
    }
    if (raster) {
      resume ??= shown;
      report('urban-terrain', 'Sending the terrain to the urban engine…', 0);
    }
    const resumed = (): void => {
      if (resume) report(resume.stage, resume.label, resume.completed, resume.total);
      resume = undefined;
    };
    if (!raster) resumed();
    // Native session chain: send handles for the products the engine already holds (never with a terrain upload).
    const held = backend === 'native' && !raster ? retained : undefined;
    let input = extras;
    if (held && kind === 'parcels' && held.layouts && extras.layouts === held.layouts) {
      const { layouts: _sent, ...rest } = extras;
      input = { ...rest, layoutsId: 1 };
    } else if (held && kind === 'programme' && held.cut && held.partitions && extras.layouts === held.cut && extras.partitions === held.partitions) {
      const { layouts: _l, partitions: _p, ...rest } = extras;
      input = { ...rest, retained: true };
    } else if (held && kind === 'buildingSites' && held.source && held.partitions && extras.partitions === held.partitions && extras.layouts === held.cut) {
      const { layouts: _l, partitions: _p, ...rest } = extras;
      input = { ...rest, source: held.source };
    }
    if (raster || kind === 'quarters') {
      retained.layouts = retained.cut = retained.partitions = retained.source = undefined;
    }
    // Engine-held parcels are never uploaded: a programme that cannot continue the session asks for them again.
    if (kind === 'programme' && heldPartitions.has(extras.partitions as Partition[]) && input === extras) {
      if (primed) {
        retained.priming = undefined;
        primed();
      }
      return { id: 1, error: '[held_partitions] The engine no longer holds these parcels.' };
    }
    const { visuals, siteBlocks, ...sent } = input as Record<string, unknown> & { visuals?: boolean; siteBlocks?: import('./urbanEditScope').TownBlocks };
    /** Test API replay capture (requestCapture.ts) of the request as computed, with full geometry; `incomplete` names
     * what only the engine session holds, so the capture alone cannot replay it. */
    const capture = (fields: Record<string, unknown>, incomplete?: string): void => {
      if (!capturingRequests()) return;
      const held = heldPartitions.has(fields.partitions as Partition[]);
      const missing = [incomplete, held ? 'parcels held by the engine session (never downloaded)' : undefined].filter(Boolean);
      captureRequest(kind, key, { kind, seed, ...fields, ...(held ? { partitions: undefined } : {}), ...(missing.length ? { incomplete: missing.join('; ') } : {}) }, rustSettlementRaster(world));
    };
    // City volumes: the binary site projection of the retained snapshot; complete requests stay in the engine.
    if (kind === 'buildingSites' && visuals && held?.source && input !== extras && runtime) {
      const { visuals: _v, siteBlocks: _b, ...fields } = extras;
      capture({ ...fields, ...(siteBlocks ? { siteBlocks: Object.fromEntries([...siteBlocks].map(([layout, indices]) => [layout, [...indices]])) } : {}) }, 'sites read from the engine-held urban source');
      const query: UrbanBuildingSiteQuery = { source: held.source, seed: String(extras.seed), ...(typeof extras.architectureCulture === 'string' ? { architectureCulture: extras.architectureCulture } : {}) };
      try {
        const [{ readUrbanSiteVisuals }, { decodeCitySiteVisuals }] = await Promise.all([import('../../../rust/bridge/urbanDisplay'), import('../render/cityDisplayBuffers')]);
        const blocks = siteBlocks && Object.fromEntries([...siteBlocks].map(([layout, indices]) => [layout, [...indices]]));
        return { id: 1, sites: decodeCitySiteVisuals(await readUrbanSiteVisuals({ ...query, blocks }, runtime)) as unknown as UrbanSiteVisual[], siteQuery: siteBlocks ? undefined : query };
      } catch (error) {
        return { id: 1, error: String(error) };
      }
    }
    // WASM: the engine replies the display rows of the sites (binary) instead of the complete requests.
    input =
      backend !== 'native' && kind === 'buildingSites' && visuals
        ? { ...sent, visuals: true }
        : // Towns generated concurrently on this WASM engine: their quarters run as one parallel call.
          backend !== 'native' && kind === 'quarters' && urbanQuartersWave > 1
          ? { ...sent, batch: urbanQuartersWave }
          : sent;
    const { visuals: _visuals, siteBlocks: _siteBlocks, ...plain } = extras;
    if (siteBlocks) {
      const partitions = editScope.blockPartitions(extras.partitions as Partition[], siteBlocks);
      input = { ...input, partitions };
      plain.partitions = partitions;
    }
    extras = plain;
    capture(plain);
    try {
      const pending = engine.run({ id: 1, kind, seed, runtime, ...(raster ? { raster } : {}), ...input } as Parameters<UrbanEngine['run']>[0], { terrainSent: resumed, transient: typeof through === 'object' });
      // The WASM engine takes the raster as soon as it is called: the other towns go on at once (a failure resets the key below).
      if (raster && backend !== 'native' && primed) {
        retained.terrainKey = terrainKey;
        retained.priming = undefined;
        primed();
        primed = undefined;
      }
      if (kind === 'quarters' && backend === 'native') {
        // The engine composes the town on its own thread: meanwhile this worker computes the raster-only fields of the
        // land-use stage that follows (finishTowns), once the request has left (one macrotask).
        await new Promise(resolve => setTimeout(resolve, 0));
        try {
          (await import('../ui/urbanLanduseData')).prewarmUrbanLanduse(rustSettlementRaster(world));
        } catch (error) {
          console.warn('Land-use prewarm failed:', error);
        }
      }
      let result = await pending;
      resumed();
      // An engine without the retained chain (or a session evicted meanwhile): upload the geometry as before.
      if (result.error && input !== extras && !heldPartitions.has(extras.partitions as Partition[])) result = await engine.run({ id: 1, kind, seed, runtime, ...extras });
      // Parcels, programme and built capacity reply with a binary pack: the snapshot and the projection read objects
      // (a built-capacity pack takes its parcels from the uploaded partitions).
      if (result.partitionsPack && !result.partitions) result.partitions = partitionsFromPack(result.partitionsPack, extras.partitions as Partition[] | undefined);
      let sites: UrbanSiteVisual[] | undefined;
      if (result.siteVisuals) sites = (await import('../render/cityDisplayBuffers')).decodeCitySiteVisuals(result.siteVisuals) as unknown as UrbanSiteVisual[];
      if (raster) retained.terrainKey = result.error ? undefined : terrainKey;
      if (backend === 'native' && !result.error) {
        if (kind === 'quarters') retained.layouts = result.layouts;
        else if (kind === 'parcels' || kind === 'programme') {
          // A handle-only parcels reply: the engine holds them; a unique marker stands for them in this chain.
          if (!result.partitions && result.urbanSource) {
            const marker: Partition[] = [];
            heldPartitions.add(marker);
            result.partitions = marker;
          }
          retained.cut = extras.layouts as Layout[];
          retained.partitions = result.partitions;
          retained.source = result.urbanSource;
        }
      } else if (backend === 'native') retained.layouts = retained.cut = retained.partitions = retained.source = undefined;
      return sites ? { ...result, sites } : result;
    } finally {
      if (primed) {
        retained.priming = undefined;
        primed();
      }
    }
  };

  const site = await cityNamedSite({ key, name: place.name, population, culture: options.culture, center: place.center, radius }, world.seed, options.language);
  const inputs = { sites: [neighbours.length ? { ...site, neighbours } : site], roads };
  async function drawOrigin(from: number): Promise<Layout> {
    const originSite = { ...site, population: from, radius: extentRadius(from) };
    const originSettings = resolveRustUrbanControls(settings, key, { ...options, population: from });
    const originConfig = geometryConfigs(originSettings.layout, originSettings.parcels);
    const layoutConfig = { ...originConfig.layout, siteArchetypes: config.layout.siteArchetypes, fixedSites: config.layout.fixedSites, growthBase: undefined, retainedQuarterPlan: undefined, overrides: undefined };
    report('urban-layout', 'Rust · planning the original settlement…', 0);
    const layouts = required<Layout[]>(await request('quarters', { ...inputs, sites: [neighbours.length ? { ...originSite, neighbours } : originSite], layoutConfig }), 'layouts');
    const plan = layouts.find(layout => layout.key === key);
    if (!plan) throw new Error('The urban engine did not return the original settlement plan.');
    return plan;
  }
  let growthSource: TownGrowthSource | undefined;
  if (growth) {
    if (importedLayout || retainedLayouts) throw new Error(GROWTH_IMPORTED_ERROR);
    if (streetSeed !== seed) throw new Error(GROWTH_STREET_SEED_ERROR);
    const sourceKeyOn = ([terrain, revision]: PlanGround) => fingerprint(['growth-1', terrain, revision, shelfKey, key, place.center, seed, options.culture, config.layout.culture, growth.from]);
    const sourceKey = sourceKeyOn(ground);
    if (previous?.growthSource && (previous.growthSource.key === sourceKey || (saved && previous.growthSource.key === sourceKeyOn(saved.ground)))) {
      growthSource = previous.growthSource;
      // Preserve the upper bound for offline scrubbing after going back.
      // Only capture it on departure, never during full-size generation.
      const hasEvents = !!growth.events?.length;
      const last = !hasEvents && !previous.declineCounts && previous.layouts.find(l => l.key === key && l.programme?.population === growth.target);
      if (hasEvents || population === growth.target || growthSource.destination?.population !== growth.target || last) {
        const destination = population !== growth.target && last ? destinationSketch(last, growth.target, previous.scene?.buildings) : undefined;
        if (destination !== growthSource.destination) growthSource = { ...growthSource, destination };
      }
    } else {
      const previousLayout = previous?.layouts.find(layout => layout.key === key && layout.programme?.population === growth.from);
      const previousKey = previous?.compositionKey;
      let completedOrigin: Layout | undefined;
      if (previousLayout && previousKey && previous?.layoutKey === previousKey) {
        let provenance: unknown;
        try {
          provenance = JSON.parse(previousKey);
        } catch {
          // A saved layout without matching provenance cannot be used as the historical origin.
        }
        const relevant = [...prefix, seed, place.center, options.culture];
        const former = Array.isArray(provenance) && [...provenance.slice(0, prefix.length), provenance[prefix.length + 1], provenance[prefix.length + 2], provenance[prefix.length + 5]];
        if (fingerprint(former) === fingerprint(relevant)) completedOrigin = previousLayout;
      }
      completedOrigin ??= await drawOrigin(growth.from);
      const layout = { ...completedOrigin, config: completedOrigin.config && { ...completedOrigin.config }, structure: completedOrigin.structure && { ...completedOrigin.structure } };
      delete layout.config?.growthBase;
      delete layout.config?.retainedQuarterPlan;
      delete layout.structure?.quarterBaseline;
      const steps = rememberOrigin(growth.from, completedOrigin === previousLayout ? previous?.growthSource : undefined);
      const encoded = new TextEncoder().encode(fingerprint(layout));
      growthSource = { from: growth.from, layout, key: sourceKey, digest: fingerprintBytes(encoded), bytes: encoded.byteLength, steps };
    }
  }
  const anchor = growthSource && timelineAnchor(growthSource, population);
  if (history?.milestones.some(m => m.event.kind === 'culture')) {
    config.parcels = { ...config.parcels, culture: 'site' };
    const parent = urbanParentControls(settings.urban ?? {}, local ?? {}, key);
    config.houses = merge<PlacementBatchSettings>(parent?.houses, local?.houses);
  }
  const compositionOf = (plan: LayoutConfig, build: string, saved?: PlanSituation): string =>
    townCompositionFingerprint([...lead, ...(saved?.ground ?? ground), key, backend, build, seed, saved?.center ?? place.center, radius, options.population, options.culture, saved ? { ...plan, fixedSites: saved.fixedSites } : plan], saved?.roads ?? roads, [
      ...(saved ? saved.neighbours : neighbours.length ? [neighbourFingerprint(neighbours)] : []),
      ...(history?.milestones.length ? [history.milestones] : []),
      ...(growthSource ? [{ growth: growthSource.from, source: growthSource.digest, anchor: anchor?.population }] : []),
    ]);
  const parcelSeed = urbanSeed(settings, key, 'parcels'),
    programmeSeed = urbanSeed(settings, key, 'programme'),
    buildingSeed = urbanSeed(settings, key, 'buildings'),
    houseSeed = urbanSeed(settings, key, 'houses');
  const architecture = cityArchitectureOf(settings.urban?.architecture);
  const { quarters: _quarterEdits, ...planEdits } = planLayout.overrides ?? {};
  const otherPlanEdits = Object.fromEntries(Object.entries(planEdits).filter(([, entries]) => entries && Object.keys(entries).length));
  const editPlan = { ...planLayout, overrides: Object.keys(otherPlanEdits).length ? otherPlanEdits : undefined };
  const restOf = (build: string, saved?: PlanSituation) => fingerprint([compositionOf(editPlan, build, saved), streetSeed, parcelSeed, programmeSeed, buildingSeed, houseSeed, { ...config.parcels, overrides: undefined }, config.houses, architecture, target]);
  const previousEditState = previous?.editState;
  let compositionKey = compositionOf(planLayout, activeBuild),
    editRest = restOf(activeBuild);
  // A local action edits the saved town: it keeps the build, the ground, the site, the roads and the neighbours its plan
  // was drawn for, whatever moved around it since. Every other input, stage seeds included, still has to match.
  // A full town run always uses the active binary and the current surroundings.
  if (saved && previousEditState && previousEditState.rest !== editRest) {
    const native = previous!.backend === 'rust-native-cpu' && activeBuild.startsWith('native:') && saved.build.startsWith('native:');
    const build = native ? saved.build : activeBuild;
    if (restOf(build, saved) === previousEditState.rest) {
      compositionKey = compositionOf(planLayout, build, saved);
      editRest = previousEditState.rest;
    }
  }
  const layoutKey = streetSeed === seed ? compositionKey : fingerprint([compositionKey, streetSeed]);
  const editMerge = await import('./urbanEditMerge');
  const localQuarter =
    typeof through === 'object' && !retainedLayouts && !importedLayout && previous && previousEditState?.rest === editRest && previous.layoutKey !== layoutKey ? editMerge.retainedQuarterPlan(previous, previousEditState, resolved.layout.overrides?.quarters) : undefined;
  const previousComposition = previous?.compositionKey === compositionKey ? previous.compositionLayouts : !previous?.compositionKey && previous?.layoutKey === compositionKey ? previous.layouts : undefined;
  let snapshot: RustTownSnapshot =
    !retainedLayouts && previous?.layoutKey === layoutKey
      ? cloneRustTownSnapshot(previous)
      : {
          backend: backend === 'native' ? 'rust-native-cpu' : 'rust-wasm-cpu',
          stage: 'layout',
          layoutKey,
          compositionKey,
          compositionLayouts: previousComposition,
          ...(growthSource ? { growthSource } : {}),
          layouts: retainedLayouts ?? [],
          importedLayout,
          streetEdits: previous?.streetEdits ?? settings.roadOverrides?.towns?.[key],
          buildingIds: [],
          warnings: [],
        };
  if (!snapshot.layouts.length) {
    if (localQuarter) {
      report('urban-layout', 'Rust · regenerating the selected quarter on the retained town plan…', 0);
      const layoutConfig = streetSeed === seed ? config.layout : streetSeedConfig(config.layout, previous!.compositionLayouts ?? previous!.layouts, streetSeed);
      snapshot.layouts = required<Layout[]>(await request('quarters', { ...inputs, layoutConfig: { ...layoutConfig, retainedQuarterPlan: localQuarter } }), 'layouts').map(layout => editMerge.withOwnDistricts(previous!.layouts[0], layout, localQuarter.quarters));
      const moved = previous!.layouts[0].config?.moved;
      if (moved) snapshot.layouts = snapshot.layouts.map(layout => (layout.config ? { ...layout, config: { ...layout.config, moved } } : layout));
      snapshot.compositionLayouts = streetSeed === seed ? snapshot.layouts : previous!.compositionLayouts;
      // The actual retained streets already include manual road edits. Restore the editable source for those streets.
      snapshot.roadSources = (await import('./urbanRoadEditing')).urbanRoadSources(snapshot.layouts, snapshot.streetEdits ?? []);
    } else {
      if (!snapshot.compositionLayouts && importedLayout) {
        const { osmHousingProgramme } = await import('./osm/osmStreetLayout');
        snapshot.compositionLayouts = [{ ...importedLayout, culture: options.culture, programme: osmHousingProgramme(key, options.population) }];
      } else if (!snapshot.compositionLayouts) {
        report('urban-layout', `Rust · urban composition… (${place.name ?? key})`, 0);
        if (
          growthSource &&
          (snapshot.streetEdits?.length ||
            Object.keys(config.layout.overrides?.quarters ?? {}).length ||
            Object.keys(config.parcels.overrides?.blocks ?? {}).length ||
            Object.keys(config.parcels.overrides?.parcels ?? {}).length ||
            Object.keys(settings.urban?.buildings ?? {}).some(id => id.startsWith(key + '/')))
        )
          throw new Error(GROWTH_INDEXED_EDITS_ERROR);
        const baseline = anchor && (anchor.layout ?? (await drawOrigin(anchor.population)));
        if (anchor && baseline && history?.milestones.length) {
          snapshot.compositionLayouts = [
            await planWithEvents(anchor.population, baseline, population, config.layout, history.milestones, async (n, layoutConfig) => {
              const eventSite = { ...site, population: n, radius: n === population ? radius : extentRadius(n), culture: layoutConfig.culture === 'site' ? site.culture : layoutConfig.culture };
              const layouts = required<Layout[]>(await request('quarters', { ...inputs, sites: [neighbours.length ? { ...eventSite, neighbours } : eventSite], layoutConfig }), 'layouts');
              const plan = layouts.find(l => l.key === key);
              if (!plan) throw new Error('Missing layout at a dated event.');
              return plan;
            }),
          ];
        } else if (anchor && baseline && anchor.population === population) {
          // Restore the exact streets, gates, phase recipes and walls. A
          // growth request with equal endpoints would be invalid.
          snapshot.compositionLayouts = [baseline];
        } else {
          const layoutConfig = anchor && baseline ? { ...config.layout, growthBase: { from: anchor.population, layout: baseline } } : config.layout;
          snapshot.compositionLayouts = required<Layout[]>(await request('quarters', { ...inputs, layoutConfig }), 'layouts');
          if (anchor && snapshot.compositionLayouts.find(layout => layout.key === key)?.structure?.growth?.from !== anchor.population) {
            throw new Error(GROWTH_ENGINE_ERROR);
          }
        }
      }
      snapshot.compositionKey = compositionKey;
      if (streetSeed === seed || importedLayout) snapshot.layouts = snapshot.compositionLayouts;
      else {
        report('urban-layout', 'Rust · nouveau tracé des rues internes, composition conservée…', 0);
        snapshot.layouts = required<Layout[]>(await request('quarters', { ...inputs, layoutConfig: streetSeedConfig(config.layout, snapshot.compositionLayouts, streetSeed) }), 'layouts');
      }
      snapshot.roadSources = snapshot.layouts.map(l => ({ layout: l.key, streets: l.streets }));
      snapshot.layouts = replayUrbanRoadEdits(snapshot.layouts, snapshot.streetEdits ?? []);
      if (snapshot.streetEdits?.length) {
        const changes = { old: snapshot.streetEdits.flatMap(e => (e.original ? [e.original.path] : [])), next: snapshot.streetEdits.flatMap(e => e.parts.map(p => p.street.path)) };
        snapshot.layouts = snapshot.layouts.map(l => roadBlockScope(l, changes).layout);
      }
    }
    snapshot.warnings.push(...snapshot.layouts.flatMap(layout => layout.warnings));
  } else report('urban-layout', 'Rust · plan urbain réutilisé', 1);
  if (growthSource) snapshot.growthSource = growthSource;
  snapshot.compositionKey ??= compositionKey;
  snapshot.compositionLayouts ??= snapshot.layouts;
  if (quarterLate) snapshot.layouts = editScope.withQuarterLate(snapshot.layouts, quarterLate);
  config.parcels = runtimeBlockEdits(config.parcels, snapshot.layouts);
  const parcelKeyOf = (parcels: ParcelConfig, zones?: Record<string, unknown>): string =>
    fingerprint([...(parcelSeed === seed ? [layoutKey, parcels] : [layoutKey, parcels, parcelSeed]), ...(snapshot.streetEdits?.length ? [snapshot.streetEdits] : []), ...(zones && Object.keys(zones).length ? [zones] : [])]);
  const parcelKey = parcelKeyOf(config.parcels, quarterZones),
    parcelBaseKey = parcelKeyOf({ ...config.parcels, overrides: undefined });
  const programmeKeyOf = (parcels: string | undefined): string => (programmeSeed === seed ? parcels! : fingerprint([parcels, programmeSeed]));
  const programmeKey = history?.uses.length ? fingerprint([programmeKeyOf(parcelKey), history.uses]) : programmeKeyOf(parcelKey);
  const siteBaseKey = fingerprint([programmeKey, buildingSeed]);
  const houseSettingsKey = fingerprint([config.houses, houseSeed]);
  const buildingEdits = Object.fromEntries(
    Object.entries(settings.urban?.buildings ?? {})
      .filter(([id]) => id.startsWith(`${key}/`))
      .map(([id, edit]) => [id.slice(key.length + 1), edit]),
  );
  // City volumes: a house reroll reseeds its site (lot salt of the building-sites request), never the houses crate.
  const siteSeeds = architecture === 'silhouette' ? editScope.siteSeedsOf(buildingEdits) : {};
  const shapeEdits = Object.fromEntries(
    Object.entries(buildingEdits).map(([id, edit]) => {
      if (siteSeeds[id] === undefined) return [id, edit];
      const { seed: _seed, ...shape } = edit;
      return [id, shape];
    }),
  );
  const runtimeParcels = runtimeBlockEdits(resolved.parcels, snapshot.layouts);
  const architectureSettings = localArchitectureSettings(config.houses, resolved.layout, runtimeParcels, shapeEdits, architecture === 'silhouette');
  const profile = stageIndex >= 3 ? (await import('../../../rust/bridge/urbanArchitecture')).architectureProfile(architectureSettings) : undefined,
    requestKey = fingerprint([programmeKey, profile, ...(buildingSeed === seed ? [] : [buildingSeed]), ...(quarterHouses && Object.keys(quarterHouses).length ? [quarterHouses] : []), ...(Object.keys(siteSeeds).length ? [siteSeeds] : [])]);
  // Every input but the local edits: when only those changed, the result keeps everything outside their target.
  const editState = editMerge.townEditState(editRest, { quarters: resolved.layout.overrides?.quarters, blocks: runtimeParcels.overrides?.blocks, parcels: resolved.parcels.overrides?.parcels, buildings: buildingEdits });
  // Native chain through the programme: the cadastre stays in the engine (handle only, no download). A
  // programme rerun needs the cadastre again (the engine then holds the programme), so it recuts the parcels.
  const structuralBlocks = Object.values(config.parcels.overrides?.blocks ?? {}).some(e => e.shape || e.parts || e.deleted === true);
  const heldCadastre = backend === 'native' && stageIndex >= 2 && !structuralBlocks && !history?.uses.length;
  /** The lots just cut in the browser. The cut ends by allocating their uses: allocated again, they came out the same, after
   * a second trip through the engine and back. */
  let allocated: Partition[] | undefined;
  const cadastre = async (handle: boolean): Promise<void> => {
    report('urban-parcels', 'Rust · découpage des parcelles et accès cadastraux…', 1);
    const response = await request('parcels', { seed: parcelSeed, layouts: snapshot.layouts, parcelConfig: config.parcels, ...(handle ? { reply: 'handle' } : {}) });
    snapshot.partitions = required<Partition[]>(response, 'partitions');
    if (snapshot.partitions.some(p => p.prepared))
      snapshot.layouts = snapshot.layouts.map(l => {
        const p = snapshot.partitions!.find(p => p.key === l.key);
        return p ? partitionLayout(l, p) : l;
      });
    if (backend !== 'native' && snapshot.partitions.every(p => p.programme && !p.prepared)) allocated = snapshot.partitions;
    snapshot.cadastralPartitions = snapshot.partitions;
    snapshot.programmePartitions = undefined;
    snapshot.parcelKey = parcelKey;
    snapshot.parcelBaseKey = parcelBaseKey;
    snapshot.parcelEdits = config.parcels.overrides;
    snapshot.quarterZones = quarterZones;
    snapshot.programmeKey = undefined;
    snapshot.requests = snapshot.sites = snapshot.siteQuery = undefined;
    snapshot.scene = snapshot.capacityBasis = undefined;
  };
  /** Why an edit of a retained town rebuilt all of it, for the counters of the edit. */
  let wholeTown: string | undefined;
  const whole = (reason: string): undefined => void (wholeTown = reason);
  // Parcel/block override edits of a retained town: only the blocks they touch or reshape are recut, programmed and built.
  const scopedBlockEdit = async (): Promise<{ requests: number } | undefined> => {
    const partitions = snapshot.programmePartitions ?? snapshot.partitions;
    if (!previous || !partitions || snapshot.parcelKey === parcelKey) return;
    if (snapshot.parcelBaseKey !== parcelBaseKey) return whole('other parcel settings');
    if (stageIndex >= 2 && snapshot.programmeKey !== programmeKeyOf(snapshot.parcelKey)) return whole('other programme');
    const { parcelEditBlocks, quarterEditBlocks, unionBlocks, blockCount, scopedBlockSettings, structuralBlockEdits, changedBlocks } = editScope;
    // Cut alone, a block has the population of its share of the town: a small town's block came out with other lots, the
    // edited one among the missing. The town's own cut is kept (parcels/cadastre.rs), so the whole town costs little more.
    const lots = parcelEditBlocks(snapshot.layouts, partitions, { parcels: snapshot.parcelEdits?.parcels }, { parcels: config.parcels.overrides?.parcels });
    if (!lots || blockCount(lots)) return whole('a lot');
    // Structural block edits: only the blocks around them are prepared (no lot cut elsewhere), then the reshaped blocks rebuilt.
    let layouts = snapshot.layouts;
    const [structureBefore, structureAfter] = [snapshot.parcelEdits?.blocks, config.parcels.overrides?.blocks];
    if (fingerprint(structuralBlockEdits(structureBefore)) !== fingerprint(structuralBlockEdits(structureAfter))) {
      const preparation = layouts.length === 1 ? editScope.preparationInput(layouts[0], [structureBefore, structureAfter]) : undefined;
      if (!preparation) return whole('block not found');
      report('urban-parcels', 'Rust · reshaping the edited blocks…', 1);
      const cut = required<Partition[]>(await request('parcels', { seed: parcelSeed, layouts: [preparation.layout], parcelConfig: config.parcels }), 'partitions')[0];
      layouts = [editScope.preparedLayout(layouts[0], preparation, cut?.prepared)];
    }
    const blocks = unionBlocks(changedBlocks(snapshot.layouts, layouts), parcelEditBlocks(layouts, partitions, snapshot.parcelEdits, config.parcels.overrides), quarterEditBlocks(layouts, snapshot.quarterZones, quarterZones));
    if (!blocks) return whole('lot not found');
    if (stageIndex >= 3) {
      if (!snapshot.scene || !snapshot.sites) return whole('no buildings kept');
      if (snapshot.siteBaseKey !== fingerprint([snapshot.programmeKey, buildingSeed])) return whole('other sites');
      if (previous.houseSettingsKey !== houseSettingsKey) return whole('other house settings');
      if (architecture !== 'silhouette' && !snapshot.requests) return whole('no placement requests kept');
      // The architecture scopes that changed with the edit must lie in the regenerated blocks.
      const styled = editScope.styleEditScope(snapshot.layouts, partitions, snapshot.sites, { profile: snapshot.siteProfile, quarterHouses: snapshot.siteQuarterHouses, seeds: snapshot.siteSeeds }, { profile: architectureSettings, quarterHouses, seeds: siteSeeds })?.blocks;
      if (!styled || [...styled].some(([layout, set]) => [...set].some(block => !blocks.get(layout)?.has(block)))) return whole('styles outside the edit');
    }
    let requests = 0;
    if (blockCount(blocks)) {
      report('urban-parcels', `Rust · ${blockCount(blocks)} edited block(s): parcels, programme and buildings…`, 1);
      const { blockScope, rebuildTownBlocks } = await import('./urbanRoadRebuild');
      const scopes = snapshot.layouts.map((layout, i) => {
        const scope = blockScope(layout, layouts[i], blocks.get(layout.key) ?? new Set());
        // The sub-layout holds prepared blocks as its input: without the marker, the cut never restores or re-applies them.
        if (scope.layout.config?.blockEdits) {
          const { blockEdits: _marker, ...config } = scope.layout.config;
          scope.layout = { ...scope.layout, config };
        }
        return scope;
      });
      const before = snapshot;
      const { snapshot: rebuilt, result, removed, repeated } = await rebuildTownBlocks(world, scopedBlockSettings(settings, key, partitions, blocks, layouts), key, snapshot, scopes, target, onProgress);
      const fresh = result?.snapshot;
      const removedSites = new Set((before.sites ?? []).filter(site => removed.has(site.parcel_id)).map(site => site.id));
      const kept = <T>(values: Record<string, T> | undefined): Record<string, T> => Object.fromEntries(Object.entries(values ?? {}).filter(([id]) => !removedSites.has(id)));
      snapshot = { ...rebuilt, houseOverrides: { ...kept(before.houseOverrides), ...fresh?.houseOverrides }, houseBaseline: before.houseBaseline && { key: before.houseBaseline.key, originals: { ...kept(before.houseBaseline.originals), ...fresh?.houseBaseline?.originals } } };
      if (layouts !== before.layouts) {
        const prepared = (list: Partition[] | undefined) => list?.map(partition => ({ ...partition, prepared: editScope.preparedOf(layouts.find(layout => layout.key === partition.key) ?? layouts[0]) }));
        Object.assign(snapshot, { partitions: prepared(snapshot.partitions), cadastralPartitions: prepared(snapshot.cadastralPartitions), programmePartitions: prepared(snapshot.programmePartitions) });
      }
      const oldRequests = before.sites && wasmSiteRequests.get(before.sites),
        freshRequests = fresh?.sites && wasmSiteRequests.get(fresh.sites);
      if (snapshot.sites && oldRequests) wasmSiteRequests.set(snapshot.sites, [...oldRequests.filter(request => !removed.has(request.parcel_id)), ...(freshRequests ?? []).filter(request => !repeated.has(request.parcel_id))]);
      requests = fresh?.lastBuildingRequests ?? 0;
    }
    Object.assign(snapshot, { parcelKey, parcelBaseKey, parcelEdits: config.parcels.overrides, quarterZones, capacityKey: undefined });
    if (stageIndex >= 2) snapshot.programmeKey = programmeKey;
    else Object.assign(snapshot, { programmeKey: undefined, programmePartitions: undefined });
    if (stageIndex >= 3) Object.assign(snapshot, { requestKey, siteBaseKey, siteProfile: architectureSettings, siteQuarterHouses: quarterHouses, siteSeeds });
    else Object.assign(snapshot, { requestKey: undefined, siteBaseKey: undefined, buildingKey: undefined, sites: undefined, requests: undefined, siteQuery: undefined, scene: undefined, houseBaseline: undefined, siteSeeds: undefined });
    return { requests };
  };
  const scopedEdit = !retainedLayouts && stageIndex >= 1 ? await scopedBlockEdit() : undefined;
  if (stageIndex >= 1 && (!snapshot.partitions || snapshot.parcelKey !== parcelKey || ((heldCadastre || history?.uses.length) && snapshot.programmeKey !== programmeKey && !snapshot.cadastralPartitions))) await cadastre(heldCadastre);
  const dated = stageIndex >= 2 && history?.uses.length ? datedParcelUses(history.uses, (snapshot.cadastralPartitions ?? snapshot.partitions)![0], config.parcels) : undefined;
  if (dated) config.parcels = dated.config;
  if (stageIndex >= 2 && snapshot.programmeKey !== programmeKey) {
    report('urban-programme', 'Rust · fonctions, besoins, capacités et affectation des parcelles…', 2);
    const programme = () => {
      const partitions = snapshot.cadastralPartitions ?? snapshot.partitions;
      return request('programme', { seed: programmeSeed, layouts: snapshot.layouts, partitions: dated ? partitions!.map(p => ({ ...p, config: dated.config })) : partitions, parcelConfig: config.parcels });
    };
    if (dated || !allocated || allocated !== snapshot.partitions) {
      let response = await programme();
      if (response.error?.includes('[held_partitions]')) {
        await cadastre(false);
        response = await programme();
      }
      snapshot.partitions = required<Partition[]>(response, 'partitions');
    }
    if (snapshot.cadastralPartitions && heldPartitions.has(snapshot.cadastralPartitions)) snapshot.cadastralPartitions = undefined;
    if (dated)
      for (const [id, role] of dated.roles) {
        if (!snapshot.partitions[0].programme?.allocations.some(a => a.parcelId === id && a.role === role)) {
          throw new Error(snapshot.partitions[0].warnings.find(w => w.includes('forced_use_refused:')) ?? 'The dated use does not fit this lot.');
        }
      }
    snapshot.programmePartitions = snapshot.partitions;
    snapshot.programmeKey = programmeKey;
    snapshot.requests = snapshot.sites = snapshot.siteQuery = undefined;
    snapshot.scene = undefined;
    snapshot.capacityKey = snapshot.capacityBasis = undefined;
  }
  // A fresh plan can reindex blocks or move a street. Decide whether the existing merge accepts it before
  // generating any sites, and reuse that decision when installing the result.
  const aligned = localQuarter && previous ? editMerge.alignQuarterEdit(previous, snapshot, localQuarter.quarters, !!previousEditState && editMerge.outlineChanged(previousEditState, editState, localQuarter.quarters)) : undefined;
  const mergeBase = aligned?.baseline ?? previous;
  const quarterSitesOnly =
    stageIndex === 3 &&
    architecture === 'silhouette' &&
    previous?.sites &&
    previous.scene &&
    !Object.keys(previous.houseOverrides ?? {}).length &&
    Object.values(shapeEdits).every(edit => !Object.keys(edit).length) &&
    !Object.values(resolved.layout.overrides?.quarters ?? {}).some(e => e.houseConfig) &&
    ![...Object.values(resolved.parcels.overrides?.parcels ?? {}), ...Object.values(resolved.parcels.overrides?.blocks ?? {})].some(e => e.role || e.houseConfig);
  const quarterTarget = aligned
    ? (editMerge.editTarget(mergeBase?.editState, editState, [aligned.addressed, snapshot.layouts], [previous?.sites]) ?? { blocks: new Map<string, Set<number>>(), parcels: new Set<string>(), reshaped: new Set<string>() })
    : quarterSitesOnly && previous && !retainedLayouts && previous.layoutKey !== layoutKey
      ? editMerge.editTarget(previousEditState, editState, [previous.layouts, snapshot.layouts], [previous.sites])
      : undefined;
  if (quarterTarget && aligned) {
    for (const id of aligned.oldLots) quarterTarget.parcels.add(id);
    for (const block of aligned.trimmed) editScope.addBlock(quarterTarget.blocks, snapshot.layouts[0].key, block);
  }
  const retainedQuarter = aligned?.layouts ?? (previous && quarterTarget && !quarterTarget.parcels.size ? editMerge.retainedEditLayouts(previous, snapshot, quarterTarget) : undefined);
  const quarterBlocks = quarterSitesOnly && Array.isArray(retainedQuarter) ? quarterTarget?.blocks : undefined;
  let scopeNote: string | undefined,
    townChanged = false;
  const installEdit = (editTarget: import('./urbanEditMerge').EditTarget) => {
    if (!mergeBase) return;
    const freshSites = snapshot.sites;
    const merged = editMerge.mergeEditTarget(mergeBase, snapshot, editTarget, retainedQuarter);
    if (merged.reason) {
      scopeNote = 'whole town kept: ' + merged.reason;
      townChanged = editMerge.changedOutside(mergeBase, snapshot, editTarget) > 0.05;
    } else {
      snapshot = merged.snapshot;
      scopeNote = 'merged ' + merged.lots!.size + ' lot(s)';
      const before = previous?.sites && wasmSiteRequests.get(previous.sites),
        after = freshSites && wasmSiteRequests.get(freshSites);
      if (snapshot.sites && snapshot.sites !== freshSites && before && after)
        wasmSiteRequests.set(
          snapshot.sites,
          editMerge.spliceByGroup(
            before,
            after,
            request => request.parcel_id,
            id => merged.lots!.has(id),
          ),
        );
    }
  };
  if (stageIndex >= 3) {
    const styleOnlyChange = !!snapshot.scene && snapshot.siteBaseKey === siteBaseKey && snapshot.requestKey !== requestKey;
    const { styleEditScope, withSiteSeeds, blockPartitions, siteBlocks, mergeSites, blockCount } = editScope;
    // The default city volumes come from urban/massing.rs.
    // The houses crate only runs for the compact/detailed architectures and for edited houses.
    const sitePartitions = (): Partition[] => (snapshot.programmePartitions ?? snapshot.partitions)!;
    const seeded = (partitions: Partition[]): Partition[] => withSiteSeeds(partitions, siteSeeds, snapshot.sites ?? previous?.sites, config.parcels);
    const siteInput = () => ({ seed: buildingSeed, layouts: snapshot.layouts, partitions: seeded(sitePartitions()), architectureCulture: profile });
    /** Complete requests from the JSON stage (houses crate input). */
    const fullSites = async (): Promise<PlacementRequest[]> => required<PlacementRequest[]>(await request('buildingSites', siteInput()), 'placementRequests');
    /** Complete requests of every site of some blocks: the stage run on their lots alone (whole layout, same programme). */
    const blockSiteRequests = async (blocks: import('./urbanEditScope').TownBlocks): Promise<PlacementRequest[]> =>
      blockCount(blocks) ? required<PlacementRequest[]>(await request('buildingSites', { ...siteInput(), partitions: seeded(blockPartitions(sitePartitions(), blocks)) }), 'placementRequests') : [];
    // A style edit (quarter, block, lot or building culture, massing, city-volume seed) regenerates the sites of its
    // lots only (the stage runs on their blocks); every other site keeps its retained object.
    const styled =
      styleOnlyChange && snapshot.sites
        ? styleEditScope(snapshot.layouts, sitePartitions(), snapshot.sites, { profile: snapshot.siteProfile, quarterHouses: snapshot.siteQuarterHouses, seeds: snapshot.siteSeeds }, { profile: architectureSettings, quarterHouses, seeds: siteSeeds })
        : undefined;
    if (styled && snapshot.sites) {
      report('urban-building-sites', `Rust · building sites of ${styled.lots.size} edited lot(s)…`, 3);
      const lots = styled.lots,
        requests = (await blockSiteRequests(styled.blocks)).filter(request => lots.has(request.parcel_id)),
        fresh = requests.map((request, offset) => projectUrbanSite(request as CityPlacementRequest, offset)),
        retained = wasmSiteRequests.get(snapshot.sites);
      snapshot.sites = mergeSites(snapshot.sites, fresh, lots, (site, old, index) => ({ ...site, offset: old?.offset ?? index }));
      if (retained) wasmSiteRequests.set(snapshot.sites, mergeSites(retained, requests, lots));
      if (snapshot.requests) snapshot.requests = mergeSites(snapshot.requests, requests, lots);
      // The engine's descriptor reads the previous profile; edited sites are read from their blocks again.
      snapshot.siteQuery = undefined;
      snapshot.requestKey = requestKey;
      snapshot.siteProfile = architectureSettings;
      snapshot.siteQuarterHouses = quarterHouses;
      snapshot.siteSeeds = siteSeeds;
    } else if (!snapshot.sites || snapshot.requestKey !== requestKey) {
      report('urban-building-sites', 'Rust · domaines constructibles, accès et contraintes des maisons…', 3);
      snapshot.requests = snapshot.siteQuery = undefined;
      const response = await request('buildingSites', { ...siteInput(), visuals: architecture === 'silhouette', ...(quarterBlocks ? { siteBlocks: quarterBlocks } : {}) });
      if (response.error) throw new Error(response.error);
      if (response.sites) {
        snapshot.sites = response.sites;
        snapshot.siteQuery = response.siteQuery;
      } else {
        const requests = required<PlacementRequest[]>(response, 'placementRequests'),
          t0 = performance.now();
        snapshot.sites = requests.map((request, offset) => projectUrbanSite(request as CityPlacementRequest, offset));
        stageMs.siteProjection = performance.now() - t0;
        // City volumes keep only the projection; the complete requests stay in this worker for edits.
        if (architecture === 'silhouette') wasmSiteRequests.set(snapshot.sites, requests);
        else snapshot.requests = requests;
      }
      if (quarterBlocks && snapshot.sites) {
        // A scoped binary pack numbers its own rows. Preserve each selected row's full-stage offset.
        const selected = editScope.blockLots(sitePartitions(), quarterBlocks);
        const offsets = new Map<string, number>();
        let offset = 0;
        for (const partition of sitePartitions())
          for (const a of partition.programme?.allocations ?? []) {
            if (a.role === 'open.garden') continue;
            if (selected.has(a.parcelId)) offsets.set(a.parcelId, offset);
            offset++;
          }
        const fullRequests = wasmSiteRequests.get(snapshot.sites);
        snapshot.sites = snapshot.sites.filter(site => selected.has(site.parcel_id)).map(site => ({ ...site, offset: offsets.get(site.parcel_id)! }));
        if (fullRequests)
          wasmSiteRequests.set(
            snapshot.sites,
            fullRequests.filter(request => selected.has(request.parcel_id)),
          );
      }
      if (aligned && previous?.sites && previousEditState && snapshot.sites && architecture === 'silhouette' && editMerge.onlyUseChanged(previousEditState, editState)) {
        const fullRequests = wasmSiteRequests.get(snapshot.sites);
        snapshot.sites = editMerge.withKeptLooks(previous, snapshot);
        if (fullRequests) wasmSiteRequests.set(snapshot.sites, fullRequests);
      }
      snapshot.requestKey = requestKey;
      snapshot.siteProfile = architectureSettings;
      snapshot.siteQuarterHouses = quarterHouses;
      snapshot.siteSeeds = siteSeeds;
      if (!styleOnlyChange) snapshot.scene = undefined;
    }
    snapshot.siteBaseKey = siteBaseKey;
    const sites = snapshot.sites!;
    const previousSites = new Map(previous?.sites?.map(site => [site.id, site]));
    const changedStyles = new Set<string>();
    if (styleOnlyChange) {
      for (const site of sites) {
        const old = previousSites.get(site.id);
        if (site === old) continue;
        // A reseeded city volume may have a new footprint with the same culture and programme.
        if ((architecture === 'silhouette' && styled?.lots.has(site.parcel_id)) || fingerprint([old?.culture, old?.programme]) !== fingerprint([site.culture, site.programme])) changedStyles.add(site.id);
      }
    }
    /** Complete requests of the given sites: read by id from the engine session, else from this worker's retained stage,
     * else regenerated for their blocks only. */
    const completeSites = async (ids: Set<string>): Promise<PlacementRequest[]> => {
      if (snapshot.requests) return snapshot.requests.filter(request => ids.has(request.id));
      const picked = sites.filter(site => ids.has(site.id));
      if (!picked.length) return [];
      // A few edited houses read their sites by id; a whole town (houses crate) takes the stage in one reply.
      if (snapshot.siteQuery && runtime && picked.length <= 32) {
        const { readUrbanBuildingSite } = await import('../../../rust/bridge/urbanBuildingSite');
        try {
          return await Promise.all(picked.map(site => readUrbanBuildingSite(snapshot.siteQuery!, runtime, site.offset, site.id, sites.length)));
        } catch {
          /* The engine moved on to another snapshot: recompute the stage below. */
        }
      }
      const all = wasmSiteRequests.get(sites) ?? (picked.length === sites.length ? await fullSites() : await blockSiteRequests(siteBlocks(sitePartitions(), picked)));
      const selected = all.filter(request => ids.has(request.id));
      const recovered = new Set(selected.map(request => request.id));
      if (picked.some(site => !recovered.has(site.id))) throw new Error('Unable to recover the placement input for a selected house.');
      return selected;
    };
    if (styleOnlyChange && previous?.requests?.length === sites.length) {
      const updates = new Map((await completeSites(changedStyles)).map(request => [request.id, request]));
      snapshot.requests = previous.requests.map(request => updates.get(request.id) ?? request);
    }
    const retainedBuildings = new Map(previous?.scene?.buildings.map(building => [building.id, building]));
    // Every run replays the edits of the town. The one being made now must succeed or the run is refused; an earlier one
    // whose lot has changed since gives way, and is reported.
    const standing = (kind: 'quarters' | 'blocks' | 'parcels' | 'buildings', id: string | undefined): boolean => id === undefined || previousEditState?.[kind][id] === editState[kind][id];
    const earlierHouse = (site: { id: string; parcel_id: string }): boolean => {
      const visual = sites.find(other => other.id === site.id);
      return !!previousEditState && standing('buildings', site.id) && standing('parcels', site.parcel_id) && standing('blocks', visual && siteBlock(snapshot.layouts, visual)) && standing('quarters', visual && siteQuarter(snapshot.layouts, visual));
    };
    const unkept = new Set<string>();
    /** Whether the edit being made names this house or its lot, not only the block or quarter around it. */
    const namedHouse = (site: { id: string; parcel_id: string }): boolean => !previousEditState || !standing('buildings', site.id) || !standing('parcels', site.parcel_id);
    /** The lots `requests` gave no building to: they keep what they had. Throws when the edit being made named one of them, or
     * when none of the lots of its block or quarter could take it. */
    const unbuiltLots = (scene: PlacementBatch, requests: readonly Pick<PlacementRequest, 'id' | 'parcel_id'>[]): Set<string> => {
      const built = new Set(scene.buildings.map(building => building.parcel_id)),
        missing = requests.filter(request => !built.has(request.parcel_id));
      const asked = requests.filter(request => !earlierHouse(request)),
        refused = missing.filter(request => !earlierHouse(request));
      if (refused.length === asked.length || refused.some(namedHouse)) requireHouseEditSuccess(scene, refused);
      missing.forEach(request => unkept.add(request.id));
      return new Set(missing.map(request => request.parcel_id));
    };
    const blockHouseEdits = Object.values(resolved.parcels.overrides?.blocks ?? {}).some(edit => edit.houseConfig);
    const relevantOverrides = Object.fromEntries(
      sites.flatMap(request => {
        const own = settings.urban?.buildings?.[`${key}/${request.id}`] ?? settings.urban?.buildings?.[request.id];
        const patch = scopedHouseEdit(resolved.layout, resolved.parcels, siteQuarter(snapshot.layouts, request), request.parcel_id, own, blockHouseEdits ? siteBlock(snapshot.layouts, request) : undefined);
        if (architecture === 'silhouette' && (!retainedBuildings.get(request.id) || retainedBuildings.get(request.id)?.recipe_id === 'silhouette')) {
          // A city-volume seed is already in the site (its lot salt); the rest of the patch is the massing edit.
          const { seed: drawn, ...rest } = patch;
          const shape = siteSeeds[request.id] !== undefined && drawn !== undefined && String(drawn) === siteSeeds[request.id] ? rest : patch;
          if (!Object.keys(shape).length) return [];
          if (isMassingEdit(shape)) {
            if (!massingEditApplied(request.programme, shape)) {
              if (!earlierHouse(request) && namedHouse(request)) throw new Error('The edit failed to preserve the existing footprint. Choose a different roof or number of storeys.');
              unkept.add(request.id);
            }
            return [];
          }
        }
        return Object.keys(patch).length ? [[request.id, patch]] : [];
      }),
    );
    const changedOverrides = new Set([...Object.keys(relevantOverrides), ...Object.keys(snapshot.houseOverrides ?? {})].filter(id => fingerprint(relevantOverrides[id]) !== fingerprint(snapshot.houseOverrides?.[id])));
    changedStyles.forEach(id => changedOverrides.add(id));
    const buildingKey = fingerprint(houseSeed === seed ? [architecture, requestKey, config.houses, relevantOverrides] : [architecture, requestKey, config.houses, relevantOverrides, houseSeed]);
    if (architecture === 'silhouette' && (!snapshot.scene || snapshot.buildingKey !== buildingKey)) {
      report('urban-buildings', 'Rust · city volumes…', 4);
      const reuseScene = (previous?.requestKey === requestKey || styleOnlyChange || !!scopedEdit) && snapshot.scene && previous?.houseSettingsKey === houseSettingsKey;
      // A retained scene takes the volumes of its reset lots only: only their sites are projected.
      const resetParcels = reuseScene ? new Set(sites.filter(site => changedOverrides.has(site.id)).map(site => site.parcel_id)) : undefined;
      const sourceScene = siteVisualScene(resetParcels ? sites.filter(site => resetParcels.has(site.parcel_id)) : sites);
      if (styleOnlyChange)
        requireHouseEditSuccess(
          sourceScene,
          sites.filter(site => changedStyles.has(site.id) && previous?.scene?.buildings.some(building => building.parcel_id === site.parcel_id)),
        );
      let scene = reuseScene ? snapshot.scene! : sourceScene;
      if (resetParcels) scene = { ...scene, buildings: [...scene.buildings.filter(b => !resetParcels.has(b.parcel_id)), ...sourceScene.buildings] };
      const edits = Object.keys(relevantOverrides).filter(id => !reuseScene || changedOverrides.has(id));
      const edited = edits.length ? await completeSites(new Set(edits)) : [];
      if (edited.length) {
        // An edited house is planned by the houses crate inside its lot; every other lot keeps its volume.
        const { planUrbanBuildings } = await import('../../../rust/bridge/architecture');
        const { defaultHouseConfig } = await import('../../../rust/bridge/houses');
        const parcels = new Set(edited.map(request => request.parcel_id));
        const requests = withRetainedNeighbors(
          edited.map(request => {
            const patch = relevantOverrides[request.id],
              draw = patch.seed ?? (houseSeed === seed ? request.seed : `${houseSeed}/${request.id}`);
            return applyHouseEdit(request, merge<HouseConfig>(defaultHouseConfig(), { pack: request.culture.pack, mode: request.culture.mode }, request.config, config.houses.house_config, patch, { seed: draw, count: 1 }));
          }),
          scene.buildings.filter(building => !parcels.has(building.parcel_id)),
        );
        const planned = await planUrbanBuildings({ schema_version: '1', requests, settings: { ...config.houses, house_config: undefined, floors: undefined } }, runtime);
        for (const lot of unbuiltLots(planned, requests)) parcels.delete(lot);
        scene = {
          ...scene,
          buildings: [...scene.buildings.filter(building => !parcels.has(building.parcel_id)), ...planned.buildings],
          refusals: planned.refusals.filter(refusal => parcels.has(refusal.parcel_id)),
          open_spaces: [...scene.open_spaces.filter(space => !parcels.has(space.parcel_id)), ...planned.open_spaces.filter(space => parcels.has(space.parcel_id))],
          materials: planned.materials,
          ...(planned.plan_archives ? { plan_archives: planned.plan_archives } : {}),
        };
      }
      snapshot.scene = scene;
      snapshot.houseBaseline = undefined;
      snapshot.lastBuildingRequests = edited.length + changedStyles.size + (scopedEdit?.requests ?? 0);
      snapshot.houseSettingsKey = houseSettingsKey;
      snapshot.partitions = snapshot.programmePartitions ?? snapshot.partitions;
      snapshot.houseOverrides = structuredClone(relevantOverrides);
      snapshot.buildingKey = buildingKey;
      // City volumes keep the programme's capacities.
      snapshot.capacityKey = buildingKey;
    } else if (architecture === 'silhouette') {
      snapshot.lastBuildingRequests = 0;
      report('urban-buildings', 'Rust · city volumes reused', 5);
    } else if (!snapshot.scene || snapshot.buildingKey !== buildingKey) {
      report('urban-buildings', 'Chargement du moteur Rust des maisons…', 4);
      const { planUrbanBuildings } = await import('../../../rust/bridge/architecture');
      const baselineKey = fingerprint([requestKey, houseSettingsKey]);
      const reuseBaseline = !!snapshot.scene && (snapshot.houseBaseline?.key === baselineKey || ((previous?.requestKey === requestKey || styleOnlyChange || !!scopedEdit) && snapshot.houseSettingsKey === houseSettingsKey));
      // A saved detailed scene can outlive both its full placement requests and its native session.
      // Recover complete inputs only for houses that need planning. Keep a partial set out of the town cache.
      if (!reuseBaseline) snapshot.requests ??= await completeSites(new Set(sites.map(site => site.id)));
      const inputs = snapshot.requests ?? (await completeSites(changedOverrides));
      const sourceRequests =
        houseSeed === seed
          ? inputs
          : inputs.map(request => {
              const draw = `${houseSeed}/${request.id}`;
              return { ...request, seed: draw, ...(request.config ? { config: { ...request.config, seed: draw } } : {}) };
            });
      let baseline: PlacementBatch,
        baselineRequests = 0;
      if (reuseBaseline && snapshot.scene) {
        snapshot.houseBaseline = { key: baselineKey, originals: { ...snapshot.houseBaseline?.originals } };
        let retainedScene = snapshot.scene;
        const changed = sourceRequests.filter(({ id }) => changedStyles.has(id) || (changedOverrides.has(id) && snapshot.houseOverrides?.[id] && !snapshot.houseBaseline!.originals[id]));
        if (changed.length) {
          const parcels = new Set(changed.map(request => request.parcel_id));
          const neighbours = retainedScene.buildings.filter(building => !parcels.has(building.parcel_id));
          const sources = await planUrbanBuildings({ schema_version: '1', requests: withRetainedNeighbors(changed, neighbours), settings: config.houses }, runtime);
          requireHouseEditSuccess(sources, changed);
          retainedScene = mergeHouseDelta(retainedScene, sources, parcels);
          baselineRequests = changed.length;
          for (const id of changedStyles) delete snapshot.houseBaseline.originals[id];
        }
        const originals = Object.entries(snapshot.houseBaseline.originals)
          .filter(([id]) => changedOverrides.has(id))
          .map(([, original]) => original);
        baseline = originals.length
          ? mergeHouseDelta(
              retainedScene,
              { ...retainedScene, buildings: originals.flatMap(value => value.buildings), refusals: originals.flatMap(value => value.refusals), open_spaces: originals.flatMap(value => value.open_spaces) },
              new Set(originals.map(value => value.parcelId)),
            )
          : retainedScene;
      } else {
        report('urban-buildings', 'Rust · plans sources des maisons avant les modifications individuelles…', 0, sourceRequests.length);
        baseline = await planUrbanBuildings({ schema_version: '1', requests: sourceRequests, settings: config.houses }, runtime, { progress: (completed, total) => report('urban-buildings', `Rust · maisons sources ${completed}/${total}…`, completed, total) });
        baselineRequests = sourceRequests.length;
        snapshot.houseBaseline = { key: baselineKey, originals: {} };
      }
      // Canonical replay: restore only touched source houses, then apply the
      // current explicit house overrides in stable site order. A seed/recipe
      // import follows exactly the same path as an interactive local edit.
      let requests = sourceRequests.filter(request => relevantOverrides[request.id] && (!reuseBaseline || changedOverrides.has(request.id)));
      const changedParcels = new Set(requests.map(request => request.parcel_id));
      for (const request of requests)
        if (!snapshot.houseBaseline!.originals[request.id]) {
          snapshot.houseBaseline!.originals[request.id] = {
            parcelId: request.parcel_id,
            buildings: baseline.buildings.filter(building => building.parcel_id === request.parcel_id),
            refusals: baseline.refusals.filter(refusal => refusal.parcel_id === request.parcel_id),
            open_spaces: baseline.open_spaces.filter(space => space.parcel_id === request.parcel_id),
          };
        }
      if (Object.keys(relevantOverrides).length) {
        const { defaultHouseConfig } = await import('../../../rust/bridge/houses');
        requests = requests.map(request => {
          const patch = relevantOverrides[request.id];
          if (!patch) return request;
          const seed = patch.seed ?? request.seed;
          const house = merge<HouseConfig>(defaultHouseConfig(), { pack: request.culture.pack, mode: request.culture.mode }, request.config, config.houses.house_config, config.houses.floors === undefined ? undefined : { overrides: { floors: config.houses.floors } }, patch, {
            seed,
            count: 1,
          });
          return applyHouseEdit(request, house);
        });
      }
      requests = withRetainedNeighbors(
        requests,
        baseline.buildings.filter(building => !changedParcels.has(building.parcel_id)),
      );
      // The native batch header deliberately outranks request.config. Split only
      // at explicit per-house overrides so a global floor/model control cannot
      // overwrite the user's more local choice. Keep original order and pass
      // earlier groups as binding occupations to the following group.
      const groups: { requests: PlacementRequest[]; settings: PlacementBatchSettings; key: string }[] = [];
      for (const request of requests) {
        const specific = relevantOverrides[request.id];
        const header = specific ? { ...config.houses, floors: undefined, house_config: undefined } : config.houses;
        const headerKey = fingerprint(header),
          previous = groups[groups.length - 1];
        if (previous?.key === headerKey) previous.requests.push(request);
        else groups.push({ requests: [request], settings: header, key: headerKey });
      }
      let delta: PlacementBatch | undefined,
        done = 0;
      for (const group of groups) {
        const batch = await planUrbanBuildings({ schema_version: '1', requests: delta ? withRetainedNeighbors(group.requests, delta.buildings) : group.requests, settings: group.settings }, runtime, {
          progress: completed => report('urban-buildings', `Rust · maisons ${done + completed}/${requests.length}…`, done + completed, requests.length),
        });
        const unbuilt = unbuiltLots(batch, group.requests);
        for (const lot of unbuilt) changedParcels.delete(lot);
        if (unbuilt.size) Object.assign(batch, { refusals: batch.refusals.filter(refusal => !unbuilt.has(refusal.parcel_id)), open_spaces: batch.open_spaces.filter(space => !unbuilt.has(space.parcel_id)) });
        delta = delta ? mergeHouseDelta(delta, batch, new Set()) : batch;
        done += group.requests.length;
      }
      snapshot.scene = delta ? mergeHouseDelta(baseline, delta, changedParcels) : baseline;
      const order = new Map(sites.map((site, index) => [site.parcel_id, index]));
      const byParcel = (a: { parcel_id: string }, b: { parcel_id: string }) => (order.get(a.parcel_id) ?? 0) - (order.get(b.parcel_id) ?? 0);
      snapshot.scene = { ...snapshot.scene, buildings: [...snapshot.scene.buildings].sort(byParcel), refusals: [...snapshot.scene.refusals].sort(byParcel), open_spaces: [...snapshot.scene.open_spaces].sort(byParcel) };
      // Houses returns an open outcome; its architectural deficit is declared by
      // the actual Core request. Join the two on the whole retained scene (as
      // the scene stream does) so built capacity and every display
      // read one attested outcome. Idempotent on already carried baselines.
      snapshot.scene = carryUrbanOpenDeficits(snapshot.partitions!, snapshot.scene, sites);
      for (const id of Object.keys(snapshot.houseBaseline!.originals)) if (!relevantOverrides[id]) delete snapshot.houseBaseline!.originals[id];
      if (snapshot.scene.plan_archives) {
        const retainedArchives = new Set<string>();
        const retain = (building: PlacementBatch['buildings'][number]): void => {
          const resolved = building.resolved as { archive_id?: unknown } | undefined;
          if (resolved && typeof resolved.archive_id === 'string') retainedArchives.add(resolved.archive_id);
        };
        snapshot.scene.buildings.forEach(retain);
        for (const original of Object.values(snapshot.houseBaseline!.originals)) original.buildings.forEach(retain);
        snapshot.scene.plan_archives = Object.fromEntries(Object.entries(snapshot.scene.plan_archives).filter(([id]) => retainedArchives.has(id)));
      }
      snapshot.lastBuildingRequests = baselineRequests + requests.length + (scopedEdit?.requests ?? 0);
      snapshot.houseSettingsKey = houseSettingsKey;
      // Settings remain editable after a generation. Retained provenance owns
      // its small patch records; it must not alias a later input edit.
      snapshot.houseOverrides = structuredClone(relevantOverrides);
      snapshot.buildingKey = buildingKey;
    } else {
      snapshot.lastBuildingRequests = 0;
      report('urban-buildings', 'Rust · maisons conservées réutilisées', 5);
    }
    const forced = (edit: { role?: string } | undefined): string | undefined => (edit?.role && edit.role !== 'auto' && !edit.role.startsWith('open.') ? edit.role : undefined),
      ownLots = resolved.parcels.overrides?.parcels ?? {},
      forcedUses = Object.entries(ownLots).flatMap(([id, edit]) => (forced(edit) ? [{ role: forced(edit)!, parcels: [id], earlier: !!previousEditState && standing('parcels', id) }] : []));
    if (Object.values(resolved.parcels.overrides?.blocks ?? {}).some(edit => forced(edit))) {
      const blocks = new Map<string, { role: string; parcels: string[]; earlier: boolean }>();
      for (const site of sites) {
        const block = siteBlock(snapshot.layouts, site),
          role = block === undefined ? undefined : forced(resolved.parcels.overrides?.blocks?.[block]);
        if (!role || forced(ownLots[site.parcel_id])) continue;
        const use = blocks.get(block!) ?? { role, parcels: [], earlier: !!previousEditState && standing('blocks', block) };
        use.parcels.push(site.parcel_id);
        blocks.set(block!, use);
      }
      forcedUses.push(...blocks.values());
    }
    // A lot's fence edit reaches its house yard (`YardHouse.enclosure`, cityLotEnclosures.ts); the engine never sets it.
    const fences = resolved.parcels.overrides?.parcels ?? {};
    type Fenced = PlacementBatch['buildings'][number] & { enclosure?: string };
    if (snapshot.scene && (Object.values(fences).some(edit => edit.enclosure) || snapshot.scene.buildings.some(building => (building as Fenced).enclosure))) {
      snapshot.scene = {
        ...snapshot.scene,
        buildings: snapshot.scene.buildings.map(building => {
          const kind = fences[building.parcel_id]?.enclosure,
            own = (building as Fenced).enclosure;
          if (kind === own) return building;
          const next: Fenced = { ...building };
          if (kind) next.enclosure = kind;
          else delete next.enclosure;
          return next;
        }),
      };
    }
    // A forced use the ground cannot carry (size, slope, no model) leaves it open: name the cause (page/generation.ts words it).
    const refused = refusedUse(
      forcedUses.filter(use => !use.earlier),
      sites,
      snapshot.scene!,
    );
    for (const use of forcedUses) if (use.earlier && refusedUse([use], sites, snapshot.scene!)) unkept.add(use.parcels[0]);
    snapshot.unkeptEdits = unkept.size ? [...unkept] : undefined;
    if (refused?.cause) throw new Error(`forced_use_refused:${refused.cause}:${refused.role}`);
    if (refused)
      requireHouseEditSuccess(
        snapshot.scene!,
        refused.parcels.map(parcel_id => ({ id: `${parcel_id}/building`, parcel_id })),
      );
    // Capacity reads the completed scene and allocations, including every retained neighbour.
    if (quarterTarget) installEdit(quarterTarget);
    if (snapshot.capacityKey !== buildingKey) {
      report('urban-built-capacity', 'Rust · bilan du programme d’après les plans bâtis conservés…', 4);
      // Reconciliation is an evidence calculation, not a cadastral edit. Keep
      // authoritative parcel objects instead of installing a second JSON
      // floating-point round trip of their coordinates and access contacts.
      // Unchanged capacity facts reuse the reconciled partitions; a few changed
      // lots are reconciled alone in Rust (`urbanCapacityDelta`). The basis travels with the snapshot.
      // Rust `reconcile_built` reads partitions and scene only: the town layouts are not uploaded with it.
      const { reconcileBuiltCapacity } = await import('./urbanCapacityDelta');
      const capacity = await reconcileBuiltCapacity(snapshot.partitions!, snapshot.scene, async (partitions, scene) => required<Partition[]>(await request('builtCapacity', { partitions, scene, parcelConfig: config.parcels }), 'partitions'), snapshot.capacityBasis);
      snapshot.partitions = capacity.partitions;
      snapshot.capacityBasis = capacity.basis;
      capacityMode = `${capacity.mode}:${capacity.parcels}${capacity.fallback ? `:${capacity.fallback}` : ''}`;
      snapshot.capacityKey = buildingKey;
    }
  }
  // Local edit invariant: when only local edits changed, this run gives the edit's target alone; everything else keeps
  // the previous snapshot's objects (`urbanEditMerge`).
  if (!retainedLayouts) {
    if (!quarterTarget || stageIndex < 3) {
      const editTarget = quarterTarget ?? (previous && editMerge.editTarget(previousEditState, editState, [previous.layouts, snapshot.layouts], [previous.sites, snapshot.sites]));
      if (editTarget) installEdit(editTarget);
    }
    snapshot.editState = editState;
  }
  if (stageIndex >= 3 && dated) {
    const built = new Set(snapshot.scene?.buildings.map(b => b.parcel_id));
    if ([...dated.roles.keys()].some(id => !built.has(id))) throw new Error('The dated building could not be built on the retained lot.');
  }
  // An earlier stopping stage intentionally removes the display of downstream products while retaining them for reuse.
  snapshot.stage = target;
  const townName = (other: string): string | undefined => world.names?.entries.find(entry => entry.id === `settlement:${other}`)?.text ?? world.settlements?.find(s => s.key === other)?.name;
  snapshot.warnings = [
    ...new Set([
      ...snapshot.layouts.flatMap(layout => layout.warnings.map(warning => nameNeighbourWarning(warning, townName))),
      ...(stageIndex >= 1 ? (snapshot.partitions?.flatMap(partition => partition.warnings) ?? []) : []),
      ...(stageIndex >= 3 ? (snapshot.scene?.refusals.map(refusal => `${refusal.code}: ${refusal.message}`) ?? []) : []),
      ...(scopeNote && townChanged ? [`Local edit: the plan changed outside the edited element (${scopeNote.slice('whole town kept: '.length)}); the whole regenerated town is shown.`] : []),
    ]),
  ];
  if (stageIndex >= 3 && history && growthSource && history.population < history.peak) {
    peaks.set(growthSource.layout, snapshot);
    const { declineTown } = await import('./townDecline');
    const protectedLots = Array.from(dated?.roles.keys() ?? [], parcelId => ({ parcelId }));
    const result = declineTown(snapshot, { peakPopulation: history.peak, ...history.occupation[history.occupation.length - 1], steps: history.occupation.slice(0, -1), protected: [...protectedLots, ...(growth?.protectedBuildings ?? []).map(buildingId => ({ buildingId }))] });
    snapshot = { ...result.snapshot, declineCounts: result.state.counts };
  }
  const projection = stageIndex < 3 ? { ...snapshot, scene: undefined, partitions: stageIndex === 0 ? undefined : stageIndex === 1 ? (snapshot.cadastralPartitions ?? snapshot.partitions) : (snapshot.programmePartitions ?? snapshot.partitions) } : snapshot;
  const projected = performance.now();
  const urban = projectRustTown(projection, selected.population, history?.culture ?? options.culture);
  stageMs.townProjection = performance.now() - projected;
  snapshot.buildingIds = projection.buildingIds;
  snapshot.timings = Object.fromEntries(Object.entries(stageMs).map(([stage, ms]) => [stage, Math.round(ms)]));
  report('urban-complete', `Rust · ${target === 'buildings' ? 'maisons' : target === 'programme' ? 'programme' : target === 'parcels' ? 'parcelles' : 'plan'} prêt`, 5);
  return {
    urban,
    snapshot,
    stats: {
      'v2.urbanBackend': snapshot.backend,
      [`v2.urbanBackend:${key}`]: snapshot.backend,
      [`v2.urbanStage:${key}`]: target,
      [`v2.urbanRefusals:${key}`]: stageIndex >= 3 ? (snapshot.scene?.refusals.length ?? 0) : 0,
      [`v2.housesRegenerated:${key}`]: stageIndex >= 3 ? (snapshot.lastBuildingRequests ?? 0) : 0,
      ...(scopeNote || wholeTown ? { [`v2.localEditScope:${key}`]: [scopeNote, wholeTown && `whole town rebuilt: ${wholeTown}`].filter(Boolean).join(', ') } : {}),
      ...(capacityMode ? { [`v2.builtCapacityMode:${key}`]: capacityMode } : {}),
      [`v2.urbanWarnings:${key}`]: [...new Set(snapshot.warnings)].join(' | '),
      ...(wasmMode ? { [`v2.urbanWasm:${key}`]: wasmMode } : {}),
    },
  };
}
