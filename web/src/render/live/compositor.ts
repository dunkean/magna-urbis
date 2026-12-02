/** WebGL2 presentation of the retained ground, water, map, town and text layers. */
import { reportMachineFrame } from '../../v2/machineTier';
import { LIVE_CONTEXT_ATTRIBUTES, LIVE_LAYER_ORDER, resetLiveState, type LiveFrame, type LiveLayer, type LiveLayerName, type LiveLayerState, type LiveLayerStats } from './contract';
import { createGpuTimer } from './gpuTimer';
import { createIsolatedGroup } from './isolatedGroup';
import { liveStats, noteLiveUnit, pushSample } from './liveStats';
import { createRasterQuad, dropRaster, uploadRaster, type Raster, type RasterQuad } from './rasterQuad';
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
/** A moving frame newer than this means the per-frame slices own the work: idle callbacks stay out of the gesture. */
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
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  let context: WebGL2RenderingContext | null = null;
  try {
    context = canvas.getContext('webgl2', LIVE_CONTEXT_ATTRIBUTES);
  } catch {
    context = null;
  }
  if (!context) return undefined;
  const gl = context;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const rendererName = String((info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : undefined) || gl.getParameter(gl.RENDERER) || '');
  noteDisplayRenderer('compositor', rendererName);
  if (SOFTWARE_GL.test(rendererName)) {
    noteDisplayFallback('2D view: fallback view', `software WebGL (${rendererName})`);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return undefined;
  }
  canvas.className = 'viewer-live';
  canvas.style.cssText = 'position:absolute;left:0;top:0;display:block';

  let disposed = false,
    lost = gl.isContextLost(),
    paused = false,
    paper = '';
  const layers: Partial<Record<LiveLayerName, LiveLayer>> = {};
  const shown: Record<LiveLayerName, boolean> = { ground: true, water: true, overlay: true, stamps: true, city: true, buildings: true, trees: true, banks: true, cave: true, text: true };
  const states = {} as Record<LiveLayerName, LiveLayerState>;
  for (const name of LIVE_LAYER_ORDER) {
    states[name] = stats.layers[name] = { drawCalls: 0, triangles: 0, ms: 0, ready: false };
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
    frame.refineAtRest = options.refineAtRest?.() ?? true;
    frame.exportBackground = undefined;
    frameValid = true;
  };

  // --- own GL resources (rebuilt after a context loss) ---------------------------------------------------------------
  let quad: RasterQuad | undefined;
  const group = createIsolatedGroup(gl);
  /** The offscreen target of a capture: made for it, dropped after it. */
  const captureGroup = createIsolatedGroup(gl);
  const timer = createGpuTimer(gl, ms => pushSample(stats.gpuMs, ms));
  let maxTexture = 4096,
    maxSamples = 0;
  /** Program, limits and extensions; false when the context cannot build them (it is then treated as lost). */
  const init = (): boolean => {
    if (quad) return true;
    quad = createRasterQuad(gl);
    if (!quad) return false;
    maxTexture = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
    maxSamples = Number(gl.getParameter(gl.MAX_SAMPLES)) || 0;
    timer.init();
    // The two sample counts a frame can ask for.
    group.probe([Math.min(4, maxSamples), 0]);
    return true;
  };
  /** A raster whose first row is its north edge, placed on its world square. */
  const upload = (raster: Raster): void => {
    if (lost) raster.pending = false;
    else uploadRaster(gl, raster, maxTexture);
  };

  /** Gives a raster its image and its region; uploaded at once when the image object changes (true then). */
  const fail = (name: LiveLayerName, error: unknown): void => {
    // A synchronous upload can detect the loss before its event arrives. Keep the layer for restoration.
    if (!lost && gl.isContextLost()) return;
    const message = error instanceof Error ? error.message : String(error);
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

  // --- work ----------------------------------------------------------------------------------------------------------
  let idleId: number | undefined, timerId: ReturnType<typeof setTimeout> | undefined;
  const cancelIdle = (): void => {
    if (idleId !== undefined && typeof cancelIdleCallback === 'function') cancelIdleCallback(idleId);
    clearTimeout(timerId);
    idleId = undefined;
    timerId = undefined;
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
  const fences: { sync: WebGLSync; frame: number }[] = [];
  /** Frames presented, for the in-flight rule above. */
  let presented = 0;
  const gpuBehind = (): boolean => {
    while (fences.length && gl.clientWaitSync(fences[0].sync, 0, 0) !== gl.TIMEOUT_EXPIRED) gl.deleteSync(fences.shift()!.sync);
    return fences.length >= 2 || (fences.length === 1 && fences[0].frame === presented);
  };
  /** Both the work loop and the rest planner submit preparation to the same GPU queue. */
  const fenceWork = (started: number): void => {
    if (performance.now() - started > 0.3 && !lost) {
      fences.push({ sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!, frame: presented });
      gl.flush();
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
  /** One slice of the drape's baking for the last frame, with what is `left` of the slice. True while tiles are
   * pending. The drape comes after the layers in a slice; when they left it nothing it comes first in the next one:
   * layers with long preparation (a large town, the volumes) would otherwise keep it waiting for as long as it lasts. */
  const drapeWork = (left: number, last: LiveFrame | undefined, refine: boolean): boolean => {
    const tilted = !!last?.camera.tilted;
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
      const baked = drape.stats.baked;
      drapePending = drape.work(left, last, drapeSources);
      if (submittedDrapeLayers && drape.stats.baked !== baked && (bakedDrapeLayers?.length !== submittedDrapeLayers.length || submittedDrapeLayers.some((name, index) => name !== bakedDrapeLayers?.[index]))) {
        bakedDrapeLayers = [...submittedDrapeLayers];
      }
      if (tilted) noteLiveUnit('work:drape', unit);
    } catch (error) {
      console.warn('Live compositor: the map drape failed.', error);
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
    if (lost || disposed) return false;
    // Still behind: the slice is due, later (the caller schedules it again).
    if (gpuBehind()) return true;
    busy++;
    try {
      const started = performance.now(),
        pending = workSlice(budgetMs, refine);
      // A slice that did something (the layers' own measure is their time): fenced, and flushed so the fence leaves now.
      fenceWork(started);
      return pending;
    } finally {
      busy--;
    }
  };
  /** One slice of preparation, ground first. True while more is pending. */
  /** `refine` false (a moving view behind the display's pace): the ground, whose work only sharpens what is already
   * shown, gets a small budget; the other layers' work is what keeps
   * their frames cheap (a snapshot, a baked prefix) and goes on. */
  const workSlice = (budgetMs: number, refine: boolean): boolean => {
    if (lost || disposed || !init()) return false;
    const started = performance.now(),
      last = frameValid ? frame : undefined;
    // The group of the next frame with an isolated layer, allocated here rather than in that frame.
    if (last && !group.failed && !group.target) group.ensure(last.width, last.height, last.refineAtRest === false || last.quality === 'light' ? 0 : Math.min(4, maxSamples));
    let pending = false,
      othersPending = false;
    const drapeFirst = drapeWaited;
    if (drapeFirst && drapeWork(budgetMs, last, refine)) pending = true;
    for (let i = 1; i < LIVE_LAYER_ORDER.length; i++) othersPending ||= !!stats.pending[LIVE_LAYER_ORDER[i]];
    // In the top view the volumes only prepare a later tilt: they take what the picture on screen leaves.
    let shownPending = !!last && !last.camera.tilted && (options.restPending() || options.visiblePending());
    if (last && !last.camera.tilted) for (const name of LIVE_LAYER_ORDER) shownPending ||= !layers[name]?.tiltOnly && !!stats.pending[name];
    for (let i = 0; i < LIVE_LAYER_ORDER.length; i++) {
      const name = LIVE_LAYER_ORDER[i],
        layer = layers[name];
      if (!layer?.work || (last?.refineAtRest === false && !last.moving && !last.camera.tilted && layer.tiltOnly)) {
        stats.pending[name] = false;
        continue;
      }
      const behind = !refine && name === 'ground' ? groundBudgetBehindPace(last?.quality ?? 'light') : -1;
      if (behind === 0 || (shownPending && layer.tiltOnly)) {
        pending ||= !!stats.pending[name];
        continue;
      }
      const left = (behind > 0 ? behind : i === 0 && (othersPending || drapePending) ? budgetMs * GROUND_SHARE : budgetMs) - (performance.now() - started);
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
        more = layer.work(left, last);
        noteLiveUnit(WORK_UNIT[name], unit);
        if (name === 'ground') noteGroundWork(layer);
        // A layer that was not ready for the last frame and now is: the frame is due (its `invalidate` may say so too).
        if (last && shown[name] && !states[name].ready && (!last.camera.tilted || layer.tilts) && layer.ready(last)) {
          states[name].ready = true;
          options.invalidate();
        }
        // Its preparation ended: what it draws may now be its picture at rest, which the page asks at a frame.
        else if (last && stats.pending[name] && !more) options.invalidate();
      } catch (error) {
        fail(name, error);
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
  const onIdle = (): void => {
    idleId = undefined;
    timerId = undefined;
    if (lost || disposed || paused) return;
    // During a gesture the slice after each frame is the whole budget.
    if (wasMoving && performance.now() - lastFrameAt < GESTURE_MS) {
      timerId = setTimeout(onIdle, GESTURE_MS);
      return;
    }
    if (runWork(restWorkBudget())) schedule();
  };
  const schedule = (): void => {
    if (idleId !== undefined || timerId !== undefined || lost || disposed || paused) return;
    if (typeof requestIdleCallback === 'function') idleId = requestIdleCallback(onIdle, { timeout: options.visiblePending() ? 50 : 200 });
    else timerId = setTimeout(onIdle, 16);
  };

  // --- context loss ----------------------------------------------------------------------------------------------------
  const onLost = (event: Event): void => {
    event.preventDefault(); // without it the context is never restored
    lost = true;
    frameValid = false;
    cancelIdle();
    fences.length = 0;
    quad = undefined;
    group.contextLost();
    captureGroup.contextLost();
    timer.contextLost();
    drape.contextLost();
    bakedDrapeLayers = undefined;
    drapePending = drapeWaited = false;
    for (const name of LIVE_LAYER_ORDER) {
      try {
        layers[name]?.contextLost?.();
      } catch (error) {
        fail(name, error);
      }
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
    for (const name of LIVE_LAYER_ORDER) stats.pending[name] = !!layers[name]?.work;
    schedule();
    options.invalidate();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  if (!lost) init();

  const drawIsolated = (layer: LiveLayer, width: number, height: number, target: WebGLFramebuffer | null): void => {
    const g = group.target!;
    frame.target = g.fbo;
    resetLiveState(gl, g.fbo, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    try {
      layer.draw(frame);
    } finally {
      frame.target = target;
    }
    // The blit obeys the scissor and the colour mask the layer may have left.
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, g.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, g.resolve);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    resetLiveState(gl, target, width, height);
    const opacity = layer.opacity ? layer.opacity() : 1;
    quad!.draw(g.texture, -1, -1, 1, 1, opacity >= 1 ? 1 : opacity > 0 ? opacity : 0);
    layer.drawOver?.(frame);
  };

  const submitLayer = (layer: LiveLayer, target: WebGLFramebuffer | null, samples: number, isolated: boolean, started?: number): boolean => {
    const { width, height } = frame;
    frame.target = target;
    resetLiveState(gl, target, width, height);
    if (!layer.ready(frame)) return false;
    if (!isolated || !layer.isolated) layer.draw(frame);
    else {
      if (!group.ensure(width, height, samples)) return false;
      if (started !== undefined) noteLiveUnit('group', started);
      drawIsolated(layer, width, height, target);
    }
    return true;
  };

  return {
    canvas,
    gl,
    active: () => !lost && !disposed && !gl.isContextLost(),
    setLayer(name, layer) {
      const previous = layers[name];
      if (previous === layer) return;
      layers[name] = layer;
      states[name].ready = false;
      // A new ground layer is the ground of another terrain (composedView.ts contentChanged): the map drape's tiles
      // were baked over the previous one.
      if (name === 'ground') {
        drape.forget();
        clearGroundPresentation();
      }
      stats.pending[name] = !!layer?.work;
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
    setLayerShown(name, value) {
      shown[name] = value;
    },
    invalidateLayer(name) {
      const layer = layers[name];
      if (!layer?.invalidate) return;
      try {
        layer.invalidate();
      } catch (error) {
        fail(name, error);
      }
      stats.pending[name] = !!layer.work;
      schedule();
    },
    lookChanged() {
      drape.forget();
      for (const name of LIVE_LAYER_ORDER) {
        const layer = layers[name];
        if (!layer?.lookChanged) continue;
        try {
          layer.lookChanged();
        } catch (error) {
          fail(name, error);
        }
        stats.pending[name] = !!layer.work;
      }
      schedule();
    },
    setPaper(css) {
      if (paper !== css) {
        paper = css;
        canvas.style.backgroundColor = css;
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
        return layer.ready(frame) && !(layer.isolated && group.failed);
      } catch (error) {
        fail(name, error);
        return false;
      } finally {
        busy--;
      }
    },
    advanceLayer(name, budgetMs) {
      const layer = layers[name];
      if (!layer?.work || lost || disposed || !init()) return false;
      if (gpuBehind()) {
        stats.pending[name] = true;
        schedule();
        return true;
      }
      busy++;
      let more = false;
      try {
        resetLiveState(gl, null, frame.width, frame.height);
        const unit = performance.now();
        more = layer.work(budgetMs, frameValid ? frame : undefined);
        noteLiveUnit(WORK_UNIT[name], unit);
        if (name === 'ground') noteGroundWork(layer);
        resetLiveState(gl, null, frame.width, frame.height);
        fenceWork(unit);
      } catch (error) {
        fail(name, error);
      } finally {
        busy--;
      }
      stats.pending[name] = more;
      if (more) schedule();
      return more;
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
      busy++;
      try {
        if (!drawFrame(view, cssW, cssH, dpr, false, true)) return undefined;
        const { width, height } = frame;
        const pixels = new Uint8ClampedArray(width * height * 4);
        readFramePixels(gl, width, height, new Uint8Array(pixels.buffer));
        return new ImageData(pixels, width, height);
      } finally {
        busy--;
      }
    },
    readTile(tile, bytes, output) {
      if (lost || disposed || !init()) throw new Error('The WebGL compositor is unavailable for export.');
      busy++;
      try {
        return readTile(tile, bytes, output);
      } finally {
        frame.exportBackground = undefined;
        frame.target = null;
        resetLiveState(gl, null, canvas.width, canvas.height);
        frameValid = false;
        busy--;
      }
    },
    finishReadback() {
      captureGroup.drop();
      group.drop();
    },
    requestFrame() {
      if (!disposed) options.invalidate();
    },
    setPaused(value) {
      paused = value;
      if (paused) cancelIdle();
      else schedule();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelIdle();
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
      if (!lost) {
        drape.dispose();
        group.drop();
        captureGroup.drop();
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
      pending = layer.work(WORK_VISIBLE_MS, frame) || pending;
      if ((name === 'water' || name === 'stamps') && !layer.ready(frame)) pending = true;
    }
    const material = selected('ground') ? layers.ground?.stats?.() : undefined;
    if (material?.materialFailed) throw new Error('The export ground tile could not be baked.');
    if (pending) return false;
    if (material?.pending) throw new Error('The compositor could not retain the export ground tiles.');
    if (!captureGroup.ensure(width, height, 0)) throw new Error('Could not allocate the export framebuffer.');
    const { fbo, resolve } = captureGroup.target!;
    resetLiveState(gl, fbo, width, height);
    const background = output.background ? (parseColor(paper) ?? [1, 1, 1, 1]) : [0, 0, 0, 0];
    gl.clearColor(background[0] * background[3], background[1] * background[3], background[2] * background[3], background[3]);
    gl.clearDepth(1);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    const samples = Math.min(4, maxSamples);
    for (const name of LIVE_LAYER_ORDER) {
      const layer = layers[name];
      if (!selected(name) || !layer || layer.tiltOnly) continue;
      if (!submitLayer(layer, fbo, samples, true)) throw new Error(`The export ${name} layer is unavailable.`);
    }
    const furniture = output.furniture;
    if (furniture) {
      const raster: Raster = { source: furniture, pending: true, mipmaps: false, minX: 0, minY: 0, maxX: 0, maxY: 0 };
      resetLiveState(gl, fbo, width, height);
      try {
        upload(raster);
        if (!raster.texture) throw new Error('Could not upload the export furniture.');
        quad!.draw(raster.texture, -1, 1, 1, -1, 1);
      } finally {
        dropRaster(gl, raster);
      }
    }
    blit(fbo, resolve, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, resolve);
    readFramePixels(gl, width, height, pixels);
    if (traceStyle) performance.mark('readback:tile', { detail: { x: tile.x, y: tile.y, width, height, scale: view.scale, tier: material?.tier, groundBytes: material?.bytes, samples } });
    return true;
  }

  function blit(from: WebGLFramebuffer, to: WebGLFramebuffer, width: number, height: number): void {
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }

  function drawFrame(view: View, cssW: number, cssH: number, dpr: number, moving: boolean, readback = false): boolean {
    const started = performance.now();
    fillFrame(view, cssW, cssH, dpr, moving, started);
    const width = frame.width,
      height = frame.height;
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
    const samples = frame.refineAtRest === false || (frame.quality === 'light' && moving) ? 0 : Math.min(4, maxSamples);

    timer.poll();
    timer.begin();
    resetLiveState(gl, null, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    // A tilted frame is one scene: its layers draw into one target and share its depth. The multisampled group when
    // the frame has samples (the terrain's silhouettes and the volumes are then antialiased), else the canvas.
    const tilted = camera.tilted,
      scene = tilted && samples > 0 && group.ensure(width, height, samples) ? group.target! : undefined;
    if (scene) {
      resetLiveState(gl, scene.fbo, width, height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    }
    for (let i = 0; i < LIVE_LAYER_ORDER.length; i++) {
      const name = LIVE_LAYER_ORDER[i],
        state = states[name];
      if (!shown[name] || !layers[name]) {
        state.ready = false;
        state.ms = 0;
        state.drawCalls = 0;
        state.triangles = 0;
        continue;
      }
      const t = performance.now(),
        // Flat layers contribute through the terrain drape in tilt.
        layer = !tilted || layers[name]?.tilts ? layers[name] : undefined,
        target = scene ? scene.fbo : null;
      let ready = false;
      if (layer) {
        try {
          ready = submitLayer(layer, target, samples, !tilted, t);
        } catch (error) {
          fail(name, error);
          ready = false;
        }
      }
      state.drawCalls = state.triangles = 0;
      if (ready && layer?.stats) {
        try {
          const own = layer.stats();
          for (const key in own) state[key] = own[key];
        } catch (error) {
          fail(name, error);
        }
      }
      state.ready = ready;
      state.ms = performance.now() - t;
      pushSample(stats.layerMs![name]!, state.ms);
      noteLiveUnit(DRAW_UNIT[name], t);
    }
    frame.target = null;
    if (scene) {
      // The blit obeys the scissor and the colour mask a layer may have left.
      blit(scene.fbo, scene.resolve, width, height);
      resetLiveState(gl, null, width, height);
      quad!.draw(scene.texture, -1, -1, 1, 1, 1);
    }
    resetLiveState(gl, null, width, height);
    timer.end();
    if (readback) return !lost;
    stats.active = true;
    if (traceStyle) stats.drapeLayers = tilted && drape.stats.tiles ? bakedDrapeLayers : undefined;
    delete stats.reason;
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
    // After the frame is submitted: the slice of preparation this frame can afford.
    if (paused) return !lost;
    // Behind the display's pace: the ground's refinement waits for the pace to come back or for the view to rest.
    if (runWork(moving ? WORK_MOVING_MS : restWorkBudget(), !moving || paceOk)) schedule();
    return !lost;
  }
}
