/** Owns the retained V2 display products, compositor, and readback. */
import type { TerrainData } from '../../../rust/bridge/terrain';
import { RenderReadiness } from '../render/renderReadiness';
import { liveStats, noteLiveUnit } from '../render/live/liveStats';
import { getDisplayQuality } from '../render/displayQuality';
import type { StyleReportInput } from '../render/style/report';
import type { World } from '../gen/types';
import type { V2Settings } from './contracts';
import type { ResolvedAppearance } from '../render/appearanceRecipe';
import type { View } from '../render/view';
import { isTilted } from '../render/world/camera';
import { fmgRoadInk } from './fmgRoadInk';
import { createFmgMapFrame } from './fmgMapFrame';
import type { WorldRelief } from '../render/world/contract';
import type { Terrain3dCollisions } from '../render/world/terrain3dCollisions';
import type { ExportLayers } from '../render/exportLayers';
import { ResourceCache } from './passes/pass';
import type { ResourceSource } from './resourceLayer';
import { AppearancePasses } from './display/appearance';
import { CartographyProducts } from './display/cartographyProducts';
import { ContourInk } from './display/contours';
import type { ExportFrame } from '../render/live/readback';
import { GroundProducts } from './display/groundProducts';
import { MapState } from './display/mapState';
import { MapView } from './display/mapView';
import { renderScene } from './renderScene';
import type { MapPick } from './display/composedView';
import { Miniature } from './display/miniature';
import { DisplayReadiness, frameProblems, nextFrame, type FrameState } from './display/readiness';
import { TownProducts } from './display/townProducts';
import { WaterProducts } from './display/waterProducts';
import { noteNamesOnlyUpdate } from './drawnLabels';
import { canvasPng } from '../ui/canvasExport';

/** What draws the map now: the 2D ground (GPU backend or CPU raster), the view in charge and the tilted view. */
export interface MapDisplayReport {
  ground: 'webgl2' | 'cpu' | 'none';
  view: 'compositor-webgl2' | 'fallback-canvas' | 'none';
  /** The tilted camera is drawn by the compositor only; under the fallback view the camera stays the top view. */
  tilt: 'compositor-webgl2' | 'unavailable';
  /** `compositor`, `holding: <why>`, or why the fallback view drew the last frame. */
  live?: string;
  liveError?: string;
  style?: string;
  /** The look's ground programs are still compiling. */
  compiling: boolean;
  programError?: string;
}

export class MapRenderer {
  private readonly map: MapState;
  /** The products of set(), each built here and handed to the others through its read-only contract. */
  private readonly products: { ground: GroundProducts; water: WaterProducts; contours: ContourInk; cartography: CartographyProducts; town: TownProducts };
  private readonly appearance: AppearancePasses;
  private readonly readiness: DisplayReadiness;
  private readonly view: MapView;
  private readonly miniature: Miniature;
  private lastReadback?: StyleReportInput['readback'];
  /** The render request whose visible towns were last drawn whole. */
  private townShown?: number;
  private fmgFrame?: ReturnType<typeof createFmgMapFrame>;
  private fmgFrameWorld?: World;
  private fmgFrameRoadsVisible?: boolean;

  constructor(invalidate: () => void) {
    // The products tell the view what it retains of them (the events below); the view is built last, from the
    // complete set, so they reach it through `this`.
    // The page draws on its animation frames; a hidden one gets none, and the view draws the frame itself (MapView.frameRequested).
    const notify = (): void => {
      invalidate();
      this.view?.frameRequested();
    };
    const map = (this.map = new MapState(notify, { cache: new ResourceCache() }, true, () => this.view.inCompositor()));
    const contours = new ContourInk(map);
    const ground = new GroundProducts(map);
    const water = new WaterProducts(map, { ground });
    // The town paints the urban semantics of the cartography, which draws the names of the towns: one of the two
    // reads the other lazily.
    const town: TownProducts = new TownProducts(map);
    const cartography = new CartographyProducts(map, { ground, water, contours, town });
    const parts = (this.products = { ground, water, contours, cartography, town });
    this.appearance = new AppearancePasses(map, { ground, water, cartography, town });
    this.readiness = new DisplayReadiness(map, parts, () => this.view);
    this.view = new MapView(map, parts, this.readiness);
    this.miniature = new Miniature(map, parts, this.view, () => this.readiness.pendingWork());
  }

