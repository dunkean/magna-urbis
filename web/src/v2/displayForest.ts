import { fortificationClearings } from '../render/forestClearance';
import { cityForestInput } from '../render/cityEnvironment';
import { retainedDecorOf } from './decorTerrain';
import { forestRetainedRiverSegments } from '../../../rust/bridge/terrainForestRiparian';
import type { ResolvedAppearance } from '../render/appearanceRecipe';
import { nativeTerrainLayer, nativeTerrainOf } from './nativeProducts';
import { riverSegments } from '../ui/vectorWaterRender';
import type { VectorWater } from '../ui/vectorWater';
import { waterClimate } from '../render/waterRegime';
import type { ClimateZone } from '../../../rust/bridge/terrainClimate';
import { buildForestField, type ForestField, type ForestOccupation, type LandDetail } from '../../../rust/bridge/terrainForest';
import type { LandUseLayer, World } from '../gen/types';
import type { V2Settings } from './contracts';
import { displayClimateOverride, displayTerrainSettings } from './displayBiome';
import { buildingOccupationShapes, forestOccupation, forestOccupationRegion, packOccupationShapes, withOccupationShapes, withOccupationShapesRegion, occupationMergeSlot } from '../ui/forestOccupation';
import { localOccupationRegions, type EditRect } from './localEditRegion';
import type { Building3dScene } from '../render/urbanBuildingGeometry';
import { landDetail, withLandDetail, worldLandCultures } from '../ui/landDetail';
import { retainTerrainDisplayPreparation, runDisplayJob, registerDisplayLanduse, displayWorkerEpoch, type WorkerOccupation } from './displayPrep';
import { productOwner, productRevision } from '../render/displayProduct';
import { forestCorridors, streetCorridors, type ForestCorridor } from '../render/forestRoom';
import { layoutStreetPavements } from '../render/roadPavement';
import { nativeCitiesOf } from './nativeProducts';
import { seedSubset } from '../../../rust/bridge/generationSeed';
import { executionRuntime } from '../ui/executionProfile';
import { activityScene } from './activitySites';
import { rustSettlementRaster } from './rustUrban';
import { riverCover } from '../render/world/treesWater';
import { materialTerrainSource } from './display/materialInputs';
import { isUnderdarkBiome } from '../gen/biomes';

/** Displayed river geometry for the gallery envelope (vector water, hydraulic widths). Without it the forest field falls
 * back to one point per routing river cell, and the bank envelope became a chain of discs, one per 78 m cell: the
 * riverside trees and their colour stood in a row of equal round patches. */
