/**
 * The 2D map display of the V2: the object the page (v2/client.ts) talks to. It imports no generation entry point:
 * it shows retained products only.
 *
 * It builds the parts of the display and delegates to them (v2/display/, shared types in display/contract.ts):
 *
 *   mapState.ts            the map on display (world, settings, appearance) and the page's frame hook
 *   appearance.ts          set(): the appearance passes, which make the products below
 *   groundProducts.ts      terrain renderer or CPU raster, forest, programs, whole-map ground capture
 *   waterProducts.ts       GPU water textures, vector water raster
 *   contours.ts            contour lines inked on the overlay
 *   cartographyProducts.ts overlay renderer, semantic land use, export overlays
 *   townProducts.ts        native city map and the paint of the exact town renderer
 *   mapView.ts             the view on screen: motion, style-switch stand-in, capture frame
 *     composedView.ts        the live compositor, moving and at rest (the display path)
 *     fallback/              the view when the compositor cannot draw it
 *   exactFrame.ts          fallback view painting
 *   miniature.ts           the miniature of the page
 *   readiness.ts           pending work and readiness marks
 */
import { RenderReadiness } from '../render/renderReadiness';
import { liveStats, noteLiveUnit } from '../render/live/liveStats';
import { getDisplayQuality } from '../render/displayQuality';
import type { StyleReportInput } from '../render/style/report';
import type { MaterialRasterContext } from '../../../rust/bridge/terrainMaterialContext';
import type { World } from '../gen/types';
import type { V2Settings } from './contracts';
import type { ResolvedAppearance } from '../render/appearanceRecipe';
import type { View } from '../render/view';
import type { WorldRelief } from '../render/world/contract';
import type { Terrain3dCollisions } from '../render/world/terrain3dCollisions';
import type { ExportLayers } from '../render/exportLayers';
import { ResourceCache } from './passes/pass';
import type { ResourceSource } from './resourceLayer';
import { AppearancePasses } from './display/appearance';
import { CartographyProducts } from './display/cartographyProducts';
import { ContourInk } from './display/contours';
import type { SharedPassResources } from './display/contract';
import { ExactFrame } from './display/exactFrame';
import type { ExportFrame } from '../render/live/readback';
import { GroundProducts } from './display/groundProducts';
import { MapState } from './display/mapState';
import { MapView } from './display/mapView';
import type { MapPick } from './display/composedView';
import { Miniature } from './display/miniature';
import { DisplayReadiness, frameProblems, nextFrame, type FrameState } from './display/readiness';
import { TownProducts } from './display/townProducts';
import { WaterProducts } from './display/waterProducts';
import { terrainRendererBackend, terrainRendererCanvas } from '../ui/terrainRenderer';
import type { NativeCityMapStats } from './nativeCityMap';

/** What draws the map now: the 2D ground (GPU backend or CPU raster), the view in charge and the tilted view. */
export interface MapDisplayReport {
  ground: 'webgpu' | 'webgl2' | 'cpu' | 'none';
  view: 'compositor-webgl2' | 'fallback-canvas' | 'none';
  /** The tilted camera is drawn by the compositor only; under the fallback view the camera stays the top view. */
  tilt: 'compositor-webgl2' | 'unavailable';
  /** `compositor`, `holding: <why>`, or why the fallback view drew the last frame. */
  live?: string;
  groundFallback?: string;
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

  /** `invalidate`: asks the page for an animation frame. `rasterOnly`: never the GPU ground. `materialContext` and
   * `shared`: the page renderer's, for an export renderer that reuses its products. */
  constructor(invalidate: () => void, rasterOnly = false, materialContext?: MaterialRasterContext, shared?: SharedPassResources) {
    // The products tell the view what it retains of them (the events below); the view is built last, from the
    // complete set, so they reach it through `this`.
    const map = (this.map = new MapState(invalidate, shared ?? { cache: new ResourceCache() }, !shared, () => this.view.inCompositor()));
    const contours = new ContourInk(map, () => this.view.contoursChanged());
    const ground = new GroundProducts(map, () => this.view.groundCaptureDropped(), rasterOnly, materialContext);
    const water = new WaterProducts(map, { ground });
    // The town paints the urban semantics of the cartography, which draws the names of the towns: one of the two
    // reads the other lazily.
    const town: TownProducts = new TownProducts(map, { water }, () => cartography.semantic);
    const cartography = new CartographyProducts(map, { ground, water, contours, town });
    const parts = (this.products = { ground, water, contours, cartography, town });
    this.appearance = new AppearancePasses(map, { ground, water, cartography, town });
    this.readiness = new DisplayReadiness(map, parts, () => this.view);
    this.view = new MapView(map, parts, new ExactFrame(map, parts), this.readiness);
    this.miniature = new Miniature(map, parts, this.view, () => this.readiness.pendingWork());
  }

