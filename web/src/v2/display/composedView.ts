import { sceneryMode } from '../../render/roofMode';
/** WebGL2 presentation of the retained scene in overhead and tilted views. */
import { cloudsEnabled } from '../../render/world/cloudPreference';
import type { GroundVeil } from '../../render/world/groundVeil';
import { isUnderdarkBiome } from '../../gen/biomes';
import { styleStack } from '../../render/style/spec';
import { traceStyle } from '../../render/style/trace';
import { cityPaletteLook } from '../../render/style/cityPalette';
import { createLiveCompositor, type LiveCompositor } from '../../render/live/compositor';
import { liveStats, noteLiveUnit } from '../../render/live/liveStats';
import { exportTiledPng, type ExportFrame } from '../../render/live/readback';
import { createWaterLayer } from '../../render/live/waterLayer';
import { createLiveGroundLayer } from '../../render/live/groundLayer';
import { createDirectGroundLayer, type DirectGround } from '../../render/live/directGround';
import { createStampLayer, type StampLayer } from '../../render/live/stampLayer';
import { createLiveTextLayer, tiltedNamesOpacity } from '../../render/live/textLayer';
import { LIVE_LAYER_ORDER, type LiveCityEnv, type LiveGroundOptions, type LiveLayer, type LiveLayerName } from '../../render/live/contract';
import { GpuStageError } from '../../render/gpu/submission';
import { contextGeneration } from '../../render/gpu/context';
import type { LiveCartography } from '../../render/retainedCartography';
import type { ResolvedAppearance } from '../../render/appearanceRecipe';
import { viewRect, type View } from '../../render/view';
import { clampPitch, createCameraPose, groundHit, isFreeEye, isTilted, pixelRay, poseCamera, riseAt } from '../../render/world/camera';
import { createWorldBuildingsLayer, type WorldBuildingsLayer } from '../../render/world/buildingsLayer';
import type { Terrain3dCollisions } from '../../render/world/terrain3dCollisions';
import type { Building3dVisual } from '../../render/urbanBuildingGeometry';
import { TerrainHeights } from '../../render/world/heights';
import { cavernField, cavernSectionHeights, cavernTexelAt, underdarkCavernOf } from '../../render/underdarkCavern';
import { displayTerrainSettings } from '../displayBiome';
import { createWorldTreesLayer, type WorldTreesLayer } from '../../render/world/treesLayer';
import { createWorldBankPlantsLayer } from '../../render/world/bankPlantsLayer';
import { createOpenHousesLayer, type OpenHouseMesh, type OpenHousesLayer } from '../../render/world/openHousesLayer';
import { walkHouses } from '../interiors/walkHouses';
import { createWorldCaveLayer } from '../../render/world/caveLayer';
import { buildingDetailFor, getDisplayQuality, getTreeModelPreference } from '../../render/displayQuality';
import { LIVE_LOOK_QUALITY, liveLookPixelRatio } from '../../render/style/defaults';
import { handheldDevice } from '../../../../rust/bridge/deviceClass';
import { RESTORE_TIMEOUT_MS } from '../../ui/glContextRecovery';
import type { TerrainData } from '../../../../rust/bridge/terrain';
import type { NativeCityMap } from '../nativeCityMap';
import { reportDrawnLabels } from '../drawnLabels';
import type { DisplayParts } from './contract';
import { editedRelief, materialCaveRaster } from './materialInputs';
import { heightPatch } from '../../render/heightPatch';
import type { MapState } from './mapState';
import { SETTLE_MS, type ViewMotion } from './viewMotion';
import { type CaveSection, WorldVolumes } from './worldVolumes';
import { machineDecision, reportMachineCompositor } from '../machineTier';
import { volumeTownBuildings } from '../../render/cityDrawOptions';
import type { LiveCityLayer } from '../../render/city/live/contract';
import { noteDisplayFallback } from '../../render/displayReport';

/** Gallery products may have a different resolution from the compositor's relief grid. */
function sectionMask({ n, data }: { n: number; data: Uint8Array }, side: number): Uint8Array {
  if (n === side) return data;
  const mask = new Uint8Array(side * side);
  const scale = n / side;
  for (let y = 0; y < side; y++) {
    const row = Math.floor((y + 0.5) * scale) * n;
    for (let x = 0; x < side; x++) mask[y * side + x] = data[row + Math.floor((x + 0.5) * scale)];
  }
  return mask;
}

/** Why the composed view waits (`blocked`): the ground layer has no tile yet. Its baking goes on while it waits. */
export const GROUND_WARMING = 'ground warming';
/** Waits before each new try of a refused compositor. */
const COMPOSITOR_RETRY_MS = [5000, 15000, 40000];
/** An export waits this long for a lost WebGL context. */
const EXPORT_CONTEXT_WAIT_MS = 30000;
/** What a CSS pixel of the map shows: the point (map metres), in a tilted view the building volume in front of the
 * ground, and the metres a CSS pixel spans at the depth of what it shows (1 / scale in the top view). */
export interface MapPick {
  x: number;
  y: number;
  building?: Building3dVisual;
  /** The piece under the pixel, of a structure made of several. */
  piece?: Building3dVisual['footprint'][number];
  metresPerPixel: number;
}
const REST_SLICE_MS = 2,
  FURNITURE_MS = 100,
  TILTED_NAMES_REACH = 1.6;
const SURFACE_CSS = 'position:absolute;left:0;top:0;pointer-events:none';
/** The whole map in this many pixels: the view the water raster of a tilted frame is asked for. */

type RestPicture = 'due' | 'live' | 'awaiting';

export class ComposedView {
  private live?: LiveCompositor;
  /** No WebGL2, a software renderer or a layer factory that threw: not composed before this time (Infinity: for good).
   * A refusal is often a moment of GPU trouble (a restarting GPU process refuses new contexts), so the compositor is
   * tried again a few times, further apart. */
  private refusedUntil = 0;
  private refusals = 0;
  private restoreTimer?: ReturnType<typeof setTimeout>;
  private retryTimer?: ReturnType<typeof setTimeout>;
  /** The objects the live layers were made from: a new terrain renderer, cartography or city map gets new layers. */
  private owners: { terrain?: TerrainData; cartography?: LiveCartography; city?: NativeCityMap; text?: boolean; water?: boolean; volumes?: boolean } = {};
  /** The compositor is attached to the map. */
  private onPage = false;
  private stamps?: StampLayer;
  /** Off the page, waiting for the first tile of the ground layer: its baking goes on. */
  private warming = false;
  /** The overlay canvas in the page (the cartography pass may swap the cartography's). */
  private readonly furnitureCanvas = document.createElement('canvas');
  private furnitureDrawn = 0;
  private paintedGroundWoods = false;
  private readonly furnitureAt: View = { cx: NaN, cy: NaN, scale: NaN };
  private cssW = 0;
  private cssH = 0;

