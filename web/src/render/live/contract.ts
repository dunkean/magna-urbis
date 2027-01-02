/**
 * Live compositor contract.
 *
 * The 2D view of the V2, moving and at rest, is composed in ONE WebGL2 context on ONE visible canvas, from retained
 * GPU resources. The cost of a frame must not depend on the amount of map content: no Canvas 2D drawing, no
 * canvas-to-canvas copy, no per-frame upload proportional to the data, no per-frame allocation proportional to it.
 *
 *   ground  : world-space material tiles baked on the GPU (render/live/groundLayer.ts)
 *   overlay : retained cartography display lists (render/retainedCartography.ts)
 *   city    : town meshes (NativeCityMap.createLiveLayer)
 *   buildings, trees : the volumes of a tilted frame (render/world/volumes.ts); they draw nothing in the top view
 *   open    : the houses shown with their roof off, in both views (render/world/openHousesLayer.ts)
 *   cave    : the roof and the mushrooms of the Underdark in a tilted frame (render/world/caveLayer.ts)
 *   text    : names and symbols from a glyph atlas (render/live/textLayer.ts)
 *
 * The compositor owns the context, canvas, scene framebuffer and isolated group target. Live layers supply the
 * contents for moving, settled and captured frames. The compositor calls `work` to advance preparation of a layer.
 *
 * GPU memory, failures and milestones (render/gpu/allocation.ts, context.ts, targets.ts, submission.ts):
 *  - Storage is made with the checked constructors of render/gpu/targets.ts, charged to the context's ledger under
 *    the layer's owner name; a layer releases each charge when it deletes the object. Presentation targets and the
 *    coarse coverage of the map are `required`, everything that can be rebuilt or evicted is `optional`.
 *  - A failure is a `GpuStageError` (stage, owner, context generation, revision). A layer that cannot show what it
 *    must reports it through `failure()`; the ground also through `MaterialGroundTiles.bakeFailed`.
 *  - Milestones of a request, in order: source-ready, family-ready, root-presented, visible-complete
 *    (`RenderMilestone`).
 *
 * GL rules for every layer:
 *  - The context is shared. On entry of `draw` and `work` the state is the one `resetLiveState` sets; a layer sets
 *    everything else it relies on and must not assume state left by an earlier call of its own.
 *  - A layer that binds its own framebuffer binds `frame.target` back and restores the viewport before it returns.
 *  - Colours are premultiplied alpha. Top-view layers share a multisampled scene when quality allows. A layer
 *    needing opacity or a private destination draws into a transparent group, then composites with source-over.
 *  - No `readPixels`, `finish`, `getError` or other synchronous query in `draw`.
 *  - Resources are created in this context only; `contextLost` drops every handle, the next `work`/`draw` rebuilds.
 *
 * One camera (render/world/contract.ts): a frame is the top view of the map, or the same world seen tilted
 * (`frame.camera.tilted`). The 2D mapping of a frame (`rect`, `worldToClip`, `worldToPixel`) describes the top view of
 * its centre and scale. A tilted frame is one scene with one depth buffer:
 *  - the ground draws the terrain, which shows the map drape over its tiles (`frame.drape`);
 *  - a layer that lies flat on the ground (water, overlay, the town plan) is not drawn: it gives the drape a
 *    `DrapeSource` (`LiveLayer.drape`) that paints its picture into world tiles, between frames;
 *  - a layer with `tilts` draws after the terrain, in the order of the layers, into `frame.target`, which holds the
 *    depth of what was drawn before it. Volumes (buildings, trees) draw with `frame.camera.targetViewProjection`
 *    (positions relative to `camera.target`, heights times `camera.rise`), depth test LESS and depth writes on; names
 *    draw last, without depth. The target is multisampled when the quality allows; no layer is isolated in a tilted
 *    frame (`isolated` and `opacity` describe the top view), so such a layer may only use source-over there;
 *  - stand-ins (flat rasters of a top view) are not shown.
 */
import type { Rect4, View } from '../view';
import type { DrapeSource, DrapeTiles, FrameCamera, WorldRelief } from '../world/contract';
import type { TerrainHeights } from '../world/heights';
import type { WorldCave } from '../world/cave';
import type { RoofSun } from '../roofPlaneLight';
import type { StudioLight } from '../studioLight';
import type { MaterialLight } from './materialLight';
import type { AnyGroundBakeContext } from '../ground/module';
import type { GroundFamily } from '../ground/assemble';
import type { GpuStageError } from '../gpu/submission';

