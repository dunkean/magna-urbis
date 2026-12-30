/** WebGL2 presentation of the retained ground, water, map, town and text layers. */
import { reportMachineFrame } from '../../v2/machineTier';
import { contextBudget, gpuContext } from '../gpu/context';
import { IdleErrorRead } from '../gpu/glErrors';
import { vectorSubmission } from '../gpu/liveRasterizer';
import { deleteFence, GpuStageError, insertFence, pollFence, type GpuFence } from '../gpu/submission';
import { LIVE_CONTEXT_ATTRIBUTES, LIVE_LAYER_ORDER, forgetLiveState, resetLiveState, setLiveTargetOrigin, type LiveFrame, type LiveLayer, type LiveLayerName, type LiveLayerState, type LiveLayerStats } from './contract';
import { createGpuTimer } from './gpuTimer';
import { createIsolatedGroup, groupBounds, type GroupBounds, type GroupTarget, type IsolatedGroup } from './isolatedGroup';
import { liveStats, noteLiveUnit, pushSample } from './liveStats';
import { createRasterQuad, uploadFurniture, type RasterQuad } from './rasterQuad';
import { RestDissolve } from './restDissolve';
import { SOFTWARE_GL } from '../softwareGl';
import type { View } from '../view';
import { createFrameCamera, frameCamera, isTilted, topViewMapping } from '../world/camera';
import type { DrapeFrame, DrapeSource, WorldRelief } from '../world/contract';
import { traceLayerGpu, traceOpGpu, traceStyle } from '../style/trace';
import { installOpProbe } from './gpuOpProbe';
import { MapDrape } from '../world/mapDrape';
import { DisplayPace } from '../world/detailBudget';
import { noteDisplayFallback, noteDisplayLoss, noteDisplayRenderer } from '../displayReport';
import { readFramePixels, type ExportTile } from './readback';
import { parseColor } from '../gpu/colors';

const PACE_MIN_GAP_MS = 4;
/** A moving view keeps pace while its mean frame interval stays within this ratio of the display's period (+1 ms). */
const PACE_HOLDS = 1.4;
/** Reserve enough CPU to submit a ground tile even when the frame is behind or another pass ran long. */
const MIN_GROUND_WORK_MS = 0.5;

const WORK_MOVING_MS = 3,
  /** Behind pace, a moving slice shrinks with the lateness (every layer's share with it), down to this. */
  WORK_BEHIND_MIN_MS = 1,
  WORK_REST_MS = 8,
  WORK_VISIBLE_MS = 14,
  WORK_DRAPE_WARM_MS = 3;
/** Share of a work slice the ground may take while another layer still has work (it is first and would starve them). */
const GROUND_SHARE = 0.6;
/** Share of a slice for the map drape while it still has tiles to paint: it goes first. */
const DRAPE_SHARE = 0.5;
/** At rest, the building volumes the view shows may mesh until this long after their slice began, whatever the slice
 * of the other layers: meshing is main-thread work that queues little for the graphics process, and the districts of a
 * large town at the crafted detail took minutes at a few milliseconds a frame. The extension is theirs alone. */
const WORK_BUILDINGS_REST_MS = 16;
/** The same while the still view waits for its picture (a first display, or the houses an edit changed): what is on
 * screen does not move, so a longer slice shows only as a picture finished sooner. A gesture returns to WORK_MOVING_MS. */
const WORK_BUILDINGS_AWAITED_MS = 26;
/** Share of what is left of a slice the buildings may take while a layer after them still has work: they mesh until
 * their deadline, and the trees, the names of a tilted view and the drape waited for the whole town. */
const BUILDINGS_SHARE = 0.65;
/** A hidden page (another tab in front, a covered or minimised window) gets no animation frame. Where the page allows
 * it (LiveCompositorOptions.backgroundWork), the preparation goes on in tasks of this length. A task that had nothing
 * to do (a fence still in flight, a layer waiting for a worker) is tried again at once for BACKGROUND_SPIN_MS, then on
 * a timer, which browsers hold to about one a second in a hidden page: the loop never spins on a wait. */
const WORK_BACKGROUND_MS = 12,
  BACKGROUND_SPIN_MS = 40,
  BACKGROUND_POLL_MS = 50,
  /** A background task shorter than this that queued nothing for the graphics process did no work. */
  BACKGROUND_WORKED_MS = 1;
/** Preparation slices the GPU may have in flight. A still view that waits for its picture takes more: with two, the
 * building meshes of an edited town spent half of their time waiting for a graphics card that had nothing to do. */
const MAX_FENCES = 2,
  AWAITED_FENCES = 4;
/** A fence still silent after this is given up; the next ones are, after the second, until one is heard again. */
const FENCE_PATIENCE_MS = 1500;
const FENCE_SILENT_MS = 100;
const GROUP_BUCKET = 64;
/** A live group grows by this margin while the view moves, so a zoom does not reallocate at every bucket; at rest a
 * group holding more than `GROUP_SHRINK` times the largest area its frame asked is reallocated to that area. */
const GROUP_GROW = 1.25,
  GROUP_SHRINK = 2;
/** Share of the frame above which a layer's crop leaves the bounded multisampled group for the wide two-sample one,
 * and below which it comes back: a band, so a crop near the threshold does not flip the sample count. */
const WIDE_ENTER = 0.8,
  WIDE_LEAVE = 0.65;
/** Top-view warm-up slices of the drape in a row that may submit nothing (a source without a key, a blocked bake)
 * before the work loop stops polling it; a presented frame or a layer change starts it again. */
const WARM_IDLE_SLICES = 30;
// The released view's names should not wait behind meshes for every visible town block.
const TOP_WORK_ORDER: readonly LiveLayerName[] = ['text', 'ground', 'water', 'overlay', 'stamps', 'city', 'buildings', 'open', 'trees', 'banks', 'cave'];
const TILT_WORK_ORDER: readonly LiveLayerName[] = ['trees', ...LIVE_LAYER_ORDER.filter(name => name !== 'trees')];
/** Ignore presentation intervals that span a pause between gestures. */
const GESTURE_MS = 120;

