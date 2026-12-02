/** WebGL2 presentation of the retained ground, water, map, town and text layers. */
import { reportMachineFrame } from '../../v2/machineTier';
import { contextBudget, gpuContext } from '../gpu/context';
import { IdleErrorRead } from '../gpu/glErrors';
import { vectorSubmission } from '../gpu/liveRasterizer';
import { deleteFence, GpuStageError, insertFence, pollFence, type GpuFence } from '../gpu/submission';
import { LIVE_CONTEXT_ATTRIBUTES, LIVE_LAYER_ORDER, forgetLiveState, resetLiveState, type LiveFrame, type LiveLayer, type LiveLayerName, type LiveLayerState, type LiveLayerStats } from './contract';
import { createGpuTimer } from './gpuTimer';
import { createIsolatedGroup, groupBounds, type GroupBounds, type GroupTarget } from './isolatedGroup';
import { liveStats, noteLiveUnit, pushSample } from './liveStats';
import type { LiveOverlayLayer } from './overlayLayer';
import { createRasterQuad, uploadFurniture, type RasterQuad } from './rasterQuad';
import { SOFTWARE_GL } from '../softwareGl';
import type { View } from '../view';
import { createFrameCamera, frameCamera, isTilted, topViewMapping } from '../world/camera';
import type { DrapeSource, WorldRelief } from '../world/contract';
import { traceStyle } from '../style/trace';
import { MapDrape } from '../world/mapDrape';
import { noteDisplayFallback, noteDisplayLoss, noteDisplayRenderer } from '../displayReport';
import { readFramePixels, type ExportTile } from './readback';
import { parseColor } from '../gpu/colors';

const PACE_MIN_GAP_MS = 4;
const paceHolds = (gap: number, best: number): boolean => gap <= Math.max(best, PACE_MIN_GAP_MS) * 1.4 + 1;
/**
 * Work budget of the ground behind the display's pace: one tile (about 0.4 ms of CPU, and a 576 px square of the ground
 * shader on the GPU) on full quality, so that the edge a pan uncovers reaches its wanted tier during the pan; the
 * display without tiles drew the ground of the whole view every frame, at many times that cost. On light quality
 * (slow hardware) the ground waits for the pace or for the rest.
 */
const groundBudgetBehindPace = (quality: 'full' | 'light'): number => (quality === 'full' ? 0.5 : 0);

const WORK_MOVING_MS = 3,
  WORK_REST_MS = 8,
  WORK_VISIBLE_MS = 14;
/** Share of a work slice the ground may take while another layer still has work (it is first and would starve them). */
const GROUND_SHARE = 0.6;
const PAN_WORK_ORDER: readonly LiveLayerName[] = ['overlay', ...LIVE_LAYER_ORDER.filter(name => name !== 'overlay')];
const TILT_WORK_ORDER: readonly LiveLayerName[] = ['trees', ...LIVE_LAYER_ORDER.filter(name => name !== 'trees')];
/** Ignore presentation intervals that span a pause between gestures. */
const GESTURE_MS = 120;

const WORK_UNIT: Record<LiveLayerName, string> = { ground: 'work:ground', water: 'work:water', overlay: 'work:overlay', stamps: 'work:stamps', city: 'work:city', buildings: 'work:buildings', trees: 'work:trees', banks: 'work:banks', cave: 'work:cave', text: 'work:text' };
const DRAW_UNIT: Record<LiveLayerName, string> = { ground: 'draw:ground', water: 'draw:water', overlay: 'draw:overlay', stamps: 'draw:stamps', city: 'draw:city', buildings: 'draw:buildings', trees: 'draw:trees', banks: 'draw:banks', cave: 'draw:cave', text: 'draw:text' };
const stats = liveStats();

interface LiveCompositorOptions {
  /** Asks the page for a new animation frame (the viewer's invalidate): the compositor never draws by itself. */
  invalidate(): void;
  quality(): 'full' | 'light';
  refineAtRest?(): boolean;
  /** The relief the camera of a tilted frame stands on; undefined: a flat map. Only asked for a tilted view. */
  relief(): WorldRelief | undefined;
  /** Side of the map in metres (0: no map), for the tiles of the map drape. */
  mapSize(): number;
  /** The page is still making the picture at rest of the view (an exact paint in steps, a layer it waits for): the
   * work of the layers that only prepare a tilt (LiveLayer.tiltOnly) waits for it in a top-view frame. */
  restPending(): boolean;
  /** The current appearance request still needs its first complete visible frame. */
  visiblePending(): boolean;
  unavailable?(cause: 'unsupported' | 'refused' | 'software'): void;
}
export interface LiveCompositor {
  readonly canvas: HTMLCanvasElement;
  readonly gl: WebGL2RenderingContext;
  /** False while the context is lost (or after dispose): the caller presents the fallback view. */
  active(): boolean;
  /** Installs, replaces or removes a layer; the layer it replaces is disposed. */
  setLayer(name: LiveLayerName, layer: LiveLayer | undefined): void;
  hasLayer(name: LiveLayerName): boolean;
  /** Preparation still owed by this layer for the current frame, excluding other layers' background work. */
  layerPending(name: LiveLayerName): boolean;
  /** Preparation cannot continue in this context, or a layer reported a failure for the current generation. */
  failure(name?: LiveLayerName): GpuStageError | undefined;
  /** Change a layer’s visibility for the next presentation. */
  setLayerShown(name: LiveLayerName, shown: boolean): void;
  invalidateLayer(name: LiveLayerName): void;
  /** Invalidate the drape and layer resources on a whole-look change. */
  lookChanged(): void;
  /** Paper colour behind the layers (CSS colour). */
  setPaper(css: string): void;
  /** True inside a frame or a work slice: a frame request raised meanwhile comes from a live layer, not from new
   * map content (the page then leaves its exact layers as they are). */
  busy(): boolean;
  /** Whether the layer could draw a rest frame of this view now, from what it has on the GPU (nothing is drawn). */
  layerReady(name: LiveLayerName, view: View, cssW: number, cssH: number, dpr: number): boolean;
  /** One slice of a layer's preparation for the last frame, outside the work loop (which goes on with the rest).
   * True while more is pending. */
  advanceLayer(name: LiveLayerName, budgetMs: number): boolean;
  /** Draws one frame. False: nothing was presented (context lost). */
  draw(view: View, cssW: number, cssH: number, dpr: number, moving: boolean): boolean;
  readPresented(view: View, cssW: number, cssH: number, dpr: number): ImageData | undefined;
  readTile(tile: ExportTile, bytes: Uint8Array, output: { background: boolean; groundOnly: boolean; furniture?: HTMLCanvasElement }): boolean;
  finishReadback(): void;
  requestFrame(): void;
  /** Stops the background work (the page is hidden behind another view). */
  setPaused(paused: boolean): void;
  dispose(): void;
}