export function forestDisplayRivers(water: VectorWater | undefined, zone?: ClimateZone): Float32Array | undefined {
  if (!water?.rivers?.rivers.length) return undefined;
  // Material segments carry the regime of an average year in their colour (r: running water share, b > .5: plume).
  const segments = riverSegments(water, { style: 'render-v2', showLakes: true, showOxbows: false, riverArea: water.riverArea ?? 0.02, riverMode: 'vector', overlay: 'none', material: true, ...(zone ? { season: { zone } } : {}) });
  const aridity = zone ? waterClimate({ zone }).aridity : 0,
    out: number[] = [];
  for (let k = 0; k + 8 < segments.length; k += 9) {
    if (segments[k + 8] > 0.5) continue;
    // The gallery follows the water a course has. Humid zones keep every bank. In dry zones a flowing reach keeps
    // clumps with breaks of irregular length, a dry bed only small clumps at long intervals: a seeded noise along the
    // course (world position, so stable under resegmentation) keeps a share of the bank set by the running water.
    if (aridity > 0) {
      const running = segments[k + 6],
        x = 0.5 * (segments[k] + segments[k + 2]),
        y = 0.5 * (segments[k + 1] + segments[k + 3]);
      const share = 1 - aridity * (1 - (0.12 + 0.5 * running));
      const clumps = 0.65 * galleryNoise(x / 260, y / 260) + 0.35 * galleryNoise(x / 90 + 17.3, y / 90 - 5.1);
      if (clumps > galleryQuantile(share)) continue;
    }
    for (let i = 0; i < 9; i++) out.push(segments[k + i]);
  }
  return Float32Array.from(out);
}
/** Level of the clump noise below which a share of the bank lies (its measured quantiles), so the kept share is the asked one. */
const GALLERY_QUANTILES: readonly [number, number][] = [
  [0, 0],
  [0.05, 0.239],
  [0.12, 0.305],
  [0.25, 0.385],
  [0.5, 0.499],
  [0.75, 0.613],
  [0.95, 0.759],
  [1, 1],
];
function galleryQuantile(share: number): number {
  for (let i = 1; i < GALLERY_QUANTILES.length; i++) {
    const [q1, v1] = GALLERY_QUANTILES[i],
      [q0, v0] = GALLERY_QUANTILES[i - 1];
    if (share <= q1) return v0 + ((v1 - v0) * (share - q0)) / (q1 - q0);
  }
  return 1;
}
/** Value noise in [0, 1] (smooth, fixed seed): the clumping of dry-zone galleries along their course. */
function galleryNoise(x: number, y: number): number {
  const hash = (i: number, j: number): number => {
    let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ 0x5bd1e995;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  };
  const i = Math.floor(x),
    j = Math.floor(y),
    u = x - i,
    v = y - j,
    su = u * u * (3 - 2 * u),
    sv = v * v * (3 - 2 * v);
  const a = hash(i, j),
    b = hash(i + 1, j),
    c = hash(i, j + 1),
    d = hash(i + 1, j + 1);
  return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv;
}
/** Field key part of its river geometry (terrainForest key: …:water:segments:enabled:density:clearings:occupation…). */
const builtWithRivers = (field: ForestField): boolean => {
  const rivers = field.key.split(':')[7];
  return !!rivers && rivers !== '-';
};
/** Forest fields live with the retained height raster. The key distinguishes water, climate and forest settings. */
const cache = new WeakMap<object, Map<string, ForestField>>();
type OccupationParts = { occupation: Promise<ForestOccupation | undefined>; detail: Promise<LandDetail | undefined> };
interface OccupationEntry {
  cultureKey: string;
  networkKey: string;
  whole?: ForestOccupation;
  complete?: boolean;
  parts?: OccupationParts;
}
const workerOccupations = new WeakMap<Uint8Array, WorkerOccupation>();
const occupations = new WeakMap<LandUseLayer, Map<string, OccupationEntry>>();
/** A map with roads but no land use yet still clears its road corridors through the natural woods. */
const emptyLanduse: LandUseLayer = { areas: [], reserve: [], farmsteads: [] };
const holdingsByLanduse = new WeakMap<LandUseLayer, LandUseLayer>();
/** Land use holds a snapshot of the ways at generation time. V2 supplies the current ways separately. */
function forestHoldings(world: World): LandUseLayer {
  const landuse = productOwner(world.landuse) ?? emptyLanduse;
  if (!landuse.forestCorridors && !landuse.replaced && !landuse.farmsReplaced) return landuse;
  let holdings = holdingsByLanduse.get(landuse);
  if (!holdings) {
    const { replaced: _replaced, farmsReplaced: _farms, ...shown } = landuse;
    holdings = { ...shown, forestCorridors: undefined };
    holdingsByLanduse.set(landuse, holdings);
  }
  return holdings;
}
/** Every way of the world as a forest corridor: regional roads by class (tracks stay covered, country roads clear)
 * and the streets of the towns, so no tree is rooted on a street, in 2D as in 3D. */