  private rest: RestPicture = 'due';
  private awaited?: boolean;
  /** `MapState.paintRevision` the picture at rest was made for. */
  private paintedRevision = -1;

  /** The relief of the terrain on display, for the camera and the draped ground; made again for another terrain or
   * vertical exaggeration. */
  private heights?: { terrain: TerrainData; cave?: Uint8Array; roof: number | undefined; data: Float32Array; section?: CaveSection; relief: TerrainHeights };
  /** Pitch and yaw of the last frame (0, 0: the top view). */
  private pitch = 0;
  private yaw = 0;
  /** A tilted view counts as moving until then, and the timer asks for the frame that says it rests: the motion of
   * the view (viewMotion.ts) follows the centre and the scale only. */
  /** The lens of a picture seen from straight above (View.lens). */
  private lens?: number;
  /** The last frame was a plan view with its trees standing (posed). */
  private standing = false;
  private readonly planPose = createCameraPose();
  private tiltMovingUntil = 0;
  private tiltTimer?: ReturnType<typeof setTimeout>;
  /** What the names of the tilted view were last placed for (`revision`: MapState.paintRevision; -1: not placed). */
  private readonly tiltedNames = { cx: 0, cy: 0, scale: 0, side: 0, revision: -1 };
  private frameNames: readonly string[] = [];

  private readonly cityEnv: LiveCityEnv;
  /** The town layer last handed to the compositor, which the next town map may adopt. */
  private liveCity?: LiveCityLayer;
  /** The town in volume and the trees of the tilted map, for the two volume layers. */
  private readonly volumes: WorldVolumes;
  /** The buildings layer on the compositor, for picking and the selection tint. */
  private buildings?: WorldBuildingsLayer;
  /** The volume id of the selected building (highlightBuilding), kept for a layer made later. */
  private highlighted?: string;
  /** The houses shown with their roof off (openHouses), kept likewise. */
  private open: readonly OpenHouseMesh[] = [];
  private openLayer?: OpenHousesLayer;
  private groundVeil?: GroundVeil;
  private trees?: WorldTreesLayer;
  private groundLayer?: DirectGround;
  /** The request a missing ground layer was last installed again for: once per request, so that a layer failing for
   * good is reported (`failure`) rather than made again every frame. */
  private groundReinstalled?: MapState['request'];
  private displayedClimate?: string;
  private volumeBuildings = false;

  constructor(
    private readonly map: MapState,
    private readonly parts: DisplayParts,
    private readonly element: HTMLElement,
    private readonly motion: ViewMotion,
  ) {
    const { water, town } = parts;
    this.cityEnv = {
      appearance: () => map.resolved!,
      treeZone: () => this.displayedClimate,
      visibility: () => town.shownLayers(),
      water: () => water.streetWater,
      volumeBuildings: () => this.volumeBuildings,
      enclosures: () => (this.volumes.yardsShown() ? this.buildings?.yardCoverage : undefined),
      yardTrees: () => this.trees?.yardCoverage,
      boardwalks: () => (this.shows('buildings') ? this.buildings?.boardwalkCoverage : undefined),
      dugMoats: () => this.volumes.moatsDug(),
      selectedBuilding: () => this.highlighted,
      eraseCanopy: (viewport, width, height) => this.groundLayer?.eraseTownCanopy(viewport, width, height),
      invalidate: map.compose,
    };
    this.volumes = new WorldVolumes(
      map,
      parts,
      () => this.relief(),
      () => this.volumeBuildings,
      () => this.caveSection(),
      // The volumes on screen wait for this composition: at rest it takes whole slices. It was left to the idle periods
      // once the request had its first complete frame and in every tilted view of a style without top-view volumes,
      // and the compositor's slices leave none: the town of a tilt was composed a few milliseconds every 300.
      () => (this.volumeBuildings || this.tilted) && this.motion.phase() === 'resting' && !this.tiltMoving(),
      () => this.backgroundWork(),
    );
  }

