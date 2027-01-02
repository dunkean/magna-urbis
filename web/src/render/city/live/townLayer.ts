import { visualEffects } from '../../visualEffects';
import { DrapeCoverage } from '../../world/contract';
/** Retained town geometry shares the compositor context with the ground, its drape and the volume buildings. */
import type { LiveCityEnv, LiveFrame, LiveLayer, LiveLayerStats } from '../../live/contract';
import { Retained } from '../../live/retained';
import { RegionalRevision } from '../../regionalRevision';
import type { DrapeCanvas, DrapeKey, DrapeSource } from '../../world/contract';
import type { ResolvedAppearance } from '../../appearanceRecipe';
import type { ExportLayers } from '../../exportLayers';
import type { Box, CityLod, CityScene } from '../model/contract';
import type { Rect4 } from '../../view';
import type { BuildingSet } from '../gl/buildingSet';
import { selectCityLod } from '../levels';
import { runSteps } from '../../cityGlBuild';
import { roofsGrained } from '../buildingLook';
import { climatePalette } from '../../biomes';
import { mapLandSnowKey, roofSeasonKey, seasonalPalette } from '../../seasonPalette';
import { roadGroundKey, roadInkOf } from '../../roadStyle';
import { FAR_TOWN_FADE, farTownAlpha, usesSatelliteTown } from '../farTown';
import { townOpacity } from '../look';
import { roofSceneSun, type RoofSun } from '../../roofPlaneLight';
import { STYLE_SPECS } from '../../style';
import { townTreeLook } from '../townTreeLook';
import { ambienceLook } from '../../style/ambience';
import type { CityGlDrawOptions, CityGlSharedRenderer } from '../gl/contract';
import { createCityGlRendererOn } from '../gl/renderer';
import { cityBuildingAppearance } from '../../cityDrawOptions';
import { farTownLightKey } from '../../cityFarRaster';
import { townWaterColour } from '../../townWater';
import { CoverGrainTexture } from '../../world/buildingsGrain';
import type { YardBoundary } from '../../cityLotEnclosures';
import { CanopyDiscs } from './canopyDiscs';
import { TreeStamps, type TownTreeAtlas } from './treeStamps';
import { cityPaletteLook } from '../../style/cityPalette';
import type { CityCanopy } from '../../cityGrove';
import { NightLamps } from './nightLamps';
import { FarRasters } from './farRasters';
import { LiveHouseShadows } from './houseShadows';
import { HOUSE_SHADOW_MAX_MPP, houseShadowMode, type HouseShadowLight, type HouseShadowMode } from '../houseShadows';
import type { LiveCityLayer, LiveCityTowns } from './contract';
import { countWork } from '../../workCount';
import { GpuStageError, type GpuStage } from '../../gpu/submission';
import { contextGeneration, gpuContext } from '../../gpu/context';
import { createRenderbuffer, framebufferComplete } from '../../gpu/targets';
import type { Allocation } from '../../gpu/allocation';
import { layerDiagnosticsEnabled } from '../../live/layerDiagnostics';

/** Regional roads inside a town: their map ink, or the town streets' on a plan that asks for it; the user's colours win. */
function townRoadInk(ink: ReturnType<typeof roadInkOf>, { city, palette }: Pick<ResolvedAppearance, 'city' | 'palette'>): ReturnType<typeof roadInkOf> {
  const street = cityPaletteLook(city.palette).street;
  return street?.townRoads ? { ...ink, fill: palette.colors?.road ?? street.fill, edge: palette.colors?.roadEdge ?? street.casing } : ink;
}

interface Look {
  appearance: ResolvedAppearance;
  visibility: Partial<ExportLayers> | undefined;
  opacity: number;
  /** The flat satellite roofscape fades in as roofs become subpixel. */
  farTown: boolean;
  canopy: boolean;
  /** Yard, park and square crown stamps in the palette's tree style. */
  trees: ReturnType<typeof cityPaletteLook>['townTrees'];
  treePalette: ResolvedAppearance['city']['palette'];
  treeArt: TownTreeAtlas;
  /** Lamps are replayed as light over the town and the drape. */
  lamps: boolean;
  /** How the houses shade the ground (city/houseShadows.ts). A new sun keeps the look and its tables, and repaints
   * the far rasters and drape tiles. */
  shadows: HouseShadowMode;
  shadowKey: string;
  /** Options of every frame of this look but the view, the level of detail, the water and the target. */
  base: Omit<CityGlDrawOptions, 'viewport' | 'metresPerPixel'>;
  /** What the look reads of its appearance; another appearance with the same key keeps the prepared tables. Empty: never shared. */
  key: string;
  planOnly: boolean;
  paintStamp: string;
  canopyClearance: boolean;
}
const finite = (value: number | undefined, fallback: number, min: number, max: number): number => (value !== undefined && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback);

/** Metres per pixel of each level of detail for the warm-up draw (inside each band of CITY_LOD_LIMITS). */
const LEVEL_MPP: Record<CityLod, number> = { close: 0.4, near: 1.2, mid: 4, far: 16 };
/** A tilted view at rest prepares the top view's tables only once the drape has asked for none for this long (it asks
 * again every 50 ms while a town tile waits, mapDrape.ts RETRY_MS). */
const DRAPE_FIRST_MS = 250;

/** The towns as they stand when their map lets go of the layer: what work reads of them, fixed (nothing to re-derive). */
function frozenTowns(t: LiveCityTowns): LiveCityTowns {
  const enclosures = t.enclosures(),
    canopies = t.canopies(),
    yardTreeSteps = t.yardTreeSteps,
    biome = t.biome(),
    farTowns = t.farTowns(),
    houses = t.houses(),
    walls = t.walls?.(),
    refused = t.refused();
  return {
    // A parked layer merges nothing (work): never called.
    sceneSteps: () => {
      throw new Error('parked live town layer');
    },
    layers: t.layers,
    enclosures: () => enclosures,
    canopies: () => canopies,
    yardTreeSteps,
    biome: () => biome,
    farTowns: () => farTowns,
    houses: () => houses,
    walls: () => walls ?? [],
    refused: () => refused,
  };
}

/** Metres the town's paint reaches beyond its blocks, streets and walls (moat banks, glacis, lamp pools). */
const TOWN_PAINT_REACH = 150;
const townBoxes = new WeakMap<CityScene, readonly Rect4[]>();
const NO_BOUNDS: readonly Rect4[] = [];
/** The world boxes a town plan paints into the map drape: each town's blocks, quays and streets, each wall and each
 * activity ground, padded. A change of the town's picture repaints the drape tiles over them only, never the roads,
 * rivers and land of the rest of the map. */