function v2Corridors(world: World): ForestCorridor[] {
  const layouts = nativeCitiesOf(world).flatMap(city => city.layouts ?? []);
  return forestCorridors(
    world,
    false,
    layouts.flatMap(layout => streetCorridors(layout.streets, layoutStreetPavements(layout))),
  );
}
function occupationEntry(world: World): OccupationEntry {
  retainTerrainDisplayPreparation(world);
  const landuse = forestHoldings(world);
  const region = world.debug?.v2RustRegion as { placement?: { activities?: object }; roads?: { nodes?: object } } | undefined;
  const cultureKey = JSON.stringify(worldLandCultures(world));
  const networkKey = `${productRevision(world.roads)}:${productRevision(region?.placement?.activities)}:${productRevision(region?.roads?.nodes)}`;
  const key = `${networkKey}:${nativeCitiesOf(world)
    .map(city => productRevision(city.layouts))
    .join(',')}:${cultureKey}`;
  let entries = occupations.get(landuse);
  if (!entries) {
    entries = new Map();
    occupations.set(landuse, entries);
  }
  let entry = entries.get(key);
  if (!entry) {
    entry = { cultureKey, networkKey };
    entries.set(key, entry);
    if (entries.size > 4) entries.delete(entries.keys().next().value!);
  }
  return entry;
}
/** The last occupation made whole, and the world it was made for: a local town edit of that world rasterises again only
 * the region it changed (localEditRegion.ts), on the page, in a few milliseconds. */
let lastOccupation: { world: World; entry: OccupationEntry } | undefined;
function noteOccupation(world: World, entry: OccupationEntry): void {
  if (entry.complete) lastOccupation = { world, entry };
}
/** Completes `entry` from the last occupation when `world` is a local edit of its world; false otherwise. */
function regionalOccupation(world: World, entry: OccupationEntry): boolean {
  const held = lastOccupation,
    previous = held?.entry.whole;
  if (!held || !previous || held.entry.cultureKey !== entry.cultureKey || held.entry.networkKey !== entry.networkKey || held.world === world) return false;
  const sameLand = held.world.landuse === world.landuse;
  const rects = localOccupationRegions(held.world, world);
  if (!rects) return false;
  const ways = v2Corridors(world),
    occupation = rects.length ? forestOccupationRegion(previous, forestHoldings(world), rects, ways, fortificationClearings(nativeCitiesOf(world).flatMap(city => city.layouts ?? []))) : previous;
  if (!occupation) return false;
  if (!sameLand) {
    // An edited field or wood: the occupied ground is made again there only, the holdings by the worker.
    const landuse = forestHoldings(world),
      cultures = worldLandCultures(world),
      registered = registerDisplayLanduse(landuse),
      coverage = { ...occupation, ways, detail: undefined },
      detail = registered.ready.then(() => runDisplayJob('detail', { landuseRevision: registered.revision, cultures })).catch(() => landDetail(landuse, cultures));
    entry.parts = { occupation: Promise.resolve(coverage), detail };
    void detail.then(value => {
      entry.whole = { ...coverage, detail: value };
      entry.complete = true;
      noteOccupation(world, entry);
    });
    return true;
  }
  // The holdings detail is a land-use product: the edit kept it.
  entry.whole = { ...occupation, ways, detail: previous.detail };
  entry.complete = true;
  entry.parts = { occupation: Promise.resolve({ ...entry.whole, detail: undefined }), detail: Promise.resolve(previous.detail) };
  noteOccupation(world, entry);
  return true;
}
/** How much of the ground at these points natural woods cover where no land use holds it (0..1); undefined before the
 * woods of the map are known. Reads the field the map is drawn with, computes nothing. */