  /** The page element of the 2D view. */
  get element(): HTMLDivElement {
    return this.view.element;
  }
  /** The view fell back to its simplified drawing for the rest of the session. */
  get webglUnavailable(): boolean {
    return this.map.webglUnavailable;
  }
  get stats(): Record<string, unknown> {
    return this.map.stats;
  }
  /** True while `invalidate` only asks for a new frame of the same content (the miniature of the page stays valid). */
  get redrawOnly(): boolean {
    return this.map.redrawOnly;
  }
  get requestId(): number | undefined {
    return this.map.request?.id;
  }
  /** Resource payload provider (StudioClient): fetched lazily, only when a resource diagnostic is shown. */
  set resourceSource(source: ResourceSource | undefined) {
    this.map.resourceSource = source;
  }
  usePlanarTown(): void {
    this.map.planarTown = true;
  }
  set townStreetFilter(filter: TownProducts['streetFilter']) {
    this.products.town.streetFilter = filter;
  }
  /** Bytes held by the dormant cartography renderers of other looks. */
  /** The relief of the map on screen: the viewer zooms towards the terrain point under the cursor when tilted. */
  relief(): WorldRelief | undefined {
    return this.view.relief();
  }
  walkCollisions(): Terrain3dCollisions | undefined {
    return this.view.walkCollisions();
  }
  retainedBytes(): number {
    return this.products.cartography.retainedBytes();
  }

  // --- appearance ----------------------------------------------------------------------------------------------------
  set(world: World, settings: V2Settings, r: ResolvedAppearance, layers: Partial<ExportLayers> = {}, request = new RenderReadiness(r.target === 'export' ? 'capture' : '2d')): Promise<void> {
    return this.appearance.apply(world, settings, r, layers, request, this.view);
  }

  /** Shows the relief of a brush stroke in progress (sculpt/session.ts) on the map on screen: the ground alone, top view and
   * tilted. The roads, the towns, the contours and the trees follow when the stroke becomes the map, through set(). False
   * while an appearance is being applied, or when the display cannot follow: the ground then waits for set() too. */
  followRelief(terrain: TerrainData): boolean {
    const map = this.map,
      from = map.native;
    if (map.preparing || map.disposed || map.webglUnavailable || !from) return false;
    if (from === terrain) return true;
    map.native = terrain;
    if (!this.products.ground.followRelief(from, terrain)) {
      map.native = from;
      return false;
    }
    this.view.followRelief(from, terrain);
    map.compose();
    return true;
  }

  /** The last relief given to `followRelief` is on screen: another one asked for before would restart its preparation. */
  get reliefPresented(): boolean {
    return this.products.ground.presented;
  }

  /** Names alone changed on the map shown (same geometry, `world` differs only by `names`): the cartography takes the new
   * labels and the next rest frame, top or tilted, places them for the live text layer. No pass, tile or layer is
   * invalidated. False while an appearance is being applied or when no renderer shows this map: call set() instead. */
  updateNames(world: World): boolean {
    const shown = this.map.world;
    if (this.map.preparing || this.map.disposed || !shown || shown.mapSize !== world.mapSize || shown.seed !== world.seed || shown.terrain !== world.terrain) return false;
    if (!this.products.cartography.updateNames(world)) return false;
    this.map.world = world;
    if (this.fmgFrameWorld === shown) this.fmgFrameWorld = world;
    this.map.stats.namesRevision = Number(this.map.stats.namesRevision ?? 0) + 1;
    noteNamesOnlyUpdate();
    // The picture at rest is due again: it places the names (restFrame / placeTiltedNames read paintRevision).
    this.map.repaint();
    return true;
  }

  // --- the view on screen --------------------------------------------------------------------------------------------
  /** The relief of a first map, while its picture is prepared. */
  showRelief(world: World, view: View, w: number, h: number): void {
    this.view.showRelief(renderScene(world).terrain, view, w, h);
  }
  drawLive(view: View, w: number, h: number, dpr: number): void {
    // A picture in the making draws its own frames (exportStanding).
    if (this.posing) return;
    this.screen = [w, h, dpr];
    this.view.draw(view, w, h, dpr);
    const world = this.map.world;
    if (this.map.planarTown || !world?.stats['fmg.preview'] || isTilted(view)) {
      this.fmgFrame?.hide();
      return;
    }
    const frame = (this.fmgFrame ??= createFmgMapFrame(this.element));
    const roadsVisible = this.map.exportLayers.roads !== false;
    if (world !== this.fmgFrameWorld || roadsVisible !== this.fmgFrameRoadsVisible) {
      frame.set(world.mapSize, roadsVisible ? fmgRoadInk(world, this.map.scene?.cities.flatMap(city => city.layouts) ?? []) : undefined);
      this.fmgFrameWorld = world;
      this.fmgFrameRoadsVisible = roadsVisible;
    }
    frame.draw(view, w, h, world.mapSize);
  }
  /** The whole task of a frame of the page, for the journal of slow units (LiveStats.slow). */
  noteFrame(since: number): void {
    noteLiveUnit('frame', since);
  }
  /** True when the last miniature had its map content and no work was pending: otherwise it must be drawn again. */
  get miniComplete(): boolean {
    return this.miniature.complete;
  }
  drawMini(size: number): HTMLCanvasElement {
    return this.miniature.draw(size);
  }

