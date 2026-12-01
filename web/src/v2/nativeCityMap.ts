import { cityPaletteLook } from '../render/style/cityPalette';
/**
 * The exact town of the V2's 2D map: the towns of a world (plans, city volumes, native house plans, activity sites)
 * painted into a 2D context for one view. No generation.
 *
 * Who: the display (v2/display) for captures, exports, the fallback display and every frame at rest that the live
 * town layer does not cover; it also makes that live layer (`createLiveLayer`) from the same towns. The Canvas town
 * (render/city/canvas/town.ts) paints the frame; where the shared rule allows it (cityContract.cityGlBlockReason) the
 * GPU plan (render/cityGlView.ts) draws the plans and city volumes under a Canvas overlay (labels, glyphs,
 * diagnostics, native house plans). `draw` paints at once, or in its stepwise mode (render/city/canvas/stepwiseTown.ts).
 */
import { STYLE_SPECS } from '../render/style';
import { drawCityWaterways } from '../render/cityWaterways';
import { townWaterColour } from '../render/townWater';
import type { World } from '../gen/types';
import type { View } from '../render/view';
import type { ExportLayers } from '../render/exportLayers';
import { viewRect } from '../render/view';
import { buildCityBuildings, buildCityScene, cityGroundSubjects, drawCity, drawCitySteps, selectCityLod, type Box, type CityBuilding, type CityBuildings, type CityFrameStats, type CityLayers, type CityLod, type CityScene } from '../render/cityCanvas';
import { DEFAULT_LAYERS } from '../render/city/gl/styleTables';
import { CityGlComposite, cityGlDrawOptions, liveBuildingSet, mergeCityBuildings, mergeCityPlans } from '../render/cityGlView';
import { LiveCrownCells, type CityCanopy } from '../render/cityGrove';
import type { CityGlFrame } from '../render/city/gl/contract';
import { cityGlBlockReason, usesNativeHouseRenderer } from '../render/cityContract';
import { getRenderMode, onRenderMode, reportRenderStats } from '../render/renderMode';
import { UrbanBuildingLodRenderer, type BuildingRenderMetrics, type BuildingViewport } from '../render/urbanBuildingLod';
import { coverLayer, layerPattern, materialImagesNow, roofCourseDirection, type MaterialImages } from '../render/buildingMaterials';
import type { UrbanBuildingAppearance } from '../render/urbanBuildingStyle';
import { cityBuildingAppearance, cityDrawOptions, finishCityFrame } from '../render/cityDrawOptions';
import type { HouseMaterial, Surface } from '../../../rust/bridge/housesContract';
import type { PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import type { LotEnclosure } from '../../../rust/bridge/urban';
import type { ResolvedAppearance } from '../render/appearanceRecipe';
import { mergePlanGeometrySteps, type PlanMerge } from '../render/city/gl/mergePlan';
import { buildingTiers, type BuildingSet } from '../render/city/gl/buildingSet';
import { localEditRegions } from './localEditRegion';
import { nativeCitiesOf, nativeCityRecords } from './nativeProducts';
import { cityGroundOf, type RustTownSnapshot } from './rustUrban';
import { buildCityBuildingsParallel, clipCityGroundAhead, releaseCityBuildingWorkers } from '../render/cityBuildingsParallel';
import { cityGroundFor } from '../render/cityGround';
import { activityScene, activitySitesOf, drawInstallations } from './activitySites';
import type { LiveCityEnv, LiveLayer } from '../render/live/contract';
import { createLiveCityLayer } from '../render/city/live/townLayer';
import type { LiveCityLayer, LiveCityTowns } from '../render/city/live/contract';
import { createStepwiseTown, type NativeCityStepwise } from '../render/city/canvas/stepwiseTown';
import { countWork } from '../render/workCount';
import { updateYardEnclosures } from '../render/cityLotEnclosures';
import { FixedTownRaster, fixedTownRasterLayer, type TownRasterTile } from '../render/city/canvas/fixedTownRaster';
import { SpatialBins } from '../render/city/model/geometry';

export interface NativeCityMapStats {
  native: boolean;
  cities: number;
  layouts: number;
  buildings: number;
  visibleBuildings: number;
  lod?: CityLod;
  renderer: 'canvas2d' | 'webgl2';
  /** Why Canvas 2D drew the plan (null: WebGL2 drew it). */
  reason?: string | null;
  drawCalls?: number;
  /** This draw submitted a city layer to the destination. */
  submitted: boolean;
  pending: boolean;
  ms: number;
  /** Stepwise mode: Canvas work of the last complete repaint of the town layer (0 before the first one). */
  paintMs?: number;
  materialFaces: number;
  frames: CityFrameStats[];
  houses: BuildingRenderMetrics[];
}
/** Painted by each city plan between its streets and its buildings; `mpp` is world units per screen pixel. */
export interface NativeCityHooks {
  renderOnCanvas?(): boolean;
  beforeBuildings?(ctx: CanvasRenderingContext2D, scene: CityScene, frame: { viewport: Box; mpp: number }): void;
  /** The rivers the map draws under the towns (`riverSegments` layout): town ground and streets stay off them. */
  water?(): Float32Array | undefined;
  /** Canvas 2D town: puts the map's water back over the town ground and streets, before quays and bridges. */
  waterAbove?(ctx: CanvasRenderingContext2D, box: Box, over?: () => void): void;
}
export type { NativeCityStepwise } from '../render/city/canvas/stepwiseTown';
/** `content`: what the towns show changed (textures arrived, a mesh was uploaded); `progress`: the stepwise layer of the
 * current view is complete, the same frame can now be composed exactly. */
export type NativeCityInvalidation = 'content' | 'progress';
export interface NativeCityMap {
  draw(ctx: CanvasRenderingContext2D, view: View, w: number, h: number, dpr: number, appearance: ResolvedAppearance, visibility?: Partial<ExportLayers>, hooks?: NativeCityHooks, stepwise?: NativeCityStepwise, planOnly?: boolean): NativeCityMapStats;
  /** Stops the stepwise repaint in progress, if any (the view moves again, or the renderer is busy elsewhere). */
  suspendStepwise(): void;
  /** The city plans (activity sites included), for the semantic district layer. */
  scenes(): readonly CityScene[];
  /** Boundaries derived from the retained base buildings, in town-sized slices. */
  lotEnclosureSteps(): Generator<void, readonly LotEnclosure[]>;
  /** The town item of a building (by id) as this map draws it: the tilted view's volumes take its look from it. */
  building(id: string): CityBuilding | undefined;
  /** Uploads the WebGL2 plan a frame with this appearance would use, if any (exports draw synchronously). */
  prepare(appearance: ResolvedAppearance, visibility?: Partial<ExportLayers>): Promise<void>;
  /** The live town layer uses the compositor's shared WebGL2 context and retains
   * meshes drawn while the view moves. Undefined without towns. Disposed with this map at the latest. */
  createLiveLayer(gl: WebGL2RenderingContext, env: LiveCityEnv, previous?: LiveLayer): LiveLayer | undefined;
  dispose(): void;
}
interface Entry {
  plan: CityScene;
  buildings: CityBuildings;
  /** Native house plans (houses crate); city volumes have none and draw as plan silhouettes. */
  houses?: () => UrbanBuildingLodRenderer;
  materials: ReadonlyMap<string, HouseMaterial>;
  refused: ReadonlySet<string>;
  canopyBuildings?: readonly PlacedBuilding[];
  /** Very large towns: `buildings` is the view's tier, the items without roofs (`base`) or the cached detail of the visible tiles. */
  large?: { base: CityBuildings; detail: Map<string, CityBuildings> };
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
  const margin = Math.max(viewport.maxX - viewport.minX, viewport.maxY - viewport.minY) * 0.25,
    tile = (v: number, up: boolean) => (up ? Math.ceil : Math.floor)(v / DETAIL_TILE) * DETAIL_TILE;
  const region: Box = { minX: tile(viewport.minX - margin, false), minY: tile(viewport.minY - margin, false), maxX: tile(viewport.maxX + margin, true), maxY: tile(viewport.maxY + margin, true) };
  const key = [region.minX, region.minY, region.maxX, region.maxY].join(',');
  let detail = large.detail.get(key);
  if (!detail) {
    // In the town's own order, so overlapping buildings stack as in the one-tier drawing.
    detail = buildCityBuildings(
      {
        buildings: large.base.bins
          .query(region)
          .sort((a, b) => a - b)
          .map(i => large.base.items[i].building),
      },
      entry.plan,
    );
    // The snow line is the mean ground of the whole town, not of the visible subset.
    for (const item of detail.items) {
      const i = large.base.byId.get(item.id);
      if (i !== undefined) item.snowAltitude = large.base.items[i].snowAltitude;
    }
    // Only the current region is kept: at mid zoom a region of a 1M town holds tens of thousands of roofed buildings.
    large.detail.clear();
    buildingTiers.set(detail, key);
    large.detail.set(key, detail);
  }
  return detail;
}
interface MaterialFace {
  path: Path2D;
  layer: number;
  angle: number;
  z: number;
}
interface MaterialGeometry {
  faces: MaterialFace[];
  outline: Path2D;
}
type LayerCanvas = HTMLCanvasElement | OffscreenCanvas;
const EMPTY_LAYERS = Object.fromEntries(Object.keys(DEFAULT_LAYERS).map(key => [key, false])) as unknown as CityLayers;
const finite = (value: number | undefined, fallback: number, min: number, max: number): number => (value !== undefined && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback);

function canvas(width: number, height: number): LayerCanvas | undefined {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  if (typeof document !== 'undefined') return Object.assign(document.createElement('canvas'), { width, height });
  return undefined;
}
function surfacePath(surface: Surface): Path2D {
  const path = new Path2D();
  for (const polygon of surface)
    for (const ring of [polygon.outer, ...polygon.holes]) {
      if (ring.length < 3) continue;
      path.moveTo(ring[0].x, ring[0].y);
      for (let i = 1; i < ring.length; i++) path.lineTo(ring[i].x, ring[i].y);
      path.closePath();
    }
  return path;
}
/** Exact ids are preferred. Native catalogue patterns supply only known atlas
 * families; an unknown material keeps the existing native material colour. */
function materialLayer(id: string | undefined, materials: ReadonlyMap<string, HouseMaterial>): number {
  const key = id?.replace(/^city3d:cover:/, '');
  const exact = coverLayer(key);
  return exact >= 0 ? exact : coverLayer(id && materials.get(id)?.pattern);
}
function materialFaces(building: PlacedBuilding, materials: ReadonlyMap<string, HouseMaterial>): MaterialFace[] {
  const faces: MaterialFace[] = [];
  for (const volume of building.volumes ?? []) {
    const mesh = volume.roof_mesh;
    for (const face of mesh?.faces ?? []) {
      if (face.normal[2] <= 0.08 || face.vertices.length < 3) continue;
      const points = face.vertices.map(index => mesh!.vertices[index]);
      if (points.some(point => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))) continue;
      const layer = materialLayer(face.material || volume.materials?.cladding, materials);
      if (layer < 0) continue;
      const angle = roofCourseDirection(face.normal, volume.footprint[0]?.outer ?? points) - Math.PI / 2;
      faces.push({ path: surfacePath([{ outer: points, holes: [] }]), layer, angle, z: Math.max(...points.map(point => point.z)) });
    }
  }
  if (!faces.length) {
    const layer = materialLayer(building.volumes?.[0]?.materials.cladding, materials);
    const surface = building.roof_footprint.length ? building.roof_footprint : building.footprint;
    if (layer >= 0) faces.push({ path: surfacePath(surface), layer, angle: roofCourseDirection([0, 0], surface[0]?.outer ?? []) - Math.PI / 2, z: building.ground_z_m });
  }
  return faces.sort((a, b) => a.z - b.z);
}