function townPaintBoxes(plan: CityScene): readonly Rect4[] {
  let boxes = townBoxes.get(plan);
  if (boxes) return boxes;
  const byLayout: Rect4[] = [],
    out: Rect4[] = [];
  const grow = (box: Rect4, points: readonly { x: number; y: number }[]): void => {
    for (const p of points) {
      if (p.x < box.minX) box.minX = p.x;
      if (p.y < box.minY) box.minY = p.y;
      if (p.x > box.maxX) box.maxX = p.x;
      if (p.y > box.maxY) box.maxY = p.y;
    }
  };
  const empty = (): Rect4 => ({ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
  const of = (layout: number): Rect4 => (byLayout[layout] ??= empty());
  for (const block of plan.blocks) grow(of(block.layout), block.shape.outer);
  for (const street of plan.streets) grow(of(street.layout), street.street.path);
  for (const wall of plan.walls) for (const piece of wall.pieces) grow((out[out.length] = empty()), piece);
  for (const ground of plan.activityGround ?? []) grow((out[out.length] = empty()), ground.shape.outer);
  for (const quay of plan.quays ?? []) grow((out[out.length] = empty()), quay.shape.outer);
  boxes = [...byLayout, ...out].filter(b => b && b.maxX >= b.minX).map(b => ({ minX: b.minX - TOWN_PAINT_REACH, minY: b.minY - TOWN_PAINT_REACH, maxX: b.maxX + TOWN_PAINT_REACH, maxY: b.maxY + TOWN_PAINT_REACH }));
  townBoxes.set(plan, boxes);
  return boxes;
}

export function createLiveCityLayer(gl: WebGL2RenderingContext, env: LiveCityEnv, initial: LiveCityTowns): LiveCityLayer {
  countWork('town.liveLayer');
  const probes = layerDiagnosticsEnabled();
  /** The towns drawn; `stale`: handed over by `retarget` and not merged yet (the previous scene stays drawn until the
   * new one is uploaded); `parked`: frozen towns, nothing new is merged. */
  let towns = initial,
    stale = false,
    parked = false,
    /** A retargeted scene is being packed or uploaded over the drawn one. */
    coming = false;
  let renderer: CityGlSharedRenderer | undefined,
    disposed = false;
  /** Why the towns cannot be shown (`failure`): readiness and capture reject on it rather than complete a map without
   * them. Cleared by new towns (`retarget`) and by a new context (`contextLost`), which both start again from scratch. */
  let failed: GpuStageError | undefined;
  /** The building tier of the current look: city volumes stand the buildings (render/world/buildingsLayer.ts) and this
   * layer draws the plan only; other looks draw the buildings flat. One layer serves both tiers: the plan is uploaded
   * once, the buildings the first time a look draws them, and both stay while the style changes. */
  const planOnly = (): boolean => !!env.volumeBuildings?.();
  /** The merge in progress, the scene handed to the renderer, the buildings last handed to it (`withBuildings`: they
   * were merged for this town), builds still running. */
  let merging: Generator<void, { plan: CityScene; buildings?: BuildingSet }> | undefined;
  let mergingLots = false,
    requestedLots = false;
  let requested: CityScene | undefined,
    resident: { plan: CityScene; towns: LiveCityTowns; buildings: BuildingSet | undefined } | undefined,
    requestedTowns = towns,
    built: BuildingSet | undefined,
    withBuildings = false,
    building = 0;
  let lod: CityLod | undefined,
    look: Look | undefined,
    generation = 0;
  /** The colour tables being prepared in slices. */
  let preparing: { level: CityLod; steps: Generator<void, void> } | undefined, preparedWater: Float32Array | undefined;
  /** Levels of detail drawn once into the warm-up target with the current look and resources: the driver has built
   * every shader variant their frames use (ANGLE builds them on a program's first draw, not at link). */
  const warmedLods = new Set<CityLod>();
  let warm: { framebuffer: WebGLFramebuffer; color: WebGLRenderbuffer; depth: WebGLRenderbuffer; charges: Allocation[] } | undefined;
  /** The far rasters and the canopy own their program and GPU data; their links are polled like the renderer's. */
  const parallelLink = !!gl.getExtension('KHR_parallel_shader_compile'),
    far = new FarRasters(gl),
    canopy = new CanopyDiscs(gl),
    stamps = new TreeStamps(gl, () => env.invalidate()),
    lamps = new NightLamps(gl),
    houseShadows = new LiveHouseShadows(gl);
  /** The yard trees of the towns for a scale, and their steps while they are derived (in work, at rest). */
  let yards: { towns: LiveCityTowns; scale: number; groves: readonly CityCanopy[] } | undefined, yardJob: { towns: LiveCityTowns; scale: number; steps: Generator<void, readonly CityCanopy[]> } | undefined;
  const yardsOf = (l: Look): readonly CityCanopy[] | undefined => (yards?.towns === towns && yards.scale === l.trees?.yardScale ? yards.groves : undefined);
  const treeValue = (l: Look): number => l.trees?.value ?? cityPaletteLook(l.treePalette).buildingValue ?? 1;
  const treeBiome = (l: Look): string | undefined => (l.treeArt === 'inked' || l.treeArt === 'paper' ? env.treeZone?.() : undefined) ?? towns.biome();
  const treesReady = (l: Look): boolean => !l.trees || stamps.ready(yardsOf(l), treeBiome(l), treeValue(l), l.treeArt);
  /** Share the authored cover and snow tiles across every building page. */
  const grainTiles = new CoverGrainTexture(gl, true);
  let grainTilesDone = false;
  const naturalGrain = (l: Look): boolean => roofsGrained(l.base.palette ?? 'parchment', l.base.live?.roadLook === 'rendered') && !!l.base.live?.grain;
  const grainReady = (l: Look): boolean => !naturalGrain(l) || grainTilesDone;
  /** The live look with the resident grain tiles: one object per look, not one per frame. */
  let grained: { look: Look; texture: WebGLTexture | undefined; live: CityGlDrawOptions['live'] } | undefined;
  const liveOf = (l: Look): CityGlDrawOptions['live'] => {
    if (!grainTilesDone || !naturalGrain(l)) return l.base.live;
    if (grained?.look !== l || grained.texture !== grainTiles.texture) grained = { look: l, texture: grainTiles.texture, live: { ...l.base.live!, grainMarks: grainTiles.texture } };
    return grained.live;
  };
  let meshBytes = 0;
  /** The last `work` call queued GPU commands (a link, an upload, a table patch, a bake or a warm-up draw), as opposed
   * to CPU merging, packing or waiting: the compositor fences only such slices (LiveLayer.submittedWork). */
  let submitted = false;
  /** Lot enclosure lists handed to the renderer. */
  let yardsFor: readonly (readonly YardBoundary[] | undefined)[] | undefined;
  /** The options `ready` checked for a frame, reused by its `draw`. */
  interface TownDraw {
    look: Look;
    options: CityGlDrawOptions;
    level: CityLod;
  }
  const drawing = new Retained<Look, TownDraw>();
  let checked: (TownDraw & { frame: LiveFrame; replacement: boolean }) | undefined;
  let overOptions: CityGlDrawOptions | undefined;
  const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, instances: 0, gpuBytes: 0, uploadMs: 0, buildMs: 0, packMs: 0, prepareMs: 0, warmMs: 0, farTextures: 0 };

  let drapeDugMoats = false;
  /** The pending table preparation of the tile currently being baked. */
  let drapePreparing: { level: CityLod; steps: Generator<void, void> } | undefined;
  const unprepare = (): void => {
    drapePreparing?.steps.return();
    drapePreparing = undefined;
    preparing?.steps.return();
    preparing = undefined;
  };
  let sceneLighting: ResolvedAppearance['ground']['lighting'] | undefined, sun: RoofSun;
  const sceneSun = (): RoofSun => {
    const lighting = env.appearance().ground.lighting;
    if (sceneLighting !== lighting) {
      sceneLighting = lighting;
      sun = roofSceneSun(lighting);
    }
    return sun;
  };

  /** The look of the current appearance and visibility, rebuilt when what it reads of them changes: another style with
   * the same town look keeps its colour tables, drape tiles and far rasters. */
  function lookNow(): Look {
    const appearance = env.appearance(),
      visibility = env.visibility(),
      planOnlyLook = planOnly(),
      roads = appearance.composition.networks.roads,
      paintStamp = [
        visualEffects(cityBuildingAppearance(appearance).roof).courts,
        !planOnlyLook || cityPaletteLook(appearance.city.palette).engravedPlan ? roofSeasonKey() : '',
        roads.look === 'natural' || roads.look === 'rendered' ? roadGroundKey() + '|' + mapLandSnowKey() : '',
      ].join('|');
    if (look && look.appearance === appearance && look.visibility === visibility && look.planOnly === planOnlyLook && look.paintStamp === paintStamp) return look;
    const city = appearance.city,
      buildingAppearance = cityBuildingAppearance(appearance),
      vis = visibility ?? {};
    const buildingsVisible = vis.city !== false && city.visible,
      cave = !!appearance.underdark,
      night = cave || ambienceLook(appearance.composition.ambience).moonlight,
      landuse = appearance.composition.landuse,
      urban = vis.city !== false && vis.landuse !== false && landuse.urban !== 'off' ? { look: landuse.urban, opacity: landuse.opacity } : undefined,
      layers = towns.layers(appearance, vis),
      survey = !!STYLE_SPECS[appearance.composition.recipe.ground.look].overviewParcels,
      canopyClearance = !!appearance.composition.vegetation.procedural;
    // Flat satellite towns fade into a mipmapped roofscape as individual roofs become subpixel.
    const farTown = appearance.target !== 'export' && !planOnlyLook && usesSatelliteTown(appearance) && buildingsVisible && city.view === 'buildings' && buildingAppearance.style !== 'silhouette' && buildingAppearance.diagnostic === 'none';
    const roadPalette = roads.look === 'ink' || roads.look === 'wash' ? seasonalPalette(climatePalette(appearance.palette.mapStyle, towns.biome())) : undefined;
    const shadows = houseShadowMode(appearance);
    const { treePalette, treeArt, trees } = townTreeLook(appearance);
    const next: Look = {
      appearance,
      visibility,
      key: '',
      planOnly: planOnlyLook,
      paintStamp,
      canopyClearance,
      opacity: townOpacity(city.opacity),
      farTown,
      canopy: buildingsVisible && city.view === 'buildings' && buildingAppearance.diagnostic === 'none',
      trees: buildingsVisible && city.view === 'buildings' && buildingAppearance.diagnostic === 'none' ? trees : undefined,
      treeArt,
      treePalette,
      lamps: !!buildingAppearance.lightsOn && buildingAppearance.diagnostic === 'none' && (buildingsVisible || layers.streets),
      shadows,
      shadowKey: JSON.stringify(shadows),
      base: {
        view: city.view,
        palette: city.palette,
        layers,
        buildingStyle: buildingAppearance.style,
        roofEdges: buildingsVisible && !planOnlyLook && !!buildingAppearance.edges,
        roof: buildingAppearance.roof,
        buildingsVisible: buildingsVisible && !planOnlyLook,
        diagnostic: buildingAppearance.diagnostic,
        centersVisible: vis.labels !== false && appearance.composition.text.visible && appearance.composition.text.groups.city,
        refusedParcels: buildingAppearance.diagnostic === 'access' ? towns.refused() : undefined,
        colors: buildingAppearance.colors,
        eraseCanopy: canopyClearance ? env.eraseCanopy : undefined,
        groundBlend: city.groundBlend === 'blended',
        textured: city.textured && !night,
        readableGardens: city.readableGardens,
        live: {
          roadLook: roads.look,
          regionalInk: roadPalette && townRoadInk(roadInkOf(roadPalette, appearance.palette.colors), appearance),
          night,
          cave,
          urban,
          survey,
          activityGround: buildingsVisible && !STYLE_SPECS[appearance.composition.recipe.ground.look].hideInstallations,
          roofSun: sceneSun(),
          emphasis: roads.emphasis ?? 1,
          waterColor: townWaterColour(appearance),
          // Textured materials already provide roof detail.
          grain: !planOnlyLook && !city.textured,
          lineWidth: finite(city.width, 0.6, 0, 5),
          farTown,
        },
      },
    };
    if (!next.base.refusedParcels) next.key = JSON.stringify([paintStamp, next.opacity, next.farTown, next.canopy, next.trees, next.treeArt, next.treePalette, next.lamps, next.shadows.kind, next.canopyClearance, next.base]);
    if (look?.key && look.key === next.key) {
      look.appearance = appearance;
      look.visibility = visibility;
      look.planOnly = planOnlyLook;
      // Another sun: the same look, its drape tiles and far rasters painted again with the new shadows.
      look.shadows = next.shadows;
      look.shadowKey = next.shadowKey;
      return look;
    }
    if (!look || look.farTown !== next.farTown || look.base.textured !== next.base.textured || look.trees !== next.trees) warmedLods.clear();
    look = next;
    unprepare();
    checked = undefined;
    return look;
  }
  /** The frame's world box exactly as the target maps it (device pixels). */
  const viewportOf = (frame: LiveFrame): Box => {
    const [sx, sy, tx, ty] = frame.worldToPixel;
    return { minX: -tx / sx, minY: -ty / sy, maxX: (frame.width - tx) / sx, maxY: (frame.height - ty) / sy };
  };
  /** Draw calls of the shadow pass inside the town draw, added to the frame's count by `paint`. */
  let shadowCalls = 0;
  /** The solar pass is optional: the town draws without it until its walls are uploaded, and a failure (link,
   * storage) only switches it off for these houses, never the town. Cleared by new houses or a new context. */
  let shadowFailure: { houses: unknown } | undefined;
  const shadowsUsable = (): boolean => {
    const houses = (resident?.towns ?? towns).houses();
    return houseShadows.ready(houses) && shadowFailure?.houses !== houses;
  };
  /** Gives the options the look's house shadows: none, the fixed ones of the meshes (absent), or the sun's pass, which
   * reads the look's current sun and the viewport of the draw that calls it. */
  const withShadows = <T extends CityGlDrawOptions>(o: T, l: Look): T => {
    if (l.shadows.kind === 'none') o.houseShadows = 'none';
    else if (l.shadows.kind === 'cast') o.houseShadows = l.shadows;
    else if (l.shadows.kind === 'solar')
      o.houseShadows = (viewport: Box) => {
        const mode = l.shadows;
        if (mode.kind !== 'solar' || !shadowsUsable() || (o.metresPerPixel ?? 0) > HOUSE_SHADOW_MAX_MPP) return;
        const cast = houseShadows.draw(viewport, mode.light);
        shadowCalls += cast.drawCalls;
        stats.houseShadows = cast.instances;
      };
    return o;
  };
  /** One slice of the solar walls' upload, at rest and after everything the town itself needs: true while more is
   * owed. Their arrival repaints the view and the drape. */
  const shadowStep = (l: Look, moving: boolean, start: number, budgetMs: number): boolean => {
    if (l.shadows.kind !== 'solar' || shadowsUsable() || shadowFailure?.houses === towns.houses()) return false;
    if (moving) return true;
    submitted = true;
    try {
      if (houseShadows.step(towns.houses(), towns.uploadOptions, parallelLink, Math.max(1, budgetMs - (performance.now() - start)), towns.walls?.())) {
        stats.gpuBytes = bytes();
        env.invalidate();
        return false;
      }
    } catch (error) {
      console.warn('Live town house shadows unavailable', error);
      shadowFailure = { houses: towns.houses() };
      houseShadows.drop(true);
      env.invalidate();
      return false;
    }
    return true;
  };
  const optionsFor = (frame: LiveFrame, l: Look, frameLod: CityLod): CityGlDrawOptions =>
    withShadows(
      {
        ...l.base,
        lookIdentity: l,
        viewport: viewportOf(frame),
        metresPerPixel: 1 / frame.view.scale,
        lod: frameLod,
        live: liveOf(l),
        water: env.water?.(),
        selectedId: l.base.buildingsVisible ? env.selectedBuilding?.() : undefined,
        target: { framebuffer: frame.target, width: frame.width, height: frame.height },
      },
      l,
    );
  /** The options of the camera frames: built once per look, level, live look, water and selection; a moving frame only
   * rewrites the view and the target, so a gesture allocates no options. The last submitted set is kept for replay
   * with the same paint, water and selection. Work and warm-up build their own with optionsFor. */
  let camera: { look: Look; level: CityLod; live: CityGlDrawOptions['live']; water: Float32Array | undefined; selected: string | undefined; options: CityGlDrawOptions } | undefined;
  const reframe = (o: CityGlDrawOptions, frame: LiveFrame): CityGlDrawOptions => {
    const v = o.viewport,
      [sx, sy, tx, ty] = frame.worldToPixel;
    v.minX = -tx / sx;
    v.minY = -ty / sy;
    v.maxX = (frame.width - tx) / sx;
    v.maxY = (frame.height - ty) / sy;
    o.metresPerPixel = 1 / frame.view.scale;
    return retarget(o, frame);
  };
  const cameraOptions = (frame: LiveFrame, l: Look, level: CityLod): CityGlDrawOptions => {
    const live = liveOf(l),
      water = env.water?.(),
      selected = l.base.buildingsVisible ? env.selectedBuilding?.() : undefined;
    if (!camera || camera.look !== l || camera.level !== level || camera.live !== live || camera.water !== water || camera.selected !== selected) {
      const options = optionsFor(frame, l, level);
      camera = { look: l, level, live, water, selected, options };
      return options;
    }
    return reframe(camera.options, frame);
  };
  /** Points the checked options at the target bound when the layer draws. */
  const retarget = (o: CityGlDrawOptions, frame: LiveFrame): CityGlDrawOptions => {
    const t = o.target!;
    t.framebuffer = frame.target;
    t.freshGroup = frame.freshGroup;
    t.width = frame.width;
    t.height = frame.height;
    return o;
  };
  function dropExtras(deleteHandles: boolean): void {
    far.drop(deleteHandles);
    canopy.drop(deleteHandles);
    stamps.drop(deleteHandles);
    lamps.drop(deleteHandles);
    houseShadows.drop(deleteHandles);
    if (deleteHandles) grainTiles.dispose();
    else grainTiles.lost();
    grainTilesDone = false;
    if (deleteHandles && warm) {
      gl.deleteFramebuffer(warm.framebuffer);
      gl.deleteRenderbuffer(warm.color);
      gl.deleteRenderbuffer(warm.depth);
      for (const charge of warm.charges) charge.release();
    }
    warm = undefined;
  }
  function drop(deleteHandles: boolean): void {
    try {
      renderer?.dispose();
    } catch {
      /* A lost context: the handles are dead anyway. */
    }
    try {
      dropExtras(deleteHandles);
    } catch {
      dropExtras(false);
    }
    merging?.return(undefined as never);
    merging = undefined;
    checked = undefined;
    drawing.reset();
    renderer = undefined;
    resident = undefined;
    requested = built = undefined;
    withBuildings = stale = coming = false;
    yardsFor = undefined;
    unprepare();
    warmedLods.clear();
    generation++;
    building = 0;
    meshBytes = 0;
  }
  const track = <T>(job: Promise<T>): void => {
    const gen = generation;
    building++;
    job.then(
      () => {
        if (gen === generation) {
          building--;
          env.invalidate();
        }
      },
      error => {
        if (gen !== generation) return;
        building--;
        fail('upload', error);
      },
    );
  };
  /** The towns cannot be shown: everything is released, so that the next try (new towns, a new context) starts from a
   * new renderer, and the frame is asked again so that readiness sees the failure. */
  function fail(stage: GpuStage, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`Live town ${stage} failed: ${message}`);
    drop(true);
    failed = error instanceof GpuStageError ? error : new GpuStageError(stage, 'town', message, contextGeneration(gl), towns.uploadOptions?.revision, undefined, { cause: error });
    env.invalidate();
  }
  const bytes = (): number => meshBytes + far.bytes + canopy.bytes + stamps.bytes + houseShadows.bytes;
  /** Advances a generator for about `budget` ms from `start`; true once it is done. */
  const advance = <T>(steps: Generator<void, T>, start: number, budget: number, done: (value: T) => void): boolean => {
    do {
      const r = steps.next();
      if (r.done) {
        done(r.value);
        return true;
      }
    } while (performance.now() - start < budget);
    return false;
  };
  /** Link only programs this look draws. On hosts without parallel compile link one per call. */
  function programsStep(l: Look): boolean {
    const farLinked = !l.farTown || far.linked;
    if (!farLinked) far.link(parallelLink);
    if (l.canopy && (parallelLink || farLinked)) canopy.link(parallelLink);
    if (l.trees && (parallelLink || canopy.linked)) stamps.link(parallelLink, l.treeArt);
    return (l.farTown && !far.linked) || (l.canopy && !canopy.linked) || (!!l.trees && !stamps.linked);
  }
  /** The town and any canopy drawn above it, from retained data. Warm-up draws every eligible pass. */
  function paint(frame: LiveFrame, l: Look, options: CityGlDrawOptions, mpp: number, warmup: boolean): void {
    const roofs = l.farTown && resident && (warmup || mpp > FAR_TOWN_FADE[0]) ? resident.towns.farTowns() : undefined;
    const rasterKey = roofs && farKey(l, options, farLight(l));
    const rasterReady = !!roofs && !!rasterKey && !far.missingIn(roofs, rasterKey, options.viewport);
    // The exact vectors cover the view until every visible roof raster belongs to this paint.
    const f = renderer!.draw(roofs && !rasterReady ? { ...options, hideOverviewRoofs: false } : options);
    stats.drawCalls = f.drawCalls + shadowCalls;
    shadowCalls = 0;
    stats.triangles = f.triangles;
    stats.instances = f.instances;
    // Every raster of this paint is drawn, whether or not another town in view still owes one (that town keeps its vector
    // roofs under them): a town entering the view during a gesture does not flip the others between raster and vectors.
    const alpha = rasterKey ? (warmup ? 1 : farTownAlpha(mpp)) : 0;
    stats.farAlpha = rasterReady ? alpha : -alpha;
    const crowns = l.canopy && (canopy.bytes > 0 || !!l.trees);
    if (!(alpha > 0) && !crowns) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.target);
    gl.viewport(0, 0, frame.width, frame.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.colorMask(true, true, true, true);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (rasterKey) far.draw(frame, rasterKey, alpha, warmup, stats);
    // Crown silhouettes cover roofs where their overhang reaches a building. Painted brushes are the yard, park and
    // square trees only: the town grove and the tree dwellings keep their lobed crown artwork (canopyLook.ts), since a
    // brush in their place reads as a plain tree and hides the house it stands for.
    if (crowns && l.trees) stamps.draw(frame.worldToClip, l.trees, !!l.base.live?.night, stats, l.treeArt, l.shadows);
    if (crowns) canopy.draw(frame, l.treePalette, !!l.base.live?.night, mpp, stats);
  }
  const farLight = (l: Look): HouseShadowLight | undefined => (l.shadows.kind === 'solar' && shadowsUsable() ? l.shadows.light : undefined);
  const farKey = (l: Look, options: CityGlDrawOptions, light: HouseShadowLight | undefined): string => JSON.stringify([renderer!.roofPaintKey(options), l.shadows.kind, farTownLightKey(light)]);
  /** One level of detail drawn into a small offscreen target of the group's format (RGBA8 + depth24/stencil8,
   * multisampled), over the whole town so every chunk kind is drawn: the driver builds the shader variants now, in
   * work, instead of in the first real frame of that level. */
  function warmLevel(frame: LiveFrame, l: Look, level: CityLod): void {
    const target = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    if (!warm) {
      // Checked creation (render/gpu/targets.ts): an incomplete warm-up target fails the town (`fail`) rather than
      // drawing into nothing.
      const samples = Math.max(1, Math.min(4, gpuContext(gl).limits().maxSamples || 1)),
        color = createRenderbuffer(gl, { owner: 'town:bake', priority: 'required', format: 'RGBA8', width: 4, height: 4, samples }),
        depth = color.ok ? createRenderbuffer(gl, { owner: 'town:bake', priority: 'required', format: 'DEPTH24_STENCIL8', width: 4, height: 4, samples }) : color,
        framebuffer = gl.createFramebuffer();
      const made = color.ok && depth.ok && framebuffer;
      if (made) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color.handle);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth.handle);
      }
      if (!made || !framebufferComplete(gl, framebuffer)) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.deleteFramebuffer(framebuffer);
        for (const part of [color, depth])
          if (part.ok) {
            gl.deleteRenderbuffer(part.handle);
            part.allocation.release();
          }
        const reason = !color.ok ? color.reason : !depth.ok ? depth.reason : 'incomplete';
        throw new GpuStageError('allocate', 'town', `The town warm-up target could not be made (${reason}).`, contextGeneration(gl));
      }
      warm = { framebuffer, color: color.handle, depth: depth.handle, charges: [color.allocation, depth.allocation] };
    }
    const e = requested?.extent,
      whole = e && Number.isFinite(e.minX) && e.maxX > e.minX ? e : viewportOf(frame);
    const shadow: LiveFrame = { ...frame, target: warm.framebuffer, width: 4, height: 4 };
    gl.bindFramebuffer(gl.FRAMEBUFFER, warm.framebuffer);
    gl.viewport(0, 0, 4, 4);
    gl.clearColor(0, 0, 0, 0);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    paint(shadow, l, { ...optionsFor(shadow, l, level), viewport: whole, metresPerPixel: LEVEL_MPP[level] }, LEVEL_MPP[level], true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, frame.width, frame.height);
  }

  /** How the drape draws the town of a tile: the look's options for the tile's square. */
  const drapeOptions = (l: Look, tile: DrapeCanvas, target?: WebGLFramebuffer): CityGlDrawOptions => {
    const mpp = 1 / tile.scale;
    return withShadows(
      {
        ...l.base,
        lookIdentity: l,
        drapeTile: true,
        omitBoardwalks: !!((tile.coverage ?? 0) & (1 << DrapeCoverage.Boardwalks)),
        // The drape outlives the ground tile and its crown variant. Standing trees occlude the plan in depth.
        eraseCanopy: undefined,
        hideOverviewRoofs: false,
        layers: (tile.coverage ?? 0) & (1 << DrapeCoverage.Enclosures) ? { ...l.base.layers, lotEnclosureMeshes: true } : l.base.layers,
        live: liveOf(l),
        viewport: tile.rect,
        metresPerPixel: mpp,
        lod: selectCityLod(mpp),
        water: env.water?.(),
        // The tiles lie on the 3D ground: where it digs the moats, their scarps are relief, not hachures.
        dugMoats: drapeDugMoats,
        target: { framebuffer: target ?? null, width: tile.pixels, height: tile.pixels, freshGroup: true },
      },
      l,
    );
  };
  const tileClip = new Float32Array(9);
  /** World to clip of a drape tile, north at the top. */
  const tileMatrix = ({ minX, minY, maxX, maxY }: Box): Float32Array => {
    const sx = 2 / (maxX - minX),
      sy = -2 / (maxY - minY);
    tileClip.set([sx, 0, 0, 0, sy, 0, -minX * sx - 1, 1 - minY * sy, 1]);
    return tileClip;
  };
  const drapeChanges = new RegionalRevision();
  let drapePicture: { key: DrapeKey; paint: readonly unknown[]; plan: CityScene; boxes: readonly Rect4[]; isolated: readonly Rect4[]; townRevision?: number } | undefined;
  /** A new plan or its upload is under way while the drape keeps the last published picture (`drapePicture`) with the
   * same paint inputs: the key stays the old one, and the tiles outside the old picture's paint boxes, where the town
   * draws nothing, still bake (with nothing from the town) instead of every source waiting for the plan. A tile inside
   * them waits, and the drape bakes others meanwhile. When the plan lands, the key's regional revision repaints the
   * boxes of both plans: a tile baked outside the old boxes but under a new town is repainted then.
   * Limitation: before the first picture (no `drapePicture`) or with another look, the key stays undefined. */
  let drapeDeferred = false;
  const outsidePicture = ({ minX, minY, maxX, maxY }: Rect4): boolean => !drapePicture || drapePicture.boxes.every(b => b.maxX < minX || maxX < b.minX || b.maxY < minY || maxY < b.minY);
  /** A tile the published picture does not reach: the town paints nothing there, so it waits for none of its tables. */
  const beyondTown = (tile: DrapeCanvas): boolean => !!drapePicture && outsidePicture(tile.rect);
  /** The last frame given to `work` was tilted: the drape is the town on screen, the top view's tables are only ahead. */
  let drapeOnScreen = false;
  /** When the drape last refused a tile for want of tables at the tile's density. A tilted view at rest leaves the
   * town's slices to the drape meanwhile: the top view's own level, prepared first, held every cold town tile of a
   * zoom-out on the coarse tiers (a bare town ground) until it was done. */
  let drapeAskedAt = -Infinity;
  /** The town of a tilted frame, for the map drape: the plan and the buildings as the top view draws them. */
  const drape: DrapeSource = {
    coverage: [
      { channel: DrapeCoverage.YardTrees, query: () => (lookNow().trees ? env.yardTrees?.() : undefined) },
      { channel: DrapeCoverage.Enclosures, query: () => env.enclosures?.() },
      { channel: DrapeCoverage.Boardwalks, query: () => env.boardwalks?.() },
    ],
    key() {
      if (failed) throw failed;
      const l = lookNow();
      drapeDugMoats = env.dugMoats?.() ?? false;
      drapeDeferred = false;
      if (l.opacity <= 0 && !l.lamps) {
        if (drapePicture) {
          drapeChanges.bump(drapePicture.boxes);
          drapePicture = undefined;
        }
        return ['city'];
      }
      // The drape receives solar house and wall shadows even when volumes own the roofs (gl/frame.ts).
      const solar = l.shadows.kind === 'solar';
      const paint = [l.key || l, env.water?.(), solar || l.base.buildingsVisible ? l.shadowKey : undefined, l.trees && stamps.season, l.trees && treeBiome(l), drapeDugMoats];
      if (!resident || stale || coming || (l.base.buildingsVisible && renderer?.pendingUpload)) {
        // The old key stands only for the picture it was made with: another look waits for the plan as before.
        const kept = drapePicture;
        if (!kept || kept.paint.length !== paint.length || !paint.every((value, i) => Object.is(value, kept.paint[i]))) return;
        drapeDeferred = true;
        return kept.key;
      }
      const isolated = l.base.buildingsVisible || l.lamps || solar ? (resident.towns.isolatedBounds?.() ?? NO_BOUNDS) : NO_BOUNDS;
      const next: DrapeKey = [
        'city',
        resident.plan,
        l.base.buildingsVisible ? resident.buildings : undefined,
        isolated,
        ...paint,
        l.trees ? yardsOf(l) : undefined,
        l.lamps || (solar && shadowsUsable()) ? resident.towns.houses() : undefined,
        ...(l.base.layers?.lotEnclosures !== false ? (yardsFor ?? []) : []),
      ];
      const previous = drapePicture;
      const publication = resident.towns.uploadOptions,
        edit = publication?.edit;
      if (previous && previous.key.length === next.length && next.every((value, i) => Object.is(value, previous.key[i]))) {
        // Houses painted under the volumes that stand for them: the plan's picture is also that of the new revision.
        previous.townRevision = publication?.revision;
        return previous.key;
      }
      const sameBounds = previous?.plan === resident.plan && previous.isolated === isolated;
      const currentBoxes = sameBounds ? previous.boxes : [...townPaintBoxes(resident.plan), ...isolated.map(b => ({ minX: b.minX - TOWN_PAINT_REACH, minY: b.minY - TOWN_PAINT_REACH, maxX: b.maxX + TOWN_PAINT_REACH, maxY: b.maxY + TOWN_PAINT_REACH }))];
      // The geometry and its dependent yard paint share the edit bounds already used to upload the town.
      // An appearance or water change still refreshes every affected town.
      const boxes =
        previous && edit && previous.isolated === isolated && previous.townRevision === edit.previous && paint.every((value, i) => Object.is(value, previous.paint[i]))
          ? edit.rects.map(r => ({ minX: r.x0 - TOWN_PAINT_REACH, minY: r.y0 - TOWN_PAINT_REACH, maxX: r.x1 + TOWN_PAINT_REACH, maxY: r.y1 + TOWN_PAINT_REACH }))
          : [...(previous && !sameBounds ? previous.boxes : []), ...currentBoxes];
      drapeChanges.bump(boxes);
      drapePicture = { key: next, paint, plan: resident.plan, boxes: currentBoxes, isolated, townRevision: publication?.revision };
      return next;
    },
    revision: () => drapeChanges.value(),
    contentChanges: since => drapeChanges.changesSince(since),
    ready(tile: DrapeCanvas): boolean {
      if (failed) throw failed;
      if (disposed) return true;
      // The old picture paints nothing outside its boxes: such a tile is ready without the plan under way.
      if (drapeDeferred) return outsidePicture(tile.rect);
      const l = lookNow();
      if (l.opacity <= 0) return !l.lamps || lamps.ready(requested, towns.houses());
      if (beyondTown(tile)) return true;
      // The drape keeps its old tiles while the new plan or flat roofs are still being prepared.
      if (!renderer?.ready || !resident || stale || coming || (l.base.buildingsVisible && (renderer.pendingUpload || !renderer.buildingsReady))) return false;
      if (l.lamps && !lamps.ready(requested, towns.houses())) return false;
      if ((l.base.buildingsVisible && !grainReady(l)) || !treesReady(l) || (l.trees && !stamps.linked)) return false;
      const options = drapeOptions(l, tile);
      if (!renderer.check(options)) return true;
      // Prepare missing tables in the drape's slice so this job cannot keep the overhead presentation pending. A
      // preparation under way is finished first: a zoom-out asks for tiles of two densities in turn, and restarting it
      // for each one dropped its progress, so the cold town tiles of neither level matured.
      drapeAskedAt = performance.now();
      if (drapePreparing) return false;
      if (preparing) {
        if (!drapeOnScreen) return false;
        preparing.steps.return();
        preparing = undefined;
      }
      drapePreparing = { level: options.lod!, steps: renderer.prepareSteps(options) };
      return false;
    },
    prepare(budgetMs) {
      if (!drapePreparing || preparing) return false;
      const job = drapePreparing,
        start = performance.now();
      advance(job.steps, start, budgetMs, () => {
        drapePreparing = undefined;
      });
      stats.prepareMs = performance.now() - start;
      return true;
    },
    paint(tile: DrapeCanvas): void {
      const l = lookNow();
      if (disposed || failed || !renderer || drapeDeferred || beyondTown(tile)) return;
      if (l.opacity > 0) {
        const target = tile.group();
        const options = drapeOptions(l, tile, target);
        // `ready` saw the tables kept; a state that changed since is completed here, once.
        if (renderer.check(options)) renderer.prepare(options);
        renderer.draw(options);
        // Only the yard, park and square crowns: the town's own trees stand in 3D (the volume grove). The modelled tree
        // layer stands these up. Their stamps leave only the tiles it covers (CoverageQuery).
        if (l.trees && !((tile.coverage ?? 0) & (1 << DrapeCoverage.YardTrees))) stamps.draw(tileMatrix(tile.rect), l.trees, !!l.base.live?.night, undefined, l.treeArt, l.shadows);
        tile.putGroup(l.opacity);
        if (l.opacity < 1 && renderer.hasWaterways) {
          const waterTarget = tile.group();
          renderer.draw({ ...options, waterwaysOnly: true, target: { framebuffer: waterTarget, width: tile.pixels, height: tile.pixels } });
          tile.putGroup(1);
        }
      }
      if (l.lamps) lamps.paint(tile);
    },
  };

  /** What a look draws besides the renderer's tables and is prepared at rest only (canopy sprites, tree brushes), or ''. */
  const extrasMissing = (l: Look): string => {
    if (l.canopy && !canopy.ready(l.treePalette, !!l.base.live?.night)) return 'crown sprites';
    if (!treesReady(l)) return 'tree brushes';
    return '';
  };
  /** Another look is wanted while its extras are not ready: its tables wait, because the renderer keeps one street
   * state and preparing the new one would stop the replay of the shown look before the new one can draw. */
  const holdsShown = (l: Look): boolean => !!drawing.shown && drawing.shown.look !== l && !!extrasMissing(l);
  /** Why this frame's replacement cannot draw yet ('' when it can). The previous submission may still be drawable. */
  const notReady = (frame: LiveFrame): string => {
    if (disposed) return 'disposed';
    if (failed) return 'failed';
    if (!renderer) return 'no renderer';
    const l = lookNow();
    if (!renderer.programsLinked || (l.farTown && !far.linked) || (l.canopy && !canopy.linked) || (l.trees && !stamps.linked)) return 'linking programs';
    if (!requested) return merging ? 'merging' : 'no scene requested';
    if (!renderer.ready) return renderer.packing ? 'packing' : 'scene not uploaded';
    if (stale || coming) return 'town replacement';
    if (l.base.buildingsVisible && !renderer.buildingsReady) return 'flat buildings';
    if (renderer.pendingUpload || built !== resident?.buildings) return 'upload pending';
    if (l.lamps && !lamps.ready(requested, towns.houses())) return 'night lamps';
    // Wait until the retained grain tiles are resident.
    if (!grainReady(l)) return 'roof grain';
    const extras = extrasMissing(l);
    if (extras) return extras;
    const level = selectCityLod(1 / frame.view.scale, lod);
    const options = cameraOptions(frame, l, level),
      missing = renderer.check(options);
    if (missing) return missing;
    if (!drawing.shown && !warmedLods.has(level)) return 'warming up';
    checked = { frame, look: l, options, level, replacement: true };
    return '';
  };
  /** Pack in slices; publish new buffers and any paint they invalidate between the same two frames. */
  function workUploads(budgetMs: number, start: number, moving: boolean, frame: LiveFrame | undefined, l: Look): boolean {
    const r = renderer!;
    if (r.packing) {
      const t = performance.now();
      const more = r.step(Math.max(1, budgetMs - (t - start)));
      stats.packMs = (stats.packMs ?? 0) + performance.now() - t;
      return more || building > 0;
    }
    if (!r.pendingUpload) return building > 0;
    if (moving) return true;
    const t = performance.now();
    submitted = true;
    const newPlan = !resident || resident.plan !== requested || resident.towns !== requestedTowns;
    unprepare();
    try {
      r.upload();
      stats.uploadMs = performance.now() - t;
      if (requested) resident = { plan: requested, towns: requestedTowns, buildings: built };
      coming = false;
      if (newPlan) {
        yardsFor = requestedTowns.enclosures();
        r.setYards(yardsFor);
      }
      const shown = drawing.shown;
      if (shown && frame && !frame.camera.tilted) {
        // Colour the changed pages before they can replace a visible tier. A volume-to-flat switch can keep drawing
        // the previous plan and prepare its first flat roof tables in the usual slices.
        const options = shown.look === l ? cameraOptions(frame, l, selectCityLod(1 / frame.view.scale, lod)) : reframe(shown.options, frame);
        if (r.check(options)) {
          const prepareStart = performance.now();
          runSteps(r.prepareSteps(options));
          stats.prepareMs = performance.now() - prepareStart;
        }
      }
    } catch (error) {
      fail('upload', error);
      return false;
    }
    meshBytes = r.stats().gpuBytes;
    stats.gpuBytes = bytes();
    // The plan or a building tier: the drape shows both.
    env.invalidate();
    return true;
  }
  return {
    name: 'city',
    get disposed() {
      return disposed;
    },
    presented: tilted => {
      const l = lookNow();
      return !stale && !coming && !!renderer?.ready && !renderer.packing && !renderer.pendingUpload && (!l.base.buildingsVisible || renderer.buildingsReady) && (tilted || l.opacity <= 0 || drawing.matches(l, lod, resident));
    },
    sceneSun,
    isolated: true,
    drape,
    retarget(next) {
      merging?.return(undefined as never);
      merging = undefined;
      if (!next) {
        if (!parked) towns = frozenTowns(towns);
        parked = true;
        return;
      }
      // The look, the programs, the uploaded scene and its tables stay until the new scene is uploaded; what the
      // towns hold besides their scene is read again from the new map. New towns are a new try after a failure.
      if (failed) {
        failed = undefined;
      }
      towns = next;
      parked = false;
      stale = true;
      withBuildings = false;
      built = undefined;
      yardsFor = undefined;
      env.invalidate();
    },
    opacity: () => (checked?.look ?? lookNow()).opacity,
    requiresIsolation: () => {
      const l = checked?.look ?? lookNow();
      // Canopy cutouts and lamps blend within the town before it is composited over the ground.
      return !!l.base.eraseCanopy || l.lamps;
    },
    failure: () => failed,
    contributes(frame) {
      // Lamps and the waterways drawn over are part of the town's draw: none of them shows without the town in view.
      if (disposed || failed || !resident || (checked?.look ?? lookNow()).opacity <= 0) return false;
      const e = resident.plan.extent,
        [sx, sy, tx, ty] = frame.worldToPixel;
      if (!e || !(e.maxX > e.minX)) return true;
      const x0 = e.minX * sx + tx,
        x1 = e.maxX * sx + tx,
        y0 = e.minY * sy + ty,
        y1 = e.maxY * sy + ty;
      const visible = Math.max(x0, x1) >= 0 && Math.min(x0, x1) <= frame.width && Math.max(y0, y1) >= 0 && Math.min(y0, y1) <= frame.height;
      if (!visible && frame.exportBackground === undefined && checked?.replacement) {
        lod = checked.level;
        drawing.promote(drawing.request(checked.look, lod, resident), checked);
      }
      return visible;
    },
    ready(frame) {
      checked = undefined;
      const why = notReady(frame);
      if (why && frame.exportBackground === undefined) {
        drawing.invalidate();
        const shown = drawing.shown;
        if (renderer?.ready && shown) {
          const options = reframe(shown.options, frame);
          if (!renderer.check(options)) checked = { ...shown, frame, options, replacement: false };
        }
      }
      // Read by the probes (?test=1) to distinguish a replay from a completed replacement.
      if (probes) (globalThis as { __muLiveCityWhy?: string }).__muLiveCityWhy = why;
      return !!checked;
    },
    draw(frame) {
      const start = performance.now();
      stats.drawCalls = stats.triangles = stats.instances = 0;
      // Only after `ready` answered true for this frame: its checked options, nothing to create.
      const c = checked?.frame === frame ? checked : undefined;
      stats.opacity = c?.look.opacity ?? 0;
      // Read by the probes: the level drawn (0 close .. 3 far) and whether it replays the previous submission.
      stats.level = c ? ['close', 'near', 'mid', 'far'].indexOf(c.level) : -1;
      stats.replay = c && !c.replacement ? 1 : 0;
      overOptions = undefined;
      // The target is the frame's at draw time: `ready` runs before the compositor binds the isolated group, so the
      // options it checked still name the canvas (drawing there skipped the group and its opacity: an opaque town).
      if (renderer && c && c.look.opacity > 0) {
        const l = c.look;
        paint(frame, l, retarget(c.options, frame), 1 / frame.view.scale, false);
        if (l.lamps) lamps.draw(viewportOf(frame), frame.view.scale);
        if (l.opacity < 1 && renderer.hasWaterways) overOptions = c.options;
        if (c.replacement && frame.exportBackground === undefined) {
          lod = c.level;
          drawing.promote(drawing.request(l, c.level, resident), c);
        }
      }
      checked = undefined;
      stats.ms = performance.now() - start;
    },
    drawOver(frame) {
      if (!renderer || !overOptions) return;
      const start = performance.now();
      const o = retarget(overOptions, frame);
      o.waterwaysOnly = true;
      const f = renderer.draw(o);
      o.waterwaysOnly = undefined;
      overOptions = undefined;
      stats.drawCalls += f.drawCalls;
      stats.triangles += f.triangles;
      stats.ms += performance.now() - start;
    },
    submittedWork: () => submitted,
    work(budgetMs, frame) {
      submitted = false;
      // A lost context compiles nothing: wait for the restore (contextLost dropped the renderer).
      if (disposed || failed || gl.isContextLost()) return false;
      const start = performance.now(),
        moving = !!frame?.moving,
        l = lookNow();
      if (frame) drapeOnScreen = frame.camera.tilted;
      let linking: boolean;
      try {
        submitted = !renderer;
        if (!renderer) renderer = createCityGlRendererOn(gl, { onInvalidate: () => env.invalidate() });
        // Programs: issued at once and polled (parallel compile), never linked by a draw. A slice still linking may
        // have issued a compile or a link: counted as submitted.
        const linkingRenderer = renderer.programsStep(),
          linkingOwn = programsStep(l);
        linking = linkingRenderer || linkingOwn;
        submitted ||= linking;
      } catch (error) {
        fail('link', error);
        return false;
      }
      // The scene is merged and requested at rest only (slices); its polygons are then packed a slice per call. A look
      // of the flat tier after one of city volumes merges and packs the buildings only, under the plan already uploaded.
      const flatTier = l.base.buildingsVisible;
      // A plan first opened with fences hidden has no yard polygons. Merge those
      // once when enabled, keeping the previous plan resident until upload.
      const showLots = l.base.layers?.lotEnclosures !== false;
      if (!parked && requested && !requestedLots && showLots && !merging && !renderer.packing && !renderer.pendingUpload) {
        stale = true;
        withBuildings = false;
      }
      // A parked layer merges nothing: it finishes what it holds and keeps drawing it.
      if (!parked && (!requested || stale || (flatTier && !withBuildings && !building && !renderer.packing && !renderer.pendingUpload))) {
        if (moving && !merging) return true;
        // A retargeted layer merges its new towns as a first scene, over the previous one still drawn.
        const first = !requested || stale;
        // A close flat view can go straight to its roof tier in the new scene's first upload.
        const detail = frame && flatTier && towns.buildingsFor && l.base.buildingStyle !== 'silhouette' && l.base.roof !== 'minimal' && !frame.camera.tilted;
        if (!merging) {
          mergingLots = showLots;
          merging = towns.sceneSteps(!flatTier, detail ? { viewport: viewportOf(frame), metresPerPixel: 1 / frame.view.scale } : undefined, mergingLots);
        }
        const r = renderer;
        advance(merging, start, budgetMs, scene => {
          countWork(first ? 'town.sceneMerge' : 'town.buildingsMerge');
          merging = undefined;
          // A merge started for the other tier tells by its result whether the buildings came with it.
          withBuildings ||= !!scene.buildings;
          built = scene.buildings;
          if (first) {
            // A scene replacing a drawn one: the old scene's tables are not prepared again until it is uploaded.
            coming = stale && !!requested;
            stale = false;
            requested = scene.plan;
            requestedLots = mergingLots;
            requestedTowns = towns;
            track(r.setScene(scene.plan, scene.buildings, towns.uploadOptions));
          } else if (scene.buildings) track(r.setBuildings(scene.buildings, ...(towns.uploadOptions ? [towns.uploadOptions] : [])));
        });
        stats.buildMs = (stats.buildMs ?? 0) + performance.now() - start;
        return true;
      }
      if (renderer.packing) return workUploads(budgetMs, start, moving, frame, l) || linking;
      if (linking) return true;
      if (renderer.pendingUpload) return workUploads(budgetMs, start, moving, frame, l);
      if (!renderer.ready) return building > 0;
      if (coming || (flatTier && !renderer.buildingsReady && building)) return building > 0;
      // What only the top view shows waits for it: a tilted frame has the plan in the map drape and the buildings as volumes.
      const tilted = !!frame?.camera.tilted;
      // A moving tilt leaves the renderer to the drape; at rest the top view's tables of this scale are prepared too.
      if (tilted && preparing && moving) {
        preparing.steps.return();
        preparing = undefined;
      }
      // Large towns: the tier of a resting view (base items, or the detail of the visible tiles), as the exact town
      // swaps it. A moving view keeps the uploaded tier.
      if (frame && !parked && withBuildings && flatTier && l.base.buildingStyle !== 'silhouette' && l.base.roof !== 'minimal' && towns.buildingsFor && !moving && !building && !tilted) {
        const next = towns.buildingsFor(viewportOf(frame), 1 / frame.view.scale);
        if (next && next !== built) {
          built = next;
          track(renderer.setBuildings(next, ...(towns.uploadOptions ? [towns.uploadOptions] : [])));
          return true;
        }
      }
      if (!frame || !requested) return building > 0;
      const water = env.water?.();
      if (l.lamps && !lamps.ready(requested, towns.houses())) {
        submitted = true;
        if (lamps.step(requested, towns.houses(), parallelLink, towns.uploadOptions)) {
          env.invalidate();
        }
        return true;
      }
      // Upload one texture family per slice so the first detail view stays responsive.
      if (naturalGrain(l) && !grainTilesDone) {
        submitted = true;
        grainTilesDone = grainTiles.step();
        if (grainTilesDone) env.invalidate();
        return true;
      }
      if (preparedWater !== water) {
        unprepare();
        preparedWater = water;
      }
      try {
        const mpp = 1 / frame.view.scale;
        // Upload extras before preparing tables or warming draws that use them.
        if (!moving) {
          const lists = towns.enclosures();
          if (!yardsFor || yardsFor.length !== lists.length || yardsFor.some((x, i) => x !== lists[i])) {
            submitted = true;
            const changed = renderer.setYards(lists);
            yardsFor = lists;
            if (changed) {
              meshBytes = renderer.stats().gpuBytes;
              stats.gpuBytes = bytes();
              unprepare();
            }
          }
          if (!tilted && l.canopy && canopy.set(towns.canopies(), !l.trees)) {
            submitted = true;
            stats.gpuBytes = bytes();
            warmedLods.clear();
          }
          if (!tilted && l.canopy && !canopy.ready(l.treePalette, !!l.base.live?.night)) {
            submitted = true;
            canopy.prepare(l.treePalette, !!l.base.live?.night);
            warmedLods.clear();
            return true;
          }
          // Keep the stamps ready once built: the top view and the drape (its yard crowns) draw them.
          if (l.trees && !treesReady(l)) {
            const scale = l.trees.yardScale;
            const groves = yardsOf(l);
            if (!groves) {
              if (yardJob?.towns !== towns || yardJob.scale !== scale) yardJob = { towns, scale, steps: towns.yardTreeSteps(scale) };
              const job = yardJob;
              advance(job.steps, start, budgetMs, result => {
                yards = { towns: job.towns, scale, groves: result };
                yardJob = undefined;
              });
              return true;
            }
            if (stamps.set(groves, treeBiome(l), treeValue(l), l.treeArt)) {
              submitted = true;
              stats.gpuBytes = bytes();
              warmedLods.clear();
              return true;
            }
            // Otherwise the atlas is loading: its arrival invalidates the layer.
          }
        }
        const own = selectCityLod(mpp, lod);
        if (tilted) {
          // The sun's shadows come first, once the town shows: the walls of the drape's town too. Then, at rest, the
          // top view's tables and warm-up at this scale, so a switch back to 2D draws the town at once (not a replay
          // of the last top view's level, nor nothing).
          if (shadowStep(l, moving, start, budgetMs)) return true;
          if (moving || drapePreparing || holdsShown(l)) return building > 0;
          // The drape still waits for tables at its tiles' densities: they come first, it asks again within its retry.
          if (start - drapeAskedAt < DRAPE_FIRST_MS) return true;
          const options = optionsFor(frame, l, own);
          if (preparing || renderer.check(options)) {
            if (preparing && preparing.level !== own) {
              preparing.steps.return();
              preparing = undefined;
            }
            preparing ??= { level: own, steps: renderer.prepareSteps(options) };
            submitted = true;
            const t = performance.now();
            advance(preparing.steps, start, budgetMs, () => {
              preparing = undefined;
            });
            stats.prepareMs = performance.now() - t;
            return true;
          }
          if (drawing.shown && !warmedLods.has(own)) {
            const t = performance.now();
            submitted = true;
            warmLevel(frame, l, own);
            warmedLods.add(own);
            stats.warmMs = performance.now() - t;
          }
          return building > 0;
        }
        // A new look's tables wait for its extras (prepared at rest above): the shown look keeps replaying meanwhile,
        // during a gesture too.
        if (holdsShown(l)) {
          preparing?.steps.return();
          preparing = undefined;
          return moving || building > 0;
        }
        // Prepare the level that this camera draws. A later zoom can reuse a
        // previous level or prepare the new one on demand.
        if (preparing && preparing.level !== own) {
          preparing.steps.return();
          preparing = undefined;
        }
        const options = optionsFor(frame, l, own);
        if (preparing || renderer.check(options)) {
          preparing ??= { level: own, steps: renderer.prepareSteps(options) };
          submitted = true;
          const t = performance.now();
          const done = advance(preparing.steps, start, budgetMs, () => {
            preparing = undefined;
          });
          stats.prepareMs = performance.now() - t;
          if (done && drawing.shown && !renderer.check(options)) env.invalidate();
          if (!done || performance.now() - start >= budgetMs) return true;
          if (renderer.check(options)) return true;
        }
        if (!moving && resident && l.farTown && renderer.buildingsReady && mpp > FAR_TOWN_FADE[0]) {
          if (shadowStep(l, moving, start, budgetMs)) return true;
          const light = farLight(l);
          const baked = far.work(
            resident.towns.farTowns(),
            farKey(l, options, light),
            viewportOf(frame),
            (viewport, target) => {
              // Bake the sun at tile resolution. The on-screen pass has a camera-scale cutoff.
              const houseShadowPass = light ? (box: Box) => houseShadows.draw(box, light) : l.shadows.kind === 'solar' ? 'none' : options.houseShadows;
              renderer!.draw({ ...options, viewport, target, overviewTile: true, houseShadows: houseShadowPass });
            },
            light,
          );
          stats.farExamined = far.examined;
          if (baked) {
            submitted = true;
            stats.farTextures = far.count;
            stats.gpuBytes = bytes();
            return true;
          }
        }
        if (!warmedLods.has(own)) {
          const t = performance.now();
          submitted = true;
          warmLevel(frame, l, own);
          warmedLods.add(own);
          stats.warmMs = performance.now() - t;
        }
      } catch (error) {
        fail('bake', error);
        return false;
      }
      return shadowStep(l, moving, start, budgetMs) || building > 0;
    },
    invalidate() {
      look = undefined;
      // A retargeted layer (a local edit) keeps the tables of the scene it still draws: the upload of the new scene
      // prepares those of its changed pages once (the kept pages keep theirs). Another look drops them (lookNow).
      if (!stale && !coming) unprepare();
      checked = undefined;
    },
    contextLost() {
      drop(false);
      shadowFailure = undefined;
      // The new context is a new try.
      failed = undefined;
    },
    stats: () => stats,
    dispose() {
      disposed = true;
      drop(true);
    },
  };
}