  // --- readiness -----------------------------------------------------------------------------------------------------
  /** Display work still owed to the map on screen; 0 once it is complete. */
  pendingWork(): number {
    return this.readiness.pendingWork();
  }
  initialBakePending(): boolean {
    return this.readiness.initialBakePending();
  }
  viewActivity(): 'drawing' | 'town' | 'view' | 'idle' {
    if (this.map.preparing) return 'drawing';
    const request = this.map.request?.id,
      town = this.view.visibleTownPending(),
      held = this.view.viewportHeld();
    if (!town && !held) this.townShown = request;
    // The progress of a change lasts until its houses are in sight, not until the first picture that lacks them. Later, the
    // houses a camera move brings in are only a detail of the view.
    const activity = held || (town && this.townShown !== request) ? 'drawing' : town ? 'town' : this.readiness.initialBakePending() || this.view.visibleVectorPending() ? 'view' : 'idle';
    return activity !== 'idle' && this.readiness.failure() ? 'idle' : activity;
  }
  /** Resolves once the progressive updates (woods after a town build) are on screen. */
  settled(signal?: AbortSignal): Promise<void> {
    return this.readiness.settled(signal);
  }
  /** Resolves once everything the view shows is on screen: what only prepares a tilt or a closer view may still be owed.
   * Rejects with the failure of the display. */
  async covered(): Promise<void> {
    const { map } = this;
    while (!map.disposed) {
      const failure = this.readiness.failure();
      if (failure) throw failure;
      if (map.webglUnavailable || (map.request?.has('first-covered-frame') && this.viewActivity() === 'idle')) return;
      await nextFrame();
    }
  }
  /** The last frame on screen (the "frame drawn" signal of the test API): read-only. */
  frameState(): FrameState {
    return this.readiness.frameState();
  }
  /** The backends in use and why (the display report of the test API and `?debug=display`): read-only. */
  displayReport(): MapDisplayReport {
    const map = this.map,
      ground = this.products.ground,
      frame = this.view.drawnFrame(),
      error = ground.programError;
    return {
      ground: frame?.presenter === 'composed' ? 'webgl2' : frame?.presenter === 'fallback' ? 'cpu' : 'none',
      view: frame?.presenter === 'composed' ? 'compositor-webgl2' : frame?.presenter === 'fallback' ? 'fallback-canvas' : 'none',
      tilt: frame?.presenter === 'composed' ? 'compositor-webgl2' : 'unavailable',
      ...(typeof map.stats.live === 'string' ? { live: map.stats.live } : {}),
      ...(map.stats.liveError ? { liveError: String(map.stats.liveError) } : {}),
      ...(map.stats.style ? { style: String(map.stats.style) } : {}),
      compiling: !!ground.programWork,
      ...(error ? { programError: error instanceof Error ? error.message : String(error) } : {}),
    };
  }
  /** Existing frame evidence for the on-demand style diagnostics. */
  styleReportInput(): StyleReportInput {
    const { ground, water } = this.products;
    const presentation = this.view.stylePresentation();
    const frame = this.view.drawnFrame();
    const tiles = presentation.presenter === 'composed' && frame?.presenter === 'composed' ? liveStats().layers.ground : undefined;
    const revision = presentation.presenter === 'none' ? undefined : ground.materialPresentedRevision;
    const pending = ground.ownsMaterialGround && (revision !== ground.materialRevision || !!tiles?.materialPending);
    const material = ground.ownsMaterialGround ? { producer: ground.materialBackend, presentedRevision: revision, ...(pending ? { cacheStatus: 'pending' as const } : {}) } : undefined;
    return { presentedLook: this.map.resolved, presentation, tier: getDisplayQuality(), view: frame?.view, request: this.map.request?.id, presentedRequest: frame?.request, material, waterRegime: water.regime, readback: this.lastReadback };
  }