  /** The page is hidden (another tab or window in front) on a computer: the preparation of the map goes on, off the
   * animation frames a hidden page no longer gets. A handheld device stops instead (syncWork): hidden there is a dark
   * screen or another app, and the work would only drain the battery. */
  backgroundWork(): boolean {
    return document.hidden && !handheldDevice();
  }
  /** Inside a compositor frame or work slice: a frame request raised now comes from a live layer. */
  inCompositor(): boolean {
    return !!this.live?.busy();
  }
  presentDissolve(): void {
    if (liveStats().dissolving) this.live?.presentDissolve();
  }
  /** The whole-map capture of the ground may stand in for the live ground tiles (composeFrame): it showed the previous ground. */
  relief(): TerrainHeights | undefined {
    const terrain = this.map.native;
    if (!terrain) return undefined;
    const exaggeration = this.map.resolved?.city.exaggeration ?? 1;
    const underdark = isUnderdarkBiome(this.map.world?.options.biome),
      grid = terrain.field ?? { n: terrain.resolution, data: terrain.height },
      cave = underdark ? materialCaveRaster(terrain, this.map.world?.terrain) : undefined;
    // Underdark: the relief is the cave's section model, rock cut at the roof of its chamber.
    const roof = cave ? underdarkCavernOf(this.map.resolved?.composition.recipe).roof : undefined;
    const held = this.heights;
    const kept = held?.terrain === terrain && held.cave === cave?.data && held.roof === roof ? held : undefined;
    if (kept?.relief.exaggeration === exaggeration) return kept.relief;
    // Keep the physical grid and the town sitting on it, including an
    // in-flight publication. Only the displayed heights change with the slider.
    if (kept) {
      kept.relief = kept.relief.atScale(exaggeration);
      return kept.relief;
    }
    const field = !cave || roof === undefined ? undefined : cavernField({ x: 0, y: 0, width: terrain.width, n: grid.n, data: grid.data, cave: sectionMask(cave, grid.n) }, roof);
    const section = field && { field, raw: new TerrainHeights(grid.data, grid.n, terrain.width, -Infinity, 1) };
    const data = field ? cavernSectionHeights(grid.data, field) : grid.data;
    // The sea covers what lies below its level. The Underdark is drawn down to its floors.
    const shore = !underdark && !!terrain.field && !terrain.caveMask.length && !(terrain.field.floor > 0) && (this.map.world?.terrain.seaFraction ?? 0) > 0;
    const physical = new TerrainHeights(data, grid.n, terrain.width, underdark ? -Infinity : 0, 1, shore);
    if (section) physical.solidAt = (x, y) => cavernTexelAt(section.field, x, y, 0) > 0.5;
    const relief = physical.atScale(exaggeration);
    this.heights = { terrain, cave: cave?.data, roof, data, section, relief };
    return relief;
  }
  /** The relief brush moved the ground of the map on screen: the relief in place follows it, so the towns and the trees
   * are not made again for each movement of the pointer. They are when the stroke becomes the map (another terrain). */
  followRelief(from: TerrainData, to: TerrainData): void {
    const held = this.heights,
      data = to.field?.data ?? to.height,
      rect = held?.terrain === from && !held.section ? heightPatch(held.relief.data, data) : undefined;
    if (!held || !rect) return;
    (held.relief.unscaled ?? held.relief).follow(data, rect);
    this.heights = { ...held, terrain: to, data };
  }
  /** The section cut the relief of an Underdark map was made from, and its heights before the cut. */
  private caveSection(): CaveSection | undefined {
    return this.relief() ? this.heights?.section : undefined;
  }
  /** Walking uses the current town scene, independently of visible mesh LOD. */
  walkCollisions(): Terrain3dCollisions | undefined {
    const index = this.map.exportLayers.city !== false ? this.volumes.walkCollisions() : undefined;
    if (index && !index.interiors)
      index.interiors = walkHouses(
        index,
        this.map,
        () => this.openLayer,
        () => this.relief(),
      );
    return index;
  }
  /** The compositor's canvas is in the page. */
  get shown(): boolean {
    return this.onPage;
  }
  /** The last frame was drawn with a tilted camera, or as one (posed). */
  get tilted(): boolean {
    return this.pitch !== 0 || this.yaw !== 0 || !!this.lens || this.standing;
  }
  /** The view as the compositor draws it. With "Always 3D trees", a plan view near enough for modelled trees is a tilted
   * one of pitch 0: the same ground, trees and level of detail before, during and after a tilt. */
  private posed(view: View, h: number): View {
    if (isTilted(view) || !this.trees?.standInPlan(poseCamera(this.planPose, view, h).distance)) return view;
    return { cx: view.cx, cy: view.cy, scale: view.scale, standing: true };
  }

  private get quality() {
    return styleStack(this.map.resolved)?.quality.effective ?? getDisplayQuality();
  }
  private get presentation() {
    return LIVE_LOOK_QUALITY[this.quality];
  }
  private liveRatio(dpr: number): number {
    return liveLookPixelRatio(dpr, this.quality);
  }
  prepare(): LiveCompositor | undefined {
    const map = this.map;
    if (map.webglUnavailable) return undefined;
    if (performance.now() < this.refusedUntil) return this.live;
    let refusal: 'unsupported' | 'refused' | 'software' | undefined;
    const live = (this.live ??= createLiveCompositor({
      invalidate: map.compose,
      quality: getDisplayQuality,
      refineAtRest: () => this.presentation.refineAtRest,
      relief: () => this.relief(),
      mapSize: () => map.world?.mapSize ?? 0,
      overlaysUnderCanopy: frame => this.groundLayer?.overlaysUnderCanopy(frame) ?? false,
      eraseOverlayCanopy: frame => this.groundLayer?.eraseOverlayCanopy(frame),
      restPending: () => this.motion.restOwed || this.rest === 'due' || !!this.awaited,
      visiblePending: () => !!map.request && !map.request.has('visible-complete'),
      backgroundWork: () => !handheldDevice(),
      unavailable: cause => {
        refusal = cause;
      },
    }));
    if (!live) {
      // No WebGL2 and a software renderer are lasting answers. A refused context is often a moment of GPU trouble (a
      // restarting GPU process refuses new contexts): it is tried once more, after the first wait of a refused
      // compositor, before the fallback view takes over for good.
      if (refusal === 'refused' && this.refusals === 0) {
        this.refuse();
        return undefined;
      }
      noteDisplayFallback('2D view: fallback view', refusal === 'software' ? 'software WebGL renderer' : refusal === 'refused' ? 'WebGL2 context refused twice' : 'no WebGL2 support');
      map.webglUnavailable = true;
      reportMachineCompositor(false);
      return undefined;
    }
    return live;
  }

  /** The volumes of a top view that draws them: composed beside the passes, not after them. */
  prepareVolumes(): void {
    if (this.volumeBuildings && !this.tilted) this.volumes.refresh();
  }
  /** Why this frame cannot be composed (undefined: it can). Creates the compositor and its layers on the way. */
  blocked(view: View, w: number, h: number, dpr: number): string | undefined {
    const map = this.map,
      { ground } = this.parts;
    if (this.map.webglUnavailable) return 'no hardware WebGL2';
    if (performance.now() < this.refusedUntil) return 'context lost';
    const r = map.resolved;
    if (!r || !map.world) return 'no map';
    const live = this.prepare();
    if (!live) return 'no hardware WebGL2';
    view = this.posed(view, h);
    if (!live.active()) {
      this.restoreTimer ??= setTimeout(() => {
        this.restoreTimer = undefined;
        if (map.disposed || this.live !== live || live.active()) return;
        this.restartCompositor();
        map.compose();
      }, RESTORE_TIMEOUT_MS);
      return 'context lost';
    }
    clearTimeout(this.restoreTimer);
    this.restoreTimer = undefined;
    if (ground.programError) return 'material preparation failed';
    try {
      this.volumes.setTilted(isTilted(view));
      this.syncLayers(live);
      if (this.volumeBuildings || isTilted(view)) {
        this.buildings?.prepareProgram();
        this.volumes.refresh();
      }
    } catch (error) {
      // A layer factory of another module threw: the map is not composed, rather than failing every frame.
      console.warn('Live compositor: layer setup failed, the map is not composed.', error);
      // The next try starts from a new compositor and new layers.
      this.restartCompositor();
      map.stats.liveError = String(error);
      noteDisplayFallback('2D view: fallback view', `layer setup failed: ${error}`);
      return 'layer setup failed';
    }
    reportMachineCompositor(true);
    if (this.volumeBuildings && !live.hasLayer('buildings')) return 'building meshes unavailable';
    if (!live.hasLayer('ground')) return 'no ground layer';
    // No baked tile covers the view yet and nothing stands in for the ground: a composed frame would show bare paper.
    if (this.groundLayer?.covers(isTilted(view))) return undefined;
    const ratio = this.liveRatio(dpr);
    if (!live.layerReady('ground', view, w, h, ratio)) {
      live.advanceLayer('ground', REST_SLICE_MS);
      if (!live.layerReady('ground', view, w, h, ratio)) return GROUND_WARMING;
    }
    return undefined;
  }

