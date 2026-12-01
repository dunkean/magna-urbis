/**
 * The live town layer (the `city` layer of the live compositor, render/live/contract.ts), made by v2/nativeCityMap.ts:
 * the towns drawn from retained meshes by a GPU town renderer bound to the compositor's shared WebGL2 context, for
 * every look the layer covers (liveCityBlock), while the view moves and, where `restExact` allows, at rest.
 *
 * The meshes are the GPU town's (gl/renderer.ts, cityGlBuild: plan fills, canals, street, wall and tower instances,
 * building surfaces, roof pans and cast shadows in 512 m chunks), plus the lot enclosures (cityGlYards). All
 * preparation is sliced to a few milliseconds per `work` call: the scene merge, the polygon packing (renderer `step`),
 * the colour tables of each level of detail (renderer `prepareSteps`); triangulation runs on the workers; uploads go one
 * buffer set per call. Nothing heavy starts while the view moves, and a frame whose level of detail has no prepared
 * tables shows the stand-in instead of computing them. A frame sets uniforms and issues one draw per visible run of
 * chunks per layer. Nothing per building runs in `draw`.
 *
 * Buildings drawn by the native house renderer (house-plan towns, activity sites) are held as their city volumes. On
 * satellite grounds each town's far raster (cityFarRaster.ts) is a texture drawn over the buildings with the Canvas
 * fade (farRasters.ts); the town canopy is instanced discs above everything (canopyDiscs.ts), as finishCityFrame
 * draws it last.
 *
 * Every colour, width and threshold is the town's look (render/city/look.ts), the rules the Canvas town paints with.
 * `restExact` says whether a frame of this layer is the picture of the town at rest: only where the look's
 * townRestGaps finds nothing the Canvas town would paint differently (render/city/restCoverage.ts lists what is left).
 * Otherwise the exact Canvas 2D town (cityCanvas drawCitySteps) repaints the view at rest, as it does captures and exports.
 *
 * A tilted frame (render/world/contract.ts) shows the town plan on the terrain: the layer gives the map drape a
 * `DrapeSource` that draws the town of a tile's square with the same renderer, buildings included as the top view draws
 * them (roofs in the town's look), without the far rasters and the canopy: the far town reads as the map draped on the
 * relief, and near the camera the buildings stand on it as volumes (render/world/buildingsLayer.ts), each covering
 * its own roof on the drape; where the volumes' budget or size drops them, the drape's roofs remain. The drape's state
 * of the renderer has its colour tables computed in slices by `work` before a tile is drawn, like those of the top view. While the camera is tilted the layer prepares nothing that only the top view shows (building tiers
 * of a large town, the tables and the warm-up of its levels of detail, far rasters, canopy).
 */
import type { LiveCityEnv, LiveFrame, LiveLayer, LiveLayerStats } from '../../live/contract';
import type { DrapeCanvas, DrapeSource } from '../../world/contract';
import type { ResolvedAppearance } from '../../appearanceRecipe';
import type { ExportLayers } from '../../exportLayers';
import { buildingTowns, type BuildingSet } from '../gl/buildingSet';
import type { Box, CityLayers, CityLod, CityPalette, CityScene } from '../model/contract';
import { selectCityLod } from '../levels';
import { planFrame, planLineWidthPx } from '../planLook';
import { buildingsShown, roofPansShown, roofsGrained } from '../buildingLook';
import { FAR_TOWN_FADE, farTownAlpha, usesSatelliteTown } from '../farTown';
import { townRestGaps, type RestState, type TownContent } from '../restCoverage';
import { townOpacity } from '../look';
import { groundRoadLook } from '../../composition';
import { roofSceneSun, type RoofSun } from '../../roofPlaneLight';
import { cityPaletteLook } from '../../style/cityPalette';
import { ambienceLook } from '../../style/ambience';
import { mapSnowPossible } from '../../seasonPalette';
import type { CityGlDrawOptions, CityGlSharedRenderer } from '../gl/contract';
import { createCityGlRendererOn } from '../gl/renderer';
import { cityBuildingAppearance } from '../../cityDrawOptions';
import { townWaterColour } from '../../townWater';
import { grainMeansReady, grainMeansStep } from '../../cityGlGrain';
import { CoverGrainTexture } from '../../world/buildingsGrain';
import type { YardBoundary } from '../../cityLotEnclosures';
import { CanopyDiscs } from './canopyDiscs';
import { NightLamps } from './nightLamps';
import { FarRasters } from './farRasters';
import { liveCityBlock, type LiveCityLayer, type LiveCityTowns } from './contract';
import { countWork } from '../../workCount';