export function naturalWoods(world: World, points: readonly { x: number; y: number }[]): number | undefined {
  const shown = [...(cache.get(retainedDecorOf(world.terrain)?.raster.height ?? world.terrain.height.data)?.values() ?? [])].at(-1) ?? nativeTerrainLayer(world)?.v2ForestField;
  if (!shown || !points.length) return undefined;
  const { x, y, width, n, rgba } = shown,
    cell = (v: number): number => Math.max(0, Math.min(n - 1, Math.floor((v / width) * n)));
  return points.reduce((sum, p) => sum + rgba[(cell(p.y - y) * n + cell(p.x - x)) * 4] / 255, 0) / points.length;
}
/** Land-use/corridor revision, independent from presentation and visibility. Synchronous consumers reuse the async product. */
export function v2ForestOccupation(world: World): ForestOccupation | undefined {
  const entry = occupationEntry(world);
  if (!entry.complete && !entry.parts) regionalOccupation(world, entry);
  if (!entry.complete) {
    const ways = v2Corridors(world),
      landuse = forestHoldings(world);
    entry.whole = withLandDetail(forestOccupation(landuse, undefined, undefined, ways, fortificationClearings(nativeCitiesOf(world).flatMap(city => city.layouts ?? []))), landuse, worldLandCultures(world));
    entry.complete = true;
    noteOccupation(world, entry);
  }
  return entry.whole;
}
/** One preparation lane for occupation, holdings, footprint merges and display forest overrides. */
export function v2ForestOccupationParts(world: World): OccupationParts {
  const entry = occupationEntry(world),
    landuse = forestHoldings(world);
  if (!entry.complete && !entry.parts) regionalOccupation(world, entry);
  if (entry.complete || typeof Worker === 'undefined' || typeof document === 'undefined') {
    const whole = v2ForestOccupation(world);
    return (entry.parts ??= { occupation: Promise.resolve(whole && { ...whole, detail: undefined }), detail: Promise.resolve(whole?.detail) });
  }
  if (!entry.parts) {
    const registered = registerDisplayLanduse(landuse),
      revision = productRevision(entry),
      ways = v2Corridors(world);
    const occupation = registered.ready
      .then(() => runDisplayJob('occupation', { landuseRevision: registered.revision, revision, corridors: ways, clearings: fortificationClearings(nativeCitiesOf(world).flatMap(city => city.layouts ?? [])) }))
      .then(result => {
        if (result) workerOccupations.set(result.rgba, { landuseRevision: registered.revision, revision, epoch: registered.epoch });
        return result;
      })
      .catch(() => forestOccupation(landuse, undefined, undefined, ways, fortificationClearings(nativeCitiesOf(world).flatMap(city => city.layouts ?? []))));
    // Let every occupation subscriber post its dependent merge before sending optional detail.
    // A main-thread task boundary preserves that order even when the page is CPU-throttled.
    // Holdings take the crops of the culture of the nearest place.
    const cultures = worldLandCultures(world);
    const detail = occupation
      .then(() => new Promise<void>(resolve => setTimeout(resolve, 0)))
      .then(() => registered.ready)
      .then(() => runDisplayJob('detail', { landuseRevision: registered.revision, cultures }))
      .catch(() => landDetail(landuse, cultures));
    const parts = (entry.parts = { occupation, detail });
    void Promise.all([occupation, detail]).then(
      ([o, d]) => {
        entry.whole = o && { ...o, detail: d };
        entry.complete = true;
        noteOccupation(world, entry);
      },
      () => {
        if (entry.parts === parts) entry.parts = undefined;
      },
    );
  }
  return entry.parts;
}
/** One merge per base-plane/accepted-footprint revision; 3D's sync consumer reads the same slot. `region`: the merge
 * of the world a local edit was made from and the boxes it changed (localEditRegion.ts): only those are merged again. */
export function withBuildingOccupationAsync(base: ForestOccupation | undefined, scene: Building3dScene, region?: { previous: ForestOccupation; rects: readonly EditRect[] }): Promise<ForestOccupation | undefined> {
  if (!(scene.occupationBuildings ?? scene.buildings).length) return Promise.resolve(base);
  const slot = occupationMergeSlot(base, scene);
  if (slot.value) return Promise.resolve(slot.value.detail === base?.detail ? slot.value : { ...slot.value, detail: base?.detail });
  if (slot.pending) return slot.pending.then(value => value && (value.detail === base?.detail ? value : { ...value, detail: base?.detail }));
  if (region && !region.rects.length) return Promise.resolve((slot.value = { ...region.previous, detail: base?.detail, ways: base?.ways, clearings: base?.clearings }));
  const shapes = buildingOccupationShapes(scene);
  if (!shapes) return Promise.resolve(base);
  const regional = region && withOccupationShapesRegion(region.previous, base, shapes, region.rects);
  if (regional) return Promise.resolve((slot.value = { ...regional, detail: base?.detail, ways: base?.ways }));
  const local = (): ForestOccupation => withOccupationShapes(base, shapes);
  const packed = packOccupationShapes(shapes);
  const ref = base && workerOccupations.get(base.rgba),
    retained = ref?.epoch === displayWorkerEpoch() ? ref : undefined;
  const job =
    typeof Worker === 'undefined' || typeof document === 'undefined'
      ? Promise.resolve(local())
      : runDisplayJob('merge', { retained, source: !retained && base ? { x: base.x, y: base.y, width: base.width, n: base.n, rgba: base.rgba, key: base.key, clearings: base.clearings, ways: base.ways } : undefined, shapes: packed }, [packed.buffer]).catch(local);
  slot.pending = job
    .then(result => (slot.value = { ...result, detail: base?.detail, ways: base?.ways }))
    .finally(() => {
      slot.pending = undefined;
    });
  return slot.pending;
}
interface BuildingOccupation {
  key: string;
  networkKey: string;
  /** Revision of the base occupation (land use, ways, layouts) and of the activity buildings it was merged from. */
  base: string;
  read(): ForestOccupation | Promise<ForestOccupation | undefined> | undefined;
}
const buildingOccupationByTerrain = new WeakMap<object, Map<string, BuildingOccupation>>();
const lastBuildingOccupation = new WeakMap<object, { world: World; entry: BuildingOccupation }>();
/** The occupation of `older` stands for `world` when the edit between them kept every occupied surface (a roof, storey,
 * material or variant change on a kept footprint): same base, same activity buildings, no occupation region. The
 * ground bake, the forest field and the standing trees then keep their products (the entry and its key). */