/** Plans and city volumes of a world's native towns, built before the map (`createNativeCityMapAsync` spreads the
 * volumes over workers; `createNativeCityMap` builds whatever is missing on this thread). */
interface PreparedCities {
  plans: CityScene[];
  buildings: (CityBuildings | undefined)[];
  deferRoofs?: boolean;
  streetFilter?: (street: Pick<CityScene['streets'][number], 'role'>) => boolean;
}
const largeTown = (city: ReturnType<typeof nativeCitiesOf>[number]): boolean => !usesNativeHouseRenderer(city.scene) && (city.scene?.buildings.length ?? 0) > LARGE_TOWN_BUILDINGS;
const plansByLayouts = new WeakMap<RustTownSnapshot['layouts'], { partitions: RustTownSnapshot['partitions']; raster: object | undefined; plan: CityScene }>();
function preparedPlan(city: RustTownSnapshot, raster: ReturnType<typeof cityGroundOf> | undefined) {
  const held = plansByLayouts.get(city.layouts);
  if (held && held.partitions === city.partitions && held.raster === raster) {
    // Yard derivation belongs to this snapshot's houses. Share immutable plan columns, isolate mutable lot lists.
    return { ...held.plan, lotEnclosures: [...(held.plan.fixedLotEnclosures ?? [])], lotYards: [] };
  }
  const plan = buildCityScene(city.layouts, city.partitions ?? [], raster);
  plansByLayouts.set(city.layouts, { partitions: city.partitions, raster, plan });
  return plan;
}
function cityPlans(world: World): CityScene[] {
  const cities = nativeCitiesOf(world);
  // Keep snapshots separate: older archives may reuse a layout/parcel id in
  // another settlement. Their exact native identities must not be renamed.
  const raster = cities.length ? cityGroundOf(world) : undefined;
  return cities.map(city => preparedPlan(city, raster));
}
/** The plan and city volumes each town was last prepared with, by snapshot: a map made again for a world where only
 * some towns changed (a local edit keeps the others' snapshots, localEditIntern.ts) prepares those towns only. */