const WORK_UNIT: Record<LiveLayerName, string> = {
  ground: 'work:ground',
  water: 'work:water',
  overlay: 'work:overlay',
  stamps: 'work:stamps',
  city: 'work:city',
  buildings: 'work:buildings',
  open: 'work:open',
  trees: 'work:trees',
  banks: 'work:banks',
  cave: 'work:cave',
  text: 'work:text',
};
const DRAW_UNIT: Record<LiveLayerName, string> = {
  ground: 'draw:ground',
  water: 'draw:water',
  overlay: 'draw:overlay',
  stamps: 'draw:stamps',
  city: 'draw:city',
  buildings: 'draw:buildings',
  open: 'draw:open',
  trees: 'draw:trees',
  banks: 'draw:banks',
  cave: 'draw:cave',
  text: 'draw:text',
};
const stats = liveStats();

interface LiveCompositorOptions {
  /** Asks the page for a new animation frame (the viewer's invalidate): the compositor never draws by itself. */
  invalidate(reason?: 'dissolve'): void;
  quality(): 'full' | 'light';
  refineAtRest?(): boolean;
  /** The relief the camera of a tilted frame stands on; undefined: a flat map. Only asked for a tilted view. */
  relief(): WorldRelief | undefined;
  /** Side of the map in metres (0: no map), for the tiles of the map drape. */
  mapSize(): number;
  overlaysUnderCanopy?(frame: LiveFrame): boolean;
  eraseOverlayCanopy?(frame: LiveFrame): void;
  /** The page is still making the picture at rest of the view (an exact paint in steps, a layer it waits for): the
   * work of the layers that only prepare a tilt (LiveLayer.tiltOnly) waits for it in a top-view frame. */
  restPending(): boolean;
  /** The current appearance request still needs its first complete visible frame. */
  visiblePending(): boolean;
  /** The preparation may go on while the page is hidden (default: it may). A page answers false where a hidden page
   * means a dark screen or another app in front (a handheld device), and work there only drains the battery. */
  backgroundWork?(): boolean;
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
  /** Advance the blend only. The caller has checked that the presented frame is still current. */
  presentDissolve(): void;
  readPresented(view: View, cssW: number, cssH: number, dpr: number): ImageData | undefined;
  readTile(tile: ExportTile, bytes: Uint8Array, output: { background: boolean; groundOnly: boolean; furniture?: HTMLCanvasElement }): boolean;
  finishReadback(): void;
  requestFrame(): void;
  /** Resume preparation without marking the displayed picture dirty. */
  requestWork(): void;
  /** Stops the background work (the page is hidden behind another view). */
  setPaused(paused: boolean): void;
  dispose(): void;
}