/** The one frame object, refilled in place every frame (layers receive it as a LiveFrame). */
type Frame = { -readonly [K in keyof Omit<LiveFrame, 'worldToPixel'>]: LiveFrame[K] } & { worldToPixel: [number, number, number, number] };
/** Undefined without WebGL2 or on a software renderer: the caller keeps the fallback view. */
export function createLiveCompositor(options: LiveCompositorOptions): LiveCompositor | undefined {
  if (typeof document === 'undefined') {
    options.unavailable?.('unsupported');
    return undefined;
  }
  const canvas = document.createElement('canvas');
  let context: WebGL2RenderingContext | null = null;
  try {
    context = canvas.getContext('webgl2', LIVE_CONTEXT_ATTRIBUTES);
  } catch {
    context = null;
  }
  if (!context) {
    options.unavailable?.(typeof WebGL2RenderingContext === 'undefined' ? 'unsupported' : 'refused');
    return undefined;
  }
  const gl = context;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const rendererName = String((info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : undefined) || gl.getParameter(gl.RENDERER) || '');
  noteDisplayRenderer('compositor', rendererName);
  if (SOFTWARE_GL.test(rendererName)) {
    options.unavailable?.('software');
    noteDisplayFallback('2D view: fallback view', `software WebGL (${rendererName})`);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return undefined;
  }
  canvas.className = 'viewer-live';
  canvas.style.cssText = 'position:absolute;left:0;top:0;display:block';

  const gpu = gpuContext(gl);
  const idleErrors = new IdleErrorRead(gl, codes => console.warn(`Live WebGL2 context errors ${codes.map(code => `0x${code.toString(16)}`).join(', ')}`));
  let disposed = false,
    lost = gl.isContextLost(),
    paused = false,
    paper = '';
  let paperColor: NonNullable<ReturnType<typeof parseColor>> = [1, 1, 1, 1];
  const layers: Partial<Record<LiveLayerName, LiveLayer>> & { overlay?: LiveOverlayLayer } = {};
  const layerFailures: Partial<Record<LiveLayerName, GpuStageError>> = {};
  const shown: Record<LiveLayerName, boolean> = { ground: true, water: true, overlay: true, stamps: true, city: true, buildings: true, trees: true, banks: true, cave: true, text: true };
  const states = {} as Record<LiveLayerName, LiveLayerState>;
  for (const name of LIVE_LAYER_ORDER) {
    states[name] = stats.layers[name] = { drawCalls: 0, triangles: 0, ms: 0, ready: false, configured: false };
    stats.layerMs![name] ??= [];
    stats.pending[name] = false;
  }
  delete stats.errors;

  const camera = createFrameCamera();
  const frame: Frame = {
    gl,
    view: { cx: 0, cy: 0, scale: 1 },
    cssW: 1,
    cssH: 1,
    dpr: 1,
    width: 1,
    height: 1,
    rect: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    worldToClip: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]),
    worldToPixel: [1, 1, 0, 0],
    camera,
    drape: undefined,
    target: null,
    now: 0,
    moving: false,
    quality: 'full',
  };
  /** A frame was drawn since the context was (re)created: `frame` describes it. */
  let frameValid = false,
    lastFrameAt = 0,
    wasMoving = false,
    styleW = 0,
    styleH = 0;
  /** Pace of a moving view: the smoothed interval between its frames, and the best one seen (about the display's).
   * Preparation shares the task of a moving frame, and its units are indivisible (a ground tile, a recorded band): it
   * only runs while the frames keep the display's pace. A slower machine prepares at rest. */
  let paceGap = 0,
    paceBest = Infinity,
    paceOk = true;
  /** Refills the one frame object for a view. `frame.rect` is `viewRect(view, cssW, cssH)` (render/view.ts). */
  const fillFrame = (view: View, cssW: number, cssH: number, dpr: number, moving: boolean, now: number): void => {
    const width = Math.max(1, Math.round(cssW * dpr)),
      height = Math.max(1, Math.round(cssH * dpr));
    const hw = cssW / (2 * view.scale),
      hh = cssH / (2 * view.scale);
    frame.view.cx = view.cx;
    frame.view.cy = view.cy;
    frame.view.scale = view.scale;
    frame.cssW = cssW;
    frame.cssH = cssH;
    frame.dpr = dpr;
    frame.width = width;
    frame.height = height;
    frame.rect.minX = view.cx - hw;
    frame.rect.minY = view.cy - hh;
    frame.rect.maxX = view.cx + hw;
    frame.rect.maxY = view.cy + hh;
    topViewMapping(view, width, height, dpr, frame.worldToClip, frame.worldToPixel);
    frameCamera(camera, view, cssW, cssH, width, height, dpr, isTilted(view) ? options.relief() : undefined);
    frame.drape = camera.tilted ? drape.tiles : undefined;
    frame.materialLight = layers.ground?.materialLight?.();
    frame.sceneSun = frame.materialLight ?? layers.city?.sceneSun?.();
    frame.target = null;
    frame.now = now;
    frame.moving = moving;
    frame.quality = options.quality();
    const limit = contextBudget(frame.quality);
    if (gpu.ledger.limit !== limit) {
      gpu.ledger.limit = limit;
      if (gpu.ledger.used() > limit) {
        sceneGroup.drop();
        group.drop();
      }
    }
    frame.refineAtRest = options.refineAtRest?.() ?? true;
    frame.exportBackground = undefined;
    frameValid = true;
  };

  // --- own GL resources (rebuilt after a context loss) ---------------------------------------------------------------
  let quad: RasterQuad | undefined;
  const sceneGroup = createIsolatedGroup(gl, 'compositor:scene');
  const group = createIsolatedGroup(gl, 'compositor:isolated');
  const captureGroup = createIsolatedGroup(gl, 'compositor:export');
  const captureIsolation = createIsolatedGroup(gl, 'compositor:export-isolated');
  const timer = createGpuTimer(gl, ms => pushSample(stats.gpuMs, ms));
  let maxSamples = 1;
  let initFailure: GpuStageError | undefined;
  const init = (): boolean => {
    if (quad) return true;
    if (initFailure || gl.isContextLost()) return false;
    try {
      quad = createRasterQuad(gl);
    } catch (error) {
      if (!gl.isContextLost()) initFailure = new GpuStageError('program', 'compositor', 'Could not initialize the raster quad.', gpu.generation, undefined, undefined, { cause: error });
      return false;
    }
    if (!quad) {
      if (!gl.isContextLost()) initFailure = new GpuStageError('program', 'compositor', 'Could not initialize the raster quad.', gpu.generation);
      return false;
    }
    maxSamples = Math.max(1, Math.min(4, gpu.limits().maxSamples));
    return true;
  };

  const fail = (name: LiveLayerName, error: unknown, stage: GpuStageError['stage']): void => {
    // A synchronous upload can detect the loss before its event arrives. Keep the layer for restoration.
    if (!lost && gl.isContextLost()) return;
    const message = error instanceof Error ? error.message : String(error);
    layerFailures[name] = error instanceof GpuStageError ? error : new GpuStageError(stage, name, message, gpu.generation, undefined, undefined, { cause: error });
    console.warn(`Live compositor: the ${name} layer failed and is dropped (${message}).`);
    (stats.errors ??= {})[name] = message;
    const layer = layers[name];
    layers[name] = undefined;
    stats.pending[name] = false;
    try {
      layer?.dispose();
    } catch {
      /* It already failed. */
    }
  };

  /** The layer may have thrown before its own cleanup. Restore the next layer's normal depth and target. */
  const restoreAfterFailure = (): void => {
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.disable(gl.RASTERIZER_DISCARD);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.depthFunc(gl.LESS);
    gl.frontFace(gl.CCW);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    resetLiveState(gl, frame.target, frame.width, frame.height);
  };

  // --- work ----------------------------------------------------------------------------------------------------------
  let workFrame: number | undefined;
  const cancelWork = (): void => {
    if (workFrame !== undefined) cancelAnimationFrame(workFrame);
    workFrame = undefined;
  };
  /** Inside a frame or a work slice: a frame request raised now comes from a live layer (LiveCompositor.busy). */
  let busy = 0;
  /** Back-pressure of the preparation. A slice queues work for the graphics process (tile bakes with the terrain
   * shader, mesh and texture uploads, overlay bakes) in a few milliseconds of main-thread time, but that work takes
   * the graphics process far longer: slices following each other at rest piled up hundreds of milliseconds of it, and
   * the first frame of the next gesture waited behind the pile (measured 100 to 580 ms on a large town). A fence
   * closes each slice. Two slices may be in flight, the second only after a frame was presented since the first: the
   * fence reports a frame or more late (several on a loaded CPU, where the graphics process is starved), and one slice
   * per round trip left the tiles of a pan a frame or more apart. Each slice keeps its own budget, so a frame still
   * gets at most one slice of work and the pile is two slices at most. The poll never waits. */
  const fences: { fence: GpuFence; frame: number }[] = [];
  /** Frames presented, for the in-flight rule above. */
  let presented = 0;
  let workFailure: GpuStageError | undefined,
    submitted = false;
  const releaseFences = (): void => {
    for (const { fence } of fences) deleteFence(gl, fence);
    fences.length = 0;
  };
  const failWork = (message: string): void => {
    releaseFences();
    workFailure = new GpuStageError('context', 'compositor', message, gpu.generation);
    stats.reason = message;
    console.warn(`Live compositor: ${message}`);
    for (const name of LIVE_LAYER_ORDER) stats.pending[name] = false;
    options.invalidate();
  };
  const admitWork = (): 'ready' | 'pending' | 'unavailable' => {
    if (workFailure || lost || disposed || gl.isContextLost()) return 'unavailable';
    while (fences.length) {
      const state = pollFence(gl, fences[0].fence);
      if (state === 'pending') break;
      if (state === 'failed') {
        failWork('GPU preparation fence failed.');
        return 'unavailable';
      }
      if (state === 'lost') {
        releaseFences();
        return 'unavailable';
      }
      deleteFence(gl, fences.shift()!.fence);
    }
    if (fences.length === 2 || fences[0]?.frame === presented) return 'pending';
    submitted = false;
    return 'ready';
  };
  const fenceWork = (): void => {
    if (!submitted || lost || disposed || gl.isContextLost()) return;
    const fence = insertFence(gl);
    if (!fence.sync) {
      if (!gl.isContextLost()) failWork('Could not insert a GPU preparation fence.');
      return;
    }
    fences.push({ fence, frame: presented });
    idleErrors.schedule();
  };
  const prepareLayer = (layer: LiveLayer, budgetMs: number, last: LiveFrame | undefined): boolean => {
    try {
      return layer.work!(budgetMs, last);
    } finally {
      // A caller that cannot describe its submissions still shares the queue limit.
      if (!submitted) submitted = layer.submittedWork?.() ?? true;
    }
  };
  // --- the map drape of the tilted frames ----------------------------------------------------------------------------
  const drape = new MapDrape(gl, { mapSize: options.mapSize, invalidate: options.invalidate });
  stats.drape = drape.stats;
  /** The sources of the flat layers shown, bottom first: refilled at each slice. */
  const drapeSources: DrapeSource[] = [],
    submittedDrapeLayers: LiveLayerName[] | undefined = traceStyle ? [] : undefined;
  let bakedDrapeLayers: readonly LiveLayerName[] | undefined;
  /** Tiles of the drape are still to bake; the drape got no time in the last slice (the layers took it all). */
  let drapePending = false,
    drapeWaited = false;
  let drapeFailure: GpuStageError | undefined;
  /** One slice of the drape's baking for the last frame, with what is `left` of the slice. True while tiles are
   * pending. The drape comes after the layers in a slice; when they left it nothing it comes first in the next one:
   * layers with long preparation (a large town, the volumes) would otherwise keep it waiting for as long as it lasts. */
  const drapeWork = (left: number, last: LiveFrame | undefined, refine: boolean): boolean => {
    const tilted = !!last?.camera.tilted;
    if (!tilted) drapeFailure = undefined;
    if (drapeFailure) return false;
    // Behind the display's pace, as the ground: the tiles wait. Out of time: the drape goes first next time.
    if (tilted && (!refine || left <= 0.2)) {
      drapeWaited = refine;
      return (drapePending = true);
    }
    drapeWaited = false;
    drapeSources.length = 0;
    if (submittedDrapeLayers) submittedDrapeLayers.length = 0;
    if (tilted)
      for (const name of LIVE_LAYER_ORDER) {
        const source = layers[name]?.drape;
        if (source && shown[name]) {
          drapeSources.push(source);
          submittedDrapeLayers?.push(name);
        }
      }
    try {
      resetLiveState(gl, null, frame.width, frame.height);
      const unit = performance.now();
      const { baked } = drape.stats;
      const before = vectorSubmission(gl);
      try {
        drapePending = drape.work(left, last, drapeSources);
      } finally {
        if (tilted && !submitted) submitted = drape.submittedWork() || vectorSubmission(gl) !== before;
      }
      if (tilted && drapeSources.length && !drapePending && !drape.tiles.pageCount() && options.mapSize() > 0) {
        throw new GpuStageError('allocate', 'drape', 'Could not allocate coarse map-drape coverage.', gpu.generation);
      }
      if (submittedDrapeLayers && drape.stats.baked !== baked && (bakedDrapeLayers?.length !== submittedDrapeLayers.length || submittedDrapeLayers.some((name, index) => name !== bakedDrapeLayers?.[index]))) {
        bakedDrapeLayers = [...submittedDrapeLayers];
      }
      if (tilted) noteLiveUnit('work:drape', unit);
    } catch (error) {
      restoreAfterFailure();
      if (!gl.isContextLost()) {
        drapeFailure = error instanceof GpuStageError ? error : new GpuStageError('bake', 'drape', String(error), gpu.generation, undefined, undefined, { cause: error });
        console.warn('Live compositor: the map drape failed.', error);
        options.invalidate();
      }
      drapePending = false;
    }
    return drapePending;
  };

  const clearGroundPresentation = (): void => {
    const ground = states.ground;
    delete ground.presentedRevision;
    delete ground.materialPending;
    delete ground.materialFailed;
  };

  const noteGroundWork = (layer: LiveLayer): void => {
    const ground = layer.stats?.();
    states.ground.materialPending = ground?.materialPending ?? 0;
    states.ground.materialFailed = ground?.materialFailed ?? 0;
  };

  const runWork = (budgetMs: number, refine = true): boolean => {
    const admission = admitWork();
    if (admission !== 'ready') return admission === 'pending';
    busy++;
    let pending = false;
    try {
      pending = workSlice(budgetMs, refine);
    } finally {
      busy--;
      fenceWork();
    }
    return pending && !workFailure;
  };
  /** One slice of preparation. Ground coverage goes first, then an imminent overlay edge before ground refinement. */
  /** `refine` false (a moving view behind the display's pace): the ground, whose work only sharpens what is already
   * shown, gets a small budget; the other layers' work is what keeps
   * their frames cheap (a snapshot, a baked prefix) and goes on. */
  const workSlice = (budgetMs: number, refine: boolean): boolean => {
    if (lost || disposed || !init()) return false;
    const started = performance.now(),
      last = frameValid ? frame : undefined;
    let pending = false,
      othersPending = false;
    const coarseDrape = !!last?.camera.tilted && !drape.tiles.pageCount();
    const drapeFirst = coarseDrape || drapeWaited;
    if (drapeFirst && drapeWork(budgetMs, last, refine || coarseDrape)) pending = true;
    for (let i = 1; i < LIVE_LAYER_ORDER.length; i++) othersPending ||= !!stats.pending[LIVE_LAYER_ORDER[i]];
    // In the top view the volumes only prepare a later tilt: they take what the picture on screen leaves.
    let shownPending = !!last && !last.camera.tilted && (options.restPending() || options.visiblePending());
    if (last && !last.camera.tilted) for (const name of LIVE_LAYER_ORDER) shownPending ||= !layers[name]?.tiltOnly && !!stats.pending[name];
    const firstTrees = !!last?.camera.tilted && !stats.layers.trees?.instances;
    const workOrder = firstTrees ? TILT_WORK_ORDER : last?.moving && !last.camera.tilted && states.ground.ready && layers.overlay?.needsPanCoverage?.(last) ? PAN_WORK_ORDER : LIVE_LAYER_ORDER;
    // When a pan's overlay edge goes first, the ground's allowance of the slice is set aside before it: the road edge
    // and the ground's refinement both progress every frame, instead of the overlay taking the slice every frame and
    // the ground never getting past its ancestors.
    const panFirst = workOrder === PAN_WORK_ORDER;
    const groundAllowance = refine ? budgetMs * (panFirst || othersPending || drapePending ? GROUND_SHARE : 1) : groundBudgetBehindPace(last?.quality ?? 'light');
    for (const name of workOrder) {
      const layer = layers[name];
      if (!layer?.work || (last?.refineAtRest === false && !last.moving && !last.camera.tilted && layer.tiltOnly)) {
        stats.pending[name] = false;
        continue;
      }
      const behind = !refine && name === 'ground' ? groundBudgetBehindPace(last?.quality ?? 'light') : -1;
      if (behind === 0 || (shownPending && layer.tiltOnly)) {
        pending ||= !!stats.pending[name];
        continue;
      }
      const spent = performance.now() - started;
      let left = panFirst && name === 'ground' ? groundAllowance : panFirst && name === 'overlay' ? budgetMs - groundAllowance - spent : (behind > 0 ? behind : name === 'ground' ? groundAllowance : budgetMs) - spent;
      // Ground, drape and buildings can consume a tilt slice before the near forest gets its first upload.
      // Give it a bounded share of the same submission, leaving the two-fence admission policy in charge.
      if (firstTrees) {
        if (name === 'trees') left = Math.min(left, budgetMs * 0.55);
        if (name === 'ground' && behind < 0) left = Math.min(budgetMs - spent, groundAllowance);
      }
      // Out of time: its answer is unknown, so the loop comes back for it.
      if (left <= 0.2) {
        stats.pending[name] = true;
        pending = true;
        continue;
      }
      let more = false;
      try {
        resetLiveState(gl, null, frame.width, frame.height);
        const unit = performance.now();
        more = prepareLayer(layer, left, last);
        noteLiveUnit(WORK_UNIT[name], unit);
        if (name === 'ground') noteGroundWork(layer);
        const visible = !!last && shown[name] && (last.camera.tilted ? !!layer.tilts : !layer.tiltOnly);
        // A layer that was not ready for the last frame and now is: the frame is due (its `invalidate` may say so too).
        if (last && visible && !states[name].ready && layer.ready(last)) {
          states[name].ready = true;
          options.invalidate();
        }
        // Its preparation ended: what it draws may now be its picture at rest, which the page asks at a frame.
        else if (stats.pending[name] && !more && (visible || (last?.camera.tilted && shown[name] && layer.drape))) options.invalidate();
      } catch (error) {
        restoreAfterFailure();
        fail(name, error, 'upload');
        more = false;
      }
      stats.pending[name] = more;
      pending ||= more;
    }
    if (!drapeFirst && drapeWork(budgetMs - (performance.now() - started), last, refine)) pending = true;
    resetLiveState(gl, null, frame.width, frame.height);
    return pending;
  };
  const restWorkBudget = (): number => (options.visiblePending() ? WORK_VISIBLE_MS : WORK_REST_MS);
  const onWorkFrame = (): void => {
    workFrame = undefined;
    if (lost || disposed || paused || (frameValid && frame.moving)) return;
    if (runWork(restWorkBudget())) schedule();
  };
  const schedule = (): void => {
    if (workFrame !== undefined || lost || disposed || paused || workFailure || (frameValid && frame.moving)) return;
    workFrame = requestAnimationFrame(onWorkFrame);
  };

  // --- context loss ----------------------------------------------------------------------------------------------------
  const onLost = (event: Event): void => {
    event.preventDefault(); // without it the context is never restored
    lost = true;
    frameValid = false;
    cancelWork();
    fences.length = 0;
    initFailure = undefined;
    workFailure = undefined;
    idleErrors.cancel();
    quad = undefined;
    forgetLiveState(gl);
    sceneGroup.contextLost();
    group.contextLost();
    captureGroup.contextLost();
    captureIsolation.contextLost();
    timer.contextLost();
    drape.contextLost();
    drapeFailure = undefined;
    bakedDrapeLayers = undefined;
    drapePending = drapeWaited = false;
    for (const name of LIVE_LAYER_ORDER) {
      try {
        layers[name]?.contextLost?.();
      } catch (error) {
        fail(name, error, 'context');
      }
      delete layerFailures[name];
      states[name].ready = false;
      stats.pending[name] = false;
    }
    clearGroundPresentation();
    stats.active = false;
    stats.reason = 'context lost';
    noteDisplayLoss('compositor', 'webglcontextlost');
    if (!disposed) options.invalidate(); // the page presents the fallback view meanwhile
  };
  const onRestored = (): void => {
    lost = gl.isContextLost();
    if (lost || disposed) return;
    forgetLiveState(gl);
    for (const name of LIVE_LAYER_ORDER) stats.pending[name] = !!layers[name]?.work;
    schedule();
    options.invalidate();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  if (!lost) init();

  const drawIsolated = (layer: LiveLayer, g: GroupTarget, target: WebGLFramebuffer | null, opacity: number, bounds: GroupBounds): boolean => {
    const { fbo, resolve, texture, width, height, samples } = g;
    const [left, bottom, right, top] = bounds;
    const cropped = left !== 0 || bottom !== 0 || right !== width || top !== height;
    frame.target = fbo;
    resetLiveState(gl, fbo, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clearStencil(0);
    if (cropped) {
      gl.scissor(left, bottom, right - left, top - bottom);
      gl.enable(gl.SCISSOR_TEST);
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    if (cropped) gl.disable(gl.SCISSOR_TEST);
    try {
      layer.draw(frame);
    } finally {
      frame.target = target;
    }
    if (layer.failure?.()) return false;
    if (samples > 1) blit(fbo, resolve, bounds);
    resetLiveState(gl, target, width, height);
    if (cropped) {
      const u0 = left / width,
        v0 = bottom / height,
        u1 = right / width,
        v1 = top / height;
      quad!.draw(texture, u0 * 2 - 1, v0 * 2 - 1, u1 * 2 - 1, v1 * 2 - 1, opacity, u0, v0, u1, v1);
    } else quad!.draw(texture, -1, -1, 1, 1, opacity);
    return true;
  };

  // Water's clips use the scene stencil, and its paints are all source-over.
  const needsGroup = (layer: LiveLayer, opacity: number): boolean => opacity < 1 || (layer.requiresIsolation?.(frame) ?? layer.name !== 'water');

  const submitLayer = (layer: LiveLayer, target: WebGLFramebuffer | null, samples: number, isolation: typeof group | undefined, started?: number): false | 'empty' | 'drawn' => {
    const { width, height } = frame;
    frame.target = target;
    resetLiveState(gl, target, width, height);
    if (!layer.ready(frame)) return false;
    if (!isolation || !layer.isolated) {
      layer.draw(frame);
      return layer.failure?.() ? false : 'drawn';
    }
    if (layer.contributes?.(frame) === false) return 'empty';
    const opacity = Math.min(1, layer.opacity?.() ?? 1);
    if (isolation === group && !needsGroup(layer, opacity)) {
      layer.draw(frame);
      if (layer.drawOver) {
        resetLiveState(gl, target, width, height);
        layer.drawOver(frame);
      }
      return layer.failure?.() ? false : 'drawn';
    }
    if (opacity > 0) {
      let rectangle = layer.isolationBounds?.(frame);
      if (!rectangle && isolation === group && layer.name === 'overlay') {
        const side = options.mapSize();
        // The cartography is clipped to the map. Include a pixel at its edge for filtered replay rasters.
        const edge = 1 / (frame.view.scale * frame.dpr);
        if (side > 0) rectangle = { minX: -edge, minY: -edge, maxX: side + edge, maxY: side + edge };
      }
      const bounds = groupBounds(frame, rectangle);
      if (bounds[2] <= bounds[0] || bounds[3] <= bounds[1]) return 'empty';
      const g = isolation.ensure(width, height, samples) ?? (samples > 1 ? isolation.ensure(width, height) : undefined);
      if (!g) throw new GpuStageError('allocate', 'compositor:isolated', `Could not allocate the ${width}×${height} isolated target for ${layer.name}.`, gpu.generation);
      if (started !== undefined) noteLiveUnit('group', started);
      if (!drawIsolated(layer, g, target, opacity, bounds)) return false;
    } else if (!layer.drawOver) {
      return 'empty';
    }
    if (layer.drawOver) {
      resetLiveState(gl, target, width, height);
      layer.drawOver(frame);
    }
    return layer.failure?.() ? false : 'drawn';
  };

  return {
    canvas,
    gl,
    active: () => !lost && !disposed && !initFailure && !gl.isContextLost(),
    setLayer(name, layer) {
      const previous = layers[name];
      if (previous === layer) return;
      layers[name] = layer;
      delete layerFailures[name];
      states[name].ready = false;
      // A new ground layer is the ground of another terrain (composedView.ts contentChanged): the map drape's tiles
      // were baked over the previous one.
      if (name === 'ground') {
        drape.forget();
        drapeFailure = undefined;
        clearGroundPresentation();
      }
      stats.pending[name] = !!layer?.work && !workFailure;
      if (stats.errors) delete stats.errors[name];
      try {
        previous?.dispose();
      } catch {
        /* A layer on its way out. */
      }
      if (layer?.work) schedule();
    },
    hasLayer: name => !!layers[name],
    layerPending: name => !!stats.pending[name],
    failure(name) {
      const error = initFailure ?? workFailure ?? (name ? (layers[name]?.failure?.() ?? layerFailures[name]) : drapeFailure);
      return error?.generation === gpu.generation ? error : undefined;
    },
    setLayerShown(name, value) {
      shown[name] = value;
    },
    invalidateLayer(name) {
      const layer = layers[name];
      if (!layer?.invalidate) return;
      try {
        layer.invalidate();
      } catch (error) {
        fail(name, error, 'upload');
      }
      stats.pending[name] = !!layers[name]?.work && !workFailure;
      schedule();
    },
    lookChanged() {
      drape.forget();
      drapeFailure = undefined;
      for (const name of LIVE_LAYER_ORDER) {
        const layer = layers[name];
        if (!layer?.lookChanged) continue;
        try {
          layer.lookChanged();
        } catch (error) {
          fail(name, error, 'upload');
        }
        stats.pending[name] = !!layers[name]?.work && !workFailure;
      }
      schedule();
    },
    setPaper(css) {
      if (paper !== css) {
        paper = css;
        paperColor = parseColor(css) ?? [1, 1, 1, 1];
      }
    },
    busy: () => busy > 0,
    layerReady(name, view, cssW, cssH, dpr) {
      const layer = layers[name];
      if (!layer || lost || disposed || !init()) return false;
      fillFrame(view, cssW, cssH, dpr, false, performance.now());
      busy++;
      try {
        resetLiveState(gl, null, frame.width, frame.height);
        if (!layer.ready(frame)) return false;
        if (!layer.isolated || frame.camera.tilted || !group.rejected(frame.width, frame.height)) return true;
        const opacity = layer.opacity?.() ?? 1;
        return opacity <= 0 || !needsGroup(layer, opacity) || layer.contributes?.(frame) === false;
      } catch (error) {
        restoreAfterFailure();
        fail(name, error, 'present');
        return false;
      } finally {
        busy--;
      }
    },
    advanceLayer(name, budgetMs) {
      const layer = layers[name];
      if (!layer?.work || lost || disposed || !init()) return false;
      const admission = admitWork();
      if (admission === 'unavailable') return false;
      if (admission === 'pending') {
        stats.pending[name] = true;
        schedule();
        return true;
      }
      busy++;
      let more = false;
      try {
        resetLiveState(gl, null, frame.width, frame.height);
        const unit = performance.now();
        more = prepareLayer(layer, budgetMs, frameValid ? frame : undefined);
        noteLiveUnit(WORK_UNIT[name], unit);
        if (name === 'ground') noteGroundWork(layer);
        resetLiveState(gl, null, frame.width, frame.height);
      } catch (error) {
        restoreAfterFailure();
        fail(name, error, 'upload');
      } finally {
        busy--;
        fenceWork();
      }
      const pending = more && !workFailure;
      stats.pending[name] = pending;
      if (pending) schedule();
      return pending;
    },
    draw(view, cssW, cssH, dpr, moving) {
      if (lost || disposed || !init()) return false;
      busy++;
      try {
        return drawFrame(view, cssW, cssH, dpr, moving);
      } finally {
        busy--;
      }
    },
    readPresented(view, cssW, cssH, dpr) {
      if (lost || disposed || !init()) return undefined;
      if (admitWork() !== 'ready') return undefined;
      busy++;
      let output: ImageData | undefined;
      try {
        if (!drawFrame(view, cssW, cssH, dpr, false, true)) return undefined;
        const { width, height } = frame;
        const pixels = new Uint8ClampedArray(width * height * 4);
        readFramePixels(gl, width, height, new Uint8Array(pixels.buffer));
        output = new ImageData(pixels, width, height);
      } finally {
        busy--;
        fenceWork();
      }
      return workFailure ? undefined : output;
    },
    readTile(tile, bytes, output) {
      if (lost || disposed || !init()) throw initFailure ?? new Error('The WebGL compositor is unavailable for export.');
      const admission = admitWork();
      if (admission === 'unavailable') throw workFailure ?? new Error('The WebGL compositor is unavailable for export.');
      if (admission === 'pending') return false;
      busy++;
      let complete: boolean;
      try {
        complete = readTile(tile, bytes, output);
      } catch (error) {
        frame.target = null;
        restoreAfterFailure();
        throw error;
      } finally {
        frame.exportBackground = undefined;
        frame.target = null;
        resetLiveState(gl, null, canvas.width, canvas.height);
        frameValid = false;
        busy--;
        fenceWork();
      }
      if (workFailure) throw workFailure;
      return complete;
    },
    finishReadback() {
      captureGroup.drop();
      captureIsolation.drop();
    },
    requestFrame() {
      if (!disposed) options.invalidate();
    },
    setPaused(value) {
      if (paused === value) return;
      paused = value;
      if (paused) cancelWork();
      else schedule();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelWork();
      idleErrors.cancel();
      releaseFences();
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      for (const name of LIVE_LAYER_ORDER) {
        try {
          layers[name]?.dispose();
        } catch {
          /* Disposal goes on. */
        }
        layers[name] = undefined;
        stats.pending[name] = false;
      }
      if (!lost && !gl.isContextLost()) {
        drape.dispose();
        sceneGroup.drop();
        group.drop();
        captureGroup.drop();
        captureIsolation.drop();
        quad?.dispose();
        timer.dispose();
      }
      quad = undefined;
      canvas.remove();
      stats.active = false;
      stats.reason = 'disposed';
      // Frees the GPU memory now rather than at the next collection of the canvas.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };

  function readTile(tile: ExportTile, pixels: Uint8Array, output: { background: boolean; groundOnly: boolean; furniture?: HTMLCanvasElement }): boolean {
    const { view, width, height } = tile;
    fillFrame(view, width, height, 1, false, performance.now());
    frame.quality = 'full';
    frame.refineAtRest = true;
    frame.exportBackground = output.background;
    const selected = (name: LiveLayerName) => shown[name] && (!output.groundOnly || name === 'ground');
    let pending = false;
    for (const name of LIVE_LAYER_ORDER) {
      const layer = layers[name];
      if (!selected(name) || !layer?.work || layer.tiltOnly) continue;
      resetLiveState(gl, null, width, height);
      pending = prepareLayer(layer, WORK_VISIBLE_MS, frame) || pending;
      const failure = layer.failure?.();
      if (failure) throw failure;
      if ((name === 'water' || name === 'stamps') && !layer.ready(frame)) pending = true;
    }
    const material = selected('ground') ? layers.ground?.stats?.() : undefined;
    if (material?.materialFailed) throw new Error('The export ground tile could not be baked.');
    if (pending) return false;
    if (material?.pending) throw new Error('The compositor could not retain the export ground tiles.');
    const capture = captureGroup.ensure(width, height);
    if (!capture) throw new GpuStageError('allocate', 'compositor:export', `Could not allocate the ${width}×${height} export framebuffer.`, gpu.generation);
    const { fbo } = capture;
    resetLiveState(gl, fbo, width, height);
    const background = output.background ? paperColor : [0, 0, 0, 0];
    gl.clearColor(background[0] * background[3], background[1] * background[3], background[2] * background[3], background[3]);
    gl.clearDepth(1);
    gl.clearStencil(0);
    submitted = true;
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    for (const name of LIVE_LAYER_ORDER) {
      const layer = layers[name];
      if (!selected(name) || !layer || layer.tiltOnly) continue;
      if (!submitLayer(layer, fbo, maxSamples, captureIsolation)) throw layer.failure?.() ?? new Error(`The export ${name} layer is unavailable.`);
    }
    const furniture = output.furniture;
    if (furniture) {
      resetLiveState(gl, fbo, width, height);
      const raster = uploadFurniture(gl, furniture);
      if (!raster) throw new GpuStageError('upload', 'compositor:furniture', 'Could not upload the export furniture.', gpu.generation);
      try {
        quad!.draw(raster.texture, -1, 1, 1, -1, 1);
      } finally {
        raster.dispose();
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    readFramePixels(gl, width, height, pixels);
    if (traceStyle) performance.mark('readback:tile', { detail: { x: tile.x, y: tile.y, width, height, scale: view.scale, tier: material?.tier, groundBytes: material?.bytes } });
    return true;
  }

  function blit(from: WebGLFramebuffer, to: WebGLFramebuffer, bounds: GroupBounds): void {
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    gl.blitFramebuffer(...bounds, ...bounds, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }

  function drawFrame(view: View, cssW: number, cssH: number, dpr: number, moving: boolean, readback = false): boolean {
    const started = performance.now();
    fillFrame(view, cssW, cssH, dpr, moving, started);
    const width = frame.width,
      height = frame.height;
    if (canvas.width !== width || canvas.height !== height) forgetLiveState(gl);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    if (styleW !== cssW || styleH !== cssH) {
      styleW = cssW;
      styleH = cssH;
      canvas.style.width = cssW + 'px';
      canvas.style.height = cssH + 'px';
    }
    // Light quality drops the multisampling of a moving view only: a live layer is also the picture at rest, where
    // the edges are looked at and the fill cost is paid once.
    const samples = frame.refineAtRest === false || (frame.quality === 'light' && moving) ? 1 : maxSamples;
    const tilted = camera.tilted,
      scene = samples > 1 ? sceneGroup.ensure(width, height, samples) : undefined;
    const target = scene?.fbo ?? null;
    if (traceStyle) timer.begin();
    try {
      if (readback) submitted = true;
      resetLiveState(gl, target, width, height);
      gl.clearColor(paperColor[0], paperColor[1], paperColor[2], 1);
      gl.clearDepth(1);
      gl.clearStencil(0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      drawLayers(target, tilted);
      if (scene) {
        blit(scene.fbo, scene.resolve, [0, 0, width, height]);
        resetLiveState(gl, null, width, height);
        gl.disable(gl.BLEND);
        quad!.draw(scene.texture, -1, -1, 1, 1, 1);
      }
    } finally {
      frame.target = null;
      resetLiveState(gl, null, width, height);
      timer.end();
    }
    idleErrors.schedule();
    if (lost || gl.isContextLost()) return false;
    if (readback) return true;
    stats.active = true;
    if (traceStyle) stats.drapeLayers = tilted && drape.stats.tiles ? bakedDrapeLayers : undefined;
    if (!workFailure) delete stats.reason;
    stats.frames++;
    presented++;
    pushSample(stats.frameMs, performance.now() - started);
    if (moving && wasMoving) {
      const gap = started - lastFrameAt;
      // A gap longer than a gesture's pause is not a frame interval (the view rested in between), nor one shorter than
      // any display's.
      if (gap < GESTURE_MS && gap >= PACE_MIN_GAP_MS) {
        reportMachineFrame(gap);
        paceGap = paceGap ? paceGap * 0.8 + gap * 0.2 : gap;
        // The best interval creeps up so a display that slows down (another refresh rate, throttling) is followed.
        paceBest = Math.min(paceBest * 1.002, gap);
        paceOk = paceHolds(paceGap, paceBest);
      }
    } else if (!moving) {
      paceGap = 0;
      paceOk = true;
    }
    lastFrameAt = started;
    wasMoving = moving;
    // A real frame already gets the current view's slice. Its continuation can use the next animation frame.
    cancelWork();
    // Behind the display's pace: the ground's refinement waits for the pace to come back or for the view to rest.
    if (!paused && runWork(moving ? WORK_MOVING_MS : restWorkBudget(), !moving || paceOk)) schedule();
    return !lost;
  }

  function drawLayers(target: WebGLFramebuffer | null, tilted: boolean): void {
    for (let i = 0; i < LIVE_LAYER_ORDER.length; i++) {
      const name = LIVE_LAYER_ORDER[i],
        state = states[name];
      state.configured = shown[name] && !!layers[name];
      if (!state.configured) {
        state.ready = false;
        state.ms = 0;
        state.drawCalls = 0;
        state.triangles = 0;
        continue;
      }
      const t = performance.now();
      // Flat layers contribute through the terrain drape in tilt.
      const layer = !tilted || layers[name]?.tilts ? layers[name] : undefined;
      let drawn: ReturnType<typeof submitLayer> = false;
      if (layer) {
        try {
          if (layerFailures[name]?.owner === 'compositor:isolated') delete layerFailures[name];
          drawn = submitLayer(layer, target, 1, tilted ? undefined : group, t);
        } catch (error) {
          restoreAfterFailure();
          if (error instanceof GpuStageError && error.owner === 'compositor:isolated') layerFailures[name] = error;
          else fail(name, error, 'present');
        }
      }
      state.drawCalls = state.triangles = 0;
      if (drawn === 'drawn' && layer?.stats) {
        try {
          const own = layer.stats();
          for (const key in own) state[key] = own[key];
        } catch (error) {
          restoreAfterFailure();
          fail(name, error, 'present');
          drawn = false;
        }
      }
      state.ready = drawn !== false;
      state.ms = performance.now() - t;
      pushSample(stats.layerMs![name]!, state.ms);
      noteLiveUnit(DRAW_UNIT[name], t);
    }
  }
}