const preparedTowns = new WeakMap<RustTownSnapshot, { raster: object | undefined; roofs: boolean; plan: CityScene; buildings: CityBuildings | undefined }>();
/** `createNativeCityMap` with the city volumes of the unedited native towns built over workers (same result). */
export async function createNativeCityMapAsync(world: World, onInvalidate: (kind: NativeCityInvalidation) => void, deferRoofs = false, streetFilter?: PreparedCities['streetFilter']): Promise<NativeCityMap> {
  const cities = nativeCitiesOf(world),
    raster = cities.length ? cityGroundOf(world) : undefined,
    roofs = (city: RustTownSnapshot): boolean => !deferRoofs && !largeTown(city);
  const kept = cities.map(city => {
      const hit = preparedTowns.get(city);
      return hit && hit.raster === raster && hit.roofs === roofs(city) ? hit : undefined;
    }),
    fresh = cities.filter((_, i) => !kept[i]);
  // The water clip of every new town's lots and blocks runs on the warm build workers first; the plans then read it.
  const freshPlans = fresh.filter(city => {
    const held = plansByLayouts.get(city.layouts);
    return !held || held.partitions !== city.partitions || held.raster !== raster;
  });
  if (freshPlans.length)
    await clipCityGroundAhead(
      cityGroundFor(raster!),
      freshPlans.flatMap(city => cityGroundSubjects(city.layouts, city.partitions ?? [])),
    );
  const plans = cities.map((city, i) => kept[i]?.plan ?? preparedPlan(city, raster));
  // Several small towns can together take seconds. Reuse the warm pool in order so
  // the first town does not leave every later town building on the page.
  const batchBuildings = fresh.reduce((sum, city) => sum + (usesNativeHouseRenderer(city.scene) ? 0 : (city.scene?.buildings.length ?? 0)), 0);
  const buildings: (CityBuildings | undefined)[] = [];
  try {
    for (const [i, city] of cities.entries()) {
      const made = kept[i] ? kept[i].buildings : usesNativeHouseRenderer(city.scene) ? undefined : await buildCityBuildingsParallel(city.scene, plans[i], city.sites, { roofs: roofs(city), batchBuildings });
      if (!kept[i]) preparedTowns.set(city, { raster, roofs: roofs(city), plan: plans[i], buildings: made });
      buildings.push(made);
    }
  } finally {
    releaseCityBuildingWorkers();
  }
  return createNativeCityMap(world, onInvalidate, { plans, buildings, deferRoofs, streetFilter });
}
/** The activity sites' plan and buildings, by their scene (kept while the sites are: a local edit of a town keeps them). */
const preparedSites = new WeakMap<object, { roofs: boolean; plan: CityScene; base: CityBuildings }>();
/** A live town layer (`createLiveLayer`) and the map that holds it, by the layer handed out: a later map of the same
 * terrain adopts it instead of making a new one. */