/** The one frame object, refilled in place every frame (layers receive it as a LiveFrame). */
type Frame = { -readonly [K in keyof Omit<LiveFrame, 'worldToPixel' | 'camera'>]: LiveFrame[K] } & { worldToPixel: [number, number, number, number]; camera: ReturnType<typeof createFrameCamera> };
/** Draws of an export tile that may find building meshes missing with no work left to build them. */
const MAX_STAND_IN_READS = 4;
/** How long the background preparation leaves the graphics card to a picture that waits to be read and asks again at each frame. */
const READ_FIRST_MS = 400;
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
  const layers: Partial<Record<LiveLayerName, LiveLayer>> = {};
  const layerFailures: Partial<Record<LiveLayerName, GpuStageError>> = {};
  const shown: Record<LiveLayerName, boolean> = { ground: true, water: true, overlay: true, stamps: true, city: true, buildings: true, open: true, trees: true, banks: true, cave: true, text: true };
  const states = {} as Record<LiveLayerName, LiveLayerState>;
  for (const name of LIVE_LAYER_ORDER) {
    states[name] = stats.layers[name] = { drawCalls: 0, triangles: 0, ms: 0, ready: false, configured: false };
    stats.layerMs![name] ??= [];
    stats.pending[name] = false;
  }
  delete stats.errors;

  const newFrame = (): Frame => ({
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
    camera: createFrameCamera(),
    drape: undefined,
    target: null,
    now: 0,
    moving: false,
    quality: 'full',
  });
  const frame = newFrame(),
    exportFrame = newFrame();
  /** A frame was drawn since the context was (re)created: `frame` describes it. */
  let frameValid = false,
    lastFrameAt = 0,
    wasMoving = false,
    styleW = 0,
    styleH = 0;
  /** Pace of a moving view against the display's refresh (DisplayPace). Preparation shares the task of a moving
   * frame. Behind pace the ground gets a small slice in either quality and every layer's slice shrinks. */
  const pace = new DisplayPace();
  let paceOk = true;
  const movingWorkBudget = (): number => (paceOk ? WORK_MOVING_MS : Math.max(WORK_BEHIND_MIN_MS, (WORK_MOVING_MS * pace.period) / pace.mean()));
  /** `presented` when a work frame last ran a moving view's slice: the next drawn frame then skips its own slice, so a
   * displayed frame carries one slice while preparation goes on between camera frames. */
  let workSliced = -1;
  let warmIdle = 0;
  /** Refills the frame for a view. `frame.rect` is `viewRect(view, cssW, cssH)` (render/view.ts). */
  const fillFrame = (frame: Frame, view: View, cssW: number, cssH: number, dpr: number, moving: boolean, now: number): void => {
    const width = Math.max(1, Math.round(cssW * dpr)),
      height = Math.max(1, Math.round(cssH * dpr));
    const hw = cssW / (2 * view.scale),
      hh = cssH / (2 * view.scale);
    frame.view.cx = view.cx;
    frame.view.cy = view.cy;
    frame.view.scale = view.scale;
    frame.view.indoor = view.indoor;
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
    frameCamera(frame.camera, view, cssW, cssH, width, height, dpr, isTilted(view) ? options.relief() : undefined);
    frame.drape = frame.camera.tilted ? drape.tiles : undefined;
    frame.materialLight = layers.ground?.materialLight?.();
    frame.sceneSun = frame.materialLight ?? layers.city?.sceneSun?.();
    frame.target = null;
    frame.now = now;
    frame.moving = moving;
    frame.blendingScene = false;
    frame.quality = options.quality();
    frame.refineAtRest = options.refineAtRest?.() ?? true;
    frame.exportBackground = undefined;
  };
  const syncLiveBudget = (): void => {
    const limit = contextBudget(frame.quality);
    if (gpu.ledger.limit !== limit) {
      gpu.ledger.limit = limit;
      if (gpu.ledger.used() > limit) {
        sceneGroup.drop();
        dissolve.release();
        dropLiveGroups();
      }
    }
  };

  // --- own GL resources (rebuilt after a context loss) ---------------------------------------------------------------
  let quad: RasterQuad | undefined;
  const sceneGroup = createIsolatedGroup(gl, 'compositor:scene');
  /** Softens what changes in the picture just after the camera stops. */
  const dissolve = new RestDissolve(gl);
  /** `sceneGroup` still holds the picture on screen. */
  let sceneShown = false;
  const group = createIsolatedGroup(gl, 'compositor:isolated');
  const boundedGroup = createIsolatedGroup(gl, 'compositor:isolated-bounds');
  const wideGroup = createIsolatedGroup(gl, 'compositor:isolated-wide');
  const dropLiveGroups = (): void => {
    group.drop();
    boundedGroup.drop();
    wideGroup.drop();
  };
  const captureGroup = createIsolatedGroup(gl, 'compositor:export');
  const captureIsolation = createIsolatedGroup(gl, 'compositor:export-isolated');
  const timer = createGpuTimer(gl, (ms, moving) => {
    pushSample(stats.gpuMs, ms);
    if (moving) pushSample((stats.gpuMovingMs ??= []), ms);
  });
  const opProbe = traceOpGpu ? installOpProbe(gl, (stats.opGpu ??= { frames: 0, ops: {} })) : undefined;
  const layerTimers = traceLayerGpu
    ? (Object.fromEntries((['clear', 'resolve', ...LIVE_LAYER_ORDER] as const).map(name => [name, createGpuTimer(gl, (ms, moving) => pushSample(((stats.layerGpuMs ??= {})[moving ? name : `${name}@rest`] ??= []), ms))])) as Record<
        'clear' | 'resolve' | LiveLayerName,
        ReturnType<typeof createGpuTimer>
      >)
    : undefined;
  let maxSamples = 1,
    twoSamples = false;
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
    // WebGL can round a two-sample request up to four when the format only supports four.
    const colorSamples = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA8, gl.SAMPLES) as Int32Array | undefined;
    const depthSamples = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, gl.SAMPLES) as Int32Array | undefined;
    twoSamples = !!colorSamples?.includes(2) && !!depthSamples?.includes(2);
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
  /** The next slice: an animation frame of a visible page; a posted task (its number), or a timer, of a hidden one. */
  let workFrame: number | undefined, workTask: number | undefined, workTimer: ReturnType<typeof setTimeout> | undefined;
  let tasksPosted = 0;
  /** When the current run of background tasks with nothing to do began (-1: the last one worked). */
  let idleSince = -1;
  /** Made at the first background task: a page that is never hidden opens no port. */
  let channel: MessageChannel | undefined;
  const cancelWork = (): void => {
    if (workFrame !== undefined) cancelAnimationFrame(workFrame);
    workFrame = undefined;
    // A task already posted arrives under a number that is no longer awaited.
    workTask = undefined;
    clearTimeout(workTimer);
    workTimer = undefined;
  };
  const hiddenPage = (): boolean => document.hidden === true;
  /** Inside a frame or a work slice: a frame request raised now comes from a live layer (LiveCompositor.busy). */
  let busy = 0;
  /** Back-pressure of the preparation. A slice queues work for the graphics process (tile bakes with the terrain
   * shader, mesh and texture uploads, overlay bakes) in a few milliseconds of main-thread time, but that work takes
   * the graphics process far longer: slices following each other at rest piled up hundreds of milliseconds of it, and
   * the first frame of the next gesture waited behind the pile (measured 100 to 580 ms on a large town). A fence
   * closes each slice. Two slices may be in flight, the second only in a later frame than the first (at rest, of the page: nothing new may be presented): the
   * fence reports a frame or more late (several on a loaded CPU, where the graphics process is starved), and one slice
   * per round trip left the tiles of a pan a frame or more apart. Each slice keeps its own budget, so a frame still
   * gets at most one slice of work and the pile is two slices at most. The poll never waits. */
  const fences: { fence: GpuFence; frame: number; at: number }[] = [];
  /** Frames presented; the same and the page's frames at rest, for the in-flight rule above. */
  let presented = 0,
    ticks = 0;
  let workFailure: GpuStageError | undefined,
    submitted = false,
    /** The last slice asked for was admitted (false: it waited behind a fence and ran nothing). */
    admitted = false;
  let fencePatience = FENCE_PATIENCE_MS;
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
  /** The view is still and waits for its picture: no gesture nor animation is at stake between two slices. */
  const awaited = (): boolean => frameValid && !frame.moving && options.visiblePending();
  const admitWork = (): 'ready' | 'pending' | 'unavailable' => {
    if (workFailure || lost || disposed || gl.isContextLost()) return 'unavailable';
    while (fences.length) {
      const state = pollFence(gl, fences[0].fence);
      // The fence only paces the preparation: one the driver never tells about (seen on Vulkan) must not end it for good.
      if (state === 'pending' && performance.now() - fences[0].at < fencePatience) break;
      if (state === 'failed') {
        failWork('GPU preparation fence failed.');
        return 'unavailable';
      }
      if (state === 'lost') {
        releaseFences();
        return 'unavailable';
      }
      fencePatience = state === 'pending' ? FENCE_SILENT_MS : FENCE_PATIENCE_MS;
      deleteFence(gl, fences.shift()!.fence);
    }
    if (fences.length >= (awaited() ? AWAITED_FENCES : MAX_FENCES) || fences[fences.length - 1]?.frame === ticks) return 'pending';
    submitted = false;
    return 'ready';
  };
  /** While the page shows nothing new, Chrome on Direct3D tells a finished submission about 270 ms late instead of at the
   * next frame, and the preparation of a view at rest waited on it at every slice. One pixel nobody can see changes with
   * each submission: the page presents a frame, and the fence is read on time. */
  let beat: HTMLElement | undefined;
  const wakePage = (): void => {
    const host = canvas.parentElement;
    if (!host || hiddenPage()) return;
    if (!beat) {
      beat = document.createElement('i');
      beat.setAttribute('aria-hidden', 'true');
      beat.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;background:#000;pointer-events:none';
    }
    if (beat.parentElement !== host) host.append(beat);
    beat.style.opacity = beat.style.opacity === '0.004' ? '0.008' : '0.004';
  };
  /** When a picture last asked to be read and was refused: the preparation in the background steps aside for it, or it would take the
   * graphics card again at every frame, for as long as it has work. */
  let readRefused = -Infinity;
  const admitRead = (): 'ready' | 'pending' | 'unavailable' => {
    const admission = admitWork();
    readRefused = admission === 'pending' ? performance.now() : -Infinity;
    // The caller asks again at each frame: the fence is read on time only while the page presents something.
    if (admission === 'pending') wakePage();
    return admission;
  };
  const fenceWork = (): void => {
    if (!submitted || lost || disposed || gl.isContextLost()) return;
    const fence = insertFence(gl);
    if (!fence.sync) {
      if (!gl.isContextLost()) failWork('Could not insert a GPU preparation fence.');
      return;
    }
    fences.push({ fence, frame: ticks, at: performance.now() });
    wakePage();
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
  const drape = new MapDrape(gl, { mapSize: options.mapSize, invalidate: options.invalidate, releaseFlatTargets: dropLiveGroups });
  stats.drape = drape.stats;
  const presentedDrape: DrapeFrame = { camera: { tilted: false, pitch: 0 }, view: { cx: 0, cy: 0 }, dpr: 1, width: 0, height: 0, moving: false, quality: 'full' };
  /** The sources of the flat layers shown, bottom first: refilled at each slice. */
  const drapeSources: DrapeSource[] = [],
    submittedDrapeLayers: LiveLayerName[] | undefined = traceStyle ? [] : undefined;
  let bakedDrapeLayers: readonly LiveLayerName[] | undefined;
  /** Tiles of the drape are still to bake; the drape got no time in the last slice (the layers took it all). */
  let drapePending = false,
    drapeWaited = false;
  let drapeFailure: GpuStageError | undefined;
  /** Draws of the current export tile that found coarser building meshes than it asks for. */
  let standInReads = 0;
  /** One slice of the drape's baking for the last frame, with what is `left` of the slice. True while tiles are
   * pending. The drape comes after the layers in a slice; when they left it nothing it comes first in the next one:
   * layers with long preparation (a large town, the volumes) would otherwise keep it waiting for as long as it lasts. */
  const drapeWork = (left: number, refine: boolean): boolean => {
    const tilted = presentedDrape.camera.tilted;
    if (drapeFailure) return false;
    // Behind the display's pace, as the ground: the tiles wait. Out of time: the drape goes first next time.
    if (tilted && (!refine || left <= 0.2)) {
      drapeWaited = refine;
      return (drapePending = true);
    }
    drapeWaited = false;
    drapeSources.length = 0;
    if (submittedDrapeLayers) submittedDrapeLayers.length = 0;
    for (const name of LIVE_LAYER_ORDER) {
      const source = layers[name]?.drape;
      if (source && shown[name]) {
        drapeSources.push(source);
        submittedDrapeLayers?.push(name);
      }
    }
    let pending = false;
    try {
      resetLiveState(gl, null, frame.width, frame.height);
      const unit = performance.now();
      const { baked } = drape.stats;
      const before = vectorSubmission(gl);
      try {
        pending = drape.work(left, presentedDrape, drapeSources);
      } finally {
        if (!submitted) submitted = drape.submittedWork() || vectorSubmission(gl) !== before;
      }
      if (tilted && drapeSources.length && !pending && !drape.tiles.pageCount() && options.mapSize() > 0) {
        throw new GpuStageError('allocate', 'drape', 'Could not allocate coarse map-drape coverage.', gpu.generation);
      }
      if (submittedDrapeLayers && drape.stats.baked !== baked && (bakedDrapeLayers?.length !== submittedDrapeLayers.length || submittedDrapeLayers.some((name, index) => name !== bakedDrapeLayers?.[index]))) {
        bakedDrapeLayers = [...submittedDrapeLayers];
      }
      noteLiveUnit('work:drape', unit);
    } catch (error) {
      restoreAfterFailure();
      if (!gl.isContextLost() && tilted) {
        drapeFailure = error instanceof GpuStageError ? error : new GpuStageError('bake', 'drape', String(error), gpu.generation, undefined, undefined, { cause: error });
        console.warn('Live compositor: the map drape failed.', error);
        options.invalidate();
      }
      pending = false;
    }
    drapePending = tilted && pending;
    return pending;
  };
  const mayWarmDrape = (last: Frame): boolean => presentedDrape.width > 0 && !presentedDrape.camera.tilted && !presentedDrape.moving && last.refineAtRest !== false && options.mapSize() > 0 && LIVE_LAYER_ORDER.some(name => shown[name] && layers[name]?.drape);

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

  const runWork = (budgetMs: number, refine = true, idle = false): boolean => {
    if (performance.now() - readRefused < READ_FIRST_MS) {
      admitted = false;
      return true;
    }
    const admission = admitWork();
    admitted = admission === 'ready';
    if (!admitted) return admission === 'pending';
    busy++;
    let pending = false;
    try {
      pending = workSlice(budgetMs, refine, idle);
    } finally {
      busy--;
      fenceWork();
    }
    return pending && !workFailure;
  };
  /** Behind the display's pace, leave a small ground slice while other layers continue their preparation. */
  const workSlice = (budgetMs: number, refine: boolean, idle: boolean): boolean => {
    if (lost || disposed || !init()) return false;
    const started = performance.now(),
      last = frameValid ? frame : undefined;
    let pending = false,
      othersPending = false;
    const tilted = presentedDrape.camera.tilted;
    const coarseDrape = tilted && !drape.tiles.pageCount();
    // The streets on the ground come before the finer houses: a blurred street shows, a wall without its windows hardly does.
    // At low frame rates refinement may be suspended for the whole gesture.
    // Keep genuinely undersampled streets moving within the reduced slice,
    // leaving at least the usual half millisecond for the ground.
    const urgentInk = tilted && !refine && !!presentedDrape.moving && drape.magnifiedInk;
    const drapeFirst = tilted && (coarseDrape || drapeWaited || drapePending || urgentInk);
    if (drapeFirst && drapeWork(coarseDrape || (drapeWaited && !urgentInk) ? budgetMs : budgetMs * DRAPE_SHARE, refine || coarseDrape || urgentInk)) pending = true;
    for (let i = 1; i < LIVE_LAYER_ORDER.length; i++) othersPending ||= !!stats.pending[LIVE_LAYER_ORDER[i]];
    // In the top view the volumes only prepare a later tilt: they take what the picture on screen leaves.
    let shownPending = !!last && !last.camera.tilted && (options.restPending() || options.visiblePending());
    if (last && !last.camera.tilted) for (const name of LIVE_LAYER_ORDER) shownPending ||= shown[name] && !layers[name]?.tiltOnly && !!stats.pending[name];
    if (idle && last && !last.moving && !shownPending && warmIdle < WARM_IDLE_SLICES && mayWarmDrape(last)) {
      // A warm-up that submits nothing is waiting for a source: it polls a bounded number of times, not forever.
      const warming = drapeWork(Math.min(WORK_DRAPE_WARM_MS, budgetMs), true);
      warmIdle = warming && !drape.submittedWork() ? warmIdle + 1 : 0;
      if (warming && warmIdle < WARM_IDLE_SLICES) pending = true;
    }
    const firstTrees = !!last?.camera.tilted && !stats.layers.trees?.instances;
    const groundAllowance = refine ? budgetMs * (othersPending || drapePending ? GROUND_SHARE : 1) : MIN_GROUND_WORK_MS;
    const order = firstTrees ? TILT_WORK_ORDER : tilted ? LIVE_LAYER_ORDER : TOP_WORK_ORDER;
    /** Time the buildings were given past the slice (WORK_BUILDINGS_REST_MS): the layers after them do not pay for it. */
    let extended = 0;
    for (let at = 0; at < order.length; at++) {
      const name = order[at],
        layer = layers[name];
      // The road and town texture is part of the tilted ground. Once its sources have had their slice,
      // let it use the remaining upload time before the next placement of names.
      if (name === 'text' && tilted && !drapeFirst && drapeWork(budgetMs + extended - (performance.now() - started), refine)) pending = true;
      if (!layer?.work || (last?.refineAtRest === false && !last.moving && !last.camera.tilted && layer.tiltOnly)) {
        stats.pending[name] = false;
        continue;
      }
      if (shownPending && layer.tiltOnly) {
        pending ||= !!stats.pending[name];
        continue;
      }
      let left = budgetMs + extended - (performance.now() - started);
      if (name === 'ground') left = Math.max(MIN_GROUND_WORK_MS, Math.min(left, groundAllowance));
      // The buildings mesh until their deadline: a bounded share while a later layer or the drape waits, and at rest,
      // when the view shows them, an extension of their own.
      let ownShare = Infinity,
        extension = 0;
      if (name === 'buildings') {
        let laterPending = drapePending;
        for (let later = at + 1; later < order.length && !laterPending; later++) laterPending = !!stats.pending[order[later]] && !!layers[order[later]]?.work;
        if (laterPending) left = Math.max(0, left) * BUILDINGS_SHARE;
        ownShare = Math.max(0, left);
        if (refine && last && !last.moving && shown.buildings && (last.camera.tilted || !layer.tiltOnly)) extension = Math.max(0, (options.visiblePending() ? WORK_BUILDINGS_AWAITED_MS : WORK_BUILDINGS_REST_MS) - budgetMs);
        left = ownShare + extension;
      }
      // Ground, drape and buildings can consume a tilt slice before the near forest gets its first upload.
      // Give it a bounded share of the same submission, leaving the two-fence admission policy in charge.
      if (firstTrees && name === 'trees') left = Math.min(left, budgetMs * 0.55);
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
        if (extension > 0) extended += Math.min(extension, Math.max(0, performance.now() - unit - ownShare));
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
    resetLiveState(gl, null, frame.width, frame.height);
    return pending;
  };
  const restWorkBudget = (): number => (options.visiblePending() ? WORK_VISIBLE_MS : WORK_REST_MS);
  const onWorkFrame = (): void => {
    workFrame = workTimer = undefined;
    if (lost || disposed || paused || workFailure) return;
    // Prepare between input frames even if the viewer did not request another draw.
    const moving = frameValid && frame.moving;
    if (moving) workSliced = presented;
    else ticks++;
    if (runWork(moving ? movingWorkBudget() : restWorkBudget(), !moving || paceOk, true)) schedule();
  };
  /** One slice of a hidden page: nothing is presented, so no frame is at stake and no gesture is under way. */
  const onBackgroundWork = (): void => {
    if (lost || disposed || paused || workFailure) return;
    // The page was hidden during a gesture: its last frame would keep the layers in their moving mode for good.
    if (frameValid) frame.moving = false;
    const started = performance.now();
    const pending = runWork(WORK_BACKGROUND_MS, true, true);
    const worked = admitted && (submitted || performance.now() - started >= BACKGROUND_WORKED_MS);
    idleSince = worked ? -1 : idleSince < 0 ? started : idleSince;
    if (pending) schedule();
  };
  const onBackgroundTask = (event: MessageEvent): void => {
    if (event.data !== workTask) return;
    workTask = undefined;
    onBackgroundWork();
  };
  const onBackgroundTimer = (): void => {
    workTimer = undefined;
    onBackgroundWork();
  };
  const schedule = (): void => {
    if (workFrame !== undefined || workTask !== undefined || workTimer !== undefined || lost || disposed || paused || workFailure) return;
    if (!hiddenPage() || options.backgroundWork?.() === false) {
      // The browser may show few frames while a town is made again: the slices of an awaited picture follow each other
      // without them, input between two.
      if (awaited()) workTimer = setTimeout(onWorkFrame, 0);
      else workFrame = requestAnimationFrame(onWorkFrame);
      return;
    }
    // Timers of a hidden page are held to about one a second; a posted task is not.
    if ((idleSince >= 0 && performance.now() - idleSince >= BACKGROUND_SPIN_MS) || typeof MessageChannel !== 'function') {
      workTimer = setTimeout(onBackgroundTimer, BACKGROUND_POLL_MS);
      return;
    }
    if (!channel) {
      channel = new MessageChannel();
      channel.port1.onmessage = onBackgroundTask;
    }
    workTask = ++tasksPosted;
    channel.port2.postMessage(workTask);
  };
  /** The page was hidden or shown: the slice waiting on the other clock moves to the one that now runs. */
  const onVisibility = (): void => {
    if (workFrame === undefined && workTask === undefined && workTimer === undefined) return;
    cancelWork();
    idleSince = -1;
    schedule();
  };
  document.addEventListener?.('visibilitychange', onVisibility);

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
    dissolve.release(true);
    group.contextLost();
    boundedGroup.contextLost();
    wideGroup.contextLost();
    captureGroup.contextLost();
    captureIsolation.contextLost();
    timer.contextLost();
    opProbe?.contextLost();
    if (layerTimers) for (const each of Object.values(layerTimers)) each.contextLost();
    drape.contextLost();
    presentedDrape.camera.tilted = false;
    presentedDrape.width = 0;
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

  const drawIsolated = (frame: Frame, layer: LiveLayer, g: GroupTarget, target: WebGLFramebuffer | null, opacity: number, bounds: GroupBounds, live: boolean): boolean => {
    const { fbo, resolve, texture, samples } = g;
    const { width, height } = frame;
    const [left, bottom, right, top] = bounds;
    const local: GroupBounds = live ? [0, 0, right - left, top - bottom] : bounds;
    // Nothing samples the unused part of a live scratch target. A whole-attachment clear lets D3D clear metadata instead of drawing a scissored quad.
    const clippedClear = !live && (local[0] !== 0 || local[1] !== 0 || local[2] !== g.width || local[3] !== g.height);
    const crownMask = layer.name === 'overlay' && shown.ground && !!options.overlaysUnderCanopy?.(frame);
    const multiplyGroup = live && !crownMask && !!layer.multiplyGroup?.();
    frame.target = fbo;
    try {
      const clearing = opProbe?.group('group clear');
      if (live && (left || bottom)) setLiveTargetOrigin(gl, { target: fbo, left, bottom });
      resetLiveState(gl, fbo, width, height);
      const base = multiplyGroup ? 1 : 0;
      gl.clearColor(base, base, base, 0);
      gl.clearDepth(1);
      gl.clearStencil(0);
      if (clippedClear) {
        gl.scissor(left, bottom, right - left, top - bottom);
        gl.enable(gl.SCISSOR_TEST);
      }
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      if (clippedClear) gl.disable(gl.SCISSOR_TEST);
      if (clearing) opProbe!.endGroup();
      frame.freshGroup = !clippedClear;
      layer.draw(frame, multiplyGroup);
      if (crownMask) options.eraseOverlayCanopy?.(frame);
    } finally {
      frame.freshGroup = false;
      if (live) setLiveTargetOrigin(gl);
      frame.target = target;
    }
    if (layer.failure?.()) return false;
    if (samples > 1) {
      const resolving = opProbe?.group('group resolve');
      blit(fbo, resolve, local);
      if (resolving) opProbe!.endGroup();
    }
    const composing = opProbe?.group('group composite');
    resetLiveState(gl, target, width, height);
    quad!.draw(
      texture,
      (left * 2) / width - 1,
      (bottom * 2) / height - 1,
      (right * 2) / width - 1,
      (top * 2) / height - 1,
      opacity,
      local[0] / g.width,
      local[1] / g.height,
      local[2] / g.width,
      local[3] / g.height,
      live && samples === 1 && layer.name !== 'city' && layer.name !== 'overlay',
      multiplyGroup,
    );
    if (composing) opProbe!.endGroup();
    return true;
  };

  // Water's clips use the scene stencil, and its paints are all source-over.
  const needsGroup = (frame: LiveFrame, layer: LiveLayer, opacity: number): boolean => opacity < 1 || (layer.name === 'overlay' && shown.ground && !!options.overlaysUnderCanopy?.(frame)) || (layer.requiresIsolation?.(frame) ?? layer.name !== 'water');

  /** Layers whose crop uses the wide group (the WIDE_ENTER / WIDE_LEAVE band). */
  const wideLayers = new Set<LiveLayerName>();
  /** Largest area each live group was asked for in the current frame. */
  const groupPeaks = new Map<IsolatedGroup, [width: number, height: number]>();
  /** A live group covering the crop. It is reused whenever it covers it and otherwise only grows (by a margin while
   * moving, without passing `maxArea`); shrinkLiveGroups shrinks it at rest. */
  const liveGroup = (g: IsolatedGroup, frame: Frame, cropWidth: number, cropHeight: number, samples: number, maxArea = Infinity): GroupTarget | undefined => {
    const { width, height } = frame;
    const needWidth = Math.min(width, Math.ceil(cropWidth / GROUP_BUCKET) * GROUP_BUCKET),
      needHeight = Math.min(height, Math.ceil(cropHeight / GROUP_BUCKET) * GROUP_BUCKET);
    const peak = groupPeaks.get(g);
    if (peak) {
      peak[0] = Math.max(peak[0], needWidth);
      peak[1] = Math.max(peak[1], needHeight);
    } else groupPeaks.set(g, [needWidth, needHeight]);
    const held = g.target();
    const same = held?.samples === samples;
    if (held && same && held.width >= needWidth && held.height >= needHeight) return held;
    let storageWidth = Math.max(needWidth, held && same ? held.width : 0),
      storageHeight = Math.max(needHeight, held && same ? held.height : 0);
    if (frame.moving) {
      const grownWidth = Math.min(width, Math.max(storageWidth, Math.ceil((needWidth * GROUP_GROW) / GROUP_BUCKET) * GROUP_BUCKET)),
        grownHeight = Math.min(height, Math.max(storageHeight, Math.ceil((needHeight * GROUP_GROW) / GROUP_BUCKET) * GROUP_BUCKET));
      if (grownWidth * grownHeight <= maxArea) {
        storageWidth = grownWidth;
        storageHeight = grownHeight;
      }
    }
    return g.ensure(storageWidth, storageHeight, samples);
  };
  /** After a frame: at rest, a live group far larger than its frame needed is reallocated to that need. */
  const shrinkLiveGroups = (moving: boolean): void => {
    if (!moving) {
      for (const [g, [width, height]] of groupPeaks) {
        const held = g.target();
        if (held && held.width * held.height > GROUP_SHRINK * width * height) g.ensure(width, height, held.samples);
      }
    }
    groupPeaks.clear();
  };

  const submitLayer = (frame: Frame, layer: LiveLayer, target: WebGLFramebuffer | null, samples: number, isolation: typeof group | undefined, started?: number): false | 'empty' | 'drawn' => {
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
    const live = isolation === group;
    if (live && !needsGroup(frame, layer, opacity)) {
      layer.draw(frame);
      if (layer.drawOver) {
        resetLiveState(gl, target, width, height);
        layer.drawOver(frame);
      }
      return layer.failure?.() ? false : 'drawn';
    }
    if (opacity > 0) {
      let rectangle = layer.isolationBounds?.(frame);
      if (!rectangle && live && layer.name === 'overlay') {
        const side = options.mapSize();
        // The cartography is clipped to the map. Include a pixel at its edge for filtered replay rasters.
        const edge = 1 / (frame.view.scale * frame.dpr);
        if (side > 0) rectangle = { minX: -edge, minY: -edge, maxX: side + edge, maxY: side + edge };
      }
      const bounds = groupBounds(frame, rectangle);
      const cropWidth = bounds[2] - bounds[0],
        cropHeight = bounds[3] - bounds[1];
      if (cropWidth <= 0 || cropHeight <= 0) return 'empty';
      let g: GroupTarget | undefined;
      if (live) {
        const share = (Math.min(width, Math.ceil(cropWidth / GROUP_BUCKET) * GROUP_BUCKET) * Math.min(height, Math.ceil(cropHeight / GROUP_BUCKET) * GROUP_BUCKET)) / (width * height);
        const wide = wideLayers.has(layer.name) ? share > WIDE_LEAVE : share > WIDE_ENTER;
        if (wide) wideLayers.add(layer.name);
        else wideLayers.delete(layer.name);
        // Vector edges keep the same sample pattern when the map or town crosses the wide-group threshold.
        const vector = layer.name === 'city' || layer.name === 'overlay';
        if (samples > 1 && (!wide || vector)) g = liveGroup(boundedGroup, frame, cropWidth, cropHeight, samples, vector ? width * height : width * height * WIDE_ENTER);
        if (!g && samples > 1 && twoSamples) g = liveGroup(wideGroup, frame, cropWidth, cropHeight, 2);
        g ??= liveGroup(group, frame, cropWidth, cropHeight, 1);
      } else g = isolation.ensure(width, height, samples) ?? (samples > 1 ? isolation.ensure(width, height) : undefined);
      if (!g) throw new GpuStageError('allocate', 'compositor:isolated', `Could not allocate the ${width}×${height} isolated target for ${layer.name}.`, gpu.generation);
      if (started !== undefined) noteLiveUnit('group', started);
      if (!drawIsolated(frame, layer, g, target, opacity, bounds, live)) return false;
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
      warmIdle = 0;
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
      warmIdle = 0;
      schedule();
    },
    lookChanged() {
      drapeFailure = undefined;
      warmIdle = 0;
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
      fillFrame(frame, view, cssW, cssH, dpr, false, performance.now());
      syncLiveBudget();
      frameValid = true;
      busy++;
      try {
        resetLiveState(gl, null, frame.width, frame.height);
        if (!layer.ready(frame)) return false;
        if (!layer.isolated || frame.camera.tilted || !group.rejected(frame.width, frame.height)) return true;
        const opacity = layer.opacity?.() ?? 1;
        return opacity <= 0 || !needsGroup(frame, layer, opacity) || layer.contributes?.(frame) === false;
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
        return drawFrame(frame, view, cssW, cssH, dpr, moving);
      } finally {
        busy--;
      }
    },
    presentDissolve() {
      if (!dissolve.running || lost || disposed) return;
      const scene = sceneGroup.target();
      // A readback may have borrowed the scene texture between presentations.
      if (!sceneShown || !scene || !quad) return options.invalidate();
      const { width, height } = canvas;
      resetLiveState(gl, null, width, height);
      showScene(dissolve.mix(quad, scene.texture, performance.now(), waitingForPicture(presentedDrape.camera.tilted)), width, height);
      resetLiveState(gl, null, width, height);
      continueDissolve(false);
    },
    readPresented(view, cssW, cssH, dpr) {
      if (lost || disposed || !init()) return undefined;
      if (admitRead() !== 'ready') return undefined;
      busy++;
      let output: ImageData | undefined;
      try {
        if (!drawFrame(exportFrame, view, cssW, cssH, dpr, false, true)) return undefined;
        const { width, height } = exportFrame;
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
      const admission = admitRead();
      if (admission === 'unavailable') throw workFailure ?? new Error('The WebGL compositor is unavailable for export.');
      if (admission === 'pending') return false;
      busy++;
      let complete: boolean;
      try {
        complete = readTile(tile, bytes, output);
      } catch (error) {
        restoreAfterFailure();
        throw error;
      } finally {
        exportFrame.exportBackground = undefined;
        exportFrame.target = null;
        resetLiveState(gl, null, canvas.width, canvas.height);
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
    requestWork: schedule,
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
      document.removeEventListener?.('visibilitychange', onVisibility);
      channel?.port1.close();
      channel = undefined;
      idleErrors.cancel();
      releaseFences();
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      opProbe?.dispose();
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
        dissolve.release();
        dropLiveGroups();
        captureGroup.drop();
        captureIsolation.drop();
        quad?.dispose();
        timer.dispose();
        if (layerTimers) for (const each of Object.values(layerTimers)) each.dispose();
      }
      quad = undefined;
      canvas.remove();
      beat?.remove();
      stats.active = false;
      stats.reason = 'disposed';
      // Frees the GPU memory now rather than at the next collection of the canvas.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
  function readTile(tile: ExportTile, pixels: Uint8Array, output: { background: boolean; groundOnly: boolean; furniture?: HTMLCanvasElement }): boolean {
    const { view, width, height } = tile;
    const frame = exportFrame;
    fillFrame(frame, view, width, height, 1, false, performance.now());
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
      if ((name === 'water' || name === 'stamps' || name === 'overlay') && !layer.ready(frame)) pending = true;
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
      if (!submitLayer(frame, layer, fbo, maxSamples, captureIsolation)) throw layer.failure?.() ?? new Error(`The export ${name} layer is unavailable.`);
    }
    // The draw is what asks for the meshes of this scale: a tile that shows coarser ones is drawn again once they are built. Those that no
    // work brings (memory) are accepted.
    if (layers.buildings?.stats?.()?.standIns && standInReads++ < MAX_STAND_IN_READS) return false;
    standInReads = 0;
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

  function showScene(picture: WebGLTexture, width: number, height: number): void {
    resetLiveState(gl, null, width, height);
    gl.disable(gl.BLEND);
    quad!.draw(picture, -1, -1, 1, 1, 1);
  }

  // A queued upload extends the dissolve, but work runs independently and
  // invalidates the picture on arrival. Hidden layers cannot delay this view.
  function waitingForPicture(tilted: boolean): boolean {
    if (tilted && (drapePending || drapeWaited)) return true;
    return LIVE_LAYER_ORDER.some(name => {
      const layer = layers[name];
      return shown[name] && stats.pending[name] && !!layer && (tilted ? !!(layer.tilts || layer.drape) : !layer.tiltOnly);
    });
  }

  function continueDissolve(redraw: boolean): void {
    stats.dissolving = sceneShown && dissolve.running;
    // Once the scene is complete, the animation changes only the mix of two retained textures.
    // A tile arriving in the meantime still requests a full frame through the normal revision.
    if (stats.dissolving) queueMicrotask(() => options.invalidate(redraw ? undefined : 'dissolve'));
  }

  function drawFrame(frame: Frame, view: View, cssW: number, cssH: number, dpr: number, moving: boolean, readback = false): boolean {
    const started = performance.now();
    fillFrame(frame, view, cssW, cssH, dpr, moving, started);
    if (!readback) {
      syncLiveBudget();
      frameValid = true;
    }
    if (readback && frame.drape) frame.drape = drape.captureTiles;
    const width = frame.width,
      height = frame.height;
    if (canvas.width !== width || canvas.height !== height) {
      dropLiveGroups();
      forgetLiveState(gl);
    }
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    if (styleW !== cssW || styleH !== cssH) {
      styleW = cssW;
      styleH = cssH;
      canvas.style.width = cssW + 'px';
      canvas.style.height = cssH + 'px';
    }
    // Keep street edges at the same sample pattern throughout an overhead gesture and its release.
    const samples = frame.refineAtRest === false || (frame.camera.tilted && frame.quality === 'light' && moving) ? 1 : maxSamples;
    const { camera } = frame;
    const tilted = camera.tilted,
      held = sceneGroup.target(),
      scene = samples > 1 ? sceneGroup.ensure(width, height, samples) : undefined;
    if (!readback) dissolve.begin(view, width, height, started, sceneShown && scene && scene === held ? scene.resolve : undefined);
    sceneShown = !readback && !!scene;
    frame.blendingScene = sceneShown && !moving && dissolve.coversRefinement(started);
    const target = scene?.fbo ?? null;
    let redraw = false;
    if (traceStyle && !layerTimers && !opProbe) timer.begin(moving);
    opProbe?.frame(moving);
    try {
      if (readback) submitted = true;
      layerTimers?.clear.begin(moving);
      resetLiveState(gl, target, width, height);
      gl.clearColor(paperColor[0], paperColor[1], paperColor[2], 1);
      gl.clearDepth(1);
      gl.clearStencil(0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      layerTimers?.clear.end();
      drawLayers(frame, target, tilted, scene?.samples ?? 1);
      if (!readback) shrinkLiveGroups(moving);
      if (scene) {
        layerTimers?.resolve.begin(moving);
        blit(scene.fbo, scene.resolve, [0, 0, width, height]);
        redraw = moving || LIVE_LAYER_ORDER.some(name => {
          const layer = layers[name];
          return shown[name] && layer?.changing && (tilted ? layer.tilts : !layer.tiltOnly) && layer.changing();
        });
        showScene(readback ? scene.texture : dissolve.mix(quad!, scene.texture, started, redraw || waitingForPicture(tilted)), width, height);
        layerTimers?.resolve.end();
      }
    } finally {
      frame.target = null;
      opProbe?.endFrame();
      resetLiveState(gl, null, width, height);
      timer.end();
    }
    idleErrors.schedule();
    if (lost || gl.isContextLost()) return false;
    if (readback) return true;
    const presentation = presentedDrape;
    presentation.camera.tilted = camera.tilted;
    presentation.camera.pitch = camera.pitch;
    presentation.view.cx = view.cx;
    presentation.view.cy = view.cy;
    presentation.dpr = dpr;
    presentation.width = width;
    presentation.height = height;
    presentation.moving = moving;
    presentation.quality = frame.quality;
    if (!tilted) {
      drapeFailure = undefined;
      drapePending = drapeWaited = false;
    }
    stats.active = true;
    // The dissolve needs the next frame: asked after this one, not from inside it.
    continueDissolve(redraw);
    if (traceStyle) stats.drapeLayers = tilted && drape.stats.tiles ? bakedDrapeLayers : undefined;
    if (!workFailure) delete stats.reason;
    stats.frames++;
    presented++;
    ticks++;
    pushSample(stats.frameMs, performance.now() - started);
    if (moving && wasMoving) {
      const gap = started - lastFrameAt;
      // A gap longer than a gesture's pause is not a frame interval (the view rested in between), nor one shorter than
      // any display's.
      if (gap < GESTURE_MS && gap >= PACE_MIN_GAP_MS) {
        reportMachineFrame(gap);
        pace.add(gap);
        paceOk = !Number.isFinite(pace.period) || pace.mean() <= pace.period * PACE_HOLDS + 1;
      }
    } else if (!moving) {
      pace.clear();
      paceOk = true;
    }
    lastFrameAt = started;
    wasMoving = moving;
    // A real frame already gets the current view's slice. Its continuation can use the next animation frame.
    cancelWork();
    warmIdle = 0;
    // Moving: a work frame since the previous presentation already ran this refresh's slice; the next one continues.
    if (moving && workSliced === presented - 1) {
      if (!paused) schedule();
    } else if (!paused && (runWork(moving ? movingWorkBudget() : restWorkBudget(), !moving || paceOk) || mayWarmDrape(frame))) schedule();
    return !lost;
  }

  function drawLayers(frame: Frame, target: WebGLFramebuffer | null, tilted: boolean, samples: number): void {
    for (let i = 0; i < LIVE_LAYER_ORDER.length; i++) {
      const name = LIVE_LAYER_ORDER[i],
        state = states[name];
      if (name === 'text' && shown.ground && states.ground.ready) {
        frame.target = target;
        layers.ground?.drawAtmosphere?.(frame);
      }
      state.configured = shown[name] && !!layers[name];
      // The layer's part in a tilted frame, as it declares it (style/definition.ts reads these).
      state.draped = !!layers[name]?.drape;
      state.tilts = !!layers[name]?.tilts;
      state.tiltOnly = !!layers[name]?.tiltOnly;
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
          layerTimers?.[name].begin(frame.moving);
          opProbe?.layer(name);
          drawn = submitLayer(frame, layer, target, samples, tilted ? undefined : group, t);
        } catch (error) {
          restoreAfterFailure();
          if (error instanceof GpuStageError && error.owner === 'compositor:isolated') layerFailures[name] = error;
          else fail(name, error, 'present');
        } finally {
          opProbe?.endLayer();
          layerTimers?.[name].end();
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