  private restartCompositor(): void {
    this.leave();
    this.dispose();
    this.owners = {};
    this.refuse();
  }

  /** After the simplified view: the next frame starts a compositor from nothing. */
  startAgain(): void {
    this.restartCompositor();
    clearTimeout(this.retryTimer);
    this.refusedUntil = this.refusals = 0;
  }
  /** Notes a refusal and schedules the frame of the next try. */
  private refuse(): void {
    // Never for good: a card that comes back finds the map waiting for it.
    const wait = COMPOSITOR_RETRY_MS[Math.min(this.refusals++, COMPOSITOR_RETRY_MS.length - 1)];
    this.refusedUntil = performance.now() + wait;
    this.retryTimer = setTimeout(this.map.compose, wait + 50);
    reportMachineCompositor(false);
  }
  private syncLayers(live: LiveCompositor): void {
    const gl = live.gl,
      owners = this.owners,
      map = this.map,
      { ground, cartography, town } = this.parts;
    // One ground layer per terrain and renderer: the baked tiles of another terrain must never show under this one (a
    // stale tile is only a fair stand-in for the same terrain in another look).
    // A ground layer the compositor dropped (it threw) is a required layer: installed again for the same terrain, once
    // per request (a new look, a new map) so that a lasting failure is reported instead of retried every frame.
    const groundMissing = !live.hasLayer('ground') && this.groundReinstalled !== map.request;
    // Its tiles away from a brush stroke are still those of the ground, and stand in under it until rebaked.
    if (owners.terrain && map.native && owners.terrain !== map.native && !groundMissing && editedRelief(owners.terrain, map.native)) owners.terrain = map.native;
    if (owners.terrain !== map.native || groundMissing) {
      if (owners.terrain === map.native) this.groundReinstalled = map.request;
      owners.terrain = map.native;
      const options: LiveGroundOptions = {
        renderer: () => ground.groundTiles(),
        mapSize: () => map.world?.mapSize ?? 1,
        paper: () => map.groundPaper,
        terrain: () => this.relief(),
        surveyContours: () => this.parts.contours.surveySource?.(),
        veil: () => this.groundVeil,
        cave: this.volumes.cave,
        night: this.volumes.trees.night,
        clouds: () => cloudsEnabled(map.resolved?.composition.variant),
        requestWork: live.requestWork,
        treeCoverage: () => (this.volumes.trees.shown() ? this.trees?.groundCoverage : undefined),
        townCanopy: () => !!map.resolved?.composition.vegetation.procedural && !cityPaletteLook(map.resolved.city.palette).noCanopyMask,
        invalidate: map.compose,
      };
      // The paper looks draw their top view directly from the world grids; the baked tiles serve the others and tilt.
      live.setLayer('ground', (this.groundLayer = createDirectGroundLayer(gl, options, createLiveGroundLayer(gl, options))));
    }
    if (ground.ownsMaterialStamps) {
      if (!this.stamps) live.setLayer('stamps', (this.stamps = createStampLayer(gl, map.compose)));
      this.stamps.setContent(ground.stampProduct);
    } else if (this.stamps) {
      live.setLayer('stamps', undefined);
      this.stamps = undefined;
    }
    // One text layer for the page: it reads the placement of whichever cartography is current.
    if (!owners.water) {
      owners.water = true;
      live.setLayer(
        'water',
        createWaterLayer(gl, () => (live.hasLayer('overlay') ? this.parts.water.standaloneInk : this.parts.water.ink), map.compose),
      );
    }
    if (!owners.text) {
      owners.text = true;
      live.setLayer(
        'text',
        createLiveTextLayer(gl, {
          placement: () => cartography.renderer?.liveText(),
          terrain: () => this.relief(),
          invalidate: map.compose,
          reportDrawn: ids => {
            this.frameNames = ids;
          },
        }),
      );
    }
    // One pair of volume layers for the page: they read the town and the trees of whichever map is on display.
    if (!map.planarTown && !owners.volumes) {
      owners.volumes = true;
      live.setLayer('buildings', (this.buildings = createWorldBuildingsLayer(gl, this.volumes.buildings)));
      this.buildings.highlight(this.highlighted);
      live.setLayer('open', (this.openLayer = createOpenHousesLayer(gl, { terrain: () => this.relief(), night: () => this.volumes.buildings.appearance().ambience === 'night', opened: ids => this.buildings?.conceal(ids), invalidate: map.compose })));
      this.openLayer.show(this.open);
      const vegetation = { ...this.volumes.trees, treeModel: getTreeModelPreference, detail: () => sceneryMode(buildingDetailFor(getDisplayQuality())), ultra: () => buildingDetailFor(getDisplayQuality()) === 'ultra' };
      live.setLayer('trees', (this.trees = createWorldTreesLayer(gl, vegetation)));
      live.setLayer(
        'banks',
        createWorldBankPlantsLayer(gl, {
          ...vegetation,
          palette: () => this.volumes.bankPalette,
          towns: () => (map.resolved?.city.visible && map.exportLayers.city !== false ? this.parts.town.city?.scenes() : undefined),
          readableGardens: () => !!map.resolved?.city.readableGardens,
        }),
      );
      live.setLayer('cave', createWorldCaveLayer(gl, { cave: this.volumes.cave, terrain: () => this.relief(), invalidate: map.compose }));
    }
    if (owners.cartography !== cartography.renderer) {
      owners.cartography = cartography.renderer;
      live.setLayer(
        'overlay',
        cartography.renderer?.createLiveLayer(
          gl,
          () => this.trees?.grassCoverage,
          () => this.trees?.sheetTreeCoverage,
          frame => this.groundLayer?.crownsOverWater(frame),
        ),
      );
      live.invalidateLayer('text');
    }
    const volumeBuildings = !map.planarTown && !!map.native && machineDecision().tier === 'capable' && volumeTownBuildings(map.resolved);
    map.volumeBuildings = volumeBuildings;
    // Another building tier (city volumes or flat buildings) is a look of the same town: the town layer keeps its meshes
    // and draws the other tier (townLayer.ts planOnly); only other towns make a new layer.
    const newTown = owners.city !== town.city;
    if (newTown || this.volumeBuildings !== volumeBuildings) {
      this.volumeBuildings = volumeBuildings;
      this.rest = 'due';
      owners.city = town.city;
      if (newTown) {
        // A local edit: the new map adopts the layer of the previous one (the same object), which keeps its GPU data
        // and draws the previous towns until the edited scene is uploaded.
        const layer = town.city?.createLiveLayer(gl, this.cityEnv, this.liveCity);
        if (layer && layer === this.liveCity) live.invalidateLayer('city');
        else live.setLayer('city', layer);
        this.liveCity = layer;
      }
    }
  }