interface Look {
  appearance: ResolvedAppearance;
  visibility: Partial<ExportLayers> | undefined;
  reason: string | null;
  opacity: number;
  /** Satellite grounds: the Canvas town fades into its far raster from FAR_TOWN_FADE[0] m/px (cityFarRaster.ts). */
  farTown: boolean;
  /** drawFarTown's palette and building ink for this look. */
  far: { palette: CityPalette; night: boolean; custom?: string };
  /** finishCityFrame draws the canopy (buildings view, no diagnostic, town shown). */
  canopy: boolean;
  /** A lit night town on the surface: its lamps light the ground of a tilted view. */
  lamps: boolean;
  /** Options of every frame of this look but the view, the level of detail, the water and the target. */
  base: Omit<CityGlDrawOptions, 'viewport' | 'metresPerPixel'>;
  /** What the look reads of its appearance; another appearance with the same key keeps the prepared tables. Empty: never shared. */
  key: string;
}
const finite = (value: number | undefined, fallback: number, min: number, max: number): number => (value !== undefined && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback);

/** Metres per pixel of each level of detail for the warm-up draw (inside each band of CITY_LOD_LIMITS). */
const LEVEL_MPP: Record<CityLod, number> = { close: 0.4, near: 1.2, mid: 4, far: 16 };

/** The towns as they stand when their map lets go of the layer: what work reads of them, fixed (nothing to re-derive). */
function frozenTowns(t: LiveCityTowns): LiveCityTowns {
  const enclosures = t.enclosures(),
    canopies = t.canopies(),
    farTowns = t.farTowns(),
    houses = t.houses(),
    refused = t.refused(),
    sites = t.sites(),
    housePlans = t.housePlans();
  return {
    // A parked layer merges nothing (work): never called.
    sceneSteps: () => {
      throw new Error('parked live town layer');
    },
    layers: t.layers,
    enclosures: () => enclosures,
    canopies: () => canopies,
    farTowns: () => farTowns,
    houses: () => houses,
    refused: () => refused,
    sites: () => sites,
    housePlans: () => housePlans,
  };
}