interface LiveBinding {
  gl: WebGL2RenderingContext;
  world: World;
  activities?: object;
  planMerge?: PlanMerge;
  crownCells?: { revision: number; towns: Map<string, LiveCrownCells> };
  regular: LiveCityLayer;
  layer: LiveLayer;
  disposed: boolean;
  /** The layer drawing for the current look: the town layer, or the holding map's cadastre raster layer. */
  active(): LiveLayer | undefined;
  fixed?: LiveLayer;
  release?(): void;
  park?(): void;
}
const liveBindings = new WeakMap<LiveLayer, LiveBinding>();
const objectIds = new WeakMap<object, number>();
let objectSeq = 0;
const idOf = (value: object | undefined): number => {
  if (!value) return 0;
  let id = objectIds.get(value);
  if (!id) objectIds.set(value, (id = ++objectSeq));
  return id;
};
export function createNativeCityMap(world: World, onInvalidate: (kind: NativeCityInvalidation) => void, prepared?: PreparedCities): NativeCityMap {
  countWork('town.map');
  let disposed = false,
    queued = false,
    layer: LayerCanvas | undefined,
    context: CanvasRenderingContext2D | undefined;
  let lod: CityLod | undefined;
  const cities = nativeCitiesOf(world),
    plans = prepared?.plans ?? cityPlans(world);
  const houseRenderers = new Set<UrbanBuildingLodRenderer>();
  function canvasHouses(source: (typeof cities)[number]['scene']): Entry['houses'] {
    if (!source || !usesNativeHouseRenderer(source)) return undefined;
    let renderer: UrbanBuildingLodRenderer | undefined;
    return () => {
      if (!renderer) {
        countWork('town.canvasHouseRenderer');
        renderer = new UrbanBuildingLodRenderer(source);
        houseRenderers.add(renderer);
      }
      return renderer;
    };
  }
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
    const large = prepared?.deferRoofs || largeTown(city) ? { base: ready ?? buildCityBuildings(city.scene, plan, { roofs: false }), detail: new Map<string, CityBuildings>() } : undefined;
    return {
      plan,
      canopyBuildings: city.scene?.buildings,
      buildings: large?.base ?? ready ?? buildCityBuildings(city.scene, plan),
      ...(large ? { large } : {}),
      houses: canvasHouses(city.scene),
      materials: new Map((city.scene?.materials ?? []).map(material => [material.id, material])),
      refused: new Set(city.scene?.refusals.map(refusal => refusal.parcel_id)),
    };
  });
  // Activity sites (mills, quarries…) outside the towns: their buildings only, no plan.
  const activities = activityScene(world),
    sites = activitySitesOf(world);
  if (activities) {
    const roofs = !prepared?.deferRoofs,
      hit = preparedSites.get(activities),
      { plan, base } = hit?.roofs === roofs ? hit : { plan: buildCityScene([], []), base: undefined };
    const ready = base ?? buildCityBuildings(activities, plan, { roofs });
    preparedSites.set(activities, { roofs, plan, base: ready });
    entries.push({
      plan,
      canopyBuildings: activities.buildings,
      buildings: ready,
      large: prepared?.deferRoofs ? { base: ready, detail: new Map() } : undefined,
      houses: canvasHouses(activities),
      materials: new Map((activities.materials ?? []).map(material => [material.id, material])),
      refused: new Set(),
    });
  }
  const textScenes = entries.map(entry => entry.plan);
  const layouts = entries.reduce((count, entry) => count + entry.plan.layouts.length, 0);
  const buildings = entries.reduce((count, entry) => count + entry.buildings.items.length, 0);
  // Bounded, display-only geometry. Retained native meshes and plan objects are
  // read, never copied into generated geometry or mutated.
  const textures = new Map<PlacedBuilding, MaterialGeometry>();
  /** Bumped whenever the towns may paint differently for the same frame: a kept stepwise layer is then stale. */
  let contentRevision = 0;
  const invalidate = (): void => {
    contentRevision++;
    if (disposed || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (!disposed) onInvalidate('content');
    });
  };
  // WebGL2: every city in one GL scene (one context, one upload), built on the first GL frame.
  // Native house plans stay on Canvas 2D over it.
  let gl: CityGlComposite | undefined, glScene: ReturnType<typeof mergeCityPlans> | undefined;
  const offRenderMode = onRenderMode(invalidate);
  /** Why this frame cannot use WebGL2 before any upload (null: it can). Partial exports (streets only,
   * no buildings...) keep Canvas 2D, which honours each layer switch. */
  const glBlockReason = (appearance: ResolvedAppearance, visibility: Partial<ExportLayers>): string | null => (visibility.city === false || visibility.roads === false || visibility.streets === false ? 'export-layers' : cityGlBlockReason(getRenderMode(), appearance));
  /** Creates the GL layer and starts the merged upload; true once it can draw. */
  function prepareGl(): boolean {
    gl ??= new CityGlComposite(invalidate);
    if (!glScene) countWork('town.canvasPlanMerge');
    glScene ??= mergeCityPlans(entries.map(entry => ({ plan: entry.plan, buildings: entry.houses ? undefined : entry.buildings })));
    return gl.prepare(glScene.plan, glScene.buildings);
  }
  function textureRoofs(ctx: CanvasRenderingContext2D, entry: Entry, viewport: BuildingViewport, mpp: number, appearance: UrbanBuildingAppearance, images: MaterialImages): number {
    if (typeof Path2D === 'undefined' || appearance.style === 'silhouette' || appearance.diagnostic !== 'none' || mpp > 2.2) return 0;
    let painted = 0,
      candidates = 0;
    ctx.save();
    try {
      ctx.beginPath();
      ctx.rect(viewport.minX, viewport.minY, viewport.maxX - viewport.minX, viewport.maxY - viewport.minY);
      ctx.clip();
      // The shared 2D material atlas adds grain over the native facet lighting.
      // Normal-mapped wall lighting remains the perspective renderer's job.
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = 0.28;
      for (const visible of entry.houses?.().query(viewport, mpp, appearance).visible ?? []) {
        if (visible.lod === 'silhouette' || candidates++ >= 128) continue;
        const building = visible.building;
        let geometry = textures.get(building);
        if (!geometry) {
          geometry = { faces: materialFaces(building, entry.materials), outline: surfacePath(building.roof_footprint.length ? building.roof_footprint : building.footprint) };
          textures.set(building, geometry);
          if (textures.size > 512) textures.delete(textures.keys().next().value!);
        }
        // Roof overhangs/courts retain the exact native footprint holes.
        ctx.save();
        ctx.clip(geometry.outline, 'evenodd');
        for (const face of geometry.faces) {
          const pattern = layerPattern(ctx, images, face.layer, face.angle);
          if (pattern) {
            ctx.fillStyle = pattern;
            ctx.fill(face.path, 'evenodd');
            painted++;
          }
        }
        ctx.restore();
      }
    } finally {
      ctx.restore();
    }
    return painted;
  }
  type TownFrame = { view: View; w: number; h: number; dpr: number; appearance: ResolvedAppearance; visibility: Partial<ExportLayers>; hooks?: NativeCityHooks; lod: CityLod; rasterTown?: number; planOnly?: boolean };
  const townLayers = (appearance: ResolvedAppearance, visibility: Partial<ExportLayers>): CityLayers => {
    // The map style's plan policy is already folded into city.layers.
    const requestedLayers = appearance.city.layers;
    return {
      ...(visibility.city === false ? EMPTY_LAYERS : requestedLayers),
      streets: appearance.composition.networks.roads.visible && visibility.streets !== false && requestedLayers.streets,
      ...(visibility.water !== false && appearance.composition.networks.water.visible ? {} : { waterways: false }),
    };
  };
  const newStats = (): NativeCityMapStats => ({ native: entries.length > 0, cities: entries.length, layouts, buildings, visibleBuildings: 0, renderer: 'canvas2d', submitted: false, pending: false, ms: 0, materialFaces: 0, frames: [], houses: [] });
  /** Paints every town of a frame into `ctx` (the frame's device pixels), in resumable steps: the same Canvas calls in
   * the same order whether they run at once (captures, exports, opaque towns: `drawCity`) or, `resumable`, over
   * several tasks (the stepwise mode: `drawCitySteps`, the same function with pauses). */
  function* paintSteps(ctx: CanvasRenderingContext2D, f: TownFrame, stats: NativeCityMapStats, resumable = false): Generator<void, void> {
    countWork('town.canvasPlanPaint');
    const { view, w, h, dpr, appearance, visibility, hooks, lod } = f,
      city = appearance.city;
    const viewport = viewRect(view, w, h),
      mpp = 1 / view.scale;
    const palette = city.palette,
      buildingAppearance: UrbanBuildingAppearance = cityBuildingAppearance(appearance);
    const layers = townLayers(appearance, visibility);
    if (f.planOnly && layers.lotEnclosures !== false) yield* lotEnclosureSteps();
    const painted = city.painted,
      textured = city.textured;
    const images = textured && !cityPaletteLook(palette).monochrome ? materialImagesNow(invalidate) : undefined;
    const buildingsVisible = visibility.city !== false && city.visible;
    let reason = f.planOnly ? 'volume-ground-plan' : f.rasterTown !== undefined ? 'retained-cadastre' : hooks?.renderOnCanvas?.() ? 'canvas-preview' : glBlockReason(appearance, visibility);
    let glFrame: CityGlFrame | undefined;
    ctx.save();
    try {
      ctx.setTransform(view.scale * dpr, 0, 0, view.scale * dpr, (w / 2 - view.cx * view.scale) * dpr, (h / 2 - view.cy * view.scale) * dpr);
      // Activity / node installations: flat ground under every building.
      if (buildingsVisible && !STYLE_SPECS[appearance.composition.recipe.ground.look].hideInstallations) drawInstallations(ctx, sites, viewport, mpp, !cityPaletteLook(palette).monochrome);
      if (!reason) {
        if (!prepareGl()) reason = gl?.unavailable !== false ? 'gl-unavailable' : 'gl-not-ready';
        else {
          glFrame = gl!.draw(
            ctx,
            Math.round(w * dpr),
            Math.round(h * dpr),
            cityGlDrawOptions({
              viewport,
              mpp,
              lod,
              view: city.view,
              palette,
              layers,
              buildingStyle: buildingAppearance.style,
              smoothRoofs: buildingAppearance.smoothRoofs,
              roof: buildingAppearance.roof,
              painted,
              buildingsVisible,
              diagnostic: buildingAppearance.diagnostic,
              refusedParcels: buildingAppearance.diagnostic === 'access' ? new Set(entries.flatMap(entry => [...entry.refused])) : undefined,
              textured,
              colors: appearance.palette.colors,
              water: hooks?.water?.(),
              readableGardens: city.readableGardens,
            }),
          );
          if (!glFrame) reason = 'gl-unavailable';
        }
      }
      stats.renderer = glFrame ? 'webgl2' : 'canvas2d';
      stats.reason = reason;
      stats.drawCalls = glFrame?.drawCalls ?? 0;
      for (const entry of entries) {
        if (f.rasterTown !== undefined && entries[f.rasterTown] !== entry) continue;
        const options = cityDrawOptions({
          appearance,
          city,
          frame: { viewport, mpp, dpr },
          lod,
          layers,
          glFrame,
          labelsAllowed: visibility.labels !== false,
          buildingAppearance,
          page: {
            buildings: f.planOnly ? undefined : entry.buildings,
            farBuildings: f.planOnly ? undefined : entry.large?.base,
            buildingsVisible: !f.planOnly && buildingsVisible && (!glFrame || !!entry.houses),
            onTexturesReady: invalidate,
            refusedParcels: buildingAppearance.diagnostic === 'access' ? entry.refused : undefined,
            beforeBuildings: visibility.city !== false && hooks?.beforeBuildings ? hookCtx => hooks.beforeBuildings!(hookCtx, entry.plan, { viewport, mpp }) : undefined,
            waterAbove: hooks?.waterAbove ? (hookCtx, box, over) => hooks.waterAbove!(hookCtx, box, over) : undefined,
            renderer:
              !f.planOnly && entry.houses
                ? {
                    draw(houseCtx, options) {
                      const metrics = entry.houses!().draw(houseCtx, { ...options, painted });
                      stats.houses.push(metrics);
                      stats.visibleBuildings += metrics.visibleBuildings;
                      if (images) stats.materialFaces += textureRoofs(houseCtx, entry, viewport, mpp, buildingAppearance, images);
                      return metrics;
                    },
                  }
                : undefined,
          },
        });
        const frame = resumable ? yield* drawCitySteps(ctx, entry.plan, options) : drawCity(ctx, entry.plan, options);
        finishCityFrame(ctx, entry.plan, entry.canopyBuildings, { viewport, mpp, view: city.view, palette, visible: buildingsVisible, diagnostic: buildingAppearance.diagnostic, night: !!buildingAppearance.lightsOn, streets: layers.streets });
        stats.frames.push(frame);
        stats.pending ||= frame.pending;
        if (!entry.houses || city.view !== 'buildings' || buildingAppearance.style === 'silhouette') stats.visibleBuildings += frame.buildings;
        // City volumes drawn by WebGL2: counted from the plan bins (drawCity painted none of them).
        if (glFrame && !entry.houses && buildingsVisible) stats.visibleBuildings += entry.buildings.bins.query(viewport).length;
        yield;
      }
    } finally {
      ctx.restore();
    }
  }

  const cadastreRaster = new FixedTownRaster(canvas);
  const usesFixedTownRaster = (appearance: ResolvedAppearance): boolean => !!STYLE_SPECS[appearance.composition.recipe.ground.look].fixedTownRaster;
  let rasterHooks: NativeCityHooks | undefined;
  function ensureCadastre(appearance: ResolvedAppearance, visibility: Partial<ExportLayers>, water?: Float32Array): void {
    cadastreRaster.ensure(
      `${contentRevision}|${JSON.stringify(appearance.city)}|${JSON.stringify(appearance.palette.colors)}|${JSON.stringify(appearance.composition.networks)}|${JSON.stringify(visibility)}|${idOf(water)}`,
      entries.map(e => e.plan.extent),
    );
  }
  function paintCadastre(appearance: ResolvedAppearance, visibility: Partial<ExportLayers>, hooks?: NativeCityHooks, budget = Infinity): boolean {
    ensureCadastre(appearance, visibility, hooks?.water?.());
    return cadastreRaster.work(
      (ctx, t: TownRasterTile) =>
        paintSteps(ctx, { view: { cx: (t.rect.minX + t.rect.maxX) / 2, cy: (t.rect.minY + t.rect.maxY) / 2, scale: t.scale }, w: t.canvas.width, h: t.canvas.height, dpr: 1, appearance, visibility, hooks, lod: 'close', rasterTown: t.town }, newStats(), true),
      budget,
    );
  }

  // The stepwise mode of the exact town (render/city/canvas/stepwiseTown.ts): its kept layers and its scheduler.
  let tierRevision = 0;
  const stepwiseTown = createStepwiseTown<TownFrame, NativeCityMapStats>({
    paint: (ctx, frame, stats) => paintSteps(ctx, frame, stats, true),
    newStats,
    canvas,
    revision: () => `${contentRevision}|${tierRevision}`,
    lookKey: f => `${idOf(f.appearance)}|${idOf(f.hooks?.water?.())}|${JSON.stringify(f.visibility)}|${getRenderMode()}|${!!f.planOnly}`,
    contentPending: invalidate,
    progressed: () => {
      if (!disposed) onInvalidate('progress');
    },
  });
  // Live compositor layers (render/city/live/townLayer.ts). They share the merged plan of the GL path and keep their own
  // tier of the very large towns: the merged buildings of the tiers last handed out, reused while no tier changes.
  const liveLayers = new Set<LiveLayer>();
  /** This map takes a live layer: its own cadastre raster layer, what `release` (another map adopts the layer, or
   * the layer is disposed) and `park` (this map is disposed) undo. */
  function holdLive(binding: LiveBinding, env: LiveCityEnv): void {
    const fixed = fixedTownRasterLayer(
      binding.gl,
      cadastreRaster,
      budget => paintCadastre(env.appearance(), env.visibility() ?? {}, rasterHooks ?? { water: env.water }, budget),
      () => env.appearance().city.opacity,
    );
    binding.fixed = fixed;
    binding.active = () => {
      const appearance = env.appearance();
      if (!usesFixedTownRaster(appearance)) return binding.regular;
      ensureCadastre(appearance, env.visibility() ?? {}, env.water?.());
      return fixed;
    };
    binding.release = () => {
      liveLayers.delete(binding.layer);
      fixed.dispose();
      binding.fixed = binding.release = binding.park = undefined;
      // Until another map holds it: the town layer alone, no cadastre raster (that look waits for the next map).
      binding.active = () => (usesFixedTownRaster(env.appearance()) ? undefined : binding.regular);
    };
    binding.park = () => {
      binding.release?.();
      binding.regular.retarget(undefined);
    };
    liveLayers.add(binding.layer);
  }
  let liveTier: { parts: (CityBuildings | undefined)[]; merged: BuildingSet } | undefined, liveRefused: ReadonlySet<string> | undefined;
  // The live scene also holds the towns and activity sites drawn by the native house renderer (entry.houses), as their
  // city volumes (entry.buildings: massing silhouettes with roof pans and cast shadows, built with the entry): the
  // plan path leaves them to the house renderer, which only Canvas 2D runs.
  const liveParts = (parts: readonly (CityBuildings | undefined)[]) => entries.map((entry, i) => ({ plan: entry.plan, buildings: parts[i] }));
  const sameParts = (parts: readonly (CityBuildings | undefined)[]): boolean => !!liveTier && liveTier.parts.length === parts.length && liveTier.parts.every((part, i) => part === parts[i]);
  function liveMerged(parts: (CityBuildings | undefined)[]): BuildingSet {
    if (!sameParts(parts)) liveTier = { parts, merged: liveBuildingSet(liveParts(parts)) };
    return liveTier!.merged;
  }
  let volumeLots: readonly LotEnclosure[] | undefined;
  function* lotEnclosureSteps(): Generator<void, readonly LotEnclosure[]> {
    if (volumeLots) return volumeLots;
    const lots: LotEnclosure[] = [];
    for (const entry of entries) {
      const base = entry.large?.base ?? entry.buildings;
      updateYardEnclosures(entry.plan, base.items, () => base.items.map(b => b.building));
      for (const lot of entry.plan.lotEnclosures ?? []) lots.push(lot);
      yield;
    }
    return (volumeLots ??= lots);
  }
  /** The live scene in resumable steps (a few milliseconds each): the merged plan made once (the GL path's, or the plan
   * of the city-volume looks), then every entry's buildings for the looks that draw them. The exact draw may build its
   * plan meanwhile; the first one made is kept, and both building tiers share it. */
  let volumePlan: CityScene | undefined;
  let liveBinding: LiveBinding | undefined;
  function* liveSceneSteps(planOnly = false): Generator<void, { plan: CityScene; buildings?: BuildingSet }> {
    if (planOnly) yield* lotEnclosureSteps();
    if (!volumePlan) {
      const plans = entries.filter(e => e.plan.layouts.length || e.plan.footprint.length || e.plan.blocks.length || e.plan.parcels.length || e.plan.streets.length || e.plan.walls.length);
      const merged = yield* mergePlanGeometrySteps(
        plans.map(e => e.plan),
        liveBinding?.planMerge,
      );
      volumePlan = merged.plan;
      if (liveBinding) liveBinding.planMerge = merged;
    }
    if (planOnly) return { plan: volumePlan };
    const parts = entries.map(entry => entry.buildings);
    if (!sameParts(parts)) liveTier = { parts, merged: liveBuildingSet(liveParts(parts)) };
    return { plan: volumePlan, buildings: liveTier!.merged };
  }
  /** Towns with a far raster on satellite grounds (drawCitySteps `farTown`: not the house-renderer ones), with the whole
   * town's buildings as the exact draw hands them to drawFarTown. */
  let liveFarTowns: { plan: CityScene; buildings: CityBuildings }[] | undefined;
  const farTowns = () => (liveFarTowns ??= entries.filter(entry => !entry.houses).map(entry => ({ plan: entry.plan, buildings: entry.large?.base ?? entry.buildings })));
  /** Every town's whole buildings, for the live layer's night lights. */
  let liveHouses: CityBuildings[] | undefined;
  const houses = () => (liveHouses ??= entries.map(entry => entry.large?.base ?? entry.buildings));
  /** The buildings of a resting view for the live layer: each large town's tier for that view (largeTownBuildings), the
   * others as they are. Builds a detail tier on this thread when the view needs one, as the exact draw does. */
  function liveBuildings(viewport: Box, mpp: number): BuildingSet | undefined {
    if (disposed) return undefined;
    return liveMerged(entries.map(entry => (entry.large ? largeTownBuildings(entry, viewport, mpp) : entry.buildings)));
  }
  return {
    scenes: () => textScenes,
    lotEnclosureSteps,
    building(id) {
      for (const entry of entries) {
        const buildings = entry.large?.base ?? entry.buildings,
          index = buildings.byId.get(id);
        if (index !== undefined) return buildings.items[index];
      }
      return undefined;
    },
    suspendStepwise: () => stepwiseTown.stop(),
    draw(target, view, w, h, dpr, appearance, visibility = {}, hooks, stepwise, planOnly = false) {
      const started = performance.now();
      const stats = newStats();
      if (disposed || !entries.length || !(view.scale > 0) || !(w > 0) || !(h > 0) || !(dpr > 0)) return stats;
      const city = appearance.city,
        opacity = finite(city.opacity, 0.8, 0, 1);
      if (!opacity) return stats;
      if (usesFixedTownRaster(appearance)) {
        rasterHooks = hooks;
        stats.pending = paintCadastre(appearance, visibility, hooks, stepwise ? 8 : Infinity);
        stats.submitted = cadastreRaster.draw(target, view, w, h, dpr, opacity);
        stats.lod = 'close';
        stats.reason = 'retained-cadastre';
        stats.visibleBuildings = buildings;
        stats.ms = performance.now() - started;
        if (stats.pending) onInvalidate('progress');
        return stats;
      }
      const pixelsW = Math.max(1, Math.ceil(w * dpr)),
        pixelsH = Math.max(1, Math.ceil(h * dpr));
      const viewport = viewRect(view, w, h),
        mpp = 1 / view.scale;
      lod = selectCityLod(mpp, lod);
      stats.lod = lod;
      // Very large towns: the buildings of this view (base or visible detail); the GL scene follows once uploaded.
      let swapped = false;
      for (const entry of entries)
        if (entry.large && !planOnly) {
          const shown = largeTownBuildings(entry, viewport, mpp);
          if (shown !== entry.buildings) {
            entry.buildings = shown;
            swapped = true;
          }
        }
      if (swapped) tierRevision++;
      if (swapped && glScene) gl?.setBuildings(mergeCityBuildings(entries.map(entry => ({ plan: entry.plan, buildings: entry.houses ? undefined : entry.buildings }))));
      const frame: TownFrame = { view, w, h, dpr, appearance, visibility, hooks, lod, planOnly };
      // Stepwise mode with a translucent town: the kept layer (stepwiseTown.layerFor).
      const kept = opacity < 1 && stepwise ? stepwiseTown.layerFor(frame, stepwise, pixelsW, pixelsH) : undefined;
      let isolated = !!kept;
      if (kept) {
        const held = kept.layer;
        if (held) {
          const from = held.stats;
          Object.assign(stats, { visibleBuildings: from.visibleBuildings, renderer: from.renderer, reason: from.reason, drawCalls: from.drawCalls, materialFaces: from.materialFaces, frames: from.frames, houses: from.houses });
          target.save();
          try {
            target.setTransform(1, 0, 0, 1, 0, 0);
            target.globalAlpha *= opacity;
            if (kept.exact) target.drawImage(held.canvas, 0, 0);
            else {
              // The layer of another view, placed where its ground now is.
              const k = (view.scale * dpr) / (held.view.scale * held.dpr),
                wide = held.canvas.width * k,
                high = held.canvas.height * k;
              target.drawImage(held.canvas, pixelsW / 2 + (held.view.cx - view.cx) * view.scale * dpr - wide / 2, pixelsH / 2 + (held.view.cy - view.cy) * view.scale * dpr - high / 2, wide, high);
            }
          } finally {
            target.restore();
          }
          stats.submitted = true;
        }
        stats.pending = !kept.exact || !!held?.stats.pending;
      } else {
        if (opacity < 1) {
          layer ??= canvas(pixelsW, pixelsH);
          context ??= layer?.getContext('2d') as CanvasRenderingContext2D | undefined;
        }
        // Node/non-DOM hosts can still exercise the exact drawing API. Browsers
        // always use the isolated layer so nested painter alpha cannot defeat opacity.
        isolated = opacity < 1 && !!layer && !!context;
        const ctx = isolated ? context! : target;
        if (isolated) {
          if (layer!.width !== pixelsW) layer!.width = pixelsW;
          if (layer!.height !== pixelsH) layer!.height = pixelsH;
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, pixelsW, pixelsH);
        }
        const steps = paintSteps(ctx, frame, stats);
        while (!steps.next().done);
        stats.submitted = !!stats.drawCalls || stats.frames.length > 0;
        if (isolated) {
          target.save();
          try {
            target.setTransform(1, 0, 0, 1, 0, 0);
            target.globalAlpha *= opacity;
            target.drawImage(layer!, 0, 0);
            stats.submitted = true;
          } finally {
            target.restore();
          }
        }
      }
      if (isolated) {
        // Canal water is water, not plan ink: at full strength, as the rivers under the plan (townWater.ts).
        const layers = townLayers(appearance, visibility);
        if (layers.waterways !== false && (layers.streets || layers.waterways)) {
          target.save();
          try {
            target.setTransform(view.scale * dpr, 0, 0, view.scale * dpr, (w / 2 - view.cx * view.scale) * dpr, (h / 2 - view.cy * view.scale) * dpr);
            for (const entry of entries) if (drawCityWaterways(target, entry.plan.layouts, mpp, townWaterColour(appearance))) stats.submitted = true;
          } finally {
            target.restore();
          }
        }
      }
      // A kept layer reports its own pending content when its repaint ends (stepwiseTown).
      if (!kept && stats.pending) invalidate();
      stats.ms = performance.now() - started;
      stats.paintMs = stepwiseTown.paintMs;
      reportRenderStats({ path: stats.renderer === 'webgl2' ? 'gpu' : 'cpu', ms: stats.ms, drawCalls: stats.drawCalls ?? 0, reason: stats.renderer === 'webgl2' ? undefined : (stats.reason ?? undefined) });
      return stats;
    },
    async prepare(appearance, visibility = {}) {
      if (disposed || !entries.length || glBlockReason(appearance, visibility)) return;
      if (!prepareGl()) await gl?.ready();
    },
    createLiveLayer(context, env, previous) {
      if (disposed || !entries.length) return undefined;
      let canopies: CityCanopy[] | undefined;
      const towns: LiveCityTowns = {
        uploadOptions: { revision: idOf(world) },
        sceneSteps: liveSceneSteps,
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
        buildingsFor: entries.some(entry => entry.large) ? liveBuildings : undefined,
        layers: townLayers,
        farTowns,
        houses,
        refused: () => (liveRefused ??= new Set(entries.flatMap(entry => [...entry.refused]))),
        sites: () => sites.length > 0,
        housePlans: () => entries.some(entry => !!entry.houses),
      };
      // A map made again for the same terrain (a local edit): the previous map's layer takes these towns and keeps
      // its programs and GPU data (townLayer.ts retarget). Same object: the compositor keeps it installed.
      const held = previous && liveBindings.get(previous);
      if (held && !held.disposed && held.gl === context && held.world.terrain === world.terrain) {
        const rects = localEditRegions(held.world, world);
        if (rects && held.activities === activities) towns.uploadOptions!.edit = { previous: idOf(held.world), rects };
        held.world = world;
        held.activities = activities;
        held.release?.();
        held.regular.retarget(towns);
        liveBinding = held;
        holdLive(held, env);
        return held.layer;
      }
      const binding: LiveBinding = { gl: context, world, activities, regular: createLiveCityLayer(context, env, towns), disposed: false, active: () => undefined, layer: undefined! };
      const active = (): LiveLayer | undefined => binding.active();
      binding.layer = {
        name: 'city',
        isolated: true,
        opacity: () => active()?.opacity?.() ?? 1,
        ready: frame => active()?.ready(frame) ?? false,
        restExact: frame => active()?.restExact?.(frame) ?? false,
        draw: frame => active()?.draw(frame),
        work: (budget, frame) => active()?.work?.(budget, frame) ?? false,
        invalidate: () => binding.regular.invalidate?.(),
        lookChanged: () => binding.regular.lookChanged?.(),
        contextLost: () => {
          binding.regular.contextLost?.();
          binding.fixed?.contextLost?.();
        },
        drape: { revision: () => active()?.drape?.revision() ?? 0, ready: c => active()?.drape?.ready(c) ?? true, paint: c => active()?.drape?.paint(c) },
        stats: () => active()?.stats?.() ?? { drawCalls: 0, triangles: 0, ms: 0 },
        dispose: () => {
          binding.disposed = true;
          binding.release?.();
          binding.regular.dispose();
        },
      };
      liveBindings.set(binding.layer, binding);
      liveBinding = binding;
      holdLive(binding, env);
      return binding.layer;
    },
    dispose() {
      if (disposed) return;
      // The layers this map holds are parked, not disposed: still installed, they draw these towns until the next map
      // adopts them (createLiveLayer `previous`) or the compositor replaces them.
      for (const live of [...liveLayers]) liveBindings.get(live)?.park?.();
      liveTier = undefined;
      liveRefused = undefined;
      liveFarTowns = liveHouses = undefined;
      disposed = true;
      offRenderMode();
      gl?.dispose();
      gl = undefined;
      glScene = undefined;
      stepwiseTown.release();
      cadastreRaster.clear();
      for (const renderer of houseRenderers) renderer.replaceScene({ buildings: [] });
      houseRenderers.clear();
      entries.length = 0;
      textures.clear();
      if (layer) layer.width = layer.height = 1;
      layer = undefined;
      context = undefined;
    },
  };
}