  /** The layers read their content keys directly. The drape also follows a change of ground style or climate. */
  contentChanged(before?: ResolvedAppearance): void {
    const live = this.live,
      r = this.map.resolved!;
    // Another map style: the old look leaves the screen as soon as the coarsest tiles of the new one are baked (the
    // first thing baked), and nothing of it is ever drawn with the new one.
    const climate = this.map.settings && this.map.world && displayTerrainSettings(this.map.settings, this.map.world.mapSize).climateZone;
    if (before && (before.styleId !== r.styleId || (this.displayedClimate !== undefined && this.displayedClimate !== climate))) live?.lookChanged();
    this.displayedClimate = climate;
  }

  // --- the page ------------------------------------------------------------------------------------------------------

  private enter(live: LiveCompositor, w: number, h: number): void {
    if (!this.onPage) {
      this.onPage = true;
      this.rest = 'due';
      this.furnitureCanvas.style.cssText = SURFACE_CSS;
      live.canvas.style.visibility = 'visible';
      this.element.prepend(live.canvas);
      this.element.append(this.furnitureCanvas);
      this.syncWork();
    }
    if (w !== this.cssW || h !== this.cssH) {
      this.cssW = w;
      this.cssH = h;
      this.furnitureCanvas.style.width = w + 'px';
      this.furnitureCanvas.style.height = h + 'px';
    }
  }

  leave(): void {
    this.map.volumeBuildings = false;
    if (!this.onPage) return;
    this.onPage = false;
    this.live?.canvas.remove();
    this.furnitureCanvas.remove();
    this.furnitureCanvas.width = this.furnitureCanvas.height = 0;
    this.awaited = undefined;
    this.rest = 'due';
    this.cssW = this.cssH = 0;
    this.pitch = this.yaw = 0;
    this.lens = undefined;
    this.standing = false;
    clearTimeout(this.tiltTimer);
  }
  /** Let the compositor prepare its first material tile before it enters the page. */
  standBy(warming: boolean): void {
    this.warming = warming;
    this.syncWork();
  }
  /** The compositor's preparation runs while it is on screen (or warming) and the terrain renderer's state is still:
   * no tile is baked while the passes change it, nor behind another view. */
  syncWork(): void {
    this.live?.setPaused(this.map.preparing || (handheldDevice() && document.hidden) || !(this.onPage || this.warming));
  }
  styleLayers() {
    return { furniture: this.furnitureCanvas.style.visibility === 'visible', groundWoods: this.paintedGroundWoods };
  }

  /** The next composite can replace the frozen picture once its visible town has been drawn. `volumesComplete` false
   * no longer waits for the building volumes: they keep the replaced town's picture and take the new one block by
   * block (render/world/buildingsLayer.ts). */
  townPresented(view: View, volumesComplete = true): boolean {
    const { tilted } = this,
      stats = liveStats();
    if (volumesComplete && (tilted || this.volumeBuildings) && this.shows('buildings') && (this.volumes.pending() || !this.buildings?.presented())) return false;
    if (!this.liveCity || !this.shows('city')) return true;
    return this.liveCity.presented(tilted) && (tilted ? !!stats.drape?.tiles && !stats.drape.pending : !!stats.layers.city?.ready);
  }

  /** The building volumes the frozen picture waits for are still being made: a composite now would show nothing new. */
  volumesUnderWay(): boolean {
    return (this.tilted || this.volumeBuildings) && this.shows('buildings') && (this.volumes.pending() || (!!this.live?.layerPending('buildings') && !!this.buildings?.awaited()));
  }

  visibleVectorPending(): boolean {
    const stats = liveStats();
    if (!this.live?.active() || this.motion.phase() !== 'resting') return false;
    return (!!stats.pending.overlay && !stats.errors?.overlay) || (this.tilted && !stats.drape?.tiles && !!stats.drape?.pending);
  }

  /** Only work on towns in sight belongs to the navigation indicator. */
  visibleTownPending(frame: { view: View; w: number; h: number }): boolean {
    const map = this.map;
    if (!map.resolved?.city.visible || map.exportLayers.city === false || !this.live?.active()) return false;
    const { view, w, h } = frame;
    const stats = liveStats();
    if (stats.errors?.city || stats.errors?.buildings) return false;
    const volume = (this.tilted || this.volumeBuildings) && this.shows('buildings');
    const pending = volume ? this.volumes.pending() || !!this.live.layerPending('buildings') || !this.buildings?.presented() : !!this.liveCity && (!!this.live.layerPending('city') || !this.liveCity.presented(false));
    if (!pending) return false;
    const rect = viewRect(view, w, h, volume ? Math.max(w, h) / (2 * view.scale) : 0);
    return !!this.parts.town.city?.scenes().some(({ extent }) => extent.minX < rect.maxX && extent.maxX > rect.minX && extent.minY < rect.maxY && extent.maxY > rect.minY);
  }

  // --- frames --------------------------------------------------------------------------------------------------------

