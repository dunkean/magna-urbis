/** Retained towns for the V2 compositor. */
import type { World } from '../gen/types';
import type { ExportLayers } from '../render/exportLayers';
import { buildCityBuildings, snowLevelsOf } from '../render/city/model/buildings';
import { keepCityBuildings, reuseCityBuildings } from '../render/city/model/buildingsReuse';
import { withRuinedCourts } from '../render/city/courtFinish';
import { buildCityScene, cityGroundSubjects } from '../render/city/model/scene';
import type { Box, CityBuilding, CityBuildings, CityLayers, CityScene } from '../render/city/model/contract';
import { paintBuildings, type BuildingPaints } from '../render/city/model/paint';
import { DEFAULT_LAYERS } from '../render/city/gl/styleTables';
import { cityCanopy, homeCrowns, LiveCrownCells, yardCanopySteps, type CityCanopy } from '../render/cityGrove';
import type { PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import type { LotEnclosure } from '../../../rust/bridge/urban';
import type { ResolvedAppearance } from '../render/appearanceRecipe';
import { mergePlanGeometrySteps, type PlanMerge } from '../render/city/gl/mergePlan';
import { buildingTiers, groupBuildings, type BuildingSet } from '../render/city/gl/buildingSet';
import { dealtQuarterRects, localTownRegions, reliefPatch } from './localEditRegion';
import type { CellRect } from '../render/city/gl/pages';
import { nativeCityRecords, nativeTerrainOf } from './nativeProducts';
import { drawnNativeCities } from './nativeSceneEdits';
import { cityGroundOf, type RustTownSnapshot } from './rustUrban';
import { buildCityBuildingsParallel, clipCityGroundAhead, releaseCityBuildingWorkers } from '../render/cityBuildingsParallel';
import { cityGroundFor } from '../render/cityGround';
import { activityGround, activityScene, activitySitesOf } from './activitySites';
import type { LiveCityEnv, LiveLayer } from '../render/live/contract';
import { createLiveCityLayer } from '../render/city/live/townLayer';
import type { LiveCityLayer, LiveCityTowns } from '../render/city/live/contract';
import { countWork } from '../render/workCount';
import { updateYardEnclosureSteps } from '../render/yardUpdate';
import { shapeBox, SpatialBins } from '../render/city/model/geometry';

export interface NativeCityMap {
  /** The city plans (activity sites included), for the semantic district layer. */
  scenes(): readonly CityScene[];
  /** Boundaries derived from the retained base buildings, in town-sized slices. */
  lotEnclosureSteps(): Generator<void, readonly LotEnclosure[]>;
  /** Each town's yard, court, park and square trees (shared with the live town layer's stamps, same cache). */
  yardTreeSteps(yardScale: number): Generator<void, readonly CityCanopy[]>;
  /** The town item of a building (by id) as this map draws it: the tilted view's volumes take its look from it. */
  building(id: string): CityBuilding | undefined;
  /** The colours and materials the user gave its houses, and their change: only the houses that differ are drawn again. */
  readonly paints: BuildingPaints | undefined;
  paint(next: BuildingPaints | undefined): void;
  /** The live town layer uses the compositor's shared WebGL2 context and retains
   * meshes drawn while the view moves. Undefined without towns. Disposed with this map at the latest. */
  createLiveLayer(gl: WebGL2RenderingContext, env: LiveCityEnv, previous?: LiveLayer): LiveCityLayer | undefined;
  dispose(): void;
}
interface Entry {
  plan: CityScene;
  buildings: CityBuildings;
  refused: ReadonlySet<string>;
  canopyBuildings?: readonly PlacedBuilding[];
  /** Roofless base silhouettes and the last prepared region of detailed roofs. */
  large?: { base: CityBuildings; detail?: { region: Box; buildings: CityBuildings } };
}
/** Building count above which a town is prepared in two tiers: its items without roof pans, snow and shadows for the views
 * where they cannot show, and the full detail of the visible tiles only, built on demand. Smaller towns keep one tier. */
const LARGE_TOWN_BUILDINGS = 60000;
/** Metres per pixel below which roof pans show (a 10 m roof face spans 2.5 px). */
const DETAIL_MPP = 4;
/** Side of the tiles the visible detail is snapped to, in metres. */
const DETAIL_TILE = 1024;
function largeTownBuildings(entry: Entry, viewport: Box, mpp: number): CityBuildings {
  const large = entry.large!;
  if (mpp > DETAIL_MPP) return large.base;
  const held = large.detail;
  if (held && viewport.minX >= held.region.minX && viewport.maxX <= held.region.maxX && viewport.minY >= held.region.minY && viewport.maxY <= held.region.maxY) return held.buildings;
  const margin = Math.max(viewport.maxX - viewport.minX, viewport.maxY - viewport.minY) * 0.25,
    tile = (v: number, up: boolean) => (up ? Math.ceil : Math.floor)(v / DETAIL_TILE) * DETAIL_TILE;
  const region: Box = { minX: tile(viewport.minX - margin, false), minY: tile(viewport.minY - margin, false), maxX: tile(viewport.maxX + margin, true), maxY: tile(viewport.maxY + margin, true) };
  // Keep the coarse building silhouettes of other towns while the camera travels toward them.
  // An empty detail region would replace their entire base and leave the town blank until the next upload.
  const extent = entry.plan.extent;
  if (region.minX >= extent.maxX || region.maxX <= extent.minX || region.minY >= extent.maxY || region.maxY <= extent.minY) return large.base;
  const indices = large.base.bins.query(region);
  if (!indices.length) return large.base;
  // In the town's own order, so overlapping buildings stack as in the one-tier drawing.
  const buildings = buildCityBuildings({ buildings: indices.sort((a, b) => a - b).map(i => large.base.items[i].building) }, entry.plan);
  // The snow line is the mean ground of the whole town, not of the visible subset.
  for (const item of buildings.items) {
    const i = large.base.byId.get(item.id);
    if (i !== undefined) item.snowAltitude = large.base.items[i].snowAltitude;
  }
  buildingTiers.set(buildings, [region.minX, region.minY, region.maxX, region.maxY].join(','));
  large.detail = { region, buildings };
  return buildings;
}
const EMPTY_LAYERS = Object.fromEntries(Object.keys(DEFAULT_LAYERS).map(key => [key, false])) as unknown as CityLayers;

/** Plans and city volumes of a world's native towns, built before the map (`createNativeCityMapAsync` spreads the
 * volumes over workers; `createNativeCityMap` builds whatever is missing on this thread). */
interface PreparedCities {
  plans: CityScene[];
  buildings: (CityBuildings | undefined)[];
  deferRoofs?: boolean;
  streetFilter?: (street: Pick<CityScene['streets'][number], 'role'>) => boolean;
}
/** Above this many houses painted at once, one box holds them all. */
const PAINT_RECTS = 64;
const largeTown = (city: RustTownSnapshot): boolean => (city.scene?.buildings.length ?? 0) > LARGE_TOWN_BUILDINGS;
const plansByLayouts = new WeakMap<RustTownSnapshot['layouts'], { partitions: RustTownSnapshot['partitions']; ground: object | undefined; plan: CityScene }>();
function preparedPlan(city: RustTownSnapshot, raster: ReturnType<typeof cityGroundOf> | undefined) {
  const ground = raster && cityGroundFor(raster);
  const held = plansByLayouts.get(city.layouts);
  if (held && held.partitions === city.partitions && held.ground === ground) {
    // Yard derivation belongs to this snapshot's houses. Share immutable plan columns, isolate mutable lot lists.
    return { ...held.plan, lotEnclosures: [...(held.plan.fixedLotEnclosures ?? [])], lotYards: [] };
  }
  const plan = buildCityScene(city.layouts, city.partitions ?? [], raster);
  plansByLayouts.set(city.layouts, { partitions: city.partitions, ground, plan });
  return plan;
}
function cityPlans(world: World): CityScene[] {
  const cities = drawnNativeCities(world);
  // Keep snapshots separate: older archives may reuse a layout/parcel id in
  // another settlement. Their exact native identities must not be renamed.
  const raster = cities.length ? cityGroundOf(world) : undefined;
  return cities.map(city => preparedPlan(city, raster));
}
/** The plan and city volumes each town was last prepared with, by snapshot (`ground`: the clipper of its water, the same
 * as long as the water is): a map made again for a world where only
 * some towns changed (a local edit keeps the others' snapshots, localEditIntern.ts) prepares those towns only. */
const preparedTowns = new WeakMap<RustTownSnapshot, { ground: object | undefined; roofs: boolean; plan: CityScene; buildings: CityBuildings | undefined }>();
/** `createNativeCityMap` with the city volumes of the unedited native towns built over workers (same result). */
export async function createNativeCityMapAsync(world: World, deferRoofs = false, streetFilter?: PreparedCities['streetFilter']): Promise<NativeCityMap> {
  const cities = drawnNativeCities(world),
    raster = cities.length ? cityGroundOf(world) : undefined,
    ground = raster && cityGroundFor(raster),
    roofs = (city: RustTownSnapshot): boolean => !deferRoofs && !largeTown(city);
  const kept = cities.map(city => {
      const hit = preparedTowns.get(city);
      return hit && hit.ground === ground && hit.roofs === roofs(city) ? hit : undefined;
    }),
    fresh = cities.filter((_, i) => !kept[i]);
  // The water clip of every new town's lots and blocks runs on the warm build workers first; the plans then read it.
  const freshPlans = fresh.filter(city => {
    const held = plansByLayouts.get(city.layouts);
    return !held || held.partitions !== city.partitions || held.ground !== ground;
  });
  if (freshPlans.length)
    await clipCityGroundAhead(
      ground!,
      freshPlans.flatMap(city => cityGroundSubjects(city.layouts, city.partitions ?? [])),
    );
  const plans = cities.map((city, i) => kept[i]?.plan ?? preparedPlan(city, raster));
  // Several small towns can together take seconds. Reuse the warm pool in order so
  // the first town does not leave every later town building on the page.
  const batchBuildings = fresh.reduce((sum, city) => sum + (city.scene?.buildings.length ?? 0), 0);
  const buildings: (CityBuildings | undefined)[] = [];
  try {
    for (const [i, city] of cities.entries()) {
      const options = { roofs: roofs(city) };
      let made = kept[i] ? kept[i].buildings : city.scene && reuseCityBuildings(city.scene, plans[i], options);
      if (!made && !kept[i]) made = await buildCityBuildingsParallel(city.scene, plans[i], city.sites, { roofs: roofs(city), batchBuildings });
      if (!made && city.scene) {
        // Built on the page, one town at a time, and kept like the others for the next map.
        made = buildCityBuildings(city.scene, plans[i], options);
        await new Promise(resolve => setTimeout(resolve));
      }
      if (made && !kept[i]) keepCityBuildings(made, options);
      if (!kept[i]) preparedTowns.set(city, { ground, roofs: roofs(city), plan: plans[i], buildings: made });
      buildings.push(made);
    }
  } finally {
    releaseCityBuildingWorkers();
  }
  return createNativeCityMap(world, { plans, buildings, deferRoofs, streetFilter });
}
/** The activity sites' plan and buildings, by their scene (kept while the sites are: a local edit of a town keeps them). */
const preparedSites = new WeakMap<object, { roofs: boolean; plan: CityScene; base: CityBuildings }>();
/** A live town layer (`createLiveLayer`) and the map that holds it, by the layer handed out: a later map of the same
 * terrain adopts it instead of making a new one. */
interface LiveBinding {
  gl: WebGL2RenderingContext;
  world: World;
  /** What the layer was last given: its revision and the paint of its houses. */
  revision: number;
  paints?: BuildingPaints;
  activities?: object;
  planMerge?: PlanMerge;
  crownCells?: { revision: number; towns: Map<string, LiveCrownCells> };
  layer: LiveCityLayer;
  owner: Set<LiveCityLayer>;
}
const liveBindings = new WeakMap<LiveLayer, LiveBinding>();
/** Of the towns handed to a layer. */
let revisions = 0;
export function createNativeCityMap(world: World, prepared?: PreparedCities): NativeCityMap {
  countWork('town.map');
  let disposed = false;
  const cities = drawnNativeCities(world),
    plans = prepared?.plans ?? cityPlans(world);
  const streetFilter = prepared?.streetFilter;
  const entries: Entry[] = cities.map((city, i) => {
    let plan = plans[i];
    if (streetFilter) {
      // The lookup bins index the filtered render list. The source layouts and parcel street references stay intact.
      const shown = plan.streets.flatMap((street, index) => (streetFilter(street) ? [index] : []));
      const streets = shown.map(index => plan.streets[index]);
      const streetBins = new SpatialBins(
        shown.map(index => plan.bins.streets.boxes[index]),
        128,
      );
      plan = { ...plan, streets, bins: { ...plan.bins, streets: streetBins } };
    }
    const ready = prepared?.buildings[i];
    const large = prepared?.deferRoofs || largeTown(city) ? { base: ready ?? buildCityBuildings(city.scene, plan, { roofs: false }) } : undefined;
    const buildings = large?.base ?? ready ?? buildCityBuildings(city.scene, plan);
    plan = withRuinedCourts(plan, buildings.items);
    return { plan, canopyBuildings: city.scene?.buildings, buildings, ...(large ? { large } : {}), refused: new Set(city.scene?.refusals.map(refusal => refusal.parcel_id)) };
  });
  // Activity sites (mills, quarries…) outside the towns: their buildings only, no plan.
  const activities = activityScene(world);
  let isolatedBounds: readonly Box[] = [];
  if (activities) {
    const roofs = !prepared?.deferRoofs,
      hit = preparedSites.get(activities),
      { plan, base } = hit?.roofs === roofs ? hit : { plan: buildCityScene([], []), base: undefined };
    const ready = base ?? buildCityBuildings(activities, plan, { roofs });
    if (!plan.activityGround) {
      plan.activityGround = activityGround(activitySitesOf(world));
      const boxes = [...ready.bins.boxes, ...plan.activityGround.map(item => shapeBox(item.shape))];
      if (boxes.length) plan.extent = boxes.reduce((all, b) => ({ minX: Math.min(all.minX, b.minX), minY: Math.min(all.minY, b.minY), maxX: Math.max(all.maxX, b.maxX), maxY: Math.max(all.maxY, b.maxY) }));
    }
    preparedSites.set(activities, { roofs, plan, base: ready });
    isolatedBounds = ready.bins.boxes;
    entries.push({ plan, canopyBuildings: activities.buildings, buildings: ready, large: prepared?.deferRoofs ? { base: ready } : undefined, refused: new Set() });
  }
  const textScenes = entries.map(entry => entry.plan);
  const townLayers = (appearance: ResolvedAppearance, visibility: Partial<ExportLayers>): CityLayers => {
    // The map style's plan policy is already folded into city.layers.
    const requestedLayers = appearance.city.layers;
    return {
      ...(visibility.city === false ? EMPTY_LAYERS : requestedLayers),
      streets: appearance.composition.networks.roads.visible && visibility.streets !== false && requestedLayers.streets,
      ...(visibility.water !== false && appearance.composition.networks.water.visible ? {} : { waterways: false }),
    };
  };
  let paints: BuildingPaints | undefined,
    painted = new WeakMap<CityBuildings, CityBuildings>();
  /** The buildings as they are drawn. The towns of `entries` stay unpainted: they are kept from one map to the next. */
  const shown = (buildings: CityBuildings): CityBuildings => {
    if (!paints?.size) return buildings;
    let view = painted.get(buildings);
    if (!view) {
      painted.set(buildings, (view = paintBuildings(buildings, paints)));
      const tier = buildingTiers.get(buildings),
        snow = snowLevelsOf.get(buildings.items);
      if (tier) buildingTiers.set(view, tier);
      if (snow) snowLevelsOf.set(view.items, snow);
    }
    return view;
  };
  /** The boxes of the buildings painted differently. */
  function paintedRects(before: BuildingPaints | undefined, next: BuildingPaints | undefined): CellRect[] {
    const rects: CellRect[] = [];
    if (before === next) return rects;
    for (const entry of entries) {
      const { items, bins } = entry.large?.base ?? entry.buildings;
      items.forEach((item, i) => {
        if (before?.get(item.id) === next?.get(item.id)) return;
        const b = bins.boxes[i];
        rects.push({ x0: b.minX, y0: b.minY, x1: b.maxX, y1: b.maxY });
      });
    }
    return rects.length <= PAINT_RECTS ? rects : [rects.reduce((all, r) => ({ x0: Math.min(all.x0, r.x0), y0: Math.min(all.y0, r.y0), x1: Math.max(all.x1, r.x1), y1: Math.max(all.y1, r.y1) }))];
  }
  const liveLayers = new Set<LiveCityLayer>();
  let liveTier: { parts: (CityBuildings | undefined)[]; merged: BuildingSet } | undefined, liveRefused: ReadonlySet<string> | undefined;
  const liveParts = (parts: readonly (CityBuildings | undefined)[]) => entries.map((entry, i) => ({ plan: entry.plan, buildings: parts[i] }));
  const sameParts = (parts: readonly (CityBuildings | undefined)[]): boolean => !!liveTier && liveTier.parts.length === parts.length && liveTier.parts.every((part, i) => part === parts[i]);
  function liveMerged(parts: (CityBuildings | undefined)[]): BuildingSet {
    if (!sameParts(parts)) liveTier = { parts, merged: groupBuildings(liveParts(parts)) };
    return liveTier!.merged;
  }
  let volumeLots: readonly LotEnclosure[] | undefined;
  // The flat plan and the standing meshes may both ask for the same yards.
  // An interrupted consumer leaves the producer available for the other one.
  let pendingLots: Generator<void, readonly LotEnclosure[]> | undefined;
  function* lotEnclosureSteps(): Generator<void, readonly LotEnclosure[]> {
    while (!volumeLots) {
      pendingLots ??= collectLots();
      const step = pendingLots.next();
      if (!step.done) {
        yield;
        continue;
      }
      volumeLots = step.value;
      pendingLots = undefined;
      volumePlan = undefined;
    }
    return volumeLots;
  }
  function* collectLots(): Generator<void, readonly LotEnclosure[]> {
    const lots: LotEnclosure[] = [];
    for (const entry of entries) {
      const base = entry.large?.base ?? entry.buildings;
      yield* updateYardEnclosureSteps(entry.plan, base.items, () => base.items.map(b => b.building));
      for (const lot of entry.plan.lotEnclosures ?? []) lots.push(lot);
      yield;
    }
    return lots;
  }
  let yardTrees: { scale: number; groves: readonly CityCanopy[] } | undefined;
  function* yardTreeSteps(scale: number): Generator<void, readonly CityCanopy[]> {
    if (yardTrees?.scale === scale) return yardTrees.groves;
    const groves: CityCanopy[] = [];
    for (const entry of entries) {
      const buildings = entry.canopyBuildings ?? [];
      const trees = [...(yield* yardCanopySteps(entry.plan.parcels, buildings, scale, entry.plan.layouts)), ...homeCrowns(buildings), ...cityCanopy(entry.plan.layouts, buildings).trees];
      // The mean ground of the houses: the snow line of the crowns, as the grove's (cityGrove.ts).
      if (trees.length) groves.push({ trees, dwellings: [], walkways: [], stairs: [], altitude: buildings.reduce((sum, b) => sum + (b.ground_z_m || 0), 0) / Math.max(1, buildings.length) });
    }
    yardTrees = { scale, groves };
    return groves;
  }
  /** Both building tiers share the merged plan and its derived enclosures. */
  let volumePlan: CityScene | undefined;
  let liveBinding: LiveBinding | undefined, liveTowns: LiveCityTowns | undefined;
  function* liveSceneSteps(planOnly = false, view?: { viewport: Box; metresPerPixel: number }, includeLots = true): Generator<void, { plan: CityScene; buildings?: BuildingSet }> {
    if (includeLots) yield* lotEnclosureSteps();
    if (!volumePlan) {
      const plans = entries.filter(e => e.plan.layouts.length || e.plan.footprint.length || e.plan.blocks.length || e.plan.parcels.length || e.plan.streets.length || e.plan.walls.length || e.plan.activityGround?.length);
      const merged = yield* mergePlanGeometrySteps(
        plans.map(e => e.plan),
        liveBinding?.planMerge,
      );
      volumePlan = merged.plan;
      if (liveBinding) liveBinding.planMerge = merged;
    }
    if (planOnly) return { plan: volumePlan };
    if (view) return { plan: volumePlan, buildings: liveBuildings(view.viewport, view.metresPerPixel) };
    const parts = entries.map(entry => shown(entry.buildings));
    if (!sameParts(parts)) liveTier = { parts, merged: groupBuildings(liveParts(parts)) };
    return { plan: volumePlan, buildings: liveTier!.merged };
  }
  /** Satellite overview silhouettes use the whole town's buildings. */
  let liveFarTowns: { plan: CityScene; buildings: CityBuildings }[] | undefined;
  const farTowns = () => (liveFarTowns ??= entries.map(entry => ({ plan: entry.plan, buildings: shown(entry.large?.base ?? entry.buildings) })));
  /** Every town's whole buildings, for the live layer's night lights. */
  let liveHouses: CityBuildings[] | undefined;
  const houses = () => (liveHouses ??= entries.map(entry => shown(entry.large?.base ?? entry.buildings)));
  /** The buildings of a resting view for the live layer: each large town's tier for that view (largeTownBuildings), the
   * others as they are. Builds a detail tier on this thread when the view needs one, as the exact draw does. */
  function liveBuildings(viewport: Box, mpp: number): BuildingSet | undefined {
    if (disposed) return undefined;
    return liveMerged(entries.map(entry => shown(entry.large ? largeTownBuildings(entry, viewport, mpp) : entry.buildings)));
  }
  return {
    scenes: () => textScenes,
    lotEnclosureSteps,
    yardTreeSteps,
    building(id) {
      for (const entry of entries) {
        const buildings = shown(entry.large?.base ?? entry.buildings),
          index = buildings.byId.get(id);
        if (index !== undefined) return buildings.items[index];
      }
      return undefined;
    },
    get paints() {
      return paints;
    },
    paint(next) {
      const rects = paintedRects(paints, next);
      if (!rects.length) return;
      paints = next;
      painted = new WeakMap();
      liveTier = liveFarTowns = liveHouses = undefined;
      const held = liveBinding;
      if (!liveTowns || !held || held.layer.disposed || held.world !== world) return;
      const previous = held.revision;
      held.revision = ++revisions;
      held.paints = next;
      if (held.crownCells?.revision === previous) held.crownCells.revision = held.revision;
      liveTowns.uploadOptions = { revision: held.revision, edit: { previous, rects } };
      held.layer.retarget(liveTowns);
    },
    createLiveLayer(context, env, previous) {
      if (disposed || !entries.length) return undefined;
      let canopies: CityCanopy[] | undefined;
      const towns: LiveCityTowns = {
        uploadOptions: { revision: ++revisions },
        sceneSteps: liveSceneSteps,
        isolatedBounds: () => isolatedBounds,
        enclosures: () => entries.map(entry => entry.plan.lotEnclosures),
        canopies: () => {
          if (canopies) return canopies;
          const held = liveBinding?.crownCells,
            options = towns.uploadOptions!,
            rects = options.edit && options.edit.previous === held?.revision ? options.edit.rects : undefined;
          const townKeys = Object.entries(nativeCityRecords(world) ?? {})
            .filter(([, c]) => c.layouts?.length)
            .map(([key]) => 'town:' + key);
          const cells = new Map<string, LiveCrownCells>();
          canopies = entries.flatMap((e, i) => {
            const key = townKeys[i] ?? 'activities',
              crop = held?.towns.get(key) ?? new LiveCrownCells();
            cells.set(key, crop);
            return crop.set(e.plan.layouts, e.canopyBuildings ?? [], e.large?.base ?? e.buildings, rects);
          });
          if (liveBinding) liveBinding.crownCells = { revision: options.revision!, towns: cells };
          return canopies;
        },
        yardTreeSteps,
        biome: () => world.options.biome,
        buildingsFor: entries.some(entry => entry.large) ? liveBuildings : undefined,
        layers: townLayers,
        farTowns,
        houses,
        walls: () => entries.flatMap(entry => entry.plan.layouts.flatMap(layout => layout.enclosures ?? [])),
        refused: () => (liveRefused ??= new Set(entries.flatMap(entry => [...entry.refused]))),
      };
      // A map made again after a local edit: the previous map's layer takes these towns and keeps
      // its programs and GPU data (townLayer.ts retarget). Same object: the compositor keeps it installed.
      const held = previous && liveBindings.get(previous);
      const rects = held && !held.layer.disposed && held.gl === context ? localTownRegions(held.world, world) : undefined;
      if (held && !held.layer.disposed && held.gl === context && (rects || (nativeTerrainOf(held.world) ?? held.world.terrain) === (nativeTerrainOf(world) ?? world.terrain) || reliefPatch(held.world, world))) {
        if (rects && held.activities === activities) towns.uploadOptions!.edit = { previous: held.revision, rects: [...rects, ...dealtQuarterRects(held.world, world), ...paintedRects(held.paints, paints)] };
        held.world = world;
        held.revision = towns.uploadOptions!.revision!;
        held.paints = paints;
        held.activities = activities;
        held.owner.delete(held.layer);
        held.owner = liveLayers;
        held.layer.retarget(towns);
        liveBinding = held;
      } else {
        const layer = createLiveCityLayer(context, env, towns);
        liveBinding = { gl: context, world, revision: towns.uploadOptions!.revision!, paints, activities, layer, owner: liveLayers };
        liveBindings.set(layer, liveBinding);
      }
      liveLayers.add(liveBinding.layer);
      liveTowns = towns;
      return liveBinding.layer;
    },
    dispose() {
      if (disposed) return;
      // The layers this map holds are parked, not disposed: still installed, they draw these towns until the next map
      // adopts them (createLiveLayer `previous`) or the compositor replaces them.
      for (const live of liveLayers) if (!live.disposed) live.retarget(undefined);
      liveLayers.clear();
      liveTier = undefined;
      liveRefused = undefined;
      liveFarTowns = liveHouses = undefined;
      disposed = true;
      entries.length = 0;
    },
  };
}