  /** The page element of the 2D view. */
  get element(): HTMLDivElement {
    return this.view.element;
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
  useCanvasFastSatellite(): void {
    this.map.canvasFastSatellite = true;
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

  // --- the view on screen --------------------------------------------------------------------------------------------
  drawLive(view: View, w: number, h: number, dpr: number): void {
    this.view.draw(view, w, h, dpr);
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
  /** Resolves once the progressive updates (woods after a town build) are on screen. */
  settled(signal?: AbortSignal): Promise<void> {
    return this.readiness.settled(signal);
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
      ground: !map.resolved ? 'none' : ground.ownsMaterialGround && frame?.presenter === 'composed' ? 'webgl2' : ground.gpuActive ? (map.stats.terrainBackend === 'webgpu' ? 'webgpu' : 'webgl2') : 'cpu',
      view: frame?.presenter === 'composed' ? 'compositor-webgl2' : frame?.presenter === 'fallback' ? 'fallback-canvas' : 'none',
      tilt: frame?.presenter === 'composed' ? 'compositor-webgl2' : 'unavailable',
      ...(typeof map.stats.live === 'string' ? { live: map.stats.live } : {}),
      ...(map.stats.gpuFallback ? { groundFallback: String(map.stats.gpuFallback) } : {}),
      ...(map.stats.liveError ? { liveError: String(map.stats.liveError) } : {}),
      ...(map.stats.style ? { style: String(map.stats.style) } : {}),
      compiling: !!ground.programWork,
      ...(error ? { programError: error instanceof Error ? error.message : String(error) } : {}),
    };
  }
  /** Existing frame evidence for the on-demand style diagnostics. */
  styleReportInput(): StyleReportInput {
    const { ground, water, cartography } = this.products;
    const gpu = ground.gpuActive ? ground.gpu : undefined;
    const groundBackend = gpu ? (terrainRendererBackend(gpu) === 'webgpu' ? 'webgpu' : 'webgl2') : 'cpu';
    const canvas = gpu && terrainRendererCanvas(gpu, ground.gpuCanvas);
    const presentation = this.view.stylePresentation();
    const frame = this.view.drawnFrame();
    const tiles = presentation.presenter === 'composed' && frame?.presenter === 'composed' ? liveStats().layers.ground : undefined;
    const revision = presentation.presenter === 'none' ? undefined : ground.materialPresentedRevision;
    const pending = ground.ownsMaterialGround && (revision !== ground.materialRevision || !!tiles?.materialPending);
    const evidence = revision !== undefined ? ground.materialEvidence(revision) : undefined;
    const cacheStatus: NonNullable<StyleReportInput['material']>['cacheStatus'] = tiles?.materialProducerTiles ? 'producer' : tiles?.materialDiskTiles ? 'disk' : tiles?.materialMemoryTiles ? 'memory' : (evidence?.rootSource ?? (pending ? 'pending' : undefined));
    const material = ground.ownsMaterialGround || evidence ? { producer: evidence?.producer ?? ground.materialBackend, presentedRevision: revision, cacheStatus, timings: evidence?.timings } : undefined;
    const groundProgram = canvas?.dataset.mapVariantReady === '1' ? canvas.dataset.mapVariant : undefined;
    return {
      presentedLook: this.map.resolved,
      presentation,
      tier: getDisplayQuality(),
      view: frame?.view,
      request: this.map.request?.id,
      presentedRequest: frame?.request,
      material,
      groundBackend,
      groundProgram,
      groundDrawMs: presentation.presenter === 'fallback' ? gpu?.drawMs : undefined,
      waterRegime: water.regime,
      overlay: cartography.renderer?.lastStats(),
      city: this.map.stats.city as NativeCityMapStats | undefined,
      readback: this.lastReadback,
    };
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
  /** The settled frame of the view on screen, held in place for a screenshot. */
  prepareCapture(): void {
    if (this.readiness.pendingWork()) throw new Error('HD loading… Wait for the renderer before capturing.');
    if (this.products.ground.programError) throw this.products.ground.programError;
    const capture = new RenderReadiness('capture');
    capture.mark('programs-ready');
    this.view.prepareCapture();
    capture.mark('capture-complete');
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