  /** One frame of the view. `moved`: the view differs from the previous frame's. */
  draw(view: View, w: number, h: number, dpr: number, moved: boolean, now: number): void {
    const live = this.live!,
      map = this.map;
    this.enter(live, w, h);
    map.dpr = dpr;
    view = this.posed(view, h);
    if (isTilted(view)) {
      this.drawTilted(live, view, w, h, dpr, moved, now);
      return;
    }
    this.pitch = this.yaw = 0;
    this.lens = undefined;
    this.standing = false;
    this.tiltedNames.revision = -1;
    if (this.motion.phase(now) === 'moving') {
      this.rest = 'due';
      this.composeFrame(live, view, w, h, dpr, true, now);
      this.motion.awaitRest(now, moved, this.viewRested);
      return;
    }
    // At rest: the picture at rest when it is due (the view came to rest, the content changed, a stepwise paint
    // progressed, the names were being prepared), else the compositor alone (a ground tile arrived, the page asked
    // for a frame of the same content).
    if (this.rest === 'due' || this.awaited || this.paintedRevision !== map.paintRevision) this.restFrame(live, view, w, h, dpr, now);
    else this.composeFrame(live, view, w, h, dpr, false, now);
  }
  private viewRested = (): void => {
    if (!this.map.disposed && this.map.world) this.map.repaint();
  };
  /** One frame of a tilted camera: the compositor alone, whose terrain shows the water, the overlay and the town
   * plan draped on the relief, with the names standing on it while it rises. The exact canvases are pictures of the top view: none
   * is shown and no picture at rest is made; the next frame of the top view makes its own anew. When the tilted view
   * comes to rest its names are placed. */
  private drawTilted(live: LiveCompositor, view: View, w: number, h: number, dpr: number, moved: boolean, now: number): void {
    const pitch = view.pitch ?? 0,
      yaw = view.yaw ?? 0,
      changed = moved || pitch !== this.pitch || yaw !== this.yaw;
    this.pitch = pitch;
    this.yaw = yaw;
    this.lens = view.lens;
    this.standing = !!view.standing;
    this.rest = 'due';
    // The picture at rest of the top view is not owed here: a layer awaited for it, or an exact paint under way, would
    // keep the page's pending work above 0 for as long as the view stays tilted, and the readiness loop (settled)
    // would ask for a frame at every animation frame.
    this.awaited = undefined;
    this.motion.restDone();
    if (changed) {
      this.tiltMovingUntil = now + SETTLE_MS;
      clearTimeout(this.tiltTimer);
      this.tiltTimer = setTimeout(this.viewRested, SETTLE_MS + 1);
    }
    const moving = now < this.tiltMovingUntil;
    if (!moving) {
      if (!view.indoor) this.placeTiltedNames(view, w, h);
      this.volumes.refresh();
    }
    // The furniture of a plan view follows the content, as its picture at rest does.
    const repaint = !moving && this.paintedRevision !== this.map.paintRevision;
    if (repaint) this.paintedRevision = this.map.paintRevision;
    this.composeFrame(live, view, w, h, dpr, moving, now, repaint);
  }
  /** The names of a tilted view at rest: the placement of the top view of its centre and scale (the names then keep
   * the sizes and the spacing of the map the camera tilts from), over a wider square. Placing for the perspective
   * itself would need the collisions of the projected names; the text layer fades the far ones instead. Placed once
   * per view and content; while the view moves, the names of the last placement follow the terrain. */
  private placeTiltedNames(view: View, w: number, h: number): void {
    // Names the text layer does not show are not placed.
    if (tiltedNamesOpacity(isFreeEye(view) ? 1 : riseAt(clampPitch(view.pitch))) <= 0) {
      this.tiltedNames.revision = -1;
      return;
    }
    const renderer = this.parts.cartography.renderer,
      placed = this.tiltedNames,
      side = TILTED_NAMES_REACH * Math.max(w, h),
      revision = this.map.paintRevision;
    if (!renderer || (placed.cx === view.cx && placed.cy === view.cy && placed.scale === view.scale && placed.side === side && placed.revision === revision)) return;
    placed.cx = view.cx;
    placed.cy = view.cy;
    placed.scale = view.scale;
    placed.side = side;
    placed.revision = revision;
    renderer.placeText({ cx: view.cx, cy: view.cy, scale: view.scale }, side, side);
  }

  /** Draw the layers of the current view. */
  private composeFrame(live: LiveCompositor, view: View, w: number, h: number, dpr: number, moving: boolean, now: number, repaintFurniture = false): void {
    const ratio = this.liveRatio(dpr),
      map = this.map,
      { ground, water } = this.parts;
    live.setPaper(map.groundPaper);
    live.setLayerShown('ground', true);
    live.setLayerShown('water', true);
    live.setLayerShown('overlay', true);
    live.setLayerShown('text', !view.indoor);
    live.setLayerShown('city', map.exportLayers.city !== false || map.exportLayers.streets !== false);
    live.setLayerShown('buildings', map.exportLayers.city !== false);
    this.frameNames = [];
    const drawn = live.draw(view, w, h, ratio, moving);
    // A presented frame ends a series of refusals: a later loss gets every retry again.
    if (drawn) {
      this.refusals = 0;
      reportDrawnLabels(this.frameNames, this.parts.cartography.renderer?.liveText());
    }
    if (traceStyle) this.paintedGroundWoods = ground.ownsPaperWoods();
    // The rivers are in this frame: the vector water raster, or the GPU ground's own once the tiles of the view are baked
    // A coarse tier or a tile of the previous map may omit them.
    if (water.waterShownDue) {
      const stats = liveStats(),
        tiles = stats.layers.ground;
      const owner = water.waterAboveLand() && live.hasLayer('overlay') ? 'overlay' : 'water';
      if (drawn && ((water.ink && live.hasLayer(owner) && !live.layerPending(owner)) || (tiles?.ready && !stats.pending.ground))) water.noteWaterShown();
    }
    this.paintFurniture(view, w, h, dpr, now, moving, repaintFurniture);
  }