function keptOccupation(older: { world: World; entry: BuildingOccupation } | undefined, world: World, base: string): BuildingOccupation | undefined {
  // Only a settled occupation is shared: a failed preparation must not stay cached under the new key.
  if (!older || older.world === world || older.entry.base !== base || older.entry.read() instanceof Promise) return undefined;
  const rects = localOccupationRegions(older.world, world);
  return rects && !rects.length ? older.entry : undefined;
}
/** Ground, standing trees and exported meshes share the retained occupation and its in-flight preparation. */
export function v2BuildingOccupation(world: World): BuildingOccupation {
  const activities = activityScene(world)?.buildings;
  const buildings = [...nativeCitiesOf(world).map(city => city.scene?.buildings), activities];
  const baseEntry = occupationEntry(world);
  const base = `${productRevision(baseEntry)}:${productRevision(activities)}`;
  const key = JSON.stringify([productRevision(baseEntry), buildings.map(productRevision)]);
  const terrain = productOwner(world.terrain);
  let entries = buildingOccupationByTerrain.get(terrain);
  if (!entries) buildingOccupationByTerrain.set(terrain, (entries = new Map()));
  let entry = entries.get(key);
  if (!entry) {
    const older = lastBuildingOccupation.get(terrain);
    const kept = keptOccupation(older, world, base);
    if (kept) {
      entries.set(key, kept);
      lastBuildingOccupation.set(terrain, { world, entry: kept });
      return kept;
    }
    const previous = older?.entry.read();
    const rects = older && previous && !(previous instanceof Promise) && older.entry.networkKey === baseEntry.networkKey ? localOccupationRegions(older.world, world) : undefined;
    const region = rects && previous && !(previous instanceof Promise) ? { previous, rects } : undefined;
    const parts = v2ForestOccupationParts(world);
    const coverage = parts.occupation.then(base => withBuildingOccupationAsync(base, { buildings: buildings.flatMap(list => list ?? []) }, region));
    let value: ReturnType<BuildingOccupation['read']> = Promise.all([coverage, parts.occupation, parts.detail]).then(
      ([occupation, base, detail]) => {
        value = occupation && { ...occupation, detail: base ? detail : undefined };
        for (const [otherKey, other] of entries) {
          if (entries.size <= 4) break;
          if (otherKey !== key && !(other.read() instanceof Promise)) entries.delete(otherKey);
        }
        return value;
      },
      error => {
        if (entries.get(key) === entry) entries.delete(key);
        if (lastBuildingOccupation.get(terrain)?.entry === entry) lastBuildingOccupation.delete(terrain);
        throw error;
      },
    );
    entry = { key, networkKey: baseEntry.networkKey, base, read: () => value };
    entries.set(key, entry);
  }
  lastBuildingOccupation.set(terrain, { world, entry });
  return entry;
}

