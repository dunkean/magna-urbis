import { Retained } from './retained';
/**
 * Bakes the material tiles on the GPU (render/ground/baker.ts) and lights the retained tiles in the overhead and tilted views.
 *
 * Presentation is transactional: a revision's root bakes into the spare root slot (groundPages.ts) and is published,
 * with its lighting and revision, only once the bake raised no GL error; until then, and after a failure, the previous
 * root stays shown. Pages are created checked and charged to the context's ledger. Every failure (display program,
 * root page, family link, inputs, bake) becomes one `GpuStageError` per revision: `bakeFailed` and `failure()`.
 */
import type { LiveFrame, LiveGroundOptions, LiveLayer, LiveLayerStats, MaterialGroundTiles, CoverageQuery } from './contract';
import { clampView, MAX_SCALE, viewRect, type Rect4, type View } from '../view';
import { GROUND_PAGE_LAYERS as LAYERS, type DrapeTile, type DrapeTiles } from '../world/contract';
import { DrapedGround, walkingGround } from '../world/drapedGround';
import { CloudSky } from '../world/clouds';
import { riverTilesOf } from './riverTiles';
import { COVER_TIERS, findTile, selectTile, TileRequests, TileTable, tileKey } from '../world/tilePyramid';
import { paintedCrownFootprint } from '../ground/families/painted-map';
import { STAND_FOOTPRINT_LIMIT } from '../ground/modules/landCover';
import { PAPER_MARK_FOOTPRINT } from '../ground/modules/paper/paper';
import { GroundDiagnostics, layerDiagnosticsEnabled } from './layerDiagnostics';
import { MATERIAL_ROOT_PIXELS, MATERIAL_TILE_GUTTER, MATERIAL_TILE_PIXELS } from './contract';
import { groundBaker, type GroundBaker } from '../ground/baker';
import { groundDifference, groundGeometry, groundGeometryChanged, type GroundDifference, type GroundGeometry } from '../ground/inputs';
import { PAGE_MIP_LEVELS } from '../ground/pageMips';
import { PREWARM_FAMILIES } from '../ground/registry';
import type { GroundFamily } from '../ground/assemble';
import { createSunHorizon } from './sunHorizon';
import { createMaterialLightResolver, materialLightKey, materialLightUniforms, noteMaterialLightLink, MATERIAL_CAVE_LAMPS_GLSL, MATERIAL_LIGHT_GLSL, RESOLVED_MATERIAL_GLSL, type MaterialLight } from './materialLight';
import { canvasColor } from '../gpu/colors';
import { contextGeneration, gpuContext } from '../gpu/context';
import { checkedRun } from '../gpu/targets';
import { GpuStageError, type GpuStage } from '../gpu/submission';
import { FIRST_FINE_PAGE, GroundPages, isFineSlot, isWideSlot, PINNED_TIER, pinnedSlot, pageStride, ROOT_SIDE, ROOT_SLOTS, TILE_SIDE, WIDE_TIER } from './groundPages';
import { GroundMiniature } from './groundMiniature';
import { GroundStorageError } from '../ground/storage';
import { generationRunning, onGenerationIdle } from '../generationActivity';

/** Device pixels of a baked tile. */
const TILE = MATERIAL_TILE_PIXELS;
/** Fine pages the light and tilted modes may grow to; the full top view grows to its share (GROUND_SHARE). The caps
 * limit growth only: pages already made stay (a tilt or a light frame does not delete the top view's tiles) within the
 * share; the context's ledger takes them back past it (`pressureCap`). */
const PAGE_CAP = { light: 5, full: Infinity, tilted: 9 } as const;
/** Share of the context's limit the ground's pages may hold: root, coarse covers and fine pages, each fine page counted
 * with its lit copy. Grown until the ledger refused, the fine pages took the whole limit (1.5 GB at 40 km): the town's,
 * trees' and drape's optional caches were refused, and a regeneration's transient charges (its bake inputs beside the
 * current ones, bake scratch) peaked past the limit, the real memory with it. The rest is that headroom: about 540 MB
 * on the full profile, for bake inputs twice (300 MB at 40 km), scratch and the other layers (about 180 MB); at 40 km
 * the share still keeps seven fine pages, a view's need and a screenful or two more. On the light profile it keeps one.
 * Pages past the share go least recently drawn first (`shedPages`); those the view needs (`viewPages`) always stay. */
const GROUND_SHARE = 0.65;
const MAX_TIER = 20;
/** Bytes of ground pages (with their lit planes) a view may claim past the context's planning limit (gpu/context.ts),
 * a quarter of a conservative memory estimate: 8 GiB for a discrete GPU, 3 GiB for the rest (shared memory). */
const viewPageBytes = (renderer: string): number => (/nvidia|geforce|quadro|radeon (rx|pro)|arc a[0-9]/i.test(renderer) ? 2048 : 768) * 2 ** 20;
const FADE_MS = 100;
/** A zoom that reaches the next tier changes the whole view at once: its resident tiles blend over their parents. */
const TIER_FADE_MS = 180;
const DEFAULT_FRAME_MS = 1000 / 60;
/** Items of one kind (opaque, fading) per frame; a 8K view at the worst minification needs about 650. */
const MAX_ITEMS = 2048;
/** Floats per item and per instance: destination rectangle (world metres), source rectangle (uv), layer, alpha. */
const FLOATS = 10;
/** A view tile not baked yet shows the resident tiles up to this many tiers finer (after a zoom out of up to two steps,
 * 4 x 4 of them) before any coarser ancestor. */
const FINER_STAND_IN_TIERS = 2;
/** Tier units (log2 of the density) a top view zooming out keeps the finer tier past its boundary: down to 0.8x. */
const TIER_HOLD = 0.32;
/** Time for a few fence-limited bake slices at the display's normal pace. */
const AHEAD_MS = 140;
/** Added to a drape square's priority (its depth, m) for the tile variant it does not show yet: ranked after every tile
 * a tilted frame shows (drapedGround.ts drapePriority stays well below it). */
const AHEAD_PRIORITY = 1e7;
/** Added to a tile without a river in the bake order of a top view: past any distance between two tiles of a scan. */
const DRY_RANK = 1e12;
const WIDE_MAP_METRES = 40_000;
/** Speculation can grow the atlas this far, leaving room for the visible working set. */
const PREFETCH_PAGES = 10;
/** A full atlas waits this long, without a tile baked, for the frames that release what they no longer draw (a fade
 * lasts FADE_MS) before a tile on screen gives its slot. */
const SLOT_WAIT_MS = 2.5 * FADE_MS;
/** At rest and short of room, the ledger is read again after this long, then twice as long each time up to the maximum. */
const ROOM_WATCH_MS = 250;
const ROOM_WATCH_MAX_MS = 4000;
const SCRATCH_RETRY_MS = 500;
export const GROUND_VS = `#version 300 es
layout(location=0) in vec4 aDst;
layout(location=1) in vec4 aSrc;
layout(location=2) in vec2 aLayerAlpha;
uniform vec2 uSize;
// World position of the frame's top-left pixel (xy, with the remainder float32 drops in zw) and device pixels per metre:
// the instances stay in world metres, a moving view changes these two uniforms only.
uniform vec4 uOrigin; uniform vec2 uScale;
out vec3 vUv; out float vAlpha;
flat out float vPerMetre; out vec2 vWorld;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 world = mix(aDst.xy, aDst.zw, c);
  vec2 p = ((world - uOrigin.xy) - uOrigin.zw) * uScale;
  vUv = vec3(mix(aSrc.xy, aSrc.zw, c), aLayerAlpha.x); vAlpha = aLayerAlpha.y;
  vPerMetre = (aSrc.z - aSrc.x) / (aDst.z - aDst.x); vWorld = world;
  gl_Position = vec4(p.x / uSize.x * 2.0 - 1.0, 1.0 - p.y / uSize.y * 2.0, 0.0, 1.0);
}`;
export const GROUND_FS = `#version 300 es
precision highp float; precision highp sampler2DArray;
uniform sampler2DArray uTiles;
uniform sampler2DArray uLitTiles;
in vec3 vUv; in float vAlpha;
out vec4 outColor;
flat in float vPerMetre; in vec2 vWorld; ${MATERIAL_LIGHT_GLSL}${MATERIAL_CAVE_LAMPS_GLSL}${RESOLVED_MATERIAL_GLSL}
void main() {
  bool resolved = vAlpha > 1.;
  float alpha = resolved ? vAlpha - 2. : vAlpha;
  vec3 color = resolved ? sampleResolvedMaterial(uLitTiles, vUv) : lightMaterial(vUv, vPerMetre, vWorld, vec3(0., 0., 1.), vec4(0.));
  outColor = vec4(lightCavernTowns(color, vWorld) * alpha, alpha);
}`;

const TOP_CANOPY_FS = `#version 300 es
precision highp float;
uniform highp sampler2DArray uTiles;
in vec3 vUv;
in float vAlpha;
out vec4 outColor;
void main() {
  float side = float(textureSize(uTiles, 0).x);
  vec2 uv = (vUv.xy * (side - ${MATERIAL_TILE_GUTTER * 2}.0) + ${MATERIAL_TILE_GUTTER}.0) / side;
  float opacity = vAlpha > 1.0 ? vAlpha - 2.0 : vAlpha;
  outColor = vec4(0.0, 0.0, 0.0, opacity * texture(uTiles, vec3(uv, vUv.z)).a);
}`;

interface Tile {
  tier: number;
  ix: number;
  iy: number;
  slot: number;
  generation: number;
  /** The look it was baked for (`look` of the layer). */
  look: number;
  used: number;
  shown?: number;
  bakedAt?: number;
  resolved?: { page: WebGLTexture; key: string; generation: number };
}

interface RefinementRoom {
  used: number;
  limit: number;
  pages: number;
  view?: LiveFrame['view'];
  width?: number;
  height?: number;
  dpr?: number;
  quality?: LiveFrame['quality'];
  tilted?: boolean;
  moving?: boolean;
  /** The trees' coverage revision the refusal was made under (noteTreeCoverage). */
  coverage: number;
}

type TileRequest = 'visible' | 'ahead' | 'prefetch' | 'walk';

type GroundBakeRevision = NonNullable<ReturnType<NonNullable<MaterialGroundTiles['groundBake']>>>;
interface GlState {
  program: WebGLProgram;
  uSize: WebGLUniformLocation | null;
  uOrigin: WebGLUniformLocation | null;
  uScale: WebGLUniformLocation | null;
  uTiles: WebGLUniformLocation | null;
  uLitTiles: WebGLUniformLocation | null;
  vao: WebGLVertexArrayObject;
  instances: WebGLBuffer;
  lightUniforms?: ReturnType<typeof materialLightUniforms>;
  topMask?: Pick<GlState, 'program' | 'uSize' | 'uOrigin' | 'uScale' | 'uTiles'>;
}

/** CSS paper colour -> 0..1 RGB as written (no colour-space conversion, as the 2D canvas paints it); alpha is ignored
 * and an invalid colour paints white. */
function cssRgb(css: string): [number, number, number] {
  const rgba = canvasColor(css);
  return rgba && rgba !== 'invalid' ? [rgba[0], rgba[1], rgba[2]] : [1, 1, 1];
}

/** A linked program; throws a `program` GpuStageError when it does not link while the context is alive. */
function compile(gl: WebGL2RenderingContext, name: string, vs: string, fs: string): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new GpuStageError('program', 'ground', `Live ground ${name} program: no program object`, contextGeneration(gl));
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) continue;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS) || gl.isContextLost()) return program;
  const log = gl.getProgramInfoLog(program);
  gl.deleteProgram(program);
  throw new GpuStageError('program', 'ground', `Live ground ${name} program: ${log}`, contextGeneration(gl));
}