  // --- readback ------------------------------------------------------------------------------------------------------
  snapshot(): HTMLCanvasElement | undefined {
    return this.view.snapshot();
  }
  /** Use the display's products and context, keeping the visible map in place until its appearance is restored. */
  async exportMap(world: World, settings: V2Settings, appearance: ResolvedAppearance, layers: Partial<ExportLayers>, frame: ExportFrame, groundOnly: boolean): Promise<Blob> {
    const map = this.map;
    const previous = { world: map.world, settings: map.settings, appearance: map.resolved, layers: map.exportLayers, request: map.request, dpr: map.dpr };
    const capture = new RenderReadiness('capture');
    const started = performance.now();
    this.view.beginReadback();
    try {
      await this.set(world, settings, appearance, layers, capture);
      const png = await this.view.exportMap(frame, groundOnly);
      capture.mark('capture-complete');
      this.lastReadback = { output: groundOnly ? 'ground' : 'map', width: frame.width, height: frame.height, request: capture.id, ms: performance.now() - started };
      return png;
    } finally {
      try {
        if (previous.world && previous.settings && previous.appearance && !map.disposed) await this.set(previous.world, previous.settings, previous.appearance, previous.layers, previous.request);
      } finally {
        map.dpr = previous.dpr;
        this.view.endReadback();
      }
    }
  }
  private posing = false;
  /** Size (CSS pixels) and pixel ratio of the last frame on screen. */
  private screen: [number, number, number] = [1024, 768, 1];
  /** The frame seen from straight above its middle through a lens of `field` radians: the ground stays a plan at one
   * scale, the buildings lean outwards and show their walls. Drawn by the view on screen, whose camera then comes back. */
  async exportStanding(world: World, settings: V2Settings, appearance: ResolvedAppearance, layers: Partial<ExportLayers>, frame: ExportFrame, field: number): Promise<Blob> {
    const map = this.map,
      previous = { world: map.world, settings: map.settings, appearance: map.resolved, layers: map.exportLayers, request: map.request },
      picture: View = { ...frame.view, lens: field },
      canvas = document.createElement('canvas');
    const [w, h, dpr] = this.screen,
      plan: View = { ...frame.view, scale: frame.view.scale * Math.min(w / frame.width, h / frame.height) };
    let posed = plan;
    // The viewer waits while a picture is made: the frames that load the tiles and the volumes are drawn from here.
    let ticker = 0;
    const tick = (): void => {
      this.view.draw(posed, w, h, dpr);
      ticker = requestAnimationFrame(tick);
    };
    this.posing = true;
    try {
      tick();
      await this.set(world, settings, appearance, layers, new RenderReadiness('capture'));
      await this.settleReadback(() => posed);
      // The look is complete on the plan: only what stands is still to come.
      posed = { ...plan, lens: field };
      await this.settleReadback(() => posed);
      const signal = AbortSignal.timeout(20000);
      while (!this.view.readView(picture, frame.width, frame.height, canvas)) {
        await nextFrame(signal);
      }
      return await canvasPng(canvas);
    } finally {
      cancelAnimationFrame(ticker);
      this.posing = false;
      canvas.width = canvas.height = 0;
      if (previous.world && previous.settings && previous.appearance && !map.disposed) await this.set(previous.world, previous.settings, previous.appearance, previous.layers, previous.request);
    }
  }
  /** The settled frame of the view on screen, held in place for a screenshot. False: not readable in this frame (GPU
   * work still in flight), ask again on a later one. */
  prepareCapture(): boolean {
    if (this.readiness.pendingWork()) throw new Error('HD loading… Wait for the renderer before capturing.');
    if (this.products.ground.programError) throw this.products.ground.programError;
    if (!this.view.prepareCapture()) return false;
    const capture = new RenderReadiness('capture');
    capture.mark('programs-ready');
    capture.mark('capture-complete');
    return true;
  }
  /** The settled view on screen as a picture. */
  captureView(): HTMLCanvasElement | undefined {
    const started = performance.now();
    const image = this.view.captureView();
    if (image) this.lastReadback = { output: 'view', width: image.width, height: image.height, request: this.requestId, ms: performance.now() - started };
    return image;
  }
  async settleReadback(view: () => View): Promise<void> {
    const signal = AbortSignal.timeout(60000);
    await this.settled(signal);
    while (!this.map.disposed) {
      const state = this.frameState();
      if (state.programError) throw new Error(state.programError);
      if (state.frame?.presenter === 'fallback') throw new Error('The WebGL compositor is unavailable for capture.');
      if (!frameProblems(state, { view: view(), request: this.requestId }).length) return;
      await nextFrame(signal);
    }
  }
  /** The ground point under a CSS pixel of `view`, and in a tilted view the building volume in front of it. */
  pick(view: View, w: number, h: number, sx: number, sy: number): MapPick | undefined {
    return this.view.pick(view, w, h, sx, sy);
  }
  /** Tints the volume of the selected building in the tilted view (its volume id; undefined: none). */
  setGroundVeil(veil: import('../render/world/groundVeil').GroundVeil | undefined): void {
    this.view.setGroundVeil(veil);
  }
  openHouses(houses: readonly import('../render/world/openHousesLayer').OpenHouseMesh[]): void {
    this.view.openHouses(houses);
  }
  highlightBuilding(id: string | undefined): void {
    this.view.highlightBuilding(id);
  }

  dispose(): void {
    const map = this.map,
      { ground, cartography, town, contours } = this.products;
    map.disposed = true;
    this.view.dispose();
    cartography.dispose();
    contours.dispose();
    town.dispose();
    ground.dispose();
    if (map.ownsShared) map.shared.cache.clear();
    map.world = undefined;
  }
}