/** The river segments a crown root may not stand in, as the 2D crown search tests them (waterRivers.glsl
 * waterRiverRootIsDry): channel records (blue >= 0) with running water (red > 0). The painted crowns stand in dry beds,
 * so the modelled trees do too; testing every segment left those crowns without a tree. */
function rootRivers(rivers: Float32Array): Float32Array {
  const kept: number[] = [];
  for (let k = 0; k + 9 <= rivers.length; k += 9) if (rivers[k + 6] > 0 && rivers[k + 8] >= 0) for (let i = 0; i < 9; i++) kept.push(rivers[k + i]);
  return Float32Array.from(kept);
}

/** inputs.glsl bilinearAt + bilinearMix over a square grid: texel centres at origin + (i + .5) * width / n, clamped. */
function gridBilinear(grid: { x: number; y: number; width: number; n: number; data: ArrayLike<number> }, x: number, y: number): number {
  const n = grid.n,
    px = Math.min(Math.max(((x - grid.x) / grid.width) * n - 0.5, 0), n - 1),
    py = Math.min(Math.max(((y - grid.y) / grid.width) * n - 0.5, 0), n - 1),
    i = Math.floor(px),
    j = Math.floor(py),
    i1 = Math.min(i + 1, n - 1),
    j1 = Math.min(j + 1, n - 1),
    fx = px - i,
    fy = py - j,
    d = grid.data;
  const top = d[j * n + i] + (d[j * n + i1] - d[j * n + i]) * fx,
    bottom = d[j1 * n + i] + (d[j1 * n + i1] - d[j1 * n + i]) * fx;
  return top + (bottom - top) * fy;
}

/** The sea and lake share of a crown root exactly as the 2D crown search reads it (relief.glsl landWaterAt): the sea from
 * the signed coast distance in cells plus half a cell, the lakes from the box-filtered lake coverage, both bilinear, on
 * the rasters the ground tiles bake from (materialInputs.ts materialTerrainSource). The planning raster's nearest cell held
 * another shore: around the lakes, modelled trees stood in water the 2D search had kept bare, and lost crowns it painted.
 * `raster(x, y, code)` stands in, code 1 sea and 2 lake, for a raster the ground lacks (no sea, lakes without vector
 * water) and without the displayed terrain (imported decor, workers). */
function drawnStillWater(world: World, raster: (x: number, y: number, code: number) => number): (x: number, y: number) => number {
  const terrain = typeof document === 'undefined' ? undefined : nativeTerrainOf(world);
  const source = terrain && materialTerrainSource(terrain, world.terrain),
    coast = source?.coast,
    lakeCoverage = source?.lakeCoverage;
  const coastCells = coast ? coast.n / coast.width : 0;
  return (x, y) => {
    const sea = coast ? Math.min(1, Math.max(0, gridBilinear(coast, x, y) * coastCells + 0.5)) : raster(x, y, 1);
    const lake = lakeCoverage ? Math.min(1, Math.max(0, gridBilinear(lakeCoverage, x, y) / 255)) : raster(x, y, 2);
    return Math.max(sea, lake);
  };
}

const vegetationRasters = new WeakMap<World, ReturnType<typeof rustSettlementRaster>>();
const vegetationWater = new WeakMap<ReturnType<typeof rustSettlementRaster>, Map<number, (x: number, y: number) => number>>();
/** Where trees may not root for water: the drawn sea and lakes as the 2D crowns test them (a share 0..1; the tree builders
 * reject at 0.05, the crowns' threshold) and the retained river geometry, even between raster cells. The underdark keeps
 * the planning raster, whose rock mask carves its lakes. */