export function createLiveGroundLayer(
  gl: WebGL2RenderingContext,
  options: LiveGroundOptions,
): LiveLayer & {
  covers(tilted: boolean): boolean;
  eraseTownCanopy(viewport: Rect4, town: Rect4, width: number, height: number): void;
  overlaysUnderCanopy(frame: LiveFrame): boolean;
  eraseOverlayCanopy(frame: LiveFrame): void;
  yieldTopView(requiredBytes?: number): void;
  work(budgetMs: number, frame: LiveFrame | undefined, directIdle?: boolean): boolean;
} {
  let state: GlState | undefined;
  // Prewarm warm-ups held back by a running generation resume when it ends.
  const requestWarmup = options.requestWork ?? options.invalidate;
  const stopIdleWatch = onGenerationIdle(requestWarmup);
  // Avoid a first-use shader compile for an unrelated look between two wheel gestures.
  let prewarmAfter = 0, prewarmTimer: ReturnType<typeof setTimeout> | undefined;
  function cancelPrewarm() {
    if (prewarmTimer !== undefined) clearTimeout(prewarmTimer);
    prewarmTimer = undefined;
  }
  function resumePrewarm() {
    prewarmTimer = undefined;
    const wait = prewarmAfter - performance.now();
    if (wait > 0) prewarmTimer = setTimeout(resumePrewarm, Math.ceil(wait));
    else if (!gl.isContextLost() && !generationRunning()) requestWarmup();
  }
  const pages = new GroundPages(gl),
    miniature = new GroundMiniature(gl);
  /** The view tier of the last top-view frame on screen (viewTier's hysteresis); -1 before one. */
  let heldTier = -1;
  /** Tier of the last top view, and when a zoom last raised it by one. */
  let topTier = -1,
    overviewShown = 0,
    raisedAt = -Infinity;
  /** Refinement pages the device refused to create (storage, limits) in this context: no more are asked for. */
  let pageCeiling = Infinity;
  /** Refinement pages the context's limit leaves the ground (Infinity while it has room): lowered by one page per slice
   * while the ledger is over its limit, raised by one only when a whole page fits under it again, so shedding and
   * growth never alternate. Views are demoted to coarser tiers until what they show fits (`viewTier`, `drapeDemotion`). */
  let pressureCap = Infinity;
  /** Fine pages GROUND_SHARE leaves once the root and coarse covers are counted, read once per slice. */
  let sharePages = Infinity;
  let viewNeed = 0;
  /** The most pages `viewPages` may ask for in this mode: a tilt keeps its tiers while its need can still grow. */
  let viewCap = 0;
  let wideCover = false;
  let motion: { view: View; at: number; x: number; y: number; zoom: number } | undefined;
  /** `tiles` paint flat crowns (the top view, and a tilt wherever no modelled trees stand); `bare` are the same tiles
   * baked without them, for the squares of a tilt the modelled trees cover. Both stay resident in the same page budget,
   * so a tile changes mode the frame its trees are drawn, either way. The root is only ever crowned. */
  const tiles = new TileTable<Tile>(),
    bare = new TileTable<Tile>();
  /** Map side the pyramid was built for; tiles are dropped when it changes. */
  let gridSize = 0;
  /** The tiles of the current revision that hold a river (riverTiles.ts); undefined: none is told apart. */
  let rivers: ReturnType<typeof riverTilesOf>;
  /** Content generation, one per revision. Compatible refinements keep their slots until re-baked. */
  let generation = 0;
  /** The look the tiles are baked for: one per recipe (compared as text) and producer. An older generation of the same
   * look differs only where the content changed (the land use around a town, a river's channel), so its tiles stand in
   * wherever they are asked for; another look's only where they are still shown (retireStale). */
  let look = 0,
    lookRecipe: GroundBakeRevision['context']['recipe'] | undefined,
    lookKey = '';
  let rootGeometry: GroundGeometry | undefined;
  /** The recipe the root was baked with (GroundBakeRevision.styleKey). */
  let rootStyle: string | undefined;
  /** The family of the root on screen: another family's planes do not light as this one's. */
  let rootFamily: GroundFamily | undefined;
  /** Tiles of an older generation are still drawn as stand-ins (retireStale). */
  let staleHeld = false;
  const root = new Retained<number, MaterialLight>();
  // The spare root permits a direct paper view to prepare its own tilt while the previous tiled look's
  // crowned overview still occupies the existing pinned slots. Fine pages remain subject to normal reclamation.
  type MaterialIdentity = { renderer: MaterialGroundTiles; key: string };
  let tiledMaterial: MaterialIdentity | undefined;
  let parkedOverview: { material: MaterialIdentity; tiles: Tile[] } | undefined;
  let lastMaterialLight: MaterialLight | undefined;
  let seenRenderer: MaterialGroundTiles | undefined,
    seenRevision = NaN;
  /** Generation that failed (`failure` says where): nothing more is baked for it, the previous root stays shown. */
  let bakeFailure = -1;
  let failure: GpuStageError | undefined;
  /** The display program cannot be made on this context: every revision fails with it until the context is lost. */
  let contextFailure: GpuStageError | undefined;
  /** Revisions whose family-ready / root-presented milestone was sent on this context. */
  let familyReadyRevision = -1,
    rootPresentedRevision = -1;
  /** The last work call queued GPU commands (LiveLayer.submittedWork). */
  let submitted = false;
  let copyFrame: WebGLFramebuffer | null = null;
  /** Families whose warm-up draws are all done on this context. */
  let warmed = new WeakSet<GroundFamily>();
  /** Wait for room or a different view. Rebuilding incomplete attachments also has a cooldown
   * so a zoom cannot allocate a full scratch pool twice per frame. */
  let scratchRefusal: (RefinementRoom & { retryAfter?: number; wakeAt?: number }) | undefined;
  /** Every slot holds a tile the view asks for or an ancestor it still shows, and it asks for more: the view rests a
   * tier coarser, which fits, until its room changes. Finer stand-ins never cause it (`standInSlot`), nor a frame that is
   * behind the tiles (`slotWait`). */
  let slotsFull: (RefinementRoom & { tier: number }) | undefined;
  /** `tileRevision` when the last frame chose its tiles: once it differs, the frame's marks of what is on screen
   * (`Tile.used`) are behind the tiles, and the next frame releases what it no longer draws. */
  let drawnRevision = -1;
  /** A full atlas waiting for that next frame: since when, the last draw that waited and the slices that waited since. */
  const slotWait = { since: 0, stamp: -Infinity, slices: 0 };
  /** Finer stand-ins on screen given up for tiles of the plan (`standInSlot`) while the room stayed `forcedRoom`. */
  let forced = 0,
    forcedRoom: RefinementRoom | undefined;
  /** The ledger as the last slice short of room saw it, and the timer that reads it again (`watchRoom`). */
  const roomSeen = { used: 0, limit: 0 };
  let roomWatch: ReturnType<typeof setTimeout> | undefined,
    roomWatchMs = 0;
  let presentedMaterial = -1;
  let refinedMaterial = -1;
  let firstTopDraw = true;
  let maxPages: number = PAGE_CAP.full;
  let light = false;
  /** Draw counter: keeps coverage through adjacent frames of a gesture. */
  let stamp = 0;
  /** The last frame this layer drew was tilted (`yieldTopView` keeps a tilt's tiles). */
  let drewTilted = false;
  // One 3x3 neighbourhood a tier below walking detail. Its tiles can stand in for all four children.
  let walkTier = -1, walkX = 0, walkY = 0;
  let interval = DEFAULT_FRAME_MS,
    lastFrame = -Infinity;
  const drawnDrapeTiles = new Set<Tile>();
  /** Tiles a tilted frame keeps resident without drawing them (marked used, not shown): the crowned tile of a square that
   * shows its crown-free one, the 2D the view returns to when the trees leave (a tilt back, a tree block going stale),
   * and the crown-free tile baked ahead for a square the trees are about to cover. */
  const heldDrapeTiles = new Set<Tile>();
  // Fade overlays are still visible. They are neither disposable offscreen
  // twins nor the most recently selected ground for the next frame.
  const fadingDrapeTiles = new Set<Tile>();
  const drawnTopTiles = new Set<Tile>();
  const retreatPatches = new Set<number>();
  const litUse: number[] = [];
  let resolver: ReturnType<typeof createMaterialLightResolver> | undefined;
  /** The relief's long cast shadows for the current terrain and sun, baked from a work slice (sunHorizon.ts). */
  const sunHorizon = createSunHorizon(gl);
  let resolveFailed = false;
  let resolveRefused: { used: number; limit: number } | undefined;
  let resolveKey: string | undefined;
  let overlayCanopy = false,
    topMaskFailed = false,
    topDraws = 0;
  let topFrame: LiveFrame | undefined;
  let paperCss = '',
    paper: [number, number, number] = [1, 1, 1];
  const opaqueItems = new Float32Array(MAX_ITEMS * FLOATS);
  const fadeItems = new Float32Array(MAX_ITEMS * FLOATS);
  let opaqueCount = 0,
    fadeCount = 0,
    itemsOverflowed = false;
  /** Opaque items the frame being built has left once every view tile has its own: a square shown from its four
   * quarters (pushFiner) takes three of them. */
  let spareItems = 0;
  const batches = [opaqueItems, fadeItems] as const;
  const instanceData = new Float32Array(2 * MAX_ITEMS * FLOATS);
  /** The instances the buffer holds (`sentCount` of them; -1: none): it is written again only when they change, that
   * is when the set of tiles drawn changes or one fades in, never for a view that only moves. */
  const sent = new Float32Array(instanceData.length);
  let sentCount = -1;
  /** Per draw: page, first instance, count; two batches per page, grown with the pages. */
  let ranges = new Int32Array(2 * (PAGE_CAP.tilted + FIRST_FINE_PAGE) * 3);
  /** `patches`: squares of the terrain mesh in the last tilted frame; `patchUploads`: lists of squares sent to the GPU;
   * optional coarse-tile probes are owned by layerDiagnostics.ts. */
  /** `evicted`, `retired`: tiles dropped for a slot and stale tiles dropped (cumulative); `rootItems`, `farItems`: view
   * tiles of the last top frame drawn from the root, or from an ancestor two tiers or more up (a visible loss of detail).
   * `standInsTaken`: finer stand-ins on screen that gave their slot to a tile of the plan (cumulative, in `evicted` too).
   * `scratchRefused`, `slotsFull`: refinement is held (1); `withheld`: tiles the view lacks meanwhile, which `pending`
   * does not count since nothing bakes them in this room. */
  const stats: LiveLayerStats = {
    drawCalls: 0,
    triangles: 0,
    ms: 0,
    tiles: 0,
    bytes: 0,
    pending: 0,
    bakeMs: 0,
    baked: 0,
    tier: 0,
    patches: 0,
    patchUploads: 0,
    fading: 0,
    pagesRefused: 0,
    evicted: 0,
    retired: 0,
    relocated: 0,
    rootItems: 0,
    farItems: 0,
    pages: 0,
    standInsTaken: 0,
    withheld: 0,
    // The last tilted selection: squares the modelled trees cover, and of those, squares still drawn with their crowns.
    treeCovered: 0,
    crownsUnderTrees: 0,
  };
  const diagnostics = layerDiagnosticsEnabled() ? new GroundDiagnostics(stats) : undefined;
  /** Bakes refinements on the GPU when the producer hands over its revision (MaterialGroundTiles.groundBake). */
  let baker: GroundBaker | undefined;
  /** The tiles the last tilted frame wanted, with the depth of the square that wants each. */
  const wanted = new TileRequests();
  /** The tilted frame being selected leaves flat crowns to the modelled trees where they cover a tile (crownMode.ts holds
   * this across a band of pitch and tree opacity); `coverage` answers where, `coveredTiles` caches it per tile for one
   * coverage revision. `bareFootprint`: metres per pixel from which both modes bake the same ground. */
  let coverage: CoverageQuery | undefined,
    coverageRevision = -1,
    bareFootprint = 0;
  type CrownMode = 'map' | 'bare' | 'cut' | 'soon';
  const coveredTiles = new Map<number, CrownMode>();
  /** Bumped whenever a tile is baked, dropped or made stale (DrapeTiles.revision). */
  let tileRevision = 0;
  // Scan result of nextRequest.
  let foundTier = 0,
    foundX = 0,
    foundY = 0,
    foundBare = false;
  let waitingForSlot = false;

  /** Only these looks paint flat crowns into the ground; every other look leaves the trees to the modelled layer. */
  const paintsCrowns = (gpu: GroundBakeRevision | undefined): boolean => gpu?.context.recipe.kind === 'paintedMap' || gpu?.context.recipe.kind === 'physical' || gpu?.context.recipe.kind === 'paper';

  /** Before a tilted frame selects its squares: whether it may show crown-free tiles, and where the trees stand. A new
   * answer reselects the squares (DrapeTiles.revision). */
  function noteTreeCoverage(frame: LiveFrame, gpu: GroundBakeRevision | undefined): void {
    const query = paintsCrowns(gpu) ? options.treeCoverage?.() : undefined,
      revision = query?.revision(frame) ?? -1,
      recipe = gpu?.context.recipe,
      footprint = recipe?.kind === 'paintedMap' ? paintedCrownFootprint(recipe) : recipe?.kind === 'paper' ? PAPER_MARK_FOOTPRINT : STAND_FOOTPRINT_LIMIT;
    if (query === coverage && revision === coverageRevision && footprint === bareFootprint) return;
    coverage = query;
    coverageRevision = revision;
    coveredTiles.clear();
    bareFootprint = footprint;
    tileRevision++;
  }

  const bareFits = (tier: number): boolean => tier > 0 && gridSize / (2 ** tier * TILE) < bareFootprint;

  /** One tile can serve several terrain patches. Cache one decision per patch: use the forest floor,
   * cut it at the stand's radius, prepare it during streaming, or leave the painted map alone. */
  function crownMode(tier: number, square: number, ix: number, iy: number): CrownMode {
    if (!coverage || !bareFits(tier)) return 'map';
    const key = tileKey(square, ix, iy);
    const cached = coveredTiles.get(key);
    if (cached) return cached;
    const span = gridSize / 2 ** square,
      x = ix * span,
      y = iy * span,
      X = (ix + 1) * span,
      Y = (iy + 1) * span;
    const mode = coverage.covers(x, y, X, Y) ? 'bare' : coverage.coversPart?.(x, y, X, Y) ? 'cut' : coverage.soon?.(x, y, X, Y) ? 'soon' : 'map';
    coveredTiles.set(key, mode);
    return mode;
  }

  /** A new content revision or producer starts a new generation, whose root replaces the old one. */
  function noteRevision(renderer: MaterialGroundTiles): void {
    const revision = renderer.contentRevision();
    if (renderer === seenRenderer && revision === seenRevision) return;
    const recipe = renderer.groundBake()?.context.recipe,
      key = recipe === lookRecipe ? lookKey : recipe === undefined ? '' : JSON.stringify(recipe);
    if (renderer !== seenRenderer || key !== lookKey) look++;
    lookRecipe = recipe;
    lookKey = key;
    seenRenderer = renderer;
    seenRevision = revision;
    // Held refinement (scratch refused, slots full) and the stand-ins given up were for the old content.
    scratchRefusal = slotsFull = forcedRoom = undefined;
    forced = 0;
    generation++;
    root.request(revision, generation);
  }

  /** The current generation cannot be shown: reported once, nothing more is baked for it, the previous root stays. A
   * context lost meanwhile is no failure of the revision (every step fails once the context is gone: a link reads
   * 'failed', a read returns nothing): `contextLost` and the restored context bake it again. */
  function fail(renderer: MaterialGroundTiles, error: GpuStageError): void {
    if (gl.isContextLost()) return;
    if (bakeFailure === generation) return;
    bakeFailure = generation;
    failure = error;
    stats.materialFailed = 1;
    renderer.bakeFailed(error);
  }

  /** `error` as a failure of the current revision: a stage error keeps its stage and owner (the baker's storage, inputs). */
  function stageError(error: unknown, stage: GpuStage): GpuStageError {
    if (error instanceof GpuStageError) return error.revision === seenRevision ? error : new GpuStageError(error.stage, error.owner, error.message, error.generation, seenRevision, error.code, { cause: error });
    return new GpuStageError(stage, 'ground', error instanceof Error ? error.message : String(error), contextGeneration(gl), seenRevision, undefined, { cause: error });
  }

  const density0 = (): number => TILE / gridSize;
  const finestTier = (dpr: number): number => Math.max(0, Math.min(MAX_TIER, Math.ceil(Math.log2((MAX_SCALE * dpr) / density0()) - 1e-9)));
  /** Fine pages the atlas may grow to in this mode. */
  const pageLimit = (): number => Math.min(Math.max(maxPages, viewNeed), pageCeiling, pressureLimit());
  /** Fine pages the atlas may keep: the device, the ground's share and the ledger decide, not the mode (PAGE_CAP). */
  const residentLimit = (): number => Math.min(residentRoof(), pressureLimit());
  /** The ground's share, never below the pages the view needs; the device's ceiling. */
  const residentRoof = (): number => Math.min(pageCeiling, Math.max(sharePages, viewNeed));
  /** The ledger's pressure never takes the pages the view needs (`viewPages`). */
  const pressureLimit = (): number => Math.max(pressureCap, viewNeed);
  /** Fine pages the view of `frame` needs, whatever else holds the context's memory: in the top view, the tiles at
   * the rest tier where they are drawn smallest (half their side), a ring of pan margin, and half as many again for
   * what a gesture keeps drawn meanwhile (the ancestors a zoom in draws, a quarter, the coarse cover and the finer
   * stand-ins of a zoom out until their parents land); in a tilted view, twice the fine tiles its last frame asked for:
   * this view and the one just left, up to the tilted cap, twice with the crown-free tiles. That double cap, claimed whole
   * by panning, held 1.2 GB of old tiles past the context's limit, for which the map drape gave up its own. The need drops
   * only at rest and past the limit. For the top view, a fixed cap (the ledger filling at 14 pages) left a 1440p or 4K view short of its own
   * tiles: they evicted each other on every pan (fb3 PM3/PS1). With only a quarter for the stand-ins, a 1440p view at
   * DPR 1.5 filled every slot with tiles drawn in the frame before the plan reached its edges: `slotsFull` then held the
   * whole view a tier coarser, its centre sharp from finer stand-ins and its edges blurred until the next move (fb5 V2).
   * Bounded by `viewPageBytes`. */
  function viewPages(frame: LiveFrame): number {
    const ceiling = Math.floor(viewPageBytes(gpuContext(gl).renderer()) / ((pages.baseBytes * 4) / 3));
    if (frame.camera.tilted) {
      viewCap = Math.min(ceiling, PAGE_CAP.tilted * (coverage ? 2 : 1));
      const pinned = wideCover ? WIDE_TIER : PINNED_TIER,
        { ledger } = gpuContext(gl);
      let asked = 0;
      for (let i = 0; i < wanted.count; i++) if (wanted.tier[i] > pinned) asked++;
      const own = Math.ceil((2 * asked) / LAYERS) + 1;
      return Math.min(viewCap, !frame.moving && ledger.used() > ledger.limit ? own : Math.max(own, viewNeed));
    }
    const columns = Math.ceil((2 * frame.width) / TILE) + 2,
      rows = Math.ceil((2 * frame.height) / TILE) + 2,
      tiles = columns * rows;
    return Math.min(ceiling, Math.ceil((tiles + Math.ceil(tiles / 2)) / LAYERS));
  }
  const drawable = (tile: Tile): boolean => pages.admits(tile.slot, residentLimit()) && (wideCover || !isWideSlot(tile.slot));

  // Once a new look's root is installed, tiles of the previous look must no longer tint the edges of the frame.
  const pictureTile = (tile: Tile): boolean => tile.look === tiles.get(0)?.look && drawable(tile);
  const exactTile = (tile: Tile) => tile.generation === generation && pictureTile(tile);
  const recentTile = (tile: Tile) => tile.shown !== undefined && tile.shown >= stamp - 1 && pictureTile(tile);
  const tileWindow: DrapeTile = { page: 0, layer: 0, u0: 0, v0: 0, span: 1 };

  function noteCoverQuality(frame: LiveFrame): void {
    const next = frame.quality === 'full' && gridSize <= WIDE_MAP_METRES && gpuContext(gl).ledger.limit >= 6 * pages.pageBytes;
    if (wideCover === next) return;
    wideCover = next;
    tileRevision++;
  }

  function noteMotion(frame: LiveFrame): void {
    const { view, now } = frame;
    if (!motion || !frame.moving || now - motion.at > AHEAD_MS) {
      motion = { view: { cx: view.cx, cy: view.cy, scale: view.scale }, at: now, x: 0, y: 0, zoom: 0 };
      return;
    }
    const { view: previous } = motion;
    if (previous.cx === view.cx && previous.cy === view.cy && previous.scale === view.scale) return;
    const dt = Math.max(8, now - motion.at);
    motion.x = (motion.x + (view.cx - previous.cx) / dt) / 2;
    motion.y = (motion.y + (view.cy - previous.cy) / dt) / 2;
    motion.zoom = (motion.zoom + Math.log2(view.scale / previous.scale) / dt) / 2;
    motion.at = now;
    previous.cx = view.cx;
    previous.cy = view.cy;
    previous.scale = view.scale;
  }

  function projectedView(frame: LiveFrame): View | undefined {
    if (!motion || !(motion.x || motion.y || motion.zoom < 0)) return;
    const dt = Math.max(0, AHEAD_MS - (performance.now() - motion.at));
    const { cx, cy, scale } = frame.view;
    const limit = (v: number, extent: number): number => Math.max(-extent, Math.min(extent, v));
    if (!dt) return;
    return clampView({ cx: cx + limit(motion.x * dt, frame.cssW / scale), cy: cy + limit(motion.y * dt, frame.cssH / scale), scale: scale * 2 ** Math.max(-2, Math.min(0, motion.zoom * dt)) }, gridSize, frame.cssW, frame.cssH);
  }
  function setPressureCap(cap: number): void {
    if (pressureCap === cap) return;
    pressureCap = cap;
    tileRevision++;
    options.invalidate();
  }

  const viewLevel = (scale: number, frame: LiveFrame): number => Math.log2((scale * frame.dpr * (frame.quality === 'light' ? 0.5 : 1)) / density0());

  /** The tier the top view draws, moving or not: the frame's density rounded up (tiles are never magnified), capped
   * so the atlas slots available can cover the entire view. Missing tiles show finer resident ones, then ancestors
   * (buildTopItems), so the best resident tile of each area is what the view shows. `held` false: the tier it would
   * draw were its refinement not held (`slotsFull`). */
  const viewTier = (frame: LiveFrame, held = true): number => {
    const max = frame.exportBackground === undefined ? finestTier(frame.dpr) : MAX_TIER;
    const density = frame.view.scale * frame.dpr * (frame.quality === 'light' ? 0.5 : 1);
    const level = viewLevel(frame.view.scale, frame);
    let tier = Math.max(0, Math.min(max, Math.ceil(level - 1e-9)));
    // Just past a tier boundary below the finer tier the last frame showed, that tier stays (its tiles are resident
    // and sharper) until the density is TIER_HOLD below the boundary: a view settling on a boundary does not
    // alternate between two tiers, each rebaking the other's tiles.
    if (heldTier === tier + 1 && tier + 1 <= max && level > tier - TIER_HOLD) tier++;
    if (max > 0 && tier === 0 && density > MATERIAL_ROOT_PIXELS / gridSize) tier = 1;
    // A fitted Satellite region straddles the 1024 px boundary on common
    // screens. Use the same pinned 2048 px cover on both sides: otherwise
    // whole forests alternate between averaged pigment and visible crowns.
    // These pages already warm at rest. Leave light mode and exports alone.
    if (tier === 1 && max >= PINNED_TIER && frame.exportBackground === undefined && frame.quality === 'full'
        && density * gridSize >= (heldTier === PINNED_TIER ? 512 : 640) && lookRecipe?.kind === 'physical') tier = PINNED_TIER;
    // Pages kept from another mode hold tiles too.
    const admitted = Math.max(pageLimit(), Math.min(pages.refinementPages, residentLimit()));
    if (frame.exportBackground === undefined) {
      if (held && slotsFull && sameRoom(slotsFull, frame)) tier = Math.min(tier, slotsFull.tier);
      while (tier > PINNED_TIER) {
        const available = admitted < maxPages ? (admitted * LAYERS) / 2 : admitted * LAYERS - 1;
        if (visibleTiles(frame, tier) <= available) break;
        tier--;
      }
    }
    return tier;
  };
  /** The tier a top view bakes: its view tier at rest and during a pan. During a zoom the density rounded (tiles
   * magnified up to 1.41x stand in at the view tier as ancestors), so a zoom bakes one set of tiles, not a coarser one
   * it replaces at rest, and the finer tiles it already shows are not baked over (`scan` skips what they cover). A pan
   * baked its new edge one tier coarse too, refined as soon as it stopped: rivers and tracks, whose drawn width follows
   * the texel footprint, visibly changed after every pan (fb3 S4). */
  let restScale = 0;
  let regionalMix = 1;
  const bakeTier = (frame: LiveFrame, tier: number): number => {
    if (!frame.moving || frame.exportBackground !== undefined) {
      restScale = frame.view.scale;
      return tier;
    }
    return frame.view.scale === restScale ? tier : Math.max(Math.min(1, tier), Math.min(tier, Math.round(viewLevel(frame.view.scale, frame))));
  };
  /** Tiles of `tier` the top view of `frame` meets. */
  function visibleTiles(frame: LiveFrame, tier: number): number {
    const [sx, sy, tx, ty] = frame.worldToPixel,
      n = 2 ** tier,
      ts = gridSize / n;
    const columns = Math.min(n, Math.ceil((frame.width - tx) / sx / ts)) - Math.max(0, Math.floor(-tx / sx / ts)),
      rows = Math.min(n, Math.ceil((frame.height - ty) / sy / ts)) - Math.max(0, Math.floor(-ty / sy / ts));
    return Math.max(0, columns) * Math.max(0, rows);
  }
  /** Tiers a tilted frame's tiles are demoted by under memory pressure or a small share: one per factor 4 between the
   * full cap and the pages the ground keeps (a tier holds four times the tiles of the next coarser one). */
  const drapeDemotion = (): number => {
    const admitted = Math.max(residentLimit(), Math.min(pageCeiling, viewCap));
    return admitted < PAGE_CAP.tilted ? Math.ceil(Math.log2(PAGE_CAP.tilted / Math.max(1, admitted)) / 2) : 0;
  };

  function ensure(): GlState | undefined {
    if (state) return state;
    if (gl.isContextLost()) return undefined;
    const started = performance.now(),
      vertex = GROUND_VS,
      fragment = GROUND_FS,
      program = compile(gl, 'top', vertex, fragment);
    noteMaterialLightLink('top', started, vertex, fragment);
    const vao = gl.createVertexArray()!,
      instances = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, instances);
    for (const [location, size, offset] of [
      [0, 4, 0],
      [1, 4, 16],
      [2, 2, 32],
    ] as const) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, FLOATS * 4, offset);
      gl.vertexAttribDivisor(location, 1);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    sentCount = -1;
    state = {
      program,
      uSize: gl.getUniformLocation(program, 'uSize'),
      uOrigin: gl.getUniformLocation(program, 'uOrigin'),
      uScale: gl.getUniformLocation(program, 'uScale'),
      uTiles: gl.getUniformLocation(program, 'uTiles'),
      uLitTiles: gl.getUniformLocation(program, 'uLitTiles'),
      vao,
      instances,
      lightUniforms: materialLightUniforms(gl, program),
    };
    return state;
  }

  function release(): void {
    // The context's baker outlives the layer: a new layer on the same context finds its programs linked and warm.
    baker = undefined;
    if (copyFrame && !gl.isContextLost()) gl.deleteFramebuffer(copyFrame);
    copyFrame = null;
    if (state && !gl.isContextLost()) {
      gl.deleteProgram(state.program);
      if (state.topMask) gl.deleteProgram(state.topMask.program);
      gl.deleteVertexArray(state.vao);
      gl.deleteBuffer(state.instances);
    }
    pages.release();
    miniature.release();
    resolver?.dispose();
    resolver = undefined;
    sunHorizon.dispose();
    state = undefined;
    rootGeometry = rootFamily = undefined;
    tiledMaterial = parkedOverview = undefined;
    lastMaterialLight = undefined;
    root.reset();
    tiles.clear();
    bare.clear();
    drawnDrapeTiles.clear();
    heldDrapeTiles.clear();
    fadingDrapeTiles.clear();
    drawnTopTiles.clear();
  }

  /** Forgets every tile (new map size); pages stay allocated. */
  function resetTiles(size: number): void {
    gridSize = size;
    overviewShown = 0;
    slotsFull = undefined;
    staleHeld = false;
    rootGeometry = rootFamily = undefined;
    tiledMaterial = parkedOverview = undefined;
    lastMaterialLight = undefined;
    root.reset();
    tiles.clear();
    bare.clear();
    drawnDrapeTiles.clear();
    heldDrapeTiles.clear();
    fadingDrapeTiles.clear();
    drawnTopTiles.clear();
    motion = undefined;
    tileRevision++;
    miniature.cancel();
    pages.freeAll();
  }

  /** Different terrain or material encoding cannot share the same draw. */
  function retireMaterialRefinements(): void {
    overviewShown = 0;
    slotsFull = undefined;
    staleHeld = false;
    for (const key of tiles.keys()) if (key !== 0) tiles.delete(key);
    bare.clear();
    pages.freeAll();
  }

  /** An edit leaves the tiles away from it as they are; those over it stand in until rebaked in place.
   * `from`: the generation of the root the edit replaces. */
  function keepUneditedTiles(edit: GroundDifference, from: number): void {
    const { width, n } = rootGeometry!.source.height,
      cell = width / n;
    for (const cache of [tiles, bare])
      for (const tile of cache.values()) {
        if (tile.tier === 0 || tile.generation !== from) continue;
        const span = gridSize / 2 ** tile.tier,
          // Slopes read a few texels or controls around, and the tile's own shadow march 32 m.
          margin = 64 + 4 * Math.max(cell, span / TILE),
          x = tile.ix * span,
          y = tile.iy * span;
        if (!edit.meets(x - margin, y - margin, x + span + margin, y + span + margin)) {
          tile.generation = generation;
          if (tile.resolved?.generation === from) tile.resolved.generation = generation;
        }
      }
  }

  /** Drops the tiles of an older look that the last two frames did not draw: shown again later, they would put that
   * look over the fresh root. Those still on screen stand in until they are rebaked in place, centre first, or leave
   * the view. False once none is left.
   * The tiles of an older content of the same look stay, on screen or not: a town that settles gives the ground a
   * revision per step, and dropping at each one the parents and neighbours a view had left sent the next zoom-out or
   * pan to the root, the pinned tiers included, while the tier just left was resident and one content behind. They are
   * rebaked in place when a view asks for them, and are the first a new tile evicts (`allocate`). */
  function retireStale(): boolean {
    let held = false;
    for (const cache of [tiles, bare])
      for (const [key, tile] of cache) {
        if (key === 0 || tile.generation === generation || tile.look === look) continue;
        if (tile.used >= stamp - 1) {
          held = true;
          continue;
        }
        cache.delete(key);
        if (isFineSlot(tile.slot)) pages.free.push(tile.slot);
        stats.retired++;
        tileRevision++;
      }
    return held;
  }

  /** Moves a tile of the last page that the last frames drew into an earlier page: a free slot there, else the slot of
   * its least recently drawn tile. Under memory pressure the last page goes, and its tiles on screen used to leave with
   * it, showing coarse ancestors over whole patches of the view (fb3 PM3/PS1: a page holds 16 tiles). */
  function relocate(tile: Tile, first: number): boolean {
    let slot = -1;
    for (let i = pages.free.length - 1; i >= 0 && slot < 0; i--) if (pages.free[i] < first) slot = pages.free.splice(i, 1)[0];
    if (slot < 0) {
      let victim: Tile | undefined,
        victimCache: Map<number, Tile> | undefined,
        victimKey = 0;
      for (const cache of [tiles, bare])
        for (const [key, held] of cache)
          if (isFineSlot(held.slot) && held.slot < first && held.used < stamp - 1 && (!victim || held.used < victim.used)) {
            victim = held;
            victimCache = cache;
            victimKey = key;
          }
      if (!victim) return false;
      victimCache!.delete(victimKey);
      stats.evicted++;
      slot = victim.slot;
    }
    const from = pages.textures[Math.floor(tile.slot / LAYERS)]!,
      to = pages.textures[Math.floor(slot / LAYERS)]!;
    copyFrame ??= gl.createFramebuffer();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, copyFrame);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, to);
    for (let plane = 0; plane < 3; plane++)
      for (let level = 0; level < PAGE_MIP_LEVELS; level++) {
        gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, from, level, (tile.slot % LAYERS) + plane * LAYERS);
        gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, 0, (slot % LAYERS) + plane * LAYERS, 0, 0, TILE_SIDE >> level, TILE_SIDE >> level);
      }
    gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, null, 0, 0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    tile.slot = slot;
    tile.resolved = undefined;
    stats.relocated++;
    tileRevision++;
    submitted = true;
    return true;
  }

  /** The painter has already switched to coverage in retained pages before this returns the memory; the tiles it drew
   * from the last page move to earlier ones first (`relocate`). */
  function shedPages(count: number): boolean {
    while (pages.refinementPages > count) {
      const first = (pages.textures.length - 1) * LAYERS;
      for (const cache of [tiles, bare]) for (const tile of cache.values()) if (tile.slot >= first && tile.used >= stamp - 1 && !relocate(tile, first)) return false;
      for (const [key, tile] of tiles) if (tile.tier > 0 && tile.slot >= first) tiles.delete(key);
      for (const [key, tile] of bare) if (tile.slot >= first) bare.delete(key);
      pages.keepFine(pages.refinementPages - 1);
      tileRevision++;
    }
    return true;
  }

  function shedWideCover(): boolean {
    if (wideCover || !pages.widePages) return true;
    for (const cache of [tiles, bare]) for (const tile of cache.values()) if (isWideSlot(tile.slot) && tile.used >= stamp - 1) return false;
    for (const cache of [tiles, bare]) for (const [key, tile] of cache) if (isWideSlot(tile.slot)) cache.delete(key);
    pages.dropWideCover();
    tileRevision++;
    return true;
  }

  /** Warm-up draws of `family` (the first draw of a pass compiles it under ANGLE D3D11): one per slice while the view
   * moves, as many as the slice's time allows at rest, since slices are a frame apart and a look has a dozen passes or
   * more. True once all are done. */
  function warmFamily(family: GroundFamily, frame: LiveFrame | undefined, started: number, budgetMs: number): boolean {
    if (warmed.has(family)) return true;
    for (;;) {
      if (baker!.warm(family)) {
        warmed.add(family);
        return true;
      }
      if (frame?.moving || gl.isContextLost() || baker!.lost || performance.now() - started >= budgetMs) return false;
    }
  }

  /** Gives back a slot that received nothing; an optional last page left empty by it is deleted with its charge. */
  function returnFineSlot(slot: number): void {
    pages.free.push(slot);
    const first = (pages.textures.length - 1) * LAYERS;
    if (pages.free.filter(free => free >= first).length === LAYERS) pages.keepFine(pages.refinementPages - 1);
  }

  function refinementRoom(frame: LiveFrame | undefined): RefinementRoom {
    const ledger = gpuContext(gl).ledger;
    // The live frame's view holds the plan coordinates. A turn in place only changes the camera.
    const view = frame && { ...frame.view };
    if (frame?.camera.free && view) {
      view.pitch = frame.camera.pitch;
      view.yaw = frame.camera.yaw;
      view.eye = frame.camera.eye[2];
    }
    return { used: ledger.used(), limit: ledger.limit, pages: pageLimit(), view, width: frame?.width, height: frame?.height, dpr: frame?.dpr, quality: frame?.quality, tilted: frame?.camera.tilted, moving: frame?.moving, coverage: coverageRevision };
  }

  /** A pan, gesture end, resize or more room can make a previously refused refinement possible. So can a new tree
   * coverage at rest: the upright trees finishing their fade after a turn of the camera ask for crown-free tiles and
   * release the crowned ones they replace. Held across it, a refusal made just before kept those squares on their flat
   * crowns under the trees until the next pan. */
  function sameRoom(held: RefinementRoom, frame: LiveFrame | undefined): boolean {
    const ledger = gpuContext(gl).ledger;
    const a = held.view,
      b = frame?.view;
    return (
      ledger.used() >= held.used &&
      ledger.limit <= held.limit &&
      pageLimit() === held.pages &&
      held.width === frame?.width &&
      held.height === frame?.height &&
      held.dpr === frame?.dpr &&
      held.quality === frame?.quality &&
      held.tilted === frame?.camera.tilted &&
      held.moving === frame?.moving &&
      held.coverage === coverageRevision &&
      a?.cx === b?.cx &&
      a?.cy === b?.cy &&
      a?.scale === b?.scale &&
      a?.pitch === (frame?.camera.free ? frame.camera.pitch : b?.pitch) &&
      a?.yaw === (frame?.camera.free ? frame.camera.yaw : b?.yaw) &&
      a?.eye === (frame?.camera.free ? frame.camera.eye[2] : b?.eye)
    );
  }

  function freeFineSlot(): number {
    for (let i = pages.free.length - 1; i >= 0; i--) {
      const slot = pages.free[i];
      if (!pages.admits(slot, residentLimit())) continue;
      pages.free.splice(i, 1);
      return slot;
    }
    return -1;
  }

  /** The tile of an older content that the last two frames did not draw, least recently drawn first: the only tile
   * speculative work may replace (retireStale keeps the stand-ins of the current look). */
  function staleSpare(): { cache: TileTable<Tile>; key: number; tile: Tile } | undefined {
    let spare: { cache: TileTable<Tile>; key: number; tile: Tile } | undefined;
    for (const cache of [tiles, bare])
      for (const [key, tile] of cache) {
        if (!isFineSlot(tile.slot) || !drawable(tile) || tile.generation === generation || tile.used >= stamp - 1) continue;
        if (!spare || tile.used < spare.tile.used) spare = { cache, key, tile };
      }
    return spare;
  }

  /** A free refinement layer: a free slot, a new page within the caps and the context's ledger, or the least recently
   * drawn evictable tile (for speculative work, a stand-in of an older content only); -1 when none. */
  function allocate(tier: number, ix: number, iy: number, request: TileRequest, crownFree: boolean): number {
    waitingForSlot = false;
    if (request === 'walk') return freeFineSlot();
    if (tier <= PINNED_TIER || (tier === WIDE_TIER && wideCover && !crownFree)) {
      const slot = pinnedSlot(tier, ix, iy, crownFree);
      const refused = pages.ensureCover(slot, request === 'visible');
      if (!refused) return slot;
      stats.pagesRefused++;
      if (refused === 'lost') return -1;
      if (tier <= PINNED_TIER) {
        if (refused === 'budget') return -1;
        throw new GpuStageError('allocate', 'ground', `The tier ${tier} ground cover page could not be allocated (${refused})`, contextGeneration(gl), seenRevision);
      }
      if (request !== 'visible') return -1;
    }
    const free = freeFineSlot();
    if (free >= 0) return free;
    const visible = request === 'visible';
    if (request !== 'prefetch' && pages.refinementPages < Math.min(pageLimit(), visible ? Infinity : PREFETCH_PAGES)) {
      const refused = pages.addPage(pages.refinementPages < viewNeed ? 'required' : 'optional');
      if (!refused) return freeFineSlot();
      stats.pagesRefused++;
      if (!visible || refused === 'lost') return -1;
      // The device refused this storage: keep the pages it gave and evict from now on. A full ledger ('budget') caps
      // the pages like memory pressure does (views demote to fit them) and lifts as a whole page fits again.
      if (refused !== 'budget') {
        pageCeiling = pages.refinementPages;
        tileRevision++;
        options.invalidate();
      } else setPressureCap(pages.refinementPages);
    }
    if (!visible) {
      const spare = staleSpare();
      if (!spare) return -1;
      spare.cache.delete(spare.key);
      stats.evicted++;
      tileRevision++;
      return spare.tile.slot;
    }
    // Keep the coarse cover across zooms, even while it shows the previous look. Protect the current and previous draw
    // as well as work in this slice, so a finer stand-in survives between tier changes.
    let victim: Tile | undefined,
      victimCache = tiles,
      victimKey = 0,
      victimRank = Infinity;
    for (const cache of [tiles, bare])
      for (const [key, tile] of cache) {
        if (!isFineSlot(tile.slot) || !drawable(tile)) continue;
        // A twin kept for the other crown mode is on no part of the screen: it goes before a square stays without its tile.
        const twin = heldTwin(tile);
        if (!twin && tile.used >= stamp) continue;
        if (!twin && tile.used === stamp - 1) {
          waitingForSlot = true;
          continue;
        }
        const stale = tile.generation !== generation;
        // A visible request can be ready but not presented yet (in particular
        // while its crown variant catches up). Don't rebake it every slice.
        if (drewTilted && !stale && !twin && requested(tile)) continue;
        // `heldTier` is the top view's: a tilt's foreground tiles are finer than it, and were evicted first by its rule.
        // Prefer reusing the nearby floor on a U-turn. Never pin it: visible tiles can still take every slot.
        const shift = tile.tier - walkTier;
        const nearby = walkTier >= 0 && (shift === 0 || shift === 1) && Math.abs((tile.ix >> shift) - walkX) <= 1 && Math.abs((tile.iy >> shift) - walkY) <= 1;
        const rank = twin ? 3 : stale ? 0 : nearby ? 2.5 : !drewTilted && heldTier >= 0 && tile.tier > heldTier + 1 ? 1 : 2;
        if (rank < victimRank || (rank === victimRank && (tile.used < victim!.used || (tile.used === victim!.used && tile.tier > victim!.tier)))) {
          victim = tile;
          victimCache = cache;
          victimKey = key;
          victimRank = rank;
        }
      }
    if (!victim) return -1;
    victimCache.delete(victimKey);
    heldDrapeTiles.delete(victim);
    stats.evicted++;
    tileRevision++;
    waitingForSlot = false;
    return victim.slot;
  }

  /** A tile the last tilted frame kept without drawing it (`heldDrapeTiles`), and that no square asks for. */
  const heldTwin = (tile: Tile): boolean => drewTilted && heldDrapeTiles.has(tile) && !drawnDrapeTiles.has(tile) && !fadingDrapeTiles.has(tile) && !requested(tile);
  /** A square on screen asks for this very tile, in the crown variant the tile holds. */
  const requested = (tile: Tile): boolean => wanted.priorityOf(tile.tier, tile.ix, tile.iy, Number(bare.get(tileKey(tile.tier, tile.ix, tile.iy)) === tile)) < AHEAD_PRIORITY;

  /** A tilted frame asks for a coarser tile over this one. */
  function wantedAbove(tile: Tile): boolean {
    for (let tier = tile.tier - 1, shift = 1; tier > 0; tier--, shift++) {
      const ix = tile.ix >> shift,
        iy = tile.iy >> shift;
      if (wanted.has(tier, ix, iy) || wanted.has(tier, ix, iy, 1)) return true;
    }
    return false;
  }

  /** The slot of a finer stand-in, for a tile the view asks for (tier, ix, iy) when the frame on screen draws every
   * slot: a tile finer than the one the view wants over it (the view tier of a top view, a coarser tile a tilted frame
   * asks for), which it shows only until that one is baked. First those the next frame no longer needs: under the tile
   * about to be baked, or under a view tile baked since (drawn below it while it fades in). With `shownToo`, then the
   * farthest from the centre of a top view, which its plan reaches last, and the finest of a tilted frame, which covers
   * the least ground. -1 when there is none.
   * Held, these stand-ins kept a zoom-out or a turn from ever baking its own tiles: the view rested a tier coarser
   * with the finer tiles hidden under it until the next gesture. No loop: the tiles a view asks for and their ancestors
   * are never taken and nothing baked for a view is finer than what it asks, so a stand-in given up does not come
   * back; `forced` bounds the count per room whatever happens. */
  function standInSlot(frame: LiveFrame, tier: number, ix: number, iy: number, crownFree: boolean, shownToo: boolean): number {
    if (forced >= pages.refinementPages * LAYERS) return -1;
    const tilted = frame.camera.tilted,
      k = tilted ? 0 : viewTier(frame),
      { cx, cy } = frame.view;
    let victim: Tile | undefined,
      victimCache = tiles,
      victimKey = 0,
      victimRank = -Infinity;
    for (const cache of [tiles, bare])
      for (const [key, tile] of cache) {
        if (!isFineSlot(tile.slot) || !drawable(tile) || tile.used < stamp) continue;
        if (tilted && fadingDrapeTiles.has(tile)) continue;
        if (tilted ? wanted.has(tile.tier, tile.ix, tile.iy, Number(cache === bare)) || !wantedAbove(tile) : tile.tier <= k) continue;
        const shift = tile.tier - tier,
          up = tile.tier - k,
          over = tilted ? undefined : tiles.get(tileKey(k, tile.ix >> up, tile.iy >> up)),
          span = gridSize / 2 ** tile.tier;
        const replaced = (cache === (crownFree ? bare : tiles) && shift > 0 && tier >= k && tile.ix >> shift === ix && tile.iy >> shift === iy) || (!!over && drawable(over));
        if (!replaced && !shownToo) continue;
        const rank = replaced ? Infinity : tilted ? tile.tier : ((tile.ix + 0.5) * span - cx) ** 2 + ((tile.iy + 0.5) * span - cy) ** 2;
        if (rank > victimRank) {
          victim = tile;
          victimCache = cache;
          victimKey = key;
          victimRank = rank;
        }
      }
    if (!victim) return -1;
    victimCache.delete(victimKey);
    forcedRoom ??= refinementRoom(frame);
    forced++;
    stats.evicted++;
    stats.standInsTaken++;
    tileRevision++;
    return victim.slot;
  }

  /** Short of room at rest (refinement held, pages capped by the ledger), no frame is drawn and no slice runs, so
   * nothing would see the room come back before the next gesture: a timer reads the ledger again, further apart each
   * time. Wake only for more room or a changed view still waiting out a scratch cooldown. */
  function watchRoom(short: boolean): void {
    if (!short) {
      if (roomWatch !== undefined) clearTimeout(roomWatch);
      roomWatch = undefined;
      roomWatchMs = 0;
      return;
    }
    const ledger = gpuContext(gl).ledger;
    roomSeen.used = ledger.used();
    roomSeen.limit = ledger.limit;
    const wakeAt = scratchRefusal?.wakeAt;
    if (roomWatch !== undefined) {
      if (wakeAt === undefined || roomWatchMs <= SCRATCH_RETRY_MS) return;
      clearTimeout(roomWatch);
    }
    roomWatchMs = Math.min(ROOM_WATCH_MAX_MS, Math.max(ROOM_WATCH_MS, roomWatchMs * 2));
    roomWatch = setTimeout(() => {
      roomWatch = undefined;
      if (gl.isContextLost()) return;
      const due = scratchRefusal?.wakeAt;
      if (ledger.used() < roomSeen.used || ledger.limit > roomSeen.limit || (due !== undefined && performance.now() >= due)) {
        roomWatchMs = 0;
        options.invalidate();
      } else watchRoom(true);
    }, wakeAt === undefined ? roomWatchMs : Math.min(roomWatchMs, Math.max(1, Math.ceil(wakeAt - performance.now()))));
    // Never the reason a Node process (the tests) stays alive.
    (roomWatch as unknown as { unref?: () => void }).unref?.();
  }

  const needs = (tier: number, ix: number, iy: number, cache = tiles): boolean => {
    const tile = cache.get(tileKey(tier, ix, iy));
    return !tile || !drawable(tile) || tile.generation !== generation;
  };
  /** The four children of the tile are drawable and of this generation: the view shows them sharper than it. */
  function freshChildren(tier: number, ix: number, iy: number): boolean {
    for (let c = 0; c < 4; c++) {
      const child = tiles.get(tileKey(tier + 1, 2 * ix + (c & 1), 2 * iy + (c >> 1)));
      if (!child || !drawable(child) || child.generation !== generation) return false;
    }
    return true;
  }

  /** The tile needing a bake and not yet asked for nearest to (cx, cy) (distance from its centre: the picture refines
   * from the centre of the view outwards, in rings, never in rows or columns; the tiles that hold a river come before the
   * others, riverTiles.ts), within the world rectangle grown by `pad` tiles. `skipCovered`: tiles whose children are all fresh are not needed (a gesture's coarser bake tier). `riversOnly`: only
   * the tiles that hold a river. */
  function scan(tier: number, minX: number, minY: number, maxX: number, maxY: number, cx: number, cy: number, pad: number, protect = false, skipCovered = false, riversOnly = false): boolean {
    const n = 2 ** tier,
      ts = gridSize / n;
    if (maxX <= 0 || maxY <= 0 || minX >= gridSize || minY >= gridSize) return false;
    const x0 = Math.max(0, Math.floor(minX / ts) - pad),
      x1 = Math.min(n - 1, Math.ceil(maxX / ts) - 1 + pad);
    const y0 = Math.max(0, Math.floor(minY / ts) - pad),
      y1 = Math.min(n - 1, Math.ceil(maxY / ts) - 1 + pad);
    // In tile units from the point to each tile's centre.
    const px = cx / ts - 0.5,
      py = cy / ts - 0.5;
    let best = Infinity;
    for (let iy = y0; iy <= y1; iy++)
      for (let ix = x0; ix <= x1; ix++) {
        const dry = rivers?.has(tier, ix, iy) === false;
        if (dry && riversOnly) continue;
        const d = (ix - px) ** 2 + (iy - py) ** 2 + (dry ? DRY_RANK : 0);
        if (d < best && needs(tier, ix, iy) && !(skipCovered && freshChildren(tier, ix, iy))) {
          best = d;
          foundX = ix;
          foundY = iy;
        }
      }
    // Fresh tiles nearer than the next one to bake belong to the current plan: touched, they cannot be evicted for a
    // tile of lower priority (else a plan larger than the budget would bake and evict in a loop at rest).
    if (protect)
      for (let iy = y0; iy <= y1; iy++)
        for (let ix = x0; ix <= x1; ix++) {
          const tile = tiles.get(tileKey(tier, ix, iy));
          if (tile && drawable(tile) && tile.generation === generation && (ix - px) ** 2 + (iy - py) ** 2 < (best < DRY_RANK ? best : best - DRY_RANK)) tile.used = stamp;
        }
    if (best === Infinity) return false;
    foundTier = tier;
    return true;
  }

  /** What the top view draws for a view tile: its tier, its four children's (tier + 1), or its nearest drawable
   * ancestor's; -1 for nothing. */
  function standInTier(tier: number, ix: number, iy: number): number {
    const key = tileKey(tier, ix, iy);
    const tile = tiles.get(key);
    if (tile && drawable(tile)) return tier;
    const alternate = bare.get(key);
    if (alternate && exactTile(alternate)) return tier;
    if (coveredFiner(tier, ix, iy, FINER_STAND_IN_TIERS)) return tier + 1;
    return tier ? (findTile(tiles, tier, ix, iy, tier - 1, tileWindow, drawable, 0, tier - 1)?.tier ?? -1) : -1;
  }

  /** The coarse cover of the view: the ancestor COVER_TIERS up of the visible view tile nearest to (cx, cy) that needs
   * a bake and shows nothing finer than that ancestor would. */
  function scanCover(tier: number, minX: number, minY: number, maxX: number, maxY: number, cx: number, cy: number): boolean {
    const cover = tier - COVER_TIERS;
    if (cover < 1 || maxX <= 0 || maxY <= 0 || minX >= gridSize || minY >= gridSize) return false;
    const n = 2 ** tier,
      ts = gridSize / n;
    const x0 = Math.max(0, Math.floor(minX / ts)),
      x1 = Math.min(n - 1, Math.ceil(maxX / ts) - 1);
    const y0 = Math.max(0, Math.floor(minY / ts)),
      y1 = Math.min(n - 1, Math.ceil(maxY / ts) - 1);
    const px = cx / ts - 0.5,
      py = cy / ts - 0.5;
    let best = Infinity;
    for (let iy = y0; iy <= y1; iy++)
      for (let ix = x0; ix <= x1; ix++) {
        const d = (ix - px) ** 2 + (iy - py) ** 2,
          ax = ix >> COVER_TIERS,
          ay = iy >> COVER_TIERS;
        if (d >= best || !needs(cover, ax, ay) || !needs(tier, ix, iy) || standInTier(tier, ix, iy) >= cover) continue;
        best = d;
        foundX = ax;
        foundY = ay;
      }
    if (best === Infinity) return false;
    foundTier = cover;
    return true;
  }

  /** `scanCover` for a tilted frame: the ancestor COVER_TIERS up of the highest priority visible tile that needs a
   * bake and shows nothing finer than that ancestor would. Without it, a tilt with no view tiles
   * resident (after a direct paper look, which bakes none, or a new revision) drew the root under every square until
   * the square's own tile was baked: the foreground, last in that order and largest on screen, stayed a blur. */
  function tiltCover(ranks: Uint16Array): boolean {
    for (const i of ranks) {
      if (wanted.priorityAt(i) >= AHEAD_PRIORITY) break;
      const tier = wanted.tier[i],
        cover = tier - COVER_TIERS,
        ix = wanted.x[i],
        iy = wanted.y[i],
        ax = ix >> COVER_TIERS,
        ay = iy >> COVER_TIERS;
      // Never chase a full pyramid of finer forest floors. Only the
      // pinned floor below the view is prepared separately.
      if (cover < 1 || wanted.variant[i] === 1) continue;
      if (!needs(tier, ix, iy) || !needs(cover, ax, ay) || standInTier(tier, ix, iy) >= cover) continue;
      foundTier = cover;
      foundX = ax;
      foundY = ay;
      foundBare = false;
      return true;
    }
    return false;
  }

  /** A resting view sharpens its visible footprint first. During a zoom-out, the upcoming coarser tier can serve
   * many later ticks, so it gets time before the fine tier that is about to leave. */
  function nextRequest(frame: LiveFrame | undefined, speculate: boolean): TileRequest | undefined {
    if (!frame) return;
    if (frame.camera.tilted) {
      const ranks = wanted.ranked();
      // A retreat reveals ground outside the blocks previously in frame.
      // Warm a common floor in the already reserved cover slots. On
      // large maps only prepare the quadrants actually visited. Never
      // compete for a refinement slot, or block an export on prefetch.
      if (coverage && frame.exportBackground === undefined && speculate) {
        const base = bareFits(1) ? 1 : PINNED_TIER;
        if (bareFits(base)) {
          for (const i of ranks) {
            // A stand rising while panning already requests its floor with
            // ahead priority. Warm the pinned ancestor during that fade,
            // before the foreground map has consumed every work slice.
            if (wanted.variant[i] !== 1 || wanted.tier[i] <= base) continue;
            const shift = wanted.tier[i] - base;
            const x = wanted.x[i] >> shift, y = wanted.y[i] >> shift;
            if (!needs(base, x, y, bare)) continue;
            foundX = x;
            foundY = y;
            foundTier = base;
            foundBare = true;
            return 'ahead';
          }
        }
      }
      if (frame.exportBackground === undefined && tiltCover(ranks)) return 'visible';
      // The visible squares of the tilted frame, foreground first with the centre breaking depth ties: those that hold a
      // river, then the others.
      for (const river of rivers ? [true, false] : [undefined])
        for (const i of ranks) {
          const ahead = wanted.priorityAt(i) >= AHEAD_PRIORITY;
          if (ahead && (river || !speculate)) break;
          const tier = wanted.tier[i],
            ix = wanted.x[i],
            iy = wanted.y[i],
            useBare = wanted.variant[i] === 1;
          if ((river !== undefined && !ahead && rivers!.has(tier, ix, iy) !== river) || !needs(tier, ix, iy, useBare ? bare : tiles)) continue;
          foundTier = tier;
          foundX = ix;
          foundY = iy;
          foundBare = useBare;
          return ahead ? 'ahead' : 'visible';
        }
      // A resting tilt bakes the pinned tiers as the top view does. Its squares only ask for their own tiers, so after
      // a revision met while tilted the first zoom-out or turn had nothing between those tiers and the root.
      if (speculate && !frame.moving && frame.exportBackground === undefined) {
        // Off-screen floor behind and beside the walker. Only spare slots, no new pages or visible
        // requests. Start at the rear edge so a backward step can immediately reuse its parent tile.
        if (walkTier > WIDE_TIER && pages.free.length > 2) {
          const n = 2 ** walkTier;
          let best = -Infinity;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const x = walkX + dx, y = walkY + dy;
            const behind = frame.camera.free ? -dx * frame.camera.forward[0] - dy * frame.camera.forward[1] : 2 - dx * dx - dy * dy;
            if (behind < 0 || behind <= best || x < 0 || y < 0 || x >= n || y >= n) continue;
            const mode = crownMode(walkTier, walkTier, x, y);
            const floor = mode === 'bare' || mode === 'soon';
            // Even a stale address can be a visible stand-in. Only fill genuinely absent addresses.
            if ((floor ? bare : tiles).has(tileKey(walkTier, x, y))) continue;
            foundTier = walkTier;
            foundX = x;
            foundY = y;
            foundBare = floor;
            best = behind;
          }
          if (best > -Infinity) return 'walk';
        }
        foundBare = false;
        for (let coarse = 1; coarse <= Math.min(wideCover ? WIDE_TIER : PINNED_TIER, finestTier(frame.dpr)); coarse++) if (scan(coarse, 0, 0, gridSize, gridSize, frame.view.cx, frame.view.cy, 0)) return 'prefetch';
        // Keep a useful next zoom-out even where the current view had no reason to sample its parents.
        // Use spare slots only so this cannot push out a previously visited view.
        if (pages.free.length)
          for (const i of ranks) {
            if (wanted.priorityAt(i) >= AHEAD_PRIORITY) break;
            const tier = wanted.tier[i] - 1;
            const ix = wanted.x[i] >> 1;
            const iy = wanted.y[i] >> 1;
            const useBare = wanted.variant[i] === 1;
            if (useBare ? !bareFits(tier) || !needs(tier, ix, iy, bare) : tier <= PINNED_TIER || !needs(tier, ix, iy)) continue;
            foundTier = tier;
            foundX = ix;
            foundY = iy;
            foundBare = useBare;
            return 'prefetch';
          }
      }
      return;
    }
    const [sx, sy, tx, ty] = frame.worldToPixel,
      minX = -tx / sx,
      minY = -ty / sy,
      maxX = (frame.width - tx) / sx,
      maxY = (frame.height - ty) / sy,
      { cx, cy } = frame.view,
      tier = bakeTier(frame, viewTier(frame));
    foundBare = false;
    // The whole map's coarse pyramid (the pinned tiers, resident) comes right after the root, before the view's own
    // tiles: the first zoom-out of a look then always lands on a baked ancestor, never on a 128 px root or the paper
    // (fb5 Painted map first zoom-out).
    const live = frame.exportBackground === undefined;
    // At region scale finish the four overview quarters first. A river tile
    // drawn alone over the 128 px preview would expose its entire square.
    if (live && rivers && !frame.moving && tier > PINNED_TIER && scan(tier, minX, minY, maxX, maxY, cx, cy, 0, true, false, true)) return 'visible';
    if (live) for (let coarse = 1; coarse <= Math.min(tier - 1, PINNED_TIER); coarse++) if (scan(coarse, 0, 0, gridSize, gridSize, cx, cy, 0)) return 'visible';
    const projected = live && speculate && frame.moving ? projectedView(frame) : undefined,
      landingTier = projected ? Math.max(1, Math.min(finestTier(frame.dpr), Math.ceil(viewLevel(projected.scale, frame)))) : 0,
      landing = projected && viewRect(projected, frame.cssW, frame.cssH),
      zoomingOut = !!projected && projected.scale < frame.view.scale;
    if (tier > 0 && scanCover(tier, minX, minY, maxX, maxY, cx, cy)) return 'visible';
    if (projected && landing && zoomingOut && landingTier <= tier) {
      if (scan(landingTier, landing.minX, landing.minY, landing.maxX, landing.maxY, projected.cx, projected.cy, 0)) return 'ahead';
    }
    // A moving view refines from where it is heading: the edge the motion brings in first, not the trailing one (fb4 PA1).
    const focus = projected ?? frame.view;
    // A zoom bakes the tier its density rounds to; its rivers are baked at the tier the view rests on, so they keep their
    // width when it stops. A zoom in needs those tiles next, a zoom out still holds them: none is baked for nothing.
    const restTier = viewTier(frame);
    if (live && rivers && restTier > tier && scan(restTier, minX, minY, maxX, maxY, focus.cx, focus.cy, 0, false, true, true)) return 'visible';
    if (tier > 0 && scan(tier, minX, minY, maxX, maxY, focus.cx, focus.cy, 0, true, frame.moving)) return 'visible';
    if (!live || !speculate) return;
    if (projected && landing && scan(landingTier, landing.minX, landing.minY, landing.maxX, landing.maxY, projected.cx, projected.cy, 1)) return 'ahead';
    // Prepare the actual exit from a close inspection before spending
    // spare time filling the opposite side of the region.
    if (!frame.moving && tier > WIDE_TIER && pages.free.length > 2) {
      if (scan(tier - 1, minX, minY, maxX, maxY, cx, cy, 1)) return 'ahead';
      if (scan(tier, minX, minY, maxX, maxY, cx, cy, 1)) return 'prefetch';
    }
    // At rest the whole low-tier cover is useful well beyond the current view, especially before the first zoom-out.
    const pinned = wideCover ? WIDE_TIER : PINNED_TIER;
    if (!frame.moving)
      for (let coarse = 1; coarse <= Math.min(pinned, finestTier(frame.dpr)); coarse++) {
        if (scan(coarse, 0, 0, gridSize, gridSize, cx, cy, 0)) return 'prefetch';
      }
    // Warm both tiers a fast burst crosses. Use the viewport where each tier first becomes visible and a tile of
    // margin for an off-centre wheel anchor or a sweep starting immediately after the burst.
    if (!frame.moving || zoomingOut)
      for (let coarse = tier - 1; coarse >= Math.max(1, tier - 2); coarse--) {
        const aim = projected ?? frame.view;
        const scale = Math.min(aim.scale, frame.view.scale * 2 ** (coarse - viewLevel(frame.view.scale, frame)));
        const { minX, minY, maxX, maxY } = viewRect({ ...aim, scale }, frame.cssW, frame.cssH);
        if (scan(coarse, minX, minY, maxX, maxY, aim.cx, aim.cy, 1)) return 'ahead';
      }
    if (frame.moving) return;
    if (tier > PINNED_TIER && (pages.free.length || staleSpare()) && scan(tier, minX, minY, maxX, maxY, cx, cy, 1)) return 'prefetch';
    // The rivers around the centre one tier finer, in spare slots: the next step of a zoom in finds them sharp.
    if (rivers && tier >= PINNED_TIER && tier < finestTier(frame.dpr) && pages.free.length) {
      const x = (maxX - minX) / 4,
        y = (maxY - minY) / 4;
      if (scan(tier + 1, cx - x, cy - y, cx + x, cy + y, cx, cy, 0, false, false, true)) return 'prefetch';
    }
  }

  /** Visible tiles of the wanted tier and coarse tiles still to bake (stats only). `held` false: at the tier the view
   * would draw were its refinement not held. */
  function countPending(frame: LiveFrame | undefined, held = true): number {
    let count = Number(needs(0, 0, 0));
    if (!frame) return count;
    if (frame.camera.tilted) {
      for (let i = 0; i < wanted.count; i++) if (wanted.priorityAt(i) < AHEAD_PRIORITY && wanted.tier[i] > 0 && needs(wanted.tier[i], wanted.x[i], wanted.y[i], wanted.variant[i] ? bare : tiles)) count++;
      return count;
    }
    const [sx, sy, tx, ty] = frame.worldToPixel,
      k = viewTier(frame, held),
      n = 2 ** k,
      ts = gridSize / n;
    const x0 = Math.max(0, Math.floor(-tx / sx / ts)),
      x1 = Math.min(n - 1, Math.ceil((frame.width - tx) / sx / ts) - 1);
    const y0 = Math.max(0, Math.floor(-ty / sy / ts)),
      y1 = Math.min(n - 1, Math.ceil((frame.height - ty) / sy / ts) - 1);
    if (k > 0) for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) if (needs(k, ix, iy)) count++;
    return count;
  }

  function storeTile(cache: Map<number, Tile>, key: number, existing: Tile | undefined, tier: number, ix: number, iy: number, slot: number): void {
    // A tile landed: a later wait for a slot starts its own clock.
    slotWait.stamp = -Infinity;
    if (existing?.slot === slot) {
      existing.generation = generation;
      existing.look = look;
      // Its lit colour was resolved from the planes just overwritten.
      existing.resolved = undefined;
      // An exact tile can now replace a stand-in even when it reused its address in the atlas.
      tileRevision++;
      return;
    }
    if (existing && isFineSlot(existing.slot)) pages.free.push(existing.slot);
    cache.set(key, { tier, ix, iy, slot, generation, look, used: stamp, bakedAt: performance.now() });
    tileRevision++;
  }

  /** The root of this revision, baked into the root slot not on screen and published with its lighting and revision
   * only if the bake raised no GL error (one checked run per revision, not per tile). The miniature is copied after it
   * without waiting (groundMiniature.ts). False when the context was lost meanwhile. */
  function bakeRootOnGpu(renderer: MaterialGroundTiles, gpu: GroundBakeRevision, directIdle: boolean): boolean {
    const refused = pages.ensureRoot();
    if (refused === 'lost') return false;
    if (refused) throw new GpuStageError('allocate', 'ground', `The ground root page could not be allocated (${refused})`, contextGeneration(gl), seenRevision);
    const shown = tiles.get(0),
      slot = shown ? (shown.slot + 1) % ROOT_SLOTS : 0;
    // The attempted draw can touch this slot even if it fails.
    parkedOverview = undefined;
    const code = checkedRun(gl, () => baker!.bake(gpu.context, gpu.family, { page: pages.textures[0]!, layer: slot, stride: ROOT_SLOTS, levels: PAGE_MIP_LEVELS }, { level: 0, x: 0, y: 0, pixels: MATERIAL_ROOT_PIXELS, gutter: MATERIAL_TILE_GUTTER }));
    if (gl.isContextLost()) return false;
    if (code !== gl.NO_ERROR) throw new GpuStageError('bake', 'ground', `The ${gpu.family.name} root bake raised GL error 0x${code.toString(16)}`, contextGeneration(gl), seenRevision, code);
    if (directIdle && tiledMaterial && shown) {
      const overview = [shown];
      for (const tile of tiles.values()) if (tile.tier > 0 && tile.tier <= PINNED_TIER && tile.generation === shown.generation) overview.push(tile);
      parkedOverview = { material: tiledMaterial, tiles: overview };
    }
    if (shown?.look !== look) overviewShown = 0;
    const replaced = shown?.generation;
    tiledMaterial = !directIdle && gpu.materialKey !== undefined ? { renderer, key: gpu.materialKey } : undefined;
    tiles.set(0, { tier: 0, ix: 0, iy: 0, slot, generation, look, used: stamp });
    tileRevision++;
    const geometry = groundGeometry(gpu.context);
    const edit = replaced !== undefined && rootGeometry && rootFamily === gpu.family && rootStyle !== undefined && rootStyle === gpu.styleKey ? groundDifference(rootGeometry, geometry) : undefined;
    // A provisional terrain without the land grids has no woods or field
    // colours. It must not be interleaved with the populated map. Local
    // edits with the same grids still retain all unaffected refinements.
    const before = rootGeometry?.source;
    const filled = before && (['forest', 'occupation', 'landDetail'] as const).some(name => !before[name] && geometry.source[name]);
    if (filled) retireMaterialRefinements();
    else if (edit) {
      keepUneditedTiles(edit, replaced!);
      staleHeld = retireStale();
    } else if ((rootGeometry && groundGeometryChanged(rootGeometry, geometry)) || (rootFamily && rootFamily !== gpu.family)) retireMaterialRefinements();
    else staleHeld = retireStale();
    rootFamily = gpu.family;
    rootStyle = gpu.styleKey;
    if (!root.matches(seenRevision, generation)) {
      publishRoot(renderer, geometry, slot);
    }
    performance.mark('material:root-upload');
    return true;
  }

  function publishRoot(renderer: MaterialGroundTiles, geometry: GroundGeometry, slot: number): void {
    rootGeometry = geometry;
    root.promote(root.request(seenRevision, generation), { ...renderer.lighting() });
    overlayCanopy = renderer.groundBake()?.context.recipe.kind === 'paintedMap';
    miniature.start(pages.textures[0]!, slot, ROOT_SIDE, seenRevision);
  }

  function restoreOverview(renderer: MaterialGroundTiles, gpu: GroundBakeRevision): boolean {
    const saved = parkedOverview;
    if (!saved || saved.material.renderer !== renderer || saved.material.key !== gpu.materialKey) return false;
    parkedOverview = undefined;
    tiledMaterial = saved.material;
    retireMaterialRefinements();
    for (const tile of saved.tiles) {
      tile.generation = generation;
      tile.look = look;
      tile.used = stamp;
      tile.shown = tile.bakedAt = undefined;
      tile.resolved = undefined;
      tiles.set(tileKey(tile.tier, tile.ix, tile.iy), tile);
    }
    rootFamily = gpu.family;
    rootStyle = gpu.styleKey;
    publishRoot(renderer, groundGeometry(gpu.context), saved.tiles[0].slot);
    tileRevision++;
    return true;
  }

  /** Bakes the root, then the next tiles in request order, straight into their slots, within the baker's GPU budget and
   * the slice's time. `more`: tiles remain for a later slice. */
  function bakeOnGpu(renderer: MaterialGroundTiles, gpu: GroundBakeRevision, frame: LiveFrame | undefined, started: number, budgetMs: number, directIdle: boolean): { arrived: boolean; more: boolean } {
    // Keep room for presentation during a gesture. A slow tile still gets a turn, but several cannot queue at once.
    const moving = !!frame?.moving;
    const allowed = baker!.tilesAllowed(moving, interval * (moving ? 0.4 : 0.9));
    let baked = 0,
      speculate = true,
      arrived = false;
    baker!.begin();
    try {
      const root = tiles.get(0);
      if (root?.generation !== generation) {
        // A revision's root also draws its world passes.
        if (!bakeRootOnGpu(renderer, gpu, directIdle)) return { arrived, more: false };
        baked++;
        arrived = true;
      }
      if (staleHeld) staleHeld = retireStale();
      if (forcedRoom && !sameRoom(forcedRoom, frame)) {
        forcedRoom = undefined;
        forced = 0;
      }
      if (scratchRefusal) {
        const unchanged = sameRoom(scratchRefusal, frame);
        scratchRefusal.wakeAt = unchanged ? undefined : scratchRefusal.retryAfter;
        if (unchanged || (scratchRefusal.wakeAt !== undefined && performance.now() < scratchRefusal.wakeAt)) return { arrived, more: false };
      }
      scratchRefusal = undefined;
      if (slotsFull && !sameRoom(slotsFull, frame)) slotsFull = undefined;
      if (slotsFull && frame?.camera.tilted) return { arrived, more: false };
      for (;;) {
        if (baked >= allowed || performance.now() - started >= budgetMs) return { arrived, more: true };
        const request = nextRequest(frame, speculate);
        if (!request) return { arrived, more: false };
        const visible = request === 'visible',
          crownFree = foundBare,
          cache = crownFree ? bare : tiles,
          key = tileKey(foundTier, foundX, foundY),
          existing = cache.get(key);
        let slot = existing && drawable(existing) ? existing.slot : allocate(foundTier, foundX, foundY, request, crownFree);
        if (slot < 0 && visible && frame && frame.exportBackground === undefined && foundTier > PINNED_TIER && !gl.isContextLost()) {
          // Every slot is marked on screen. A finer stand-in the next frame no longer needs gives its own at once.
          slot = standInSlot(frame, foundTier, foundX, foundY, crownFree, false);
          // Else the marks may be about to go: the frame drew last what it no longer draws (`waitingForSlot`), is
          // behind the tiles (one landed or left since: the ancestor whose last quarter was just baked is still
          // marked) or fades tiles in over their ancestors. The next frames release those slots; holding the view now
          // rested it a tier coarser over the finer tiles it had just baked. Waited for while frames come (three
          // slices without a draw: none will) and for SLOT_WAIT_MS at most.
          if (slot < 0 && (waitingForSlot || tileRevision !== drawnRevision || stats.fading)) {
            const now = performance.now();
            if (stamp - slotWait.stamp > 2) slotWait.since = now;
            slotWait.slices = stamp === slotWait.stamp ? slotWait.slices + 1 : 0;
            slotWait.stamp = stamp;
            if (slotWait.slices < 3 && now - slotWait.since < SLOT_WAIT_MS) {
              options.invalidate();
              return { arrived, more: true };
            }
          }
          // Then a finer stand-in still on screen: its square shows an ancestor until its own tile is baked.
          if (slot < 0) slot = standInSlot(frame, foundTier, foundX, foundY, crownFree, true);
        }
        if (slot < 0) {
          if (!visible) {
            speculate = false;
            continue;
          }
          if (frame?.exportBackground !== undefined) return { arrived, more: false };
          slotsFull = { ...refinementRoom(frame), tier: frame ? Math.max(0, viewTier(frame) - 1) : 0 };
          options.invalidate();
          return { arrived, more: !!frame && !frame.camera.tilted };
        }
        const t = performance.now();
        try {
          const page = Math.floor(slot / LAYERS);
          if (!crownFree && foundTier <= PINNED_TIER) parkedOverview = undefined;
          baker!.bake(gpu.context, gpu.family, { page: pages.textures[page]!, layer: slot % LAYERS, stride: pageStride(page), levels: PAGE_MIP_LEVELS }, { level: foundTier, x: foundX, y: foundY, pixels: TILE, gutter: MATERIAL_TILE_GUTTER }, crownFree, visible);
        } catch (error) {
          if (!(error instanceof GroundStorageError && error.owner === 'bake:scratch' && (error.reason === 'budget' || error.reason === 'incomplete')) || baker!.lost) throw error;
          // Refused before any draw: the slot holds nothing new, the root and the tiles on screen stay.
          if (existing?.slot !== slot && isFineSlot(slot)) returnFineSlot(slot);
          // A cold retry already failed for this attachment layout. Even prefetch must
          // wait for a change of view or room instead of rebuilding it on every slice.
          if (!visible && error.reason === 'budget') {
            speculate = false;
            continue;
          }
          scratchRefusal = refinementRoom(frame);
          if (error.reason === 'incomplete') scratchRefusal.retryAfter = performance.now() + SCRATCH_RETRY_MS;
          return { arrived, more: false };
        }
        storeTile(cache, key, existing, foundTier, foundX, foundY, slot);
        diagnostics?.baked(foundTier, foundX, foundY, gridSize, frame);
        baked++;
        stats.baked++;
        stats.bakeMs = performance.now() - t;
        // One speculative walking tile per fenced work slice. It changes no pixel until the next gesture.
        if (request === 'walk') return { arrived, more: true };
        if (frame && shown(frame, foundTier, foundX, foundY)) arrived = true;
      }
    } finally {
      baker!.end();
    }
  }

  const overlaysUnderCanopy = (frame: LiveFrame): boolean => overlayCanopy && !!state?.topMask && !frame.camera.tilted && topDraws > 0;
  /** Reread the displayed plane's crown alpha on the isolated vector layer, using the exact same tile list. */
  function paintTopCanopy(frame: LiveFrame): void {
    const s = state,
      mask = s?.topMask;
    if (!s || !mask || !topDraws) return;
    gl.useProgram(mask.program);
    topViewUniforms(mask, frame);
    gl.uniform1i(mask.uTiles, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(s.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, s.instances);
    for (let d = 0; d < topDraws; d++) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, pages.textures[ranges[d * 3]]!);
      drawTopBatch(d);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  function topViewUniforms(s: Pick<GlState, 'uSize' | 'uOrigin' | 'uScale'>, frame: LiveFrame): void {
    const [sx, sy, tx, ty] = frame.worldToPixel;
    const originX = -tx / sx,
      originY = -ty / sy;
    const nearX = Math.fround(originX),
      nearY = Math.fround(originY);
    gl.uniform2f(s.uSize, frame.width, frame.height);
    gl.uniform4f(s.uOrigin, nearX, nearY, originX - nearX, originY - nearY);
    gl.uniform2f(s.uScale, sx, sy);
  }

  function drawTopBatch(batch: number): void {
    const byte = ranges[batch * 3 + 1] * FLOATS * 4;
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, FLOATS * 4, byte);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, FLOATS * 4, byte + 16);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, FLOATS * 4, byte + 32);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, ranges[batch * 3 + 2]);
  }

  /** The town uses the exact atlas addresses already painted under it, including fine zoom-out stand-ins. */
  function eraseTownCanopy(viewport: Rect4, _town: Rect4, width: number, height: number): void {
    const frame = topFrame;
    if (!frame || frame.width !== width || frame.height !== height) return;
    const [sx, sy, tx, ty] = frame.worldToPixel;
    if (viewport.minX !== -tx / sx || viewport.minY !== -ty / sy || viewport.maxX !== (width - tx) / sx || viewport.maxY !== (height - ty) / sy) return;
    paintTopCanopy(frame);
  }

  function noteMaterialFrame(frame: LiveFrame, draws: number): void {
    const rootRevision = root.key ?? -1;
    stats.presentedRevision = draws ? rootRevision : -1;
    stats.materialPending = Number(!root.current);
    if (!draws || stats.materialPending) return;
    const rootArrived = presentedMaterial !== generation;
    const visibleRefined = refinedMaterial !== generation && countPending(frame) === 0;
    if (!rootArrived && !visibleRefined) return;
    const detail = { revision: rootRevision, tier: viewTier(frame), tilted: frame.camera.tilted };
    if (rootArrived) {
      presentedMaterial = generation;
      performance.mark('material:root-presented', { detail });
      if (rootPresentedRevision !== rootRevision) {
        rootPresentedRevision = rootRevision;
        seenRenderer?.milestone?.({ kind: 'root-presented', revision: rootRevision, generation: contextGeneration(gl), at: performance.now() });
      }
    }
    if (visibleRefined) {
      refinedMaterial = generation;
      performance.mark('material:visible-refined', { detail });
    }
  }

  /** The top-view tile meets the frame grown by `pad` tiles. */
  function inView(frame: LiveFrame, tier: number, ix: number, iy: number, pad: number): boolean {
    const [sx, sy, tx, ty] = frame.worldToPixel,
      ts = gridSize / 2 ** tier;
    return (ix - pad) * ts * sx + tx < frame.width && (ix + 1 + pad) * ts * sx + tx > 0 && (iy - pad) * ts * sy + ty < frame.height && (iy + 1 + pad) * ts * sy + ty > 0;
  }

  /** The tile is shown by the frame (directly, as an ancestor or as a child of a shown tile). */
  function shown(frame: LiveFrame, tier: number, ix: number, iy: number): boolean {
    // A tilted frame is selected again for any new tile (DrapeTiles.revision).
    if (frame.camera.tilted) return true;
    const wanted = viewTier(frame);
    if (tier > wanted + 1 || !inView(frame, tier, ix, iy, 0)) return false;
    // The regional view withholds incomplete levels. Wake it on completion
    // of each visible tier, not on each child hidden behind the same parent.
    if (!frame.moving && frame.exportBackground === undefined && !scratchRefusal && !slotsFull &&
        topTier >= 0 && topTier < wanted && tier > topTier && tier <= wanted &&
        wanted <= (wideCover ? WIDE_TIER : PINNED_TIER) + 1) {
      const [sx, sy, tx, ty] = frame.worldToPixel;
      return completeCover(tier, -tx / sx, -ty / sy, (frame.width - tx) / sx, (frame.height - ty) / sy);
    }
    return true;
  }

  function pushItem(items: Float32Array, index: number, x0: number, y0: number, x1: number, y1: number, u0: number, v0: number, u1: number, v1: number, slot: number, alpha: number): void {
    const o = index * FLOATS;
    items[o] = x0;
    items[o + 1] = y0;
    items[o + 2] = x1;
    items[o + 3] = y1;
    items[o + 4] = u0;
    items[o + 5] = v0;
    items[o + 6] = u1;
    items[o + 7] = v1;
    items[o + 8] = slot;
    items[o + 9] = alpha;
  }

  function markDrawn(tile: Tile): void {
    tile.shown = tile.used = stamp;
  }

  /** The nearest baked ancestor's sub-rectangle for tile (tier, ix, iy) as an opaque item; false if none. */
  function pushAncestor(tier: number, ix: number, iy: number, x0: number, y0: number, x1: number, y1: number, minTier = 0): boolean {
    if (!tier) return false;
    const tile = findTile(tiles, tier, ix, iy, tier - 1, tileWindow, pictureTile, minTier, tier - 1);
    if (!tile) return false;
    markDrawn(tile);
    if (!tile.tier) stats.rootItems++;
    else if (tier - tile.tier >= 2) stats.farItems++;
    const { u0, v0, span } = tileWindow;
    addItem(x0, y0, x1, y1, u0, v0, u0 + span, v0 + span, tile);
    return true;
  }

  /** Every quarter of tile (tier, ix, iy) is covered by drawable tiles at most `depth` tiers finer (its children, or
   * their children): the stand-ins the top view draws there (pushFiner) show it at least at tier + 1. */
  function coveredFiner(tier: number, ix: number, iy: number, depth: number): boolean {
    if (tier >= MAX_TIER) return false;
    for (let c = 0; c < 4; c++) {
      const cx = 2 * ix + (c & 1),
        cy = 2 * iy + (c >> 1),
        tile = tiles.get(tileKey(tier + 1, cx, cy));
      if (!(tile && drawable(tile)) && !(depth > 1 && coveredFiner(tier + 1, cx, cy, depth - 1))) return false;
    }
    return true;
  }
  /** An opaque item of the top view; past MAX_ITEMS it is not kept and `itemsOverflowed` tells the frame to draw again
   * a tier coarser (the frame never leaves a part of the view blank). Only a view of more tiles than MAX_ITEMS gets
   * there: the finer stand-ins are counted before they are drawn (`spareItems`). */
  function addItem(x0: number, y0: number, x1: number, y1: number, u0: number, v0: number, u1: number, v1: number, tile: Tile, alpha = 1): void {
    drawnTopTiles.add(tile);
    // Both texture layouts use the same local layer. Keep its lighting choice with the instance and its opacity.
    const cached = tile.resolved,
      page = Math.floor(tile.slot / LAYERS);
    litUse[page] = stamp;
    const colorOffset = cached && cached.key === resolveKey && cached.generation === tile.generation && cached.page === pages.lit[page] ? 2 : 0;
    if (alpha < 1 && fadeCount < MAX_ITEMS) pushItem(fadeItems, fadeCount++, x0, y0, x1, y1, u0, v0, u1, v1, tile.slot, alpha + colorOffset);
    else if (opaqueCount < MAX_ITEMS) pushItem(opaqueItems, opaqueCount++, x0, y0, x1, y1, u0, v0, u1, v1, tile.slot, 1 + colorOffset);
    else itemsOverflowed = true;
  }

  /** Tile (tier, ix, iy) from populated branches of finer resident tiles (the view after a zoom out): each quarter
   * shows its own tile, else its finer ones, else the nearest ancestor of that quarter, so a quarter that is missing
   * does not make the whole square fall back to a much coarser ancestor. False when no finer tile under it is resident
   * or the frame has no items left for its quarters (the caller shows the square from one tile: its own, else its
   * nearest resident ancestor). */
  function pushFiner(tier: number, ix: number, iy: number, x0: number, y0: number, x1: number, y1: number): boolean {
    if (spareItems < 3 || !tiles.hasChildren(tier, ix, iy)) return false;
    spareItems -= 3;
    const xm = (x0 + x1) / 2,
      ym = (y0 + y1) / 2;
    for (let c = 0; c < 4; c++) {
      const cx = 2 * ix + (c & 1),
        cy = 2 * iy + (c >> 1),
        qx0 = c & 1 ? xm : x0,
        qy0 = c >> 1 ? ym : y0,
        qx1 = c & 1 ? x1 : xm,
        qy1 = c >> 1 ? y1 : ym;
      const tile = tiles.get(tileKey(tier + 1, cx, cy));
      if (!(tile && recentTile(tile)) && pushFiner(tier + 1, cx, cy, qx0, qy0, qx1, qy1)) continue;
      if (tile && pictureTile(tile)) {
        markDrawn(tile);
        addItem(qx0, qy0, qx1, qy1, 0, 0, 1, 1, tile);
      } else pushAncestor(tier + 1, cx, cy, qx0, qy0, qx1, qy1);
    }
    return true;
  }

  // A zoom into a town often straddles the last pinned tier. Keep its
  // parent visible until all visible children can be shown at once. Do
  // not block a pan, a cold start or a view under allocation pressure.
  function completeCover(k: number, x0: number, y0: number, x1: number, y1: number): boolean {
    const n = 2 ** k, span = gridSize / n;
    const right = Math.min(n, Math.ceil(x1 / span)), bottom = Math.min(n, Math.ceil(y1 / span));
    for (let y = Math.max(0, Math.floor(y0 / span)); y < bottom; y++)
      for (let x = Math.max(0, Math.floor(x0 / span)); x < right; x++) {
        const tile = tiles.get(tileKey(k, x, y));
        if (!tile || !pictureTile(tile)) return false;
      }
    return true;
  }

  /** Publish the initial regional cover one complete level at a time.
   * In particular, never put isolated 512 px quarters over the 128 px
   * preview. Once shown, a pan or a local edit cannot demote the view. */
  function overviewTier(k: number, x0: number, y0: number, x1: number, y1: number): number {
    const pinned = wideCover ? WIDE_TIER : PINNED_TIER;
    if (scratchRefusal || slotsFull || k > pinned + 1) return k;
    if (k > PINNED_TIER && topTier === k - 1 && lookRecipe?.kind === 'physical'
        && !completeCover(k, x0, y0, x1, y1) && completeCover(topTier, x0, y0, x1, y1)) return topTier;
    if (k <= overviewShown || k > pinned) return k;
    if (x1 <= 0 || y1 <= 0 || x0 >= gridSize || y0 >= gridSize || Math.min(x1 - x0, y1 - y0) < gridSize * 0.5) return k;
    for (let tier = k; tier > overviewShown; tier--) {
      if (completeCover(tier, x0, y0, x1, y1)) {
        overviewShown = tier;
        break;
      }
    }
    return overviewShown;
  }

  /** The items of view tile (k, ix, iy): its own tile, else finer resident tiles (pushFiner), else its ancestor. */
  function pushViewTile(k: number, ix: number, iy: number, ts: number, now: number, fade: boolean): void {
    // Edges in world metres, from the same expression for both neighbours: no gap, no overlap.
    const wx0 = ix * ts,
      wx1 = (ix + 1) * ts,
      wy0 = iy * ts,
      wy1 = (iy + 1) * ts;
    const key = tileKey(k, ix, iy),
      tile = tiles.get(key);
    if (!tile || !pictureTile(tile)) {
      diagnostics?.ancestor(key, now);
      if (!pushFiner(k, ix, iy, wx0, wy0, wx1, wy1)) pushAncestor(k, ix, iy, wx0, wy0, wx1, wy1);
      return;
    }
    // A previous revision can still carry the sharp road shown last frame.
    // Never swap a current tile for arbitrary cached children during a wheel gesture.
    if (tile.generation !== generation && retreatPatches.has(key) && pushFiner(k, ix, iy, wx0, wy0, wx1, wy1)) return;
    markDrawn(tile);
    // Blend in new material only. On a tier change a resident tile is already ready to draw; blending it over an
    // unrelated ancestor would visibly drop detail even though the cache can cover the frame.
    // The parent the last frame showed is related, and hides nothing new.
    const raised = now - raisedAt,
      timed = fade && raised >= 0 && raised < TIER_FADE_MS,
      parent = timed || regionalMix < 1 ? tiles.get(tileKey(k - 1, ix >> 1, iy >> 1)) : undefined;
    if (parent && (regionalMix < 1 ? exactTile(parent) : recentTile(parent)) && pushAncestor(k, ix, iy, wx0, wy0, wx1, wy1, k - 1)) {
      const alpha = Math.min(regionalMix, timed ? raised / TIER_FADE_MS : 1);
      if (timed || alpha > 0) addItem(wx0, wy0, wx1, wy1, 0, 0, 1, 1, tile, alpha);
      return;
    }
    const age = now - (tile.bakedAt ?? -Infinity);
    if (fade && age >= 0 && age < FADE_MS && (pushFiner(k, ix, iy, wx0, wy0, wx1, wy1) || pushAncestor(k, ix, iy, wx0, wy0, wx1, wy1, 1))) addItem(wx0, wy0, wx1, wy1, 0, 0, 1, 1, tile, age / FADE_MS);
    else addItem(wx0, wy0, wx1, wy1, 0, 0, 1, 1, tile);
  }

  /** The items of a top view at tier k over the world rectangle (minX, minY, maxX, maxY), in rings around the view tile
   * under (cx, cy). Each view tile takes one opaque item; what the list has left (`spareItems`) goes to finer stand-ins,
   * three items per square shown from its quarters, the centre of the view first. When they run out (a zoom-out of
   * several tiers over a large view), the outer squares show their nearest resident ancestor until their tile is
   * baked: drawn all or nothing, one overflow sent every view tile to its ancestor, the root after a fast zoom-out,
   * while the tiles of the tier just left were resident. */
  function buildTopItems(k: number, minX: number, minY: number, maxX: number, maxY: number, cx: number, cy: number, now: number, fade: boolean): void {
    const n = 2 ** k,
      ts = gridSize / n;
    drawnTopTiles.clear();
    opaqueCount = fadeCount = 0;
    stats.rootItems = stats.farItems = 0;
    itemsOverflowed = false;
    if (!(maxX > 0 && maxY > 0 && minX < gridSize && minY < gridSize)) return;
    const x0 = Math.max(0, Math.floor(minX / ts)),
      x1 = Math.min(n - 1, Math.ceil(maxX / ts) - 1);
    const y0 = Math.max(0, Math.floor(minY / ts)),
      y1 = Math.min(n - 1, Math.ceil(maxY / ts) - 1);
    if (x1 < x0 || y1 < y0) return;
    spareItems = MAX_ITEMS - (x1 - x0 + 1) * (y1 - y0 + 1);
    const mx = Math.max(x0, Math.min(x1, Math.floor(cx / ts))),
      my = Math.max(y0, Math.min(y1, Math.floor(cy / ts))),
      rings = Math.max(mx - x0, x1 - mx, my - y0, y1 - my);
    for (let ring = 0; ring <= rings; ring++)
      for (let iy = Math.max(y0, my - ring); iy <= Math.min(y1, my + ring); iy++) {
        // The top and bottom rows of the ring are whole; the rows between have its two end tiles.
        const step = Math.abs(iy - my) === ring ? 1 : 2 * ring;
        for (let ix = mx - ring; ix <= mx + ring; ix += step) if (ix >= x0 && ix <= x1) pushViewTile(k, ix, iy, ts, now, fade);
      }
  }

  const recentTreeTile = (tile: Tile): boolean => tile.shown !== undefined && tile.shown >= stamp - 1 && exactTile(tile);
  const readyPair = (tile: Tile): boolean => {
    const twin = bare.get(tileKey(tile.tier, tile.ix, tile.iy));
    return !!twin && exactTile(twin) && exactTile(tile);
  };
  const floorUv = { u0: 0, v0: 0, span: 1, page: 0, layer: 0 };

  /** The tier baked for a tilted square that wants `tier`: coarser on the light profile and short of pages. */
  function shownTier(tier: number): number {
    tier = Math.max(tier > 0 ? 1 : 0, tier - (light ? 1 : 0) - drapeDemotion());
    return pageLimit() ? tier : Math.min(tier, PINNED_TIER);
  }

  /** The tiles as the draped ground of a tilted frame reads them. */
  const drapeTiles: DrapeTiles = {
    tilePixels: TILE,
    mapSize: () => gridSize,
    finestTier,
    revision: () => tileRevision,
    begin(): void {
      wanted.clear();
      drawnDrapeTiles.clear();
      heldDrapeTiles.clear();
      fadingDrapeTiles.clear();
      stats.treeCovered = stats.crownsUnderTrees = 0;
    },
    resolve(squareTier: number, sx: number, sy: number, tier: number, priority: number, out: DrapeTile, retainFiner = false): boolean {
      tier = shownTier(tier);
      const shift = squareTier - tier,
        ix = sx >> shift,
        iy = sy >> shift;
      const mode = crownMode(tier, squareTier, sx, sy),
        crownFree = mode === 'bare',
        cut = mode === 'cut',
        ahead = mode === 'soon';
      out.bareLayer = -1;
      out.bareSpan = undefined;
      out.floorPending = false;
      // Most nearby squares already have their floor. Avoid walking the
      // entire crowned ancestry only to overwrite its coordinates below.
      const retain = retainFiner ? recentTreeTile : undefined;
      const bareTile = crownFree ? selectTile(bare, squareTier, sx, sy, tier, out, exactTile, recentTreeTile, exactTile, 1, retain) : undefined;
      const crowned = bareTile ? undefined : selectTile(tiles, squareTier, sx, sy, tier, out, exactTile, recentTile, pictureTile, 0, retain);
      wanted.add(tier, ix, iy, priority, Number(crownFree));
      if (cut || ahead) wanted.add(tier, ix, iy, cut ? priority : priority + AHEAD_PRIORITY, 1);
      // Retain a previous map tile for a turn back overhead without baking a second high-resolution
      // map for every stand. Only a patch that straddles the radius needs both variants at once.
      if (crownFree || ahead) {
        const counterpart = (crownFree ? tiles : bare).get(tileKey(tier, ix, iy));
        if (counterpart && pictureTile(counterpart)) heldDrapeTiles.add(counterpart);
      }

      let tile = bareTile ?? crowned;
      if (crownFree && crowned) {
        // A previous revision may still be presenting a matched pair.
        const pair = bare.get(tileKey(crowned.tier, crowned.ix, crowned.iy));
        if (pair && pair.generation === crowned.generation && pictureTile(pair)) tile = pair;
        else out.floorPending = true;
        if (crowned && tile !== crowned) heldDrapeTiles.add(crowned);
      }
      if (!tile) return false;
      if (cut) {
        // A visible floor and the outer map may arrive in either order or
        // at different tiers. Resolve their UVs independently, keeping the
        // radius cut even while the exact companion is still being baked.
        const twin = bare.get(tileKey(tile.tier, tile.ix, tile.iy));
        let floor = twin && twin.generation === tile.generation && pictureTile(twin) ? twin : undefined;
        if (!floor && exactTile(tile)) {
          floor = selectTile(bare, squareTier, sx, sy, tier, floorUv, exactTile, recentTreeTile, exactTile, 1, retain);
          if (floor) {
            out.bareU0 = floorUv.u0;
            out.bareV0 = floorUv.v0;
            out.bareSpan = floorUv.span;
          }
        }
        if (floor) {
          out.barePage = Math.floor(floor.slot / LAYERS);
          out.bareLayer = floor.slot % LAYERS;
          drawnDrapeTiles.add(floor);
        } else out.floorPending = true;
      }
      // Only what is on screen is kept from eviction: a square the walk keeps off screen must not hold slots the view needs.
      drawnDrapeTiles.add(tile);
      out.crownFree = crownFree && tile !== crowned;
      if (crownFree || cut) {
        stats.treeCovered++;
        if (out.floorPending) stats.crownsUnderTrees++;
      }
      out.page = Math.floor(tile.slot / LAYERS);
      out.layer = tile.slot % LAYERS;
      out.source = tile;
      return true;
    },
    baked(squareTier, sx, sy, tier) {
      tier = shownTier(tier);
      const key = tileKey(tier, sx >> (squareTier - tier), sy >> (squareTier - tier)),
        mode = crownMode(tier, squareTier, sx, sy),
        tile = (mode === 'bare' ? bare : tiles).get(key);
      return !!tile && (mode === 'cut' ? readyPair(tile) : pictureTile(tile));
    },
    recent(tier, x, y, out) {
      const key = tileKey(tier, x, y),
        mode = crownMode(tier, tier, x, y),
        crownFree = mode === 'bare',
        tile = (crownFree ? bare : tiles).get(key);
      if (!tile || !recentTreeTile(tile)) return false;
      out.bareLayer = -1;
      out.bareSpan = undefined;
      out.floorPending = false;
      if (mode === 'cut') {
        const twin = bare.get(key);
        if (!twin || !exactTile(twin)) return false;
        out.barePage = Math.floor(twin.slot / LAYERS);
        out.bareLayer = twin.slot % LAYERS;
        drawnDrapeTiles.add(twin);
      }
      out.page = Math.floor(tile.slot / LAYERS);
      out.layer = tile.slot % LAYERS;
      out.u0 = out.v0 = 0;
      out.span = 1;
      out.crownFree = crownFree;
      out.source = tile;
      drawnDrapeTiles.add(tile);
      return true;
    },
    hold({ source }, slot) {
      const tile = source as Tile | undefined;
      if (!tile || tile.slot !== slot || !pictureTile(tile)) return false;
      const key = tileKey(tile.tier, tile.ix, tile.iy);
      if (tiles.get(key) !== tile && bare.get(key) !== tile) return false;
      fadingDrapeTiles.add(tile);
      return true;
    },
    pageCount: () => (state ? pages.textures.length : 0),
    page: index => pages.textures[index]!,
    crownReach: () => coverage?.reach?.() ?? 0,
  };
  /** The ground of the tilted frames; made with the first relief or the first tilted frame. */
  let draped: DrapedGround | undefined;
  let clouds: CloudSky | undefined;
  const atmosphere = (frame: LiveFrame): CloudSky | undefined => {
    if (frame.exportBackground !== undefined) return;
    if (options.clouds?.() && !frame.view.indoor && !options.cave?.()) return (clouds ??= new CloudSky(gl, options.invalidate));
    if (clouds) {
      clouds.dispose();
      clouds = undefined;
    }
    return;
  };
  let parallelTiltLink: boolean | undefined;
  const paperRgb = (): [number, number, number] => {
    const css = options.paper();
    if (css !== paperCss) {
      paperCss = css;
      paper = cssRgb(css);
    }
    return paper;
  };

  function materialLight(): MaterialLight | undefined {
    const renderer = options.renderer();
    if (renderer) lastMaterialLight = renderer.lighting();
    const rootLight = root.shown,
      current = lastMaterialLight ?? rootLight;
    if (!rootLight || !current) return current;
    // Keep the installed encoding and presentation mode while displaying a previous root.
    const active = renderer === seenRenderer && root.matches(renderer?.contentRevision() ?? -1, generation);
    if (active && current.heightMin === rootLight.heightMin && current.heightSpan === rootLight.heightSpan) return current;
    const { mode, townGlow } = active ? current : rootLight;
    return { ...current, heightMin: rootLight.heightMin, heightSpan: rootLight.heightSpan, mode, townGlow };
  }

  /** Light changes keep the last lit colour until the visible slot can be resolved again. */
  function resolveTop(frame: LiveFrame, started: number, budgetMs: number): boolean {
    const lighting = materialLight();
    if (frame.camera.tilted || frame.exportBackground !== undefined || !lighting || lighting.mode === 'unlit' || !drawnTopTiles.size || resolveFailed) return false;
    const horizon = sunHorizon.current(options.terrain(), lighting),
      key = materialLightKey(lighting, frame.quality, horizon),
      { cx, cy } = frame.view,
      ledger = gpuContext(gl).ledger;
    if (resolveRefused && (ledger.used() < resolveRefused.used || ledger.limit > resolveRefused.limit)) resolveRefused = undefined;
    const candidates: { tile: Tile; distance: number }[] = [];
    for (const tile of drawnTopTiles) {
      if (!drawable(tile) || tiles.get(tileKey(tile.tier, tile.ix, tile.iy)) !== tile) continue;
      const page = Math.floor(tile.slot / LAYERS),
        lit = pages.lit[page];
      if (lit ? tile.resolved?.page === lit && tile.resolved.key === key && tile.resolved.generation === tile.generation : resolveRefused) continue;
      const span = gridSize / 2 ** tile.tier;
      candidates.push({ tile, distance: ((tile.ix + 0.5) * span - cx) ** 2 + ((tile.iy + 0.5) * span - cy) ** 2 });
    }
    if (!candidates.length) return false;
    candidates.sort((a, b) => a.distance - b.distance);
    let done = 0;
    try {
      if (!resolver) {
        resolver = createMaterialLightResolver(gl);
        submitted = true;
      }
      if (!resolver.ready()) return true;
      const cap = frame.moving ? 2 : 8;
      for (const { tile } of candidates) {
        if (done >= cap || (done && performance.now() - started >= budgetMs)) return true;
        const page = Math.floor(tile.slot / LAYERS),
          layer = tile.slot % LAYERS;
        const target = pages.lit[page] ?? (!resolveRefused ? pages.ensureLit(page) : undefined);
        if (!target) {
          resolveRefused ??= { used: ledger.used(), limit: ledger.limit };
          continue;
        }
        const span = gridSize / 2 ** tile.tier;
        const ok = resolver.resolve({ source: pages.textures[page]!, sourceLayer: layer, target, targetLayer: layer, side: page ? TILE_SIDE : ROOT_SIDE, uvPerMetre: 1 / span, originX: tile.ix * span, originY: tile.iy * span }, lighting, frame.quality, horizon);
        if (!ok) return true;
        tile.resolved = { page: target, key, generation: tile.generation };
        submitted = true;
        done++;
      }
      return false;
    } catch (error) {
      if (gl.isContextLost()) return false;
      console.warn('Ground lighting resolve failed', error);
      resolveFailed = true;
      resolver?.dispose();
      resolver = undefined;
      for (let page = 0; page < pages.lit.length; page++) pages.dropLit(page);
      options.invalidate();
      return false;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame.target);
      if (done) options.invalidate();
    }
  }

  /** The ground share already budgets a lit copy per fine page. Keep them across pans and zooms,
   * yielding the least recently seen copies first under pressure. */
  function dropUndrawnLit(): void {
    if (!pages.lit.some(Boolean)) return;
    const ledger = gpuContext(gl).ledger;
    const fits = () => pages.bytes() <= GROUND_SHARE * ledger.limit && ledger.fits(pages.pageBytes);
    if (fits()) return;
    const cold: number[] = [];
    for (let page = 0; page < pages.lit.length; page++) if (pages.lit[page] && litUse[page] !== stamp) cold.push(page);
    for (const page of cold.sort((a, b) => litUse[a] - litUse[b])) {
      pages.dropLit(page);
      if (fits()) break;
    }
  }

  /** The direct paper pass draws the top view (directGround.ts): the view need, the lit planes and, when this layer last
   * drew a top view (another look's, retired by the next root anyway), the fine pages go back to the context. The pages
   * a view needs are charged as required: kept under Parchment, about 1.1 GB at 1440p, they left the other layers'
   * optional caches refused (fb4 PA1/PA2). A tilt's tiles stay for the next tilt, the root and coarse cover for both. */
  function yieldTopView(requiredBytes = 0): void {
    if (viewNeed) {
      viewNeed = viewCap = 0;
      tileRevision++;
    }
    for (let page = 0; page < pages.lit.length; page++) pages.dropLit(page);
    if (pages.refinementPages) {
      // The direct pass owns the screen. Keep tilted tiles unless their optional storage is needed for the paper grid.
      const ledger = gpuContext(gl).ledger;
      const release = drewTilted ? (requiredBytes ? Math.max(0, Math.ceil((requiredBytes + ledger.used() - ledger.limit) / pages.pageBytes)) : 0) : pages.refinementPages;
      if (release > 0) {
        stamp += 2;
        shedPages(Math.max(0, pages.refinementPages - release));
      }
    }
    stats.pages = pages.refinementPages;
    stats.bytes = pages.bytes();
  }

  /** Tier 0 covers the map. A tilt also needs the prepared relief mesh. */
  const covers = (tilted: boolean): boolean => !!state && gridSize > 0 && options.mapSize() === gridSize && tiles.has(0) && (!tilted || draped?.prepared(options.terrain()) === true);

  /** One work slice (LiveLayer.work). */
  function workSlice(budgetMs: number, frame: LiveFrame | undefined, directIdle: boolean): boolean {
    if (gl.isContextLost()) return false;
    const size = options.mapSize();
    if (!(size > 0)) return false;
    let s: GlState | undefined;
    try {
      s = ensure();
    } catch (error) {
      contextFailure = stageError(error, 'program');
    }
    const renderer = options.renderer();
    if (renderer) noteRevision(renderer);
    if (contextFailure) {
      // The same failure, once for each revision the page asks this context to show.
      if (renderer) fail(renderer, new GpuStageError(contextFailure.stage, contextFailure.owner, contextFailure.message, contextFailure.generation, seenRevision, contextFailure.code, { cause: contextFailure }));
      return false;
    }
    if (!s) return false;
    if (size !== gridSize) resetTiles(size);
    if (!s.topMask && !topMaskFailed && (options.townCanopy?.() || renderer?.groundBake()?.context.recipe.kind === 'paintedMap')) {
      try {
        const program = compile(gl, 'top-view canopy', GROUND_VS, TOP_CANOPY_FS);
        s.topMask = { program, uSize: gl.getUniformLocation(program, 'uSize'), uOrigin: gl.getUniformLocation(program, 'uOrigin'), uScale: gl.getUniformLocation(program, 'uScale'), uTiles: gl.getUniformLocation(program, 'uTiles') };
        options.invalidate();
      } catch (error) {
        topMaskFailed = true;
        console.warn(error);
      }
    }
    const ledger = gpuContext(gl).ledger;
    if (frame && frame.exportBackground === undefined) noteCoverQuality(frame);
    const share = Math.max(0, Math.floor((GROUND_SHARE * ledger.limit - pages.coarseBytes()) / (pages.pageBytes + pages.litBytes)));
    if (share !== sharePages) tileRevision++;
    sharePages = share;
    // A tilted frame shows up to 134 tiles of several tiers (tests/world.drapeBudget.test.ts) whatever the quality:
    // the light cap would evict, as the camera moves, tiles a few frames from being shown again.
    if (frame) {
      const cap = Math.min(PAGE_CAP[frame.camera.tilted ? 'tilted' : frame.quality], sharePages),
        need = frame.quality === 'full' && frame.exportBackground === undefined ? viewPages(frame) : 0;
      if (cap !== maxPages || need !== viewNeed) tileRevision++;
      if (!need) viewCap = 0;
      maxPages = cap;
      viewNeed = need;
    }
    light = frame?.quality === 'light';
    // Past the context's limit the ground's optional pages yield, one per slice, down to its required first page;
    // they come back one at a time once a whole page fits under the limit again.
    if (frame?.camera.tilted && ledger.used() > ledger.limit) for (let page = 0; page < pages.lit.length; page++) pages.dropLit(page);
    const over = ledger.used() > ledger.limit;
    if (over) setPressureCap(Math.max(0, Math.min(pressureCap, pages.refinementPages - 1)));
    else if (pressureCap !== Infinity && ledger.fits(pages.pageBytes * Math.max(1, pressureCap + 1 - pages.refinementPages))) setPressureCap(pressureCap + 1 >= Math.min(residentRoof(), pages.refinementPages + 1) ? Infinity : pressureCap + 1);
    if (!shedPages(residentLimit())) options.invalidate();
    if (!shedWideCover()) options.invalidate();
    stats.pressurePages = pressureCap === Infinity ? -1 : pressureCap;
    stats.viewPages = viewNeed;
    if (!renderer) return false;
    const copy = miniature.poll();
    // The context may be lost by the read itself: nothing else runs in this slice.
    if (gl.isContextLost()) {
      performance.mark('material:context-lost', { detail: { stage: 'readback' } });
      return false;
    }
    if (copy && copy.revision === root.key) renderer.rootBaked(copy.revision, copy.albedo, copy.side);
    stats.materialPending = Number(!root.current);
    stats.materialFailed = Number(bakeFailure === generation);
    if (bakeFailure === generation) return false;
    const started = performance.now();
    let arrived = false,
      pending = false;
    // What the baker submitted (links, warm-up draws, uploads, bakes), counted by itself.
    const bakerSubmissions = baker?.submissionCount ?? 0;
    try {
      // The revision's family links at once, warms one pass per slice (the D3D11 first-draw compile), then bakes every
      // tier, root first; until then the previous look's tiles stand in. A family that cannot link is an error.
      const gpu = renderer.groundBake();
      rivers = riverTilesOf(gpu?.context);
      if (gpu && !directIdle && restoreOverview(renderer, gpu)) {
        submitted = true;
        familyReadyRevision = seenRevision;
        renderer.milestone?.({ kind: 'family-ready', revision: seenRevision, generation: contextGeneration(gl), family: gpu.family.name, at: performance.now() });
        stats.materialPending = 0;
        stats.pending = countPending(frame);
        stats.tiles = tiles.size;
        options.invalidate();
        return true;
      }
      const linked = gpu && (baker ??= groundBaker(gl)).link(gpu.family);
      // The look the page shows warms at once, whatever runs: the user waits for it.
      const warm = linked === 'ready' && warmFamily(gpu!.family, frame, started, budgetMs);
      // Under another look, once its own family is warm, the families of the style menu are made ready at rest, one at
      // a time. The default family's link starts at once (the driver compiles in parallel, which does not slow
      // generation); the others link only once the page is idle: no generation running and this look's view complete.
      // Warm-up draws, which compile on the first draw under ANGLE D3D11 (Painted map 2.8 s, Satellite 10 s on an RTX
      // 4090) and doubled a cold generation, wait until the generation chain has ended (generationActivity.ts, whose idle
      // signal brings the next slice), then go one per slice: nobody waits for these looks, and each draw can block the
      // page for a second. Not reported as pending: this look's readiness must not wait for another look.
      if ((!gpu || warm) && !frame?.moving) {
        // Settled: this look's root is baked and its view has nothing left to bake (a direct paper look draws no
        // baked frame, so its root is never "presented" here).
        const idle = !generationRunning(),
          settled = idle && tiles.get(0)?.generation === generation && !stats.pending;
        for (const family of PREWARM_FAMILIES) {
          if (family === gpu?.family || warmed.has(family)) continue;
          if (family !== PREWARM_FAMILIES[0] && !settled) break;
          if (performance.now() < prewarmAfter) {
            if (prewarmTimer === undefined) resumePrewarm();
            break;
          }
          const prewarm = (baker ??= groundBaker(gl)).link(family);
          if (prewarm === 'failed') continue;
          if (prewarm === 'compiling' || (prewarm === 'ready' && idle && !warmFamily(family, frame, started, 0))) requestWarmup();
          else if (warmed.has(family)) requestWarmup();
          break;
        }
      }
      if (gpu && linked === 'failed') fail(renderer, new GpuStageError('link', 'ground', `The ${gpu.family.name} ground programs failed to link`, contextGeneration(gl), seenRevision));
      else if (gpu && warm) {
        const readiness = baker!.prepare(gpu.context, gpu.family, started + budgetMs);
        if (readiness === 'ready') {
          if (familyReadyRevision !== seenRevision) {
            familyReadyRevision = seenRevision;
            renderer.milestone?.({ kind: 'family-ready', revision: seenRevision, generation: contextGeneration(gl), family: gpu.family.name, at: performance.now() });
          }
          const result = bakeOnGpu(renderer, gpu, frame, started, budgetMs, directIdle);
          arrived ||= result.arrived;
          pending = result.more;
        } else pending = true;
      } else pending = !!gpu;
    } catch (error) {
      // Module textures that failed to load (GroundInputs.update), storage that could not be made, or a bake that threw.
      fail(renderer, stageError(error, 'bake'));
    } finally {
      if (baker && baker.submissionCount !== bakerSubmissions) submitted = true;
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame?.target ?? null);
    }
    if (frame) {
      // A new terrain, sun azimuth or quality bakes the horizon before the lit tiles resolve against it. Its uploads and
      // bake are this slice's work; a new horizon redraws the view (the tilted mesh reads it directly). While it waits,
      // the view is not settled and the lit tiles do not resolve against the old one.
      const terrain = options.terrain(),
        lighting = frame.materialLight ?? materialLight(),
        before = sunHorizon.current(terrain, lighting)?.revision;
      const horizonWaits = sunHorizon.prepare(terrain, lighting, frame.quality);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame.target);
      if (horizonWaits || sunHorizon.current(terrain, lighting)?.revision !== before) {
        submitted = true;
        options.invalidate();
      }
      pending = horizonWaits || resolveTop(frame, started, budgetMs) || pending;
    }
    if (frame && !frame.moving && !frame.camera.tilted && frame.exportBackground === undefined) dropUndrawnLit();
    stats.tiles = tiles.size;
    stats.pages = pages.refinementPages;
    stats.bytes = pages.bytes();
    // Held refinement is reported, not waited on: the view counts as complete at the coarser tiers it shows, `withheld`
    // says what it lacks, and at rest a timer watches for the room it needs (no frame, no slice until then).
    stats.scratchRefused = Number(!!scratchRefusal);
    stats.slotsFull = Number(!!slotsFull);
    // readTile checks pending after work stops. Never export a coarse stand-in as a finished tile.
    const held = frame?.exportBackground === undefined && (scratchRefusal || (slotsFull && frame?.camera.tilted));
    stats.pending = held ? Number(needs(0, 0, 0)) : countPending(frame);
    stats.withheld = scratchRefusal || slotsFull ? countPending(frame, false) : 0;
    watchRoom(frame?.exportBackground === undefined && !frame?.moving && (!!scratchRefusal || !!slotsFull || pressureCap !== Infinity));
    // Start tilt on a work slice once the root has landed. A compact linking check can poll in later slices.
    if (frame?.camera.tilted || (!frame?.moving && tiles.has(0))) {
      parallelTiltLink ??= !!gl.getExtension('KHR_parallel_shader_compile');
      const heights = options.terrain();
      draped ??= new DrapedGround(gl, drapeTiles);
      if (frame?.camera.tilted && heights && root.current) {
        const bake = renderer.groundBake();
        const context = bake?.context.recipe.kind === 'paintedMap' ? bake.family.context?.(bake.context) : bake?.context;
        if (draped.channels.prepare(gl, heights, frame.camera, options.cave?.() ? undefined : context)) {
          submitted = true;
          options.invalidate();
        }
      }
      if (frame?.camera.tilted && frame.quality === 'full' && heights && !options.cave?.()) {
        const light = frame.materialLight ?? materialLight();
        if (light && !light.paper && (light.mode ?? 'physical') === 'physical') draped.cliffs.prepare(gl, options.invalidate, frame.quality);
      }
      if (!draped.prepared(heights)) {
        const ready = !(frame?.moving && !parallelTiltLink) && draped.prepare(heights);
        submitted = true;
        if (ready && frame?.camera.tilted) options.invalidate();
        pending ||= !ready;
      }
    }
    // A miniature copy in flight is polled by the next slice, which a frame brings; it is not pending work, since
    // the view's readiness does not wait for the miniature.
    if (arrived || miniature.pending) options.invalidate();
    return pending;
  }

  return {
    name: 'ground',
    covers,
    eraseTownCanopy,
    overlaysUnderCanopy,
    eraseOverlayCanopy: paintTopCanopy,
    yieldTopView,
    materialLight,
    tilts: true,

    ready(frame: LiveFrame): boolean {
      return frame.width > 0 && covers(frame.camera.tilted);
    },

    draw(frame: LiveFrame): void {
      topDraws = 0;
      topFrame = undefined;
      const s = state;
      if (!s) return;
      const started = performance.now();
      const lighting = frame.materialLight ?? materialLight();
      light = frame.quality === 'light';
      if (frame.exportBackground === undefined) {
        if (frame.moving) prewarmAfter = performance.now() + 3000;
        noteCoverQuality(frame);
        if (frame.camera.tilted) motion = undefined;
        else noteMotion(frame);
        const gap = frame.now - lastFrame;
        // The fastest recent frames estimate the display period without counting a missed frame as extra GPU time.
        if (gap >= 4 && gap < 50) interval = Math.min(interval * 1.01, gap);
        lastFrame = frame.now;
      }
      stamp++;
      drewTilted = frame.camera.tilted;
      walkTier = -1;
      if (frame.camera.tilted) {
        if (!draped) return;
        noteTreeCoverage(frame, options.renderer()?.groundBake());
        if (walkingGround(frame) || (frame.exportBackground === undefined && !frame.view.indoor && frame.camera.distance < 160)) {
          walkTier = shownTier(finestTier(frame.dpr)) - 1;
          const span = gridSize / 2 ** walkTier;
          const focus = frame.camera.free ? frame.camera.eye : frame.camera.target;
          walkX = Math.floor(focus[0] / span);
          walkY = Math.floor(focus[1] / span);
        }
        const terrain = options.terrain();
        draped.draw(frame, terrain, paperRgb(), options.cave?.(), options.night?.(), lighting, overlayCanopy, options.surveyContours?.(), sunHorizon.current(terrain, lighting), options.veil?.(), atmosphere(frame));
        for (const tile of heldDrapeTiles) tile.used = stamp;
        for (const tile of fadingDrapeTiles) tile.used = stamp;
        for (const tile of drawnDrapeTiles) markDrawn(tile);
        drawnRevision = tileRevision;
        stats.drawCalls = draped.stats.drawCalls;
        noteMaterialFrame(frame, stats.drawCalls);
        stats.triangles = draped.stats.triangles;
        stats.patches = draped.stats.patches;
        stats.patchUploads = draped.stats.uploads;
        stats.fading = draped.fading;
        if (stats.fading) options.invalidate();
        diagnostics?.tiltedFrame(draped.stats.otherTier, draped.stats.drapeOtherTier);
        stats.ms = performance.now() - started;
        return;
      }
      paperRgb();
      if (frame.exportBackground !== false) {
        gl.clearColor(paper[0], paper[1], paper[2], 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      const sx = frame.worldToPixel[0],
        sy = frame.worldToPixel[1],
        tx = frame.worldToPixel[2],
        ty = frame.worldToPixel[3];
      const wanted = viewTier(frame);
      const live = frame.exportBackground === undefined;
      const horizon = sunHorizon.current(options.terrain(), lighting);
      resolveKey = live && lighting && lighting.mode !== 'unlit' ? materialLightKey(lighting, frame.quality, horizon) : undefined;
      if (live) heldTier = wanted;
      const minX = -tx / sx,
        minY = -ty / sy,
        maxX = (frame.width - tx) / sx,
        maxY = (frame.height - ty) / sy;
      // The view's tiles, each from its own tile, finer stand-ins or its ancestor, within one list of items. More view
      // tiles than the list holds (a huge export): drawn again at coarser tiers, so the view is always covered whole.
      retreatPatches.clear();
      if (live && frame.moving && frame.view.scale < restScale) {
        for (const tile of drawnTopTiles) {
          const shift = tile.tier - wanted;
          if (shift > 0) retreatPatches.add(tileKey(wanted, tile.ix >> shift, tile.iy >> shift));
        }
      }
      let k = live ? overviewTier(wanted, minX, minY, maxX, maxY) : wanted;
      // Cross the overview boundary in both directions. The weight depends
      // on camera density, not which individual tile completed this frame.
      regionalMix = 1;
      if (live && k === wanted && k > PINNED_TIER && k <= (wideCover ? WIDE_TIER : PINNED_TIER) + 1
          && frame.quality === 'full' && lookRecipe?.kind === 'physical') {
        const t = Math.max(0, Math.min(1, (viewLevel(frame.view.scale, frame) - k + 1) / 0.48));
        if (t < 1 && completeCover(k - 1, minX, minY, maxX, maxY)) regionalMix = t * t * (3 - 2 * t);
      }
      if (live && k !== topTier) {
        raisedAt = topTier >= 0 && k === topTier + 1 && (frame.moving || k <= WIDE_TIER + 1) ? frame.now : -Infinity;
        topTier = k;
      }
      for (;;) {
        buildTopItems(k, minX, minY, maxX, maxY, frame.view.cx, frame.view.cy, frame.now, live);
        if (!itemsOverflowed || k === 0) break;
        k--;
      }
      // Group visible tile instances by texture page.
      if (ranges.length < 2 * pages.textures.length * 3) ranges = new Int32Array(2 * pages.textures.length * 3);
      let used = 0,
        draws = 0;
      for (let batch = 0; batch < batches.length; batch++) {
        const items = batches[batch],
          count = batch ? fadeCount : opaqueCount;
        if (!count) continue;
        for (let page = 0; page < pages.textures.length; page++) {
          if (!pages.textures[page]) continue;
          const first = used;
          for (let i = 0; i < count; i++) {
            const o = i * FLOATS,
              slot = items[o + 8];
            if (Math.floor(slot / LAYERS) !== page) continue;
            const d = used * FLOATS;
            for (let c = 0; c < 8; c++) instanceData[d + c] = items[o + c];
            instanceData[d + 8] = slot - page * LAYERS;
            instanceData[d + 9] = items[o + 9];
            used++;
          }
          if (used > first) {
            ranges[draws * 3] = page;
            ranges[draws * 3 + 1] = first;
            ranges[draws * 3 + 2] = used - first;
            draws++;
          }
        }
      }
      topDraws = draws;
      if (draws) {
        topFrame = frame;
        const first = firstTopDraw ? performance.now() : 0;
        gl.useProgram(s.program);
        if (lighting) s.lightUniforms?.(lighting, frame.quality, horizon);
        topViewUniforms(s, frame);
        gl.uniform1i(s.uTiles, 0);
        gl.uniform1i(s.uLitTiles, 1);
        gl.bindVertexArray(s.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, s.instances);
        const floats = used * FLOATS;
        let same = used === sentCount;
        for (let i = 0; same && i < floats; i++) same = instanceData[i] === sent[i];
        if (!same) {
          gl.bufferData(gl.ARRAY_BUFFER, instanceData, gl.DYNAMIC_DRAW, 0, floats);
          sent.set(instanceData.subarray(0, floats));
          sentCount = used;
        }
        for (let d = 0; d < draws; d++) {
          const page = ranges[d * 3],
            source = pages.textures[page]!;
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, source);
          gl.activeTexture(gl.TEXTURE0 + 1);
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, (resolveKey && pages.lit[page]) || source);
          drawTopBatch(d);
        }
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        if (firstTopDraw) {
          firstTopDraw = false;
          performance.mark('material:first-draw-top', { detail: { cpuMs: performance.now() - first } });
        }
      }
      drawnRevision = tileRevision;
      diagnostics?.topFrame(frame.now);
      noteMaterialFrame(frame, draws);
      stats.drawCalls = draws;
      stats.triangles = used * 2;
      stats.tier = k;
      // A spatial blend at a stationary zoom is complete. It must not
      // request another frame or hold a waiting atlas open forever.
      stats.fading = regionalMix === 1 || frame.now - raisedAt < TIER_FADE_MS ? fadeCount : 0;
      if (stats.fading) options.invalidate();
      stats.ms = performance.now() - started;
    },

    drawAtmosphere(frame: LiveFrame): void {
      atmosphere(frame)?.draw(frame, options.night?.() ?? false, frame.materialLight, options.mapSize());
    },

    work(budgetMs: number, frame: LiveFrame | undefined, directIdle: boolean = false): boolean {
      submitted = false;
      const pending = workSlice(budgetMs, frame, directIdle);
      return !!(frame && atmosphere(frame)?.work(frame, options.mapSize())) || pending;
    },

    submittedWork(): boolean {
      return submitted;
    },

    failure(): GpuStageError | undefined {
      return bakeFailure === generation ? failure : undefined;
    },

    contextLost(): void {
      // Its programs, textures and queries died with the context; the context's ledger forgot their charges.
      baker = undefined;
      state = undefined;
      pages.forget();
      miniature.forget();
      pageCeiling = pressureCap = Infinity;
      contextFailure = failure = undefined;
      bakeFailure = familyReadyRevision = rootPresentedRevision = -1;
      cancelPrewarm();
      warmed = new WeakSet();
      scratchRefusal = slotsFull = forcedRoom = undefined;
      forced = 0;
      watchRoom(false);
      sentCount = -1;
      firstTopDraw = true;
      parallelTiltLink = undefined;
      draped?.contextLost();
      clouds?.dispose(true);
      clouds = undefined;
      sunHorizon.contextLost();
      wanted.clear();
      tileRevision++;
      tiles.clear();
      bare.clear();
      drawnDrapeTiles.clear();
      heldDrapeTiles.clear();
      fadingDrapeTiles.clear();
      drawnTopTiles.clear();
      resolver = undefined;
      resolveFailed = topMaskFailed = false;
      resolveKey = undefined;
      topDraws = 0;
      topFrame = undefined;
      resolveRefused = undefined;
      lastMaterialLight = undefined;
      root.reset();
      rootGeometry = rootFamily = undefined;
      tiledMaterial = parkedOverview = undefined;
      staleHeld = false;
      stats.presentedRevision = -1;
      gridSize = 0;
      seenRenderer = undefined;
      seenRevision = NaN;
    },

    stats(): LiveLayerStats {
      return stats;
    },

    dispose(): void {
      stopIdleWatch();
      cancelPrewarm();
      watchRoom(false);
      if (!gl.isContextLost()) draped?.dispose();
      clouds?.dispose();
      clouds = undefined;
      draped = undefined;
      release();
      gridSize = 0;
    },
  };
}