/** Context attributes of the compositor canvas. `getContext('webgl2', ...)` on that canvas returns this context. */
export const LIVE_CONTEXT_ATTRIBUTES: WebGLContextAttributes = { alpha: false, premultipliedAlpha: true, antialias: false, depth: true, stencil: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' };

export type LiveLayerName = 'ground' | 'water' | 'overlay' | 'stamps' | 'city' | 'buildings' | 'open' | 'trees' | 'banks' | 'cave' | 'text';
/** Bottom to top. */
export const LIVE_LAYER_ORDER: readonly LiveLayerName[] = ['ground', 'water', 'overlay', 'stamps', 'city', 'buildings', 'open', 'trees', 'banks', 'cave', 'text'];

export interface LiveFrame {
  /** The layer owns freshly cleared depth and stencil. Only its colour is consumed at the end of the draw. */
  freshGroup?: boolean;
  readonly gl: WebGL2RenderingContext;
  /** Clamped view of this frame; `scale` is CSS pixels per metre. */
  readonly view: View;
  readonly cssW: number;
  readonly cssH: number;
  readonly dpr: number;
  /** Size of the target in device pixels (`round(cssW * dpr)`, `round(cssH * dpr)`). */
  readonly width: number;
  readonly height: number;
  /** World square shown by the frame, in map metres. */
  readonly rect: Rect4;
  /** Map metres -> clip space, a column-major 3x3 for `uniformMatrix3fv` (y down on screen, as the 2D canvas). */
  readonly worldToClip: Float32Array;
  /** Map metres -> device pixels of the target (origin top left, y down): `[sx, sy, tx, ty]`, px = x * sx + tx. */
  readonly worldToPixel: readonly [number, number, number, number];
  /** The camera of the frame: the top view, where the 2D mapping above is the whole projection, or a tilted
   * perspective with its 4x4 view-projection. */
  readonly camera: FrameCamera;
  /** The map drape of a tilted frame: the tiles of the flat layers, which the ground's terrain shows over its own.
   * Undefined in the top view. */
  readonly drape: DrapeTiles | undefined;
  /** Scene daylight supplied by the material ground. */
  readonly materialLight?: MaterialLight;
  readonly sceneSun?: RoofSun;
  /** The studio lighting the user switched on, where this frame can show it. */
  readonly studio?: StudioLight;
  /** Framebuffer the layer draws into: null (the canvas), an isolated group, or the shared scene. */
  readonly target: WebGLFramebuffer | null;
  /** `performance.now()` of the frame. */
  readonly now: number;
  /** The view changed since the previous frame, or did so less than the settle delay ago. */
  readonly moving: boolean;
  /** A retained picture of this same pose already blends in the new scene. */
  readonly blendingScene?: boolean;
  /** 'light' on slow hardware (displayQuality.ts): layers drop optional detail. */
  readonly quality: 'full' | 'light';
  /** False for a Fast look: the live picture also serves at rest. */
  readonly refineAtRest?: boolean;
  readonly exportBackground?: boolean;
}

export interface LiveLayerStats {
  drawCalls: number;
  triangles: number;
  /** CPU submission time of the last draw. */ ms: number;
  [key: string]: number;
}

export interface LiveLayer {
  readonly name: LiveLayerName;
  /** Uses layer opacity or a private destination in the top view. */
  readonly isolated?: boolean;
  /** Whether blending needs a transparent destination in this frame, including clears of the colour buffer. */
  requiresIsolation?(frame: LiveFrame): boolean;
  /** The isolated band uses only source-over and multiply. Its RGB can store colour over white for single-pass multiply. */
  multiplyGroup?(): boolean;
  /** Conservative world-space bounds of the private group's pixels, including stroke, shadow and filter overhang. */
  isolationBounds?(frame: LiveFrame): Rect4 | undefined;
  /** The layer draws the frames of a tilted camera (`frame.camera.tilted`) as well as the top view, with
   * `frame.camera`, as the header says. A layer without it only knows the 2D mapping: the compositor leaves it out of
   * a tilted frame. */
  readonly tilts?: boolean;
  materialLight?(): MaterialLight | undefined;
  sceneSun?(): RoofSun;
  /** What the layer shows that lies flat on the ground, for the map drape of the tilted frames: the layer's picture
   * of a tilted frame when it has no `tilts`, the flat part of it when it has. */
  readonly drape?: DrapeSource;
  /** Group opacity 0..1 of an isolated layer (default 1). Read per frame. */
  opacity?(): number;
  /** True when `draw` can show data already on the GPU, including the last ready content while its replacement prepares.
   * Keep this check allocation-free. */
  ready(frame: LiveFrame): boolean;
  /** Draws the layer. Only called when `ready(frame)` returned true for the same frame. */
  draw(frame: LiveFrame, multiplyGroup?: boolean): void;
  /** Ground atmosphere over the depth-tested scene but under labels, including in the flat view. */
  drawAtmosphere?(frame: LiveFrame): void;
  /** Features that keep full opacity after this layer's isolated group is composited. */
  drawOver?(frame: LiveFrame): void;
  /** Preparation between frames: bake a tile, upload a mesh, record a list. Does at most about `budgetMs` of work for
   * the view of `frame` (the last frame; undefined before the first) and returns true while more is pending. Called
   * after presentation and from the work animation callback. */
  work?(budgetMs: number, frame: LiveFrame | undefined): boolean;
  /** The last `work` call queued GPU commands (draws, uploads, copies), as opposed to CPU-only progress or polling:
   * the compositor fences such slices only. A layer without this method is taken to submit whenever its work ran. */
  submittedWork?(): boolean;
  /** The last frame drew a transition of the layer (trees standing up): its next frames differ although nothing is owed. */
  changing?(): boolean;
  /** False when `draw` (and `drawOver`) would paint nothing in this frame, lamps and outlines included: an isolated
   * layer then costs no group clear, resolve or composite. Allocation-free, like `ready`. Absent: the layer paints. */
  contributes?(frame: LiveFrame): boolean;
  /** Why the layer cannot show what it must for its current content (undefined while it can, or is still preparing).
   * Readiness and capture reject on it instead of waiting; it clears when new content or a new context succeeds. */
  failure?(): GpuStageError | undefined;
  /** What the layer shows changed (new world, appearance, revision): retained GPU data is stale. */
  invalidate?(): void;
  /** Starts preparing another look. Keep the last ready content drawable until the new visible content is ready. */
  lookChanged?(): void;
  /** The layer draws nothing in the top view (the volumes): its work there only prepares a later tilt, so in a
   * top-view frame it runs only once the other layers and the page's picture at rest have nothing left to do. */
  readonly tiltOnly?: boolean;
  /** The context was lost: every GL handle is dead. */
  contextLost?(): void;
  stats?(): LiveLayerStats;
  dispose(): void;
}

/** Puts the shared context in the state every `draw` and `work` starts from. */
export function resetLiveState(gl: WebGL2RenderingContext, target: WebGLFramebuffer | null, width: number, height: number): void {
  let state = liveState.get(gl);
  if (!state) {
    state = trackLiveState(gl);
    liveState.set(gl, state);
  }
  state.reset(target, width, height);
}

const liveState = new WeakMap<WebGL2RenderingContext, ReturnType<typeof trackLiveState>>();
export function forgetLiveState(gl: WebGL2RenderingContext): void {
  liveState.get(gl)?.forget();
}

/** An isolated layer still draws in scene pixel coordinates. Translate its viewport and scissors to the scratch target. */
export function setLiveTargetOrigin(gl: WebGL2RenderingContext, origin?: { target: WebGLFramebuffer; left: number; bottom: number }): void {
  liveState.get(gl)?.setTargetOrigin(origin);
}

/** Observe changes at the context boundary because the retained renderers also use the raw WebGL API. */
function trackLiveState(gl: WebGL2RenderingContext) {
  let read: WebGLFramebuffer | null | undefined, draw: WebGLFramebuffer | null | undefined;
  let vao: WebGLVertexArrayObject | null | undefined, program: WebGLProgram | null | undefined;
  let texture0: WebGLTexture | null | undefined, textureUnit: number | undefined;
  let origin: Parameters<typeof setLiveTargetOrigin>[1];
  let viewportX = 0,
    viewportY = 0,
    viewportWidth = -1,
    viewportHeight = -1,
    defaults = 0;
  const DEPTH = 1,
    COLOR = 2,
    FRONT = 4,
    BACK = 8,
    EQUATION = 16,
    BLEND = 32,
    PREMULTIPLY = 64,
    FLIP = 128;
  const caps = new Map<number, boolean>();
  const remember = (bit: number, value: boolean) => {
    defaults = value ? defaults | bit : defaults & ~bit;
  };
  const observe =
    <Args extends unknown[]>(call: (...args: Args) => void, note: (...args: Args) => void) =>
    (...args: Args) => {
      call.apply(gl, args);
      note(...args);
    };
  gl.bindFramebuffer = observe(gl.bindFramebuffer, (target, value) => {
    if (target === gl.FRAMEBUFFER || target === gl.READ_FRAMEBUFFER) read = value;
    if (target === gl.FRAMEBUFFER || target === gl.DRAW_FRAMEBUFFER) draw = value;
  });
  const viewport = gl.viewport.bind(gl),
    scissor = gl.scissor.bind(gl);
  gl.viewport = (x, y, w, h) => {
    const region = origin?.target === draw ? origin : undefined;
    viewportX = x - (region?.left ?? 0);
    viewportY = y - (region?.bottom ?? 0);
    viewport(viewportX, viewportY, w, h);
    viewportWidth = w;
    viewportHeight = h;
  };
  gl.scissor = (x, y, w, h) => {
    const region = origin?.target === draw ? origin : undefined;
    scissor(x - (region?.left ?? 0), y - (region?.bottom ?? 0), w, h);
  };
  gl.bindVertexArray = observe(gl.bindVertexArray, value => (vao = value));
  gl.useProgram = observe(gl.useProgram, value => (program = value));
  gl.enable = observe(gl.enable, cap => caps.set(cap, true));
  gl.disable = observe(gl.disable, cap => caps.set(cap, false));
  gl.depthMask = observe(gl.depthMask, value => remember(DEPTH, value));
  gl.colorMask = observe(gl.colorMask, (r, g, b, a) => remember(COLOR, r && g && b && a));
  gl.stencilMask = observe(gl.stencilMask, mask => remember(FRONT | BACK, mask === 0xff));
  gl.stencilMaskSeparate = observe(gl.stencilMaskSeparate, (face, mask) => {
    if (face !== gl.BACK) remember(FRONT, mask === 0xff);
    if (face !== gl.FRONT) remember(BACK, mask === 0xff);
  });
  gl.blendEquation = observe(gl.blendEquation, mode => remember(EQUATION, mode === gl.FUNC_ADD));
  gl.blendEquationSeparate = observe(gl.blendEquationSeparate, (rgb, alpha) => remember(EQUATION, rgb === gl.FUNC_ADD && alpha === gl.FUNC_ADD));
  gl.blendFunc = observe(gl.blendFunc, (src, dst) => remember(BLEND, src === gl.ONE && dst === gl.ONE_MINUS_SRC_ALPHA));
  gl.blendFuncSeparate = observe(gl.blendFuncSeparate, (src, dst, srcA, dstA) => remember(BLEND, src === gl.ONE && dst === gl.ONE_MINUS_SRC_ALPHA && srcA === src && dstA === dst));
  gl.activeTexture = observe(gl.activeTexture, unit => (textureUnit = unit));
  gl.bindTexture = observe(gl.bindTexture, (target, texture) => {
    if (target === gl.TEXTURE_2D && textureUnit === gl.TEXTURE0) texture0 = texture;
  });
  gl.pixelStorei = observe(gl.pixelStorei, (name, value) => {
    if (name === gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL) remember(PREMULTIPLY, value === 0);
    if (name === gl.UNPACK_FLIP_Y_WEBGL) remember(FLIP, value === 0);
  });
  const disabled = [gl.SCISSOR_TEST, gl.DEPTH_TEST, gl.STENCIL_TEST, gl.CULL_FACE];
  return {
    reset(target: WebGLFramebuffer | null, width: number, height: number) {
      if (draw !== target || read !== target) gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      const region = origin?.target === target ? origin : undefined;
      if (viewportWidth !== width || viewportHeight !== height || viewportX !== -(region?.left ?? 0) || viewportY !== -(region?.bottom ?? 0)) gl.viewport(0, 0, width, height);
      if (vao !== null) gl.bindVertexArray(null);
      if (program !== null) gl.useProgram(null);
      for (const cap of disabled) if (caps.get(cap) !== false) gl.disable(cap);
      if (!(defaults & DEPTH)) gl.depthMask(true);
      if (!(defaults & COLOR)) gl.colorMask(true, true, true, true);
      if ((defaults & (FRONT | BACK)) !== (FRONT | BACK)) gl.stencilMask(0xff);
      if (caps.get(gl.BLEND) !== true) gl.enable(gl.BLEND);
      if (!(defaults & EQUATION)) gl.blendEquation(gl.FUNC_ADD);
      if (!(defaults & BLEND)) gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (textureUnit !== gl.TEXTURE0) gl.activeTexture(gl.TEXTURE0);
      if (texture0 !== null) gl.bindTexture(gl.TEXTURE_2D, null);
      if (!(defaults & PREMULTIPLY)) gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
      if (!(defaults & FLIP)) gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    },
    setTargetOrigin(value: typeof origin) {
      origin = value;
    },
    forget() {
      read = draw = vao = program = texture0 = textureUnit = undefined;
      origin = undefined;
      defaults = 0;
      viewportWidth = viewportHeight = -1;
      caps.clear();
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Ground material tiles: the three RGBA8 planes of render/ground/glsl/planes.glsl, baked on the GPU.

export const MATERIAL_ROOT_PIXELS = 128;
export const MATERIAL_TILE_PIXELS = 512;
export const MATERIAL_TILE_GUTTER = 12;

/**
 * Milestones of a displayed revision, each fired once per revision and context generation, in this order:
 *  - `source-ready`: the CPU fields of the revision are assembled and published (display/groundProducts.ts). Says
 *    nothing about the GPU.
 *  - `family-ready`: the revision's family is linked and warmed on this context and its inputs are uploaded: the next
 *    work slice can bake (live/groundLayer.ts). Never fired for a family that failed: `bakeFailed` is.
 *  - `root-presented`: a frame drew this revision's root, the whole map in the new content (live/groundLayer.ts).
 *  - `visible-complete`: every visible required contributor of the view shows the current content at its wanted
 *    detail: ground tiles, overlays, towns (display/readiness.ts). Layers hidden by the page do not count.
 * `generation` is the context generation (render/gpu/context.ts; -1 for `source-ready`, which no context made).
 */
export type RenderMilestoneKind = 'source-ready' | 'family-ready' | 'root-presented' | 'visible-complete';
export interface RenderMilestone {
  kind: RenderMilestoneKind;
  revision: number;
  generation: number;
  /** The ground family, for `family-ready`. */
  family?: string;
  /** `performance.now()` when it happened. */
  at: number;
}

/** The material revision the ground layer bakes on the GPU (render/ground/baker.ts), every tier including the root. */
export interface MaterialGroundTiles {
  /** Bumped by a geometry or appearance change, never by light (MaterialTiles.configure). */
  contentRevision(): number;
  lighting(): MaterialLight;
  /** The current revision's bake context and family; undefined while none is configured. */
  groundBake(): { context: AnyGroundBakeContext; family: GroundFamily; materialKey?: string; /** The recipe alone: `materialKey` without the relief, the land use and the rivers. */ styleKey?: string } | undefined;
  /** The albedo plane of the root of `revision` (RGBA8 rows of `side`, gutter included), for the miniature. Arrives
   * after the root is presented, read back without stalling the frame; a copy for a revision already replaced is
   * dropped, so the last valid miniature stays until the next one lands. */
  rootBaked(revision: number, albedo: Uint8Array, side: number): void;
  /** The revision cannot be shown on this context: a program failed to compile or link, inputs failed, storage could
   * not be allocated, a bake failed. Fired once per revision and generation; the previous picture stays shown. */
  bakeFailed(error: GpuStageError): void;
  /** `family-ready` and `root-presented` of the revisions this layer bakes (RenderMilestone). */
  milestone?(event: RenderMilestone): void;
}

/** The part of the map a world layer can fully draw at its published pose. */
export interface CoverageQuery {
  revision(frame?: LiveFrame): number;
  covers(minX: number, minY: number, maxX: number, maxY: number): boolean;
  /** Where `covers` will answer true once the layer's content now fading in stands whole: what a consumer prepares ahead
   * (the ground bakes those crown-free tiles without showing them), so the handover lands in a single frame. */
  soon?(minX: number, minY: number, maxX: number, maxY: number): boolean;
  /** Where `covers` is false only because part of the area lies beyond the layer's reach (`reach`): within it, the layer
   * covers. The consumer cuts the area at that radius itself, so the answer does not depend on how it divides the map. */
  coversPart?(minX: number, minY: number, maxX: number, maxY: number): boolean;
  /** Radius (m) around the camera target and the ground under the eye within which the layer covers (0: nowhere). */
  reach?(): number;
}

export interface LiveGroundOptions {
  renderer(): MaterialGroundTiles | undefined;
  /** Side of the map in metres. */
  mapSize(): number;
  /** Paper colour under and around the map (CSS colour). */
  paper(): string;
  /** The relief of the map, for the frames of a tilted camera; undefined: such a frame drapes the ground flat. */
  terrain(): TerrainHeights | undefined;
  surveyContours?(): import('./contourInk').ContourInkSource | undefined;
  /** A see-through picture over the ground of a tilted frame. */
  veil?(): import('../world/groundVeil').GroundVeil | undefined;
  /** The Underdark of the map (render/world/cave.ts): a tilted frame shows its ground in the cave's darkness. */
  cave?(): WorldCave | undefined;
  /** The look is a night one: a tilted frame stands under a dark sky and a dark haze. */
  night?(): boolean;
  /** Optional, camera-only sky. Changes require a composition frame, never a new material bake. */
  clouds?(): boolean;
  /** Where the modelled trees are drawn (render/world/treesLayer.ts): crowns may leave only the tiles it covers. */
  treeCoverage?(): CoverageQuery | undefined;
  /** Background shader preparation can continue without presenting a new image. */
  requestWork?(): void;
  /** Asks for a new frame (a finer tile arrived). */
  invalidate(): void;
  townCanopy?(): boolean;
}
// export function createLiveGroundLayer(gl: WebGL2RenderingContext, options: LiveGroundOptions): LiveLayer   (render/live/groundLayer.ts)

// ---------------------------------------------------------------------------------------------------------------------
// Text (owner: the text stream; render/live/textLayer.ts)
// ---------------------------------------------------------------------------------------------------------------------

/** The last exact placement of the names, as `CanvasRenderer.liveText()` returns it. `placed` positions are CSS pixels
 * of a `w` x `h` view at `view`. `revision` changes with every new placement; `style` with palette, family or text settings. */
export interface LiveTextPlacement {
  readonly placed: readonly import('../mapLabels').PlacedMapLabel[];
  readonly view: View;
  readonly w: number;
  readonly h: number;
  readonly palette: import('../styles').Palette;
  readonly family: string;
  readonly revision: number;
}
export interface LiveTextOptions {
  /** Undefined: no names to show (the layer is ready and draws nothing). */
  placement(): LiveTextPlacement | undefined;
  /** The relief the names of a tilted frame stand on; undefined: a flat map. */
  terrain(): WorldRelief | undefined;
  invalidate(): void;
  reportDrawn?(ids: readonly string[]): void;
}
// export function createLiveTextLayer(gl: WebGL2RenderingContext, options: LiveTextOptions): LiveLayer        (render/live/textLayer.ts)

// ---------------------------------------------------------------------------------------------------------------------
// Overlay and city: the layer is made by the object that owns the data.
//   CanvasRenderer.createLiveLayer(gl: WebGL2RenderingContext): LiveLayer | undefined          (render/canvas.ts)
//   CanvasRenderer.drawFurniture(target: CanvasRenderingContext2D, view: View, cssW: number, cssH: number): void
//       frame, cartouche, legend and scale bar alone (screen space), for the 2D canvas the compositor keeps on top.
//   NativeCityMap.createLiveLayer(gl: WebGL2RenderingContext, env: LiveCityEnv): LiveLayer | undefined   (v2/nativeCityMap.ts)
// ---------------------------------------------------------------------------------------------------------------------

export interface LiveCityEnv {
  /** The compositor's building volumes own every house, including the plan camera and the far town. */
  volumeBuildings?(): boolean;
  yardTrees?(): CoverageQuery | undefined;
  enclosures?(): CoverageQuery | undefined;
  boardwalks?(): CoverageQuery | undefined;
  /** The relief of the tilted view digs the moats (ui/urbanGroundCuts.ts): the map drape paints their bed and banks without
   * hachures or near-view detail. */
  dugMoats?(): boolean;
  /** The resolved appearance of the current frame. */
  appearance(): import('../appearanceRecipe').ResolvedAppearance;
  treeZone?(): string | undefined;
  /** Layers switched off by the page. */
  visibility(): Partial<import('../exportLayers').ExportLayers> | undefined;
  /** The rivers the map draws under the towns (`riverSegments` layout). */
  water?(): Float32Array | undefined;
  invalidate(): void;
  selectedBuilding?(): string | undefined;
  eraseCanopy?(viewport: Rect4, width: number, height: number): void;
}

// ---------------------------------------------------------------------------------------------------------------------
// Measurement (owner: the compositor; read by scripts/nav_fps_probe.mjs)
// ---------------------------------------------------------------------------------------------------------------------

/** LiveLayerStats of the last frame plus what the compositor did with the layer. Not `extends LiveLayerStats`: its
 * numeric index signature refuses the two flags (TS2411). */
export interface LiveLayerState {
  drawCalls: number;
  triangles: number;
  /** CPU time of the layer in the last frame, measured by the compositor. */ ms: number;
  /** `ready` answered true for the last frame. */ ready: boolean;
  /** Enabled and installed when the last frame drew. Flat layers in tilt render through the drape. */
  configured: boolean;
  [key: string]: number | boolean;
}
/** `globalThis.__muLive`, always defined by the V2 page once a renderer exists. */
export interface LiveStats {
  /** The compositor presented the last frame of the 2D view (false: the fallback view did, with `reason`). */
  active: boolean;
  reason?: string;
  /** The picture on screen still dissolves into the last frame (restDissolve.ts). */
  dissolving?: boolean;
  /** Compositor frames since `reset()`. */
  frames: number;
  /** CPU time of the last frames, oldest first (at most 4000): whole frame, then per layer. */
  frameMs: number[];
  /** GPU time of the last frames in ms when EXT_disjoint_timer_query_webgl2 is available, else empty. */
  gpuMs: number[];
  layers: Partial<Record<LiveLayerName, LiveLayerState>>;
  /** Background work still pending per layer (tiles to bake, meshes to upload). */
  pending: Partial<Record<LiveLayerName, boolean>>;
  /** The map drape of the tilted frames (render/world/mapDrape.ts): its tiles, bytes and bakes. */
  drape?: import('../world/mapDrape').MapDrapeStats;
  /** Ordered sources of the last submitted tilted frame's completed drape batch. */
  drapeLayers?: readonly LiveLayerName[];
  /** CPU time of each layer in the last frames it was shown in, oldest first (at most 4000). */
  layerMs?: Partial<Record<LiveLayerName, number[]>>;
  /** The `gpuMs` samples of moving frames. */
  gpuMovingMs?: number[];
  /** GPU time of each layer, and of the scene clear and resolve, with `&gpu=layers` (style/trace.ts traceLayerGpu):
   * moving frames under the layer's name, frames at rest under `<name>@rest`. */
  layerGpuMs?: Record<string, number[]>;
  /** GPU time of the replayed vector ops of moving frames by layer and op kind, with `&gpu=ops` (live/gpuOpProbe.ts). */
  opGpu?: import('./gpuOpProbe').OpGpuTotals;
  /** A layer whose `ready`, `draw` or `work` threw and was dropped by the compositor. */
  errors?: Partial<Record<LiveLayerName, string>>;
  /** The picture of the 2D view at rest (v2/display/composedView.ts): `picture` its state (due, live, awaiting,
   * painting, exact); `exactFrom` the lowest layer painted by its exact renderer because its live layer cannot show it
   * (globalThis.__muLiveOverlayWhy, __muLiveCityGaps and __muVectorEngine.stats() say why); `awaited` the lowest
   * live layer still preparing it, which keeps the composed picture meanwhile. */
  rest?: { picture: string; exactFrom?: LiveLayerName; awaited?: LiveLayerName };
  /** Units of work that held the main thread longer than a frame can afford, oldest first (at most 64): what ran
   * (`work:ground`, `draw:city`, `exact:city`...), for how long (ms), and when (`performance.now()`). */
  slow?: [what: string, ms: number, at: number][];
  reset(): void;
}