export function v2VegetationWater(world: World, rivers?: Float32Array): (x: number, y: number) => number {
  let raster = vegetationRasters.get(world);
  if (!raster) vegetationRasters.set(world, (raster = rustSettlementRaster(world)));
  let samplers = vegetationWater.get(raster);
  if (!samplers) vegetationWater.set(raster, (samplers = new Map()));
  const key = productRevision(rivers);
  const found = samplers.get(key);
  if (found) return found;
  const { n, width, rock, water } = raster;
  const cells = n / width;
  const index = (distance: number): number => Math.max(0, Math.min(n - 1, Math.floor(distance * cells)));
  const river = rivers?.length ? riverCover(rootRivers(rivers)) : undefined;
  const codeAt = (x: number, y: number): number => {
    const i = index(y) * n + index(x);
    return rock?.[i] ? 0 : water[i];
  };
  const still = isUnderdarkBiome(world.options.biome) ? undefined : drawnStillWater(world, (x, y, code) => (codeAt(x, y) === code ? 1 : 0));
  const sample = (x: number, y: number): number => {
    if (river?.(x, y)) return 1;
    const code = codeAt(x, y);
    if (!river && code === 3) return 1;
    if (still) return still(x, y);
    return code === 1 || code === 2 ? 1 : 0;
  };
  samplers.set(key, sample);
  if (samplers.size > 4) samplers.delete(samplers.keys().next().value!);
  return sample;
}

const pending = new WeakMap<object, Map<string, Promise<ForestField | undefined>>>();
export function v2DisplayForest(world: World, settings: V2Settings, resolved: ResolvedAppearance): ForestField | Promise<ForestField | undefined> | undefined {
  retainTerrainDisplayPreparation(world);
  if (!resolved.composition.vegetation.procedural) return;
  // The display biome grows its own woods (density, stand heights, conifer share), not only their colours: the field of the
  // generation biome under a repainted one laid the new trees out as the old biome's (fb5 OPEN biome change).
  const configuration = displayTerrainSettings(settings, world.mapSize),
    overrides = resolved.vegetation.forest;
  const { enabled: _enabled, ...parameters } = overrides,
    forest = { ...configuration.forest, ...parameters, enabled: true };
  const decor = retainedDecorOf(world.terrain);
  const retained = !decor && !Object.keys(parameters).length && !displayClimateOverride(settings, world) ? nativeTerrainLayer(world)?.v2ForestField : undefined;
  if (retained && builtWithRivers(retained)) return retained;
  const water = decor ? undefined : nativeTerrainOf(world)?.water;
  // A retained field built without the displayed rivers (older projects) is rebuilt with them.
  if (retained && !water?.rivers?.rivers.length) return retained;
  // Imported and older projects may have retained heights without a forest field.
  // Build the display product over those heights instead of silently losing all trees.
  const climate = configuration.climateValues!,
    clearingProfile = resolved.traits.forestClearingProfile;
  // A town's own seed variations never move the woods of the whole map.
  const seed = seedSubset(world.seed, step => !step.startsWith('city/'));
  const raster = decor?.raster;
  const height = raster?.height ?? world.terrain.height.data;
  const waterMask = raster?.water ?? world.terrain.water;
  const key = JSON.stringify([forest, climate, seed, clearingProfile, configuration.climateZone, productRevision(waterMask), raster?.n ?? world.terrain.height.w, raster?.width ?? world.mapSize, productRevision(water), productRevision(decor)]);
  let fields = cache.get(height);
  if (!fields) {
    fields = new Map();
    cache.set(height, fields);
  }
  const found = fields.get(key);
  if (found) return found;
  let jobs = pending.get(height);
  if (!jobs) {
    jobs = new Map();
    pending.set(height, jobs);
  }
  const existing = jobs.get(key);
  if (existing) return existing;
  const riverSegments = decor ? forestRetainedRiverSegments(decor.meta.waterSvg, decor.raster.width) : forestDisplayRivers(water, configuration.climateZone);
  const input = cityForestInput(seed, climate, { x: 0, y: 0, width: raster?.width ?? world.mapSize, n: raster?.n ?? world.terrain.height.w, data: height }, waterMask, { clearingProfile, riverSegments });
  const build = () => buildForestField(input, forest);
  const job = (typeof Worker === 'undefined' || typeof document === 'undefined' ? build() : runDisplayJob('forest', { input, settings: forest, runtime: executionRuntime }).catch(build))
    .then(field => {
      if (field) {
        fields.set(key, field);
        if (fields.size > 3) fields.delete(fields.keys().next().value!);
      }
      return field;
    })
    .finally(() => jobs.delete(key));
  jobs.set(key, job);
  return job;
}