  /** Frame, cartouche, legend and scale bar over the live overlay layer, which does not draw them: at most every
   * FURNITURE_MS while the view moves, once per view at rest, and again when the content may have changed (`repaint`). */
  private paintFurniture(view: View, w: number, h: number, dpr: number, now: number, moving: boolean, repaint: boolean): void {
    const canvas = this.furnitureCanvas,
      renderer = this.parts.cartography.renderer,
      hidden = canvas.style.visibility === 'hidden';
    // The furniture belongs to the top view (its scale bar measures nothing in perspective).
    if (!renderer || (isTilted(view) && !view.standing)) {
      if (!hidden) canvas.style.visibility = 'hidden';
      return;
    }
    const pixelW = Math.round(w * dpr),
      pixelH = Math.round(h * dpr),
      at = this.furnitureAt;
    const same = at.cx === view.cx && at.cy === view.cy && at.scale === view.scale && canvas.width === pixelW && canvas.height === pixelH;
    if (hidden) canvas.style.visibility = 'visible';
    else if (!repaint && (same || (moving && now - this.furnitureDrawn < FURNITURE_MS))) return;
    this.furnitureDrawn = now;
    at.cx = view.cx;
    at.cy = view.cy;
    at.scale = view.scale;
    if (canvas.width !== pixelW) canvas.width = pixelW;
    if (canvas.height !== pixelH) canvas.height = pixelH;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pixelW, pixelH);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderer.drawFurniture(ctx, view, w, h);
  }

  // --- the picture at rest -------------------------------------------------------------------------------------------

  private restFrame(live: LiveCompositor, view: View, w: number, h: number, dpr: number, now: number): void {
    const started = performance.now();
    const renderer = this.parts.cartography.renderer;
    this.motion.restDone();
    this.paintedRevision = this.map.paintRevision;
    renderer?.placeText(view, w, h);
    this.composeFrame(live, view, w, h, dpr, false, now, true);
    this.awaited = (['water', 'overlay', 'city', 'text'] as const).some(layer => live.layerPending(layer));
    this.rest = this.awaited ? 'awaiting' : 'live';
    liveStats().rest = { picture: this.rest };
    noteLiveUnit('rest', started);
  }

  // --- picking and captures of a tilted view --------------------------------------------------------------------------

  /** What lies under the CSS pixel (sx, sy) of a tilted view: the building volume in front of the ground there (with
   * the point where the ray meets its box), else the ground point. Every volume stops the ray, a town building or not:
   * a click on a farm roof never selects the ground behind it. Undefined when the pixel shows neither (the sky). CPU
   * only, for a click. */
  pick(view: View, w: number, h: number, sx: number, sy: number): MapPick | undefined {
    const relief = this.relief(),
      pose = poseCamera(createCameraPose(), view, h, relief),
      point: [number, number] = [0, 0],
      ground = groundHit(pose, sx, sy, w, h, relief, point);
    const ray = new Float64Array(3);
    pixelRay(pose, sx, sy, w, h, ray);
    const hit = this.map.exportLayers.city !== false ? this.buildings?.pick(pose.eye, ray, pose.rise, ground, () => true) : undefined;
    // `t` is the depth along the view axis (pixelRay): a CSS pixel there spans t / focal metres across the view.
    if (hit) return { x: pose.eye[0] + ray[0] * hit.t, y: pose.eye[1] + ray[1] * hit.t, building: hit.building, piece: hit.piece, metresPerPixel: hit.t / pose.focal };
    return ground < Infinity ? { x: point[0], y: point[1], metresPerPixel: ground / pose.focal } : undefined;
  }
  /** Tints the volume of the selected building (its volume id; undefined: none). */
  /** A see-through picture over the tilted ground (constructionLayers.ts); undefined: none. */
  setGroundVeil(veil: GroundVeil | undefined): void {
    if (!veil && !this.groundVeil) return;
    this.groundVeil = veil;
    this.map.compose();
  }
  highlightBuilding(id: string | undefined): void {
    this.highlighted = id;
    this.buildings?.highlight(id);
    if (!this.volumeBuildings) this.live?.invalidateLayer('city');
  }
  /** Shows these houses with their roof off, in place of the previous ones. */
  openHouses(houses: readonly OpenHouseMesh[]): void {
    if (!houses.length && !this.open.length) return;
    this.open = houses;
    this.openLayer?.show(houses);
    this.map.compose();
  }
  /** Read the same GPU frame and composite the visible DOM layers above it. */
  readPresented(view: View, w: number, h: number, dpr: number, out: HTMLCanvasElement): boolean {
    const pixels = this.live?.readPresented(this.posed(view, h), w, h, this.liveRatio(dpr));
    if (!pixels) return false;
    out.width = Math.round(w * dpr);
    out.height = Math.round(h * dpr);
    const ctx = out.getContext('2d')!;
    const surface = document.createElement('canvas');
    surface.width = pixels.width;
    surface.height = pixels.height;
    surface.getContext('2d')!.putImageData(pixels, 0, 0);
    ctx.fillStyle = this.map.groundPaper;
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(surface, 0, 0, out.width, out.height);
    surface.width = surface.height = 0;
    for (const layer of this.layerCanvases()) if (layer.width && layer.height) ctx.drawImage(layer, 0, 0, out.width, out.height);
    return true;
  }

  /** Prepare one common label layout and replay bounded regions in the existing compositor context. */
  async exportMap(frame: ExportFrame, groundOnly: boolean): Promise<Blob> {
    const { view, width, height } = frame;
    const { ground, cartography } = this.parts;
    const layers = this.map.exportLayers;
    await ground.materialReady();
    const blockedNow = () => this.blocked(view, Math.min(width, 1024), Math.min(height, 1024), 1);
    let blocked = blockedNow();
    // A lost context comes back on its own (the retries of `refuse`): the export waits for it instead of failing.
    for (const deadline = performance.now() + EXPORT_CONTEXT_WAIT_MS; blocked === 'context lost' && performance.now() < deadline; blocked = blockedNow()) await new Promise<void>(resolve => setTimeout(resolve, 100));
    const live = this.live;
    if (!live || (blocked && blocked !== GROUND_WARMING)) throw new Error(`The WebGL compositor is unavailable for export (${blocked}).`);
    live.setPaused(true);
    live.setPaper(this.map.groundPaper);
    live.setLayerShown('ground', layers.terrain !== false);
    live.setLayerShown('water', layers.water !== false);
    live.setLayerShown('overlay', true);
    live.setLayerShown('stamps', layers.terrain !== false);
    live.setLayerShown('city', layers.city !== false || layers.streets !== false);
    live.setLayerShown('buildings', layers.city !== false);
    live.setLayerShown('text', layers.labels !== false);
    this.map.dpr = 1;
    const renderer = cartography.renderer;
    if (!groundOnly && layers.labels !== false) renderer?.placeText(view, width, height);
    const furniture = !groundOnly && layers.decor !== false && renderer ? document.createElement('canvas') : undefined;
    const ctx = furniture?.getContext('2d');
    try {
      return await exportTiledPng(frame, async (tile, pixels) => {
        if (furniture && ctx && renderer) {
          furniture.width = tile.width;
          furniture.height = tile.height;
          renderer.drawFurniture(ctx, view, width, height, tile);
        }
        const deadline = performance.now() + 120000;
        while (!live.readTile(tile, pixels, { background: layers.background !== false, groundOnly, furniture })) {
          if (performance.now() > deadline) throw new Error('Timed out preparing an export tile.');
          await new Promise<void>(resolve => setTimeout(resolve, 8));
        }
      });
    } finally {
      if (furniture) furniture.width = furniture.height = 0;
      live.finishReadback();
    }
  }

  // --- pending work, failures, style switch, disposal ----------------------------------------------------------------

  /** Why a layer the view shows, or the compositor itself, cannot show the current content (undefined: nothing failed).
   * A layer the page hides, or one that only prepares a tilt in the top view, does not count. */
  failure(): GpuStageError | undefined {
    const live = this.live;
    if (!live) return undefined;
    const vegetation = this.vegetationFailure();
    if (vegetation) return new GpuStageError('inputs', 'trees', vegetation instanceof Error ? vegetation.message : String(vegetation), contextGeneration(live.gl), undefined, undefined, { cause: vegetation });
    for (const name of LIVE_LAYER_ORDER) {
      if (!this.shows(name)) continue;
      const failure = live.failure(name);
      if (failure) return failure;
    }
    return live.failure();
  }
  private shows(name: LiveLayerName): boolean {
    const layers = this.map.exportLayers;
    switch (name) {
      case 'city':
        return layers.city !== false || layers.streets !== false;
      case 'buildings':
        return layers.city !== false && (this.tilted || this.volumeBuildings);
      case 'trees':
      case 'banks':
      case 'cave':
        return this.tilted;
      default:
        return true;
    }
  }

  /** A tilted view still moves, or came to rest less than SETTLE_MS ago (its names and volumes are not placed yet). */
  tiltMoving(now = performance.now()): boolean {
    return now < this.tiltMovingUntil;
  }

  standingTreesDrawn(): boolean {
    return this.tilted && !!liveStats().layers.trees?.drawCalls;
  }

  /** A complete flat root can take over while its finer tiles bake. When standing trees share the same picture,
   * the old fine ground tiles may still carry the previous vegetation, so wait for both representations. */
  vegetationHandoverPending(groundChanged: boolean, treesChanged: boolean, hadStandingTrees: boolean): boolean {
    if (!groundChanged && !treesChanged) return false;
    const treeBlocksPending = this.tilted && !!this.trees?.pendingPresentation();
    const paired = hadStandingTrees || this.standingTreesDrawn() || treeBlocksPending;
    if (!groundChanged && !paired) return false;
    const { ground } = this.parts;
    const stats = liveStats();
    const revision = ground.materialRevision;
    if (ground.programError || ground.forestJob || (revision !== undefined && stats.layers.ground?.presentedRevision !== revision) || this.vegetationFailure()) return true;
    return paired && (!!stats.pending.ground || treeBlocksPending || this.volumes.vegetationPending() || (!!this.live?.failure('trees') && this.volumes.trees.shown()));
  }
  private vegetationFailure(): unknown {
    return this.tilted ? this.volumes.vegetationFailure() : undefined;
  }

  private treePresentationPending(): boolean {
    return !!(this.tilted && this.live?.active() && (this.volumes.vegetationPending() || this.trees?.pendingPresentation()));
  }
  /** Pending work that only concerns the view on screen: the picture at rest, a live layer preparing it, the town paint. */
  pendingViewOnly(): number {
    const visibleVolumes = !!this.volumeBuildings && this.map.exportLayers.city !== false;
    const volumes = Number((this.tilted || visibleVolumes) && this.volumes.pending()) + Number(this.tilted && !!this.live?.layerPending('buildings')) + Number(visibleVolumes && !this.buildings?.presented());
    const forest = this.treePresentationPending();
    // A completed paint job still owes its final presentation frame. Tilted and fallback frames do not use `rest`.
    const picture = !this.tilted && this.live?.active() && this.rest === 'due';
    const stats = liveStats();
    const ground = this.onPage ? this.parts.ground : undefined;
    const revision = ground?.materialRevision;
    const rootPending = revision !== undefined && stats.layers.ground?.presentedRevision !== revision;
    // Tilt composites stamps into the drape, so the flat layer's ready flag stays false.
    const stampsPending = !!ground?.stampProduct && !stats.errors?.stamps && (this.tilted ? !stats.drape?.tiles || stats.drape.pending > 0 : stats.layers.stamps?.ready === false);
    return Number(rootPending) + Number(stampsPending) + Number(this.motion.restOwed) + Number(!!this.awaited) + Number(!!picture) + volumes + Number(forest);
  }
  /** The canvases that hold the picture on screen, for the frozen stand-in of a style switch. The compositor's buffer
   * is not preserved: it can only be copied in the task that drew it, so the frame is drawn again here. */
  frozenSources(): HTMLCanvasElement[] | undefined {
    const shown = this.motion.frame,
      live = this.live;
    if (!this.onPage || !shown || !live?.active()) return undefined;
    // The ground of a new terrain has no tile yet (the view holds its last picture, mapView.ts): a frame drawn now
    // would be bare paper. Nothing is frozen: the canvases stay as they are through the passes.
    const view = this.posed(shown.view, shown.h);
    if (!live.layerReady('ground', view, shown.w, shown.h, this.liveRatio(shown.dpr))) return undefined;
    if (!live.draw(view, shown.w, shown.h, this.liveRatio(shown.dpr), false)) return undefined;
    return [live.canvas, ...this.layerCanvases()];
  }

  private layerCanvases(): HTMLCanvasElement[] {
    return this.furnitureCanvas.style.visibility === 'hidden' ? [] : [this.furnitureCanvas];
  }
  /** After a style switch: the canvases the frozen stand-in hid come back as they were (the previous map) until the
   * next frame makes the picture at rest again. */
  thaw(): void {
    if (this.onPage && this.live) {
      this.live.canvas.style.visibility = 'visible';
    }
    this.rest = 'due';
    this.syncWork();
  }
  dispose(): void {
    clearTimeout(this.tiltTimer);
    clearTimeout(this.restoreTimer);
    clearTimeout(this.retryTimer);
    this.restoreTimer = this.retryTimer = undefined;
    if (this.live) {
      this.parts.contours.releaseLiveInk(this.live.gl);
      this.live.dispose();
    }
    this.live = undefined;
    this.buildings = undefined;
    this.trees = undefined;
    this.stamps = undefined;
  }
}