export function createLiveCityLayer(gl: WebGL2RenderingContext, env: LiveCityEnv, initial: LiveCityTowns): LiveCityLayer {
  countWork('town.liveLayer');
  /** The towns drawn; `stale`: handed over by `retarget` and not merged yet (the previous scene stays drawn until the
   * new one is uploaded); `parked`: frozen towns, nothing new is merged. */
  let towns = initial,
    stale = false,
    parked = false,
    /** A retargeted scene is being packed or uploaded over the drawn one. */
    coming = false;
  let renderer: CityGlSharedRenderer | undefined,
    broken = false,
    disposed = false;
  /** The building tier of the current look: city volumes stand the buildings (render/world/buildingsLayer.ts) and this
   * layer draws the plan only; other looks draw the buildings flat. One layer serves both tiers: the plan is uploaded
   * once, the buildings the first time a look draws them, and both stay while the style changes. */
  const planOnly = (): boolean => !!env.volumeBuildings?.();
  /** The merge in progress, the scene handed to the renderer, the buildings last handed to it (`withBuildings`: they
   * were merged for this town), builds still running. */
  let merging: Generator<void, { plan: CityScene; buildings?: BuildingSet }> | undefined;
  let requested: CityScene | undefined,
    built: BuildingSet | undefined,
    withBuildings = false,
    building = 0;
  let lod: CityLod | undefined,
    look: Look | undefined,
    generation = 0;
  /** Levels of detail whose colour tables are on the GPU for the current look and water; the preparation running. */
  const preparedLods = new Set<CityLod>();
  let preparing: { level: CityLod; steps: Generator<void, void> } | undefined, preparedWater: Float32Array | undefined;
  /** Levels of detail drawn once into the warm-up target with the current look and resources: the driver has built
   * every shader variant their frames use (ANGLE builds them on a program's first draw, not at link). */
  const warmedLods = new Set<CityLod>();
  let warm: { framebuffer: WebGLFramebuffer; color: WebGLRenderbuffer; depth: WebGLRenderbuffer } | undefined;
  /** The far rasters and the canopy own their program and GPU data; their links are polled like the renderer's. */
  const parallelLink = !!gl.getExtension('KHR_parallel_shader_compile'),
    far = new FarRasters(gl),
    canopy = new CanopyDiscs(gl),
    lamps = new NightLamps(gl);
  /** Natural roofs: the Canvas grain tiles on the GPU (one family per `work` call) for the pans' grain marks, and the
   * mean tone of the snow mantle (cityGlGrain.ts); a frame waits for both, as for its colour tables. */
  const grainTiles = new CoverGrainTexture(gl);
  let grainTilesDone = false;
  const naturalGrain = (l: Look): boolean => roofsGrained(l.base.palette ?? 'parchment', l.base.live?.roadLook === 'rendered') && !!l.base.live?.grain;
  const grainReady = (l: Look): boolean => !naturalGrain(l) || (grainMeansReady() && grainTilesDone);
  /** The live look of a frame: the grain tiles handed over. */
  const liveOf = (l: Look): CityGlDrawOptions['live'] => (grainTilesDone && naturalGrain(l) ? { ...l.base.live!, grainMarks: grainTiles.texture } : l.base.live);
  let meshBytes = 0;
  /** Lot enclosure lists handed to the renderer. */
  let yardsFor: readonly (readonly YardBoundary[] | undefined)[] | undefined;
  /** What the towns hold that decides whether a frame is the picture at rest (counted once per scene and extras, in
   * `work`), and the last answer of `restExact` with the state it was given for. */
  let content: TownContent | 'plan' | undefined;
  let rest: { look: Look; level: CityLod; dpr: number; farRaster: boolean; snow: number; content: TownContent; gaps: readonly string[] } | undefined;
  /** The options `ready` checked for a frame, reused by its `draw`. */
  let checked: { frame: LiveFrame; options: CityGlDrawOptions; level: CityLod } | undefined;
  const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, instances: 0, gpuBytes: 0, uploadMs: 0, buildMs: 0, packMs: 0, prepareMs: 0, warmMs: 0, farTextures: 0 };

  /** One pass over the scene, at rest: what the look's townRestGaps needs to know of the towns. */
  function townContent(plan: CityScene, buildings: BuildingSet | undefined): TownContent {
    const streetRoles = new Set<string>();
    for (const s of plan.streets) streetRoles.add(s.role);
    return {
      waterways: plan.layouts.some(layout => !!layout.structure?.waterways?.length),
      streetRoles,
      enclosures: towns.enclosures().some(list => !!list?.length),
      canopy: towns.canopies().some(c => c.trees.length > 0 || c.dwellings.length > 0 || c.walkways.length > 0),
      sites: towns.sites(),
      housePlans: towns.housePlans(),
      millMarks: !!buildings && buildingTowns(buildings).some(t => t.set.items.some(b => !!b.marks?.length)),
      reserves: plan.blocks.some(b => b.kind.startsWith('reserve')) || plan.parcels.some(p => p.use === 'reserve'),
    };
  }
  /** What the Canvas town would paint differently from this layer for a frame (the look's townRestGaps); kept while
   * the look, the level of detail and the towns' content do not change. */
  function restGaps(frame: LiveFrame, l: Look, level: CityLod, held: TownContent): readonly string[] {
    const mpp = 1 / frame.view.scale,
      farRaster = l.farTown && mpp > FAR_TOWN_FADE[0],
      snow = mapSnowPossible();
    if (rest && rest.look === l && rest.level === level && rest.dpr === frame.dpr && rest.farRaster === farRaster && rest.snow === snow && rest.content === held) return rest.gaps;
    const o = l.base,
      a = l.appearance,
      layers = o.layers as CityLayers,
      live = o.live!;
    const footprint = o.buildingStyle === 'silhouette',
      shown = { view: o.view, lod: level, mpp, footprint, diagnostic: o.diagnostic ?? 'none', buildingsVisible: !!o.buildingsVisible, farTown: l.farTown, overviewRoofs: cityPaletteLook(o.palette).planRoofsAtOverview };
    const state: RestState = {
      palette: o.palette ?? 'parchment',
      view: o.view,
      lod: level,
      mpp,
      dpr: frame.dpr,
      // A street takes the tone of the ground wherever the map gives one, unless the roads are ink.
      streets: groundRoadLook(live.roadLook) ? 'natural' : live.roadLook === 'ink' ? 'ink' : 'soft',
      streetsShown: layers.streets,
      blend: planFrame({ view: o.view, lod: level, palette: o.palette ?? 'parchment', layers, width: live.lineWidth ?? 0.6, groundBlend: o.groundBlend, roadLook: live.roadLook }).blend,
      textured: !!a.city.textured,
      emphasis: live.emphasis,
      snow,
      lineWidthPx: planLineWidthPx(live.lineWidth ?? 0.6),
      buildings: buildingsShown(shown) && (footprint || roofPansShown(shown) || o.view === 'roles'),
      farRaster,
      canopyClearing: !!a.composition.vegetation.procedural,
      urbanLanduse: a.composition.landuse.urban !== 'off',
      diagnostics: !!(layers.fronts || layers.axes || layers.access || layers.reserve || layers.allocated || layers.quarters || layers.centers || o.refusedParcels?.size),
      // The canals of the Canvas town are painted again at full strength over the composited town; this layer has no
      // pass over its group (contract.ts).
      overPass: false,
      content: held,
    };
    rest = { look: l, level, dpr: frame.dpr, farRaster, snow, content: held, gaps: townRestGaps(state) };
    return rest.gaps;
  }
  /** The map drape's tiles hold the town of this revision: bumped whenever what a tile shows changes (the look, the plan
   * of a new scene, a building tier uploaded, the lot enclosures, the dug moats, the water). */
  let drapeRevision = 0,
    drapeYardsAsMeshes = false,
    drapeDugMoats = false;
  /** The colour tables of the plan as the drape draws it at a level of detail, being computed in slices by `work`. */
  let drapePreparing: { level: CityLod; steps: Generator<void, void> } | undefined;
  const unprepare = (): void => {
    drapePreparing?.steps.return();
    drapePreparing = undefined;
    preparedLods.clear();
    warmedLods.clear();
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
      visibility = env.visibility();
    if (look && look.appearance === appearance && look.visibility === visibility) return look;
    const city = appearance.city,
      buildingAppearance = cityBuildingAppearance(appearance),
      vis = visibility ?? {};
    const roads = appearance.composition.networks.roads,
      buildingsVisible = vis.city !== false && city.visible,
      planOnlyLook = planOnly(),
      illustratedVolumePlan = planOnlyLook && !!appearance.traits.fantasy,
      night = illustratedVolumePlan && ambienceLook(appearance.composition.ambience).moonlight;
    // As drawCitySteps decides it (the look's farTownShown), for the towns of city volumes.
    const farTown = !planOnlyLook && usesSatelliteTown(appearance) && buildingsVisible && city.view === 'buildings' && buildingAppearance.style !== 'silhouette' && buildingAppearance.diagnostic === 'none';
    const next: Look = {
      appearance,
      visibility,
      key: '',
      reason: liveCityBlock(appearance, visibility, illustratedVolumePlan),
      opacity: townOpacity(city.opacity),
      farTown,
      // As cityDrawOptions hands them to drawFarTown by day: the city palette, the building ink of the appearance.
      far: { palette: city.palette, night: false, custom: buildingAppearance.colors?.building },
      canopy: buildingsVisible && city.view === 'buildings' && buildingAppearance.diagnostic === 'none',
      lamps: !!buildingAppearance.lightsOn && !appearance.underdark && buildingAppearance.diagnostic === 'none' && vis.city !== false && !!towns.layers(appearance, vis).streets,
      base: {
        view: city.view,
        palette: city.palette,
        layers: towns.layers(appearance, vis),
        buildingStyle: buildingAppearance.style,
        smoothRoofs: buildingAppearance.smoothRoofs,
        roof: buildingAppearance.roof,
        // The Canvas town ignores `painted` for city volumes, and the live look omits textures (flat colours).
        paintedBuildings: false,
        textured: false,
        buildingsVisible: buildingsVisible && !planOnlyLook,
        diagnostic: buildingAppearance.diagnostic,
        refusedParcels: buildingAppearance.diagnostic === 'access' ? towns.refused() : undefined,
        colors: night ? buildingAppearance.colors : appearance.palette.colors,
        groundBlend: city.groundBlend === 'blended',
        readableGardens: city.readableGardens,
        live: {
          roadLook: roads.look,
          night,
          roofSun: sceneSun(),
          emphasis: roads.emphasis ?? 1,
          waterColor: townWaterColour(appearance),
          // Natural grounds: the Canvas town lays its procedural grain unless textured materials replace it.
          grain: !planOnlyLook && !city.textured,
          lineWidth: finite(city.width, 0.6, 0, 5),
          farTown,
        },
      },
    };
    // The rest gaps also read the textures, the procedural canopy and the urban land use (restGaps).
    if (!next.base.refusedParcels) next.key = JSON.stringify([next.reason, next.opacity, next.farTown, next.far, next.canopy, next.lamps, next.base, city.textured, appearance.composition.vegetation.procedural, appearance.composition.landuse.urban]);
    if (look?.key && look.key === next.key) {
      look.appearance = appearance;
      look.visibility = visibility;
      return look;
    }
    look = next;
    unprepare();
    drapeRevision++;
    far.ready = false;
    checked = undefined;
    return look;
  }
  /** The frame's world box exactly as the target maps it (device pixels). */
  const viewportOf = (frame: LiveFrame): Box => {
    const [sx, sy, tx, ty] = frame.worldToPixel;
    return { minX: -tx / sx, minY: -ty / sy, maxX: (frame.width - tx) / sx, maxY: (frame.height - ty) / sy };
  };
  const optionsFor = (frame: LiveFrame, l: Look, frameLod: CityLod): CityGlDrawOptions => ({
    ...l.base,
    viewport: viewportOf(frame),
    metresPerPixel: 1 / frame.view.scale,
    lod: frameLod,
    live: liveOf(l),
    water: env.water?.(),
    target: { framebuffer: frame.target, width: frame.width, height: frame.height },
  });
  function dropExtras(deleteHandles: boolean): void {
    far.drop(deleteHandles);
    canopy.drop(deleteHandles);
    lamps.drop(deleteHandles);
    if (deleteHandles) grainTiles.dispose();
    else grainTiles.lost();
    grainTilesDone = false;
    if (deleteHandles && warm) {
      gl.deleteFramebuffer(warm.framebuffer);
      gl.deleteRenderbuffer(warm.color);
      gl.deleteRenderbuffer(warm.depth);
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
    content = undefined;
    rest = undefined;
    renderer = undefined;
    requested = built = undefined;
    withBuildings = stale = coming = false;
    yardsFor = undefined;
    unprepare();
    drapeRevision++;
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
        broken = true;
        console.warn('Live town meshes unavailable', error);
      },
    );
  };
  const bytes = (): number => meshBytes + far.bytes + canopy.bytes;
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
    return (l.farTown && !far.linked) || (l.canopy && !canopy.linked);
  }
  /** The whole layer into `frame.target`: the town, the far rasters, the canopy. Creates nothing (`check` and the
   * warm-up saw to it). `warmup`: every draw kind of the level at least once, into the warm-up target. */
  function paint(frame: LiveFrame, l: Look, options: CityGlDrawOptions, mpp: number, warmup: boolean): void {
    const f = renderer!.draw(options);
    stats.drawCalls = f.drawCalls;
    stats.triangles = f.triangles;
    stats.instances = f.instances;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.target);
    gl.viewport(0, 0, frame.width, frame.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.colorMask(true, true, true, true);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // Satellite: the far raster over the buildings, faded in from FAR_TOWN_FADE[0] (drawCitySteps `farTown`).
    far.draw(frame, l.farTown ? (warmup ? 1 : farTownAlpha(mpp)) : 0, warmup, stats);
    // The canopy over the roofs (finishCityFrame draws it after the town).
    if (l.canopy) canopy.draw(frame, l.base.palette ?? 'parchment', mpp, stats);
  }
  /** One level of detail drawn into a small offscreen target of the group's format (RGBA8 + depth24/stencil8,
   * multisampled), over the whole town so every chunk kind is drawn: the driver builds the shader variants now, in
   * work, instead of in the first real frame of that level. */
  function warmLevel(frame: LiveFrame, l: Look, level: CityLod): void {
    if (!warm) {
      const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number),
        framebuffer = gl.createFramebuffer()!,
        color = gl.createRenderbuffer()!,
        depth = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, color);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, 4, 4);
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH24_STENCIL8, 4, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      warm = { framebuffer, color, depth };
    }
    const target = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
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
    return {
      ...l.base,
      layers: drapeYardsAsMeshes ? { ...l.base.layers, lotEnclosureMeshes: true } : l.base.layers,
      live: liveOf(l),
      viewport: tile.rect,
      metresPerPixel: mpp,
      lod: selectCityLod(mpp),
      water: env.water?.(),
      // The tiles lie on the 3D ground: where it digs the moats, their scarps are relief, not hachures.
      dugMoats: drapeDugMoats,
      target: target && { framebuffer: target, width: tile.pixels, height: tile.pixels },
    };
  };
  /** The town of a tilted frame, for the map drape: the plan and the buildings as the top view draws them. */
  const drape: DrapeSource = {
    revision(): number {
      // A new appearance is a new look, which drops the tables.
      lookNow();
      const yardsAsMeshes = env.volumeYards?.() ?? false,
        dugMoats = env.dugMoats?.() ?? false;
      if (yardsAsMeshes !== drapeYardsAsMeshes || dugMoats !== drapeDugMoats) {
        drapeYardsAsMeshes = yardsAsMeshes;
        drapeDugMoats = dugMoats;
        drapeRevision++;
      }
      return drapeRevision;
    },
    ready(tile: DrapeCanvas): boolean {
      // Nothing to paint (a failed layer, a look the layer does not cover, a hidden town) is ready.
      if (disposed || broken) return true;
      const l = lookNow();
      if (l.reason || l.opacity <= 0) return !l.lamps || lamps.ready(requested, towns.houses());
      // The plan is all the drape draws: a building tier being packed or uploaded does not hold it back.
      if (!renderer || !renderer.programsLinked || !requested || !renderer.ready) return false;
      if (!grainReady(l)) return false;
      const options = drapeOptions(l, tile);
      if (!renderer.check(options)) return true;
      // Its tables at this level are not kept: `work` computes them in slices, one state of the renderer at a time.
      const level = options.lod!;
      if (!preparing && drapePreparing?.level !== level) {
        drapePreparing?.steps.return();
        drapePreparing = { level, steps: renderer.prepareSteps(options) };
      }
      return false;
    },
    paint(tile: DrapeCanvas): void {
      const l = lookNow();
      if (disposed || broken || !renderer) return;
      if (!l.reason && l.opacity > 0) {
        const target = tile.group();
        if (!target) return;
        const options = drapeOptions(l, tile, target);
        // `ready` saw the tables kept; a state that changed since is completed here, once.
        if (renderer.check(options)) renderer.prepare(options);
        renderer.draw(options);
        tile.putGroup(l.opacity);
      }
      if (l.lamps) lamps.paint(tile);
    },
  };

  /** Why `draw` cannot show the towns of this frame ('' when it can). Checks that the draw will create nothing. */
  const notReady = (frame: LiveFrame): string => {
    if (disposed) return 'disposed';
    if (broken) return 'broken';
    if (!renderer) return 'no renderer';
    const l = lookNow();
    if (!renderer.programsLinked || (l.farTown && !far.linked) || (l.canopy && !canopy.linked)) return 'linking programs';
    if (!requested) return merging ? 'merging' : 'no scene requested';
    // A later building tier packing or uploading keeps the uploaded one drawable; only the first scene waits.
    if (!renderer.ready) return renderer.packing ? 'packing' : 'scene not uploaded';
    if (renderer.pendingUpload) return 'upload pending';
    if (l.reason) return l.reason;
    if (l.lamps && !lamps.ready(requested, towns.houses())) return 'night lamps';
    // Natural roofs take the grain marks and the snow's mean tone: the tiles are uploaded and measured in work first.
    if (!grainReady(l)) return 'roof grain';
    const level = selectCityLod(1 / frame.view.scale, lod);
    // The colour tables of the frame's level of detail are prepared in `work`; a draw never computes them.
    if (!preparedLods.has(level)) return 'tables not prepared';
    if (!warmedLods.has(level)) return 'warming up';
    // Satellite: from the fade start the Canvas town shows its far raster.
    if (l.farTown && 1 / frame.view.scale > FAR_TOWN_FADE[0] && !far.ready) return 'far-town raster';
    const options = optionsFor(frame, l, level),
      missing = renderer.check(options);
    // Something changed under a prepared level (ground tones, season, water): prepare and warm it again.
    if (missing) {
      preparedLods.delete(level);
      warmedLods.delete(level);
      return missing;
    }
    checked = { frame, options, level };
    return '';
  };
  /** The packing in slices, then the uploads, one buffer set per call at rest. */
  function workUploads(budgetMs: number, start: number, moving: boolean): boolean {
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
    r.upload();
    stats.uploadMs = performance.now() - t;
    meshBytes = r.stats().gpuBytes;
    stats.gpuBytes = bytes();
    if (!r.pendingUpload) coming = false;
    unprepare();
    // The plan or a building tier: the drape shows both.
    drapeRevision++;
    yardsFor = undefined;
    content = undefined;
    return true;
  }
  return {
    name: 'city',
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
      // towns hold besides their scene is read again from the new map.
      towns = next;
      parked = false;
      stale = true;
      withBuildings = false;
      built = undefined;
      yardsFor = undefined;
      content = undefined;
      rest = undefined;
      env.invalidate();
    },
    opacity: () => lookNow().opacity,
    ready(frame) {
      const why = notReady(frame);
      // Read by the probes (nav_fps_probe.mjs, smoke tests): why the stand-in shows instead of the meshes.
      (globalThis as { __muLiveCityWhy?: string }).__muLiveCityWhy = why;
      return !why;
    },
    restExact(frame) {
      // The volume scene uses this GPU street and parcel plan in both cameras. Its drawn plan is authoritative, but for
      // the quarter outlines, which only the Canvas town draws.
      if (planOnly()) return !!content && !notReady(frame) && !(lookNow().base.layers as CityLayers).quarters;
      // Strict: any element the Canvas town would paint differently keeps its repaint at rest. Read by the probes:
      // what is still missing for this frame.
      const held = content === 'plan' ? undefined : content,
        l = lookNow(),
        gaps = held && !notReady(frame) ? restGaps(frame, l, selectCityLod(1 / frame.view.scale, lod), held) : undefined;
      (globalThis as { __muLiveCityGaps?: readonly string[] }).__muLiveCityGaps = gaps;
      return !!gaps && gaps.length === 0;
    },
    draw(frame) {
      const start = performance.now(),
        l = lookNow();
      stats.drawCalls = stats.triangles = stats.instances = 0;
      // Only after `ready` answered true for this frame: its checked options, nothing to create.
      const c = checked?.frame === frame ? checked : undefined;
      stats.opacity = l.opacity;
      // The target is the frame's at draw time: `ready` runs before the compositor binds the isolated group, so the
      // options it checked still name the canvas (drawing there skipped the group and its opacity: an opaque town).
      if (renderer && c && l.opacity > 0) {
        lod = c.level;
        paint(frame, l, { ...c.options, target: { framebuffer: frame.target, width: frame.width, height: frame.height } }, 1 / frame.view.scale, false);
        if (l.lamps) lamps.draw(viewportOf(frame), frame.view.scale);
      }
      checked = undefined;
      stats.ms = performance.now() - start;
    },
    work(budgetMs, frame) {
      // A lost context compiles nothing: wait for the restore (contextLost dropped the renderer).
      if (disposed || broken || gl.isContextLost()) return false;
      const start = performance.now(),
        moving = !!frame?.moving,
        l = lookNow();
      let linking: boolean;
      try {
        if (!renderer) renderer = createCityGlRendererOn(gl, { onInvalidate: () => env.invalidate() });
        // Programs: issued at once and polled (parallel compile), never linked by a draw.
        const linkingRenderer = renderer.programsStep(),
          linkingOwn = programsStep(l);
        linking = linkingRenderer || linkingOwn;
      } catch (error) {
        broken = true;
        console.warn('Live town programs unavailable', error);
        return false;
      }
      // The scene is merged and requested at rest only (slices); its polygons are then packed a slice per call. A look
      // of the flat tier after one of city volumes merges and packs the buildings only, under the plan already uploaded.
      const flatTier = !planOnly();
      // A parked layer merges nothing: it finishes what it holds and keeps drawing it.
      if (!parked && (!requested || stale || (flatTier && !withBuildings && !building && !renderer.packing && !renderer.pendingUpload))) {
        if (moving && !merging) return true;
        // A retargeted layer merges its new towns as a first scene, over the previous one still drawn.
        const first = !requested || stale;
        merging ??= towns.sceneSteps(!flatTier);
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
            track(r.setScene(scene.plan, scene.buildings, towns.uploadOptions));
          } else if (scene.buildings) track(r.setBuildings(scene.buildings, ...(towns.uploadOptions ? [towns.uploadOptions] : [])));
        });
        stats.buildMs = (stats.buildMs ?? 0) + performance.now() - start;
        return true;
      }
      if (renderer.packing) return workUploads(budgetMs, start, moving) || linking;
      if (linking) return true;
      if (renderer.pendingUpload) return workUploads(budgetMs, start, moving);
      if (!renderer.ready) return building > 0;
      // What only the top view shows waits for it: a tilted frame has the plan in the map drape and the buildings as volumes.
      const tilted = !!frame?.camera.tilted;
      if (tilted && preparing) {
        preparing.steps.return();
        preparing = undefined;
      }
      // Large towns: the tier of a resting view (base items, or the detail of the visible tiles), as the exact town
      // swaps it. A moving view keeps the uploaded tier.
      if (frame && !parked && withBuildings && !planOnly() && towns.buildingsFor && !moving && !building && !tilted) {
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
        if (lamps.step(requested, towns.houses(), parallelLink, towns.uploadOptions)) {
          drapeRevision++;
          env.invalidate();
        }
        return true;
      }
      if (l.reason) return building > 0;
      // The snow tile means (one kind per call, a few ms), shared by every town layer; then the grain tiles, one family per call.
      if (naturalGrain(l) && grainMeansStep()) return true;
      if (naturalGrain(l) && !grainTilesDone) {
        grainTilesDone = grainTiles.step();
        if (grainTilesDone) env.invalidate();
        return true;
      }
      if (preparedWater !== water) {
        unprepare();
        drapeRevision++;
        preparedWater = water;
      }
      // The tables the map drape waits for, in slices (never while the layer's own are half computed).
      if (drapePreparing && !preparing) {
        const job = drapePreparing,
          t = performance.now();
        advance(job.steps, start, budgetMs, () => {
          if (drapePreparing === job) drapePreparing = undefined;
        });
        stats.prepareMs = performance.now() - t;
        return true;
      }
      try {
        const mpp = 1 / frame.view.scale;
        // Upload extras before preparing tables or warming draws that use them.
        if (!moving) {
          const lists = towns.enclosures();
          if (!yardsFor || yardsFor.length !== lists.length || yardsFor.some((x, i) => x !== lists[i])) {
            const changed = renderer.setYards(lists);
            yardsFor = lists;
            if (changed) {
              content = undefined;
              meshBytes = renderer.stats().gpuBytes;
              stats.gpuBytes = bytes();
              unprepare();
              drapeRevision++;
            }
          }
          if (!tilted && l.canopy && canopy.set(towns.canopies())) {
            stats.gpuBytes = bytes();
            warmedLods.clear();
            content = undefined;
          }
          if (!tilted && l.farTown && mpp > FAR_TOWN_FADE[0] && far.work(towns.farTowns(), l.far, moving)) {
            stats.farTextures = far.count;
            stats.gpuBytes = bytes();
            warmedLods.clear();
            return true;
          }
        }
        if (tilted) return building > 0;
        const own = selectCityLod(mpp, lod);
        // Prepare the level that this camera draws. A later zoom can reuse a
        // previous level or prepare the new one on demand.
        if (preparing && preparing.level !== own) {
          preparing.steps.return();
          preparing = undefined;
        }
        if (!preparedLods.has(own)) {
          preparing ??= { level: own, steps: renderer.prepareSteps(optionsFor(frame, l, own)) };
          const t = performance.now();
          const done = advance(preparing.steps, start, budgetMs, () => {
            preparedLods.add(own);
            preparing = undefined;
          });
          stats.prepareMs = performance.now() - t;
          if (!done || performance.now() - start >= budgetMs) return true;
        }
        if (!warmedLods.has(own)) {
          const t = performance.now();
          warmLevel(frame, l, own);
          warmedLods.add(own);
          stats.warmMs = performance.now() - t;
        }
        // The volume plan is authoritative. Only the flat town needs a content
        // survey to decide whether it differs from the Canvas picture at rest.
        if (!moving && !building && (!content || (flatTier && content === 'plan'))) {
          content = flatTier ? townContent(requested, built) : 'plan';
          env.invalidate();
        }
      } catch (error) {
        broken = true;
        console.warn('Live town extras unavailable', error);
        return false;
      }
      return building > 0;
    },
    invalidate() {
      look = undefined;
      rest = undefined;
      // A retargeted layer (a local edit) keeps the tables of the scene it still draws: the upload of the new scene
      // prepares those of its changed pages once (the kept pages keep theirs). Another look drops them (lookNow).
      if (!stale && !coming) unprepare();
      far.ready = false;
      checked = undefined;
    },
    contextLost() {
      drop(false);
    },
    stats: () => stats,
    dispose() {
      disposed = true;
      drop(true);
    },
  };
}
