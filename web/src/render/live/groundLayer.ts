/** Uploads Rust material planes, or bakes them on the GPU (render/ground/baker.ts), and lights the retained tiles in the overhead and tilted views. */
import type { LiveFrame, LiveGroundOptions, LiveLayer, LiveLayerStats, MaterialGroundTiles } from './contract';
import { MAX_SCALE, type Rect4 } from '../view';
import { GROUND_PAGE_LAYERS as LAYERS, type DrapeTile, type DrapeTiles } from '../world/contract';
import { DrapedGround } from '../world/drapedGround';
import { findTile, tileKey } from '../world/tilePyramid';
import { GroundDiagnostics, layerDiagnosticsEnabled } from './layerDiagnostics';
import { MATERIAL_LAYOUT_VERSION, MATERIAL_ROOT_PIXELS, MATERIAL_TILE_GUTTER, MATERIAL_TILE_PIXELS } from './contract';
import type { ConstantMaterialPlane, MaterialTilePlanes, MaterialTileSource } from './contract';
import { GroundBaker } from '../ground/baker';
import { albedoUrl, fullPlane, planeDifference, type GroundParity } from '../ground/parity';
import { noteMaterialLightLink, MATERIAL_CAVE_LAMPS_GLSL, MATERIAL_LIGHT_GLSL, materialLightUniforms, type MaterialLight } from './materialLight';

/** Device pixels of a baked tile. */
const TILE = MATERIAL_TILE_PIXELS;
const ROOT_BYTES = (MATERIAL_ROOT_PIXELS + 2 * MATERIAL_TILE_GUTTER) ** 2 * 4 * 3;
const MATERIAL_UPLOAD_BYTES = (TILE + 2 * MATERIAL_TILE_GUTTER) ** 2 * 4 * 3;
/** At most 512 MiB whatever the budget: bounds the draws of a frame (one per page and pass). */
const MAX_PAGES = 32;
const MAX_TIER = 20;
/** Items of one kind (opaque, fading) per frame; a 8K view at the worst minification needs about 650. */
const MAX_ITEMS = 2048;
/** Floats per item and per instance: destination rectangle (world metres), source rectangle (uv), layer, alpha. */
const FLOATS = 10;
/** Tiles a tilted frame may ask for: one per square it draws at most. */
const MAX_WANTED = 1024;
/** Tiles uploaded after a moving frame; the per-frame upload budget and the work budget stop it sooner. */
const MOVING_BAKES = 3;
/** Tiles uploaded per presented frame, moving or not (about 0.5 ms each): a gesture shows each tile as it lands. */
const FRAME_UPLOAD_BYTES = 4 * MATERIAL_UPLOAD_BYTES;
/** Requests kept waiting in the producer: its lane holds the next tiles while one bakes (a cheap style bakes several
 * per frame), and each lane slot costs at most one superseded tile when the view moves on (cancelled jobs stop
 * between quarters). */
const IN_FLIGHT = 4;
/** Where a view tile's nearest drawable ancestor is more than this many tiers coarser, the ancestor this many tiers up
 * is baked first: one tile of it covers 16 view tiles for the price of one. */
const COVER_TIERS = 2;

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
in vec3 vUv; in float vAlpha;
out vec4 outColor;
flat in float vPerMetre; in vec2 vWorld; ${MATERIAL_LIGHT_GLSL}${MATERIAL_CAVE_LAMPS_GLSL}
void main() { outColor = vec4(lightCavernTowns(lightMaterial(vUv, vPerMetre, vec3(0., 0., 1.)), vWorld) * vAlpha, vAlpha); }`;

const CANOPY_MASK_VS = `#version 300 es
uniform vec4 uBox, uUv;
out vec2 vUv;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(mix(uBox.xy, uBox.zw, corner), 0.0, 1.0);
  vUv = mix(uUv.xy, uUv.zw, corner);
}`;
const CANOPY_MASK_FS = `#version 300 es
precision highp float;
uniform highp sampler2DArray uTiles;
uniform int uLayer, uConstant;
in vec2 vUv;
out vec4 outColor;
void main() {
  float side = float(textureSize(uTiles, 0).x);
  vec2 uv = (vUv * (side - ${MATERIAL_TILE_GUTTER * 2}.0) + ${MATERIAL_TILE_GUTTER}.0) / side;
  float canopy = uConstant == 1 ? texelFetch(uTiles, ivec3(0, 0, uLayer), 0).a : texture(uTiles, vec3(uv, float(uLayer))).a;
  outColor = vec4(0.0, 0.0, 0.0, canopy);
}`;

interface Tile {
  tier: number;
  ix: number;
  iy: number;
  slot: number;
  generation: number;
  constantPlanes?: number;
  source?: MaterialTileSource;
  hasCanopy: boolean;
  used: number;
}
// The top view groups instances by page before expanding this mask into the layer attribute.
const instanceSlot = (tile: Tile): number => tile.slot + (tile.constantPlanes ?? 0) / 8;

type MaterialPlane = Uint8Array | ConstantMaterialPlane;
type GroundBakeRevision = NonNullable<ReturnType<NonNullable<MaterialGroundTiles['groundBake']>>>;
interface MaterialJob {
  generation: number;
  tier: number;
  x: number;
  y: number;
  abort: AbortController;
  planes?: readonly MaterialPlane[];
  bytes: number;
  light: MaterialLight;
  source?: MaterialTileSource;
}

function materialPlanes(reply: MaterialTilePlanes, pixels: number, light: MaterialLight): readonly MaterialPlane[] {
  const bytes = (pixels + 2 * MATERIAL_TILE_GUTTER) ** 2 * 4;
  const { layoutVersion, heightEncoding, constantPlanes } = reply.header;
  if (layoutVersion !== MATERIAL_LAYOUT_VERSION || constantPlanes.length !== 3) throw new Error('Unsupported material plane layout');
  if (!Number.isFinite(heightEncoding.min) || !Number.isFinite(heightEncoding.span) || heightEncoding.span <= 0 || Math.fround(light.heightMin) !== Math.fround(heightEncoding.min) || Math.fround(light.heightSpan) !== Math.fround(heightEncoding.span))
    throw new Error('Material tile height encoding changed');
  let offset = 0;
  const planes = constantPlanes.map(plane => {
    if (plane !== null) {
      if (plane.length !== 4 || !plane.every(value => Number.isInteger(value) && value >= 0 && value <= 255)) throw new Error('Invalid constant material plane');
      return plane;
    }
    const start = offset;
    offset += bytes;
    return reply.bytes.subarray(start, offset);
  });
  if (offset !== reply.bytes.byteLength) throw new Error('Invalid material tile length');
  return planes;
}

interface GlState {
  program: WebGLProgram;
  uSize: WebGLUniformLocation | null;
  uOrigin: WebGLUniformLocation | null;
  uScale: WebGLUniformLocation | null;
  uTiles: WebGLUniformLocation | null;
  vao: WebGLVertexArrayObject;
  instances: WebGLBuffer;
  lightUniforms?: ReturnType<typeof materialLightUniforms>;
  pages: WebGLTexture[];
  free: number[];
  canopyMask?: { program: WebGLProgram; box: WebGLUniformLocation | null; uv: WebGLUniformLocation | null; layer: WebGLUniformLocation | null; constant: WebGLUniformLocation | null };
}

/** CSS colour -> 0..1 RGB components as written (no colour-space conversion, as the 2D canvas paints them). Hex and rgb() directly; anything else is normalized by
 * the browser once per distinct string. */
function cssRgb(css: string): [number, number, number] {
  const value = css.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].replace(/./g, c => c + c) : hex[1];
    return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(value);
  if (rgb) return [Number(rgb[1]) / 255, Number(rgb[2]) / 255, Number(rgb[3]) / 255];
  if (typeof document !== 'undefined') {
    const context = document.createElement('canvas').getContext('2d');
    if (context) {
      context.fillStyle = '#ffffff';
      context.fillStyle = value;
      const normalized = String(context.fillStyle);
      if (normalized !== value && (normalized.startsWith('#') || normalized.startsWith('rgb'))) return cssRgb(normalized);
    }
  }
  return [1, 1, 1];
}

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`Live ground program: ${gl.getProgramInfoLog(program)}`);
  return program;
}

export function createLiveGroundLayer(
  gl: WebGL2RenderingContext,
  options: LiveGroundOptions,
): LiveLayer & { covers(tilted: boolean): boolean; eraseTownCanopy(viewport: Rect4, town: Rect4, width: number, height: number): void; bakeParity(tier: number, x: number, y: number): Promise<GroundParity> } {
  const pageBytes = MATERIAL_UPLOAD_BYTES * LAYERS;
  let state: GlState | undefined;
  /** Baked tiles only (slot >= 0), by tileKey. */
  const tiles = new Map<number, Tile>();
  /** Map side the pyramid was built for; tiles are dropped when it changes. */
  let gridSize = 0;
  /** Content generation: a tile whose generation differs is stale (shown until re-baked). */
  let generation = 0;
  /** First generation of the current look (`lookChanged`), and when it began. Once tier 0 holds the current look, no
   * tile of an older look is drawn: a missing or older tile shows its nearest ancestor of this look instead. */
  let lookGeneration = 0;
  let replacementGeneration = -1;
  /** Tiles below this generation are not drawn (set per frame: the current look's once its tier 0 is baked). */
  let shownFrom = 0;
  let rootLight: MaterialLight | undefined;
  let rootRevision = -1;
  let lastMaterialLight: MaterialLight | undefined;
  let seenRenderer: MaterialGroundTiles | undefined,
    seenRevision = NaN;
  /** Producer requests by tileKey, in the order they were made (nearest first); `planes` once arrived. */
  const materialJobs = new Map<number, MaterialJob>();
  let uploadFrame: number | undefined,
    uploadedMaterialBytes = 0;
  let materialFailure = -1;
  let presentedMaterial = -1;
  let refinedMaterial = -1;
  let firstTopDraw = true;
  const pagesFor = (quality: 'full' | 'light'): number => {
    const bytes = options.budgetBytes ?? (quality === 'light' ? 288 : 512) * 1048576;
    return Math.max(1, Math.min(MAX_PAGES - 1, Math.floor((bytes - ROOT_BYTES) / pageBytes)));
  };
  let maxPages = pagesFor('full');
  let light = false;
  /** Draw counter: tiles drawn by the last frame (`used === stamp`) are never evicted. */
  let stamp = 0;
  let paperCss = '',
    paper: [number, number, number] = [1, 1, 1];
  const opaqueItems = new Float32Array(MAX_ITEMS * FLOATS);
  let opaqueCount = 0;
  const instanceData = new Float32Array(MAX_ITEMS * FLOATS);
  /** The instances the buffer holds (`sentCount` of them; -1: none): it is written again only when they change, that
   * is when the set of tiles drawn changes or one fades in, never for a view that only moves. */
  const sent = new Float32Array(MAX_ITEMS * FLOATS);
  let sentCount = -1;
  /** Per draw: page, first instance, count. */
  const ranges = new Int32Array(MAX_PAGES * 3);
  /** `patches`: squares of the terrain mesh in the last tilted frame; `patchUploads`: lists of squares sent to the GPU;
   * optional coarse-tile probes are owned by layerDiagnostics.ts. */
  const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, tiles: 0, bytes: 0, pending: 0, bakeMs: 0, baked: 0, tier: 0, patches: 0, patchUploads: 0, fading: 0 };
  const diagnostics = layerDiagnosticsEnabled() ? new GroundDiagnostics(stats) : undefined;
  /** Bakes refinements on the GPU when the producer hands over its revision (MaterialGroundTiles.groundBake). */
  let baker: GroundBaker | undefined;
  /** The tiles the last tilted frame wanted and did not find fresh, with the depth of the square that wants each. */
  const wantedTier = new Uint8Array(MAX_WANTED),
    wantedX = new Int32Array(MAX_WANTED),
    wantedY = new Int32Array(MAX_WANTED),
    wantedDepth = new Float32Array(MAX_WANTED);
  let wantedCount = 0;
  /** Bumped whenever a tile is baked, dropped or made stale (DrapeTiles.revision). */
  let tileRevision = 0;
  // Scan result of nextRequest.
  let foundTier = 0,
    foundX = 0,
    foundY = 0;

  const density0 = (): number => TILE / gridSize;
  const finestTier = (dpr: number): number => Math.max(0, Math.min(MAX_TIER, Math.ceil(Math.log2((MAX_SCALE * dpr) / density0()) - 1e-9)));
  /** Coarsest tier whose density is at least the frame's (device pixels per metre). */
  const viewTier = (frame: LiveFrame): number => {
    const max = frame.exportBackground === undefined ? finestTier(frame.dpr) : MAX_TIER;
    const density = frame.view.scale * frame.dpr * (frame.quality === 'light' ? 0.5 : 1);
    if (max > 0 && density > MATERIAL_ROOT_PIXELS / gridSize && density <= density0()) return 1;
    return Math.max(0, Math.min(max, Math.ceil(Math.log2(density / density0()) - 1e-9)));
  };

  function ensure(): GlState | undefined {
    if (state) return state;
    if (gl.isContextLost()) return undefined;
    const started = performance.now(),
      vertex = GROUND_VS,
      fragment = GROUND_FS,
      program = compile(gl, vertex, fragment);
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
      vao,
      instances,
      lightUniforms: materialLightUniforms(gl, program),
      pages: [],
      free: [],
    };
    return state;
  }

  function release(): void {
    cancelMaterialJobs();
    baker?.dispose();
    baker = undefined;
    if (state && !gl.isContextLost()) {
      gl.deleteProgram(state.program);
      if (state.canopyMask) gl.deleteProgram(state.canopyMask.program);
      gl.deleteVertexArray(state.vao);
      gl.deleteBuffer(state.instances);
      for (const page of state.pages) gl.deleteTexture(page);
    }
    state = undefined;
    rootLight = lastMaterialLight = undefined;
    rootRevision = -1;
    shownFrom = 0;
    tiles.clear();
  }

  /** Forgets every tile (new map size); pages stay allocated. */
  function resetTiles(size: number): void {
    cancelMaterialJobs();
    gridSize = size;
    rootLight = lastMaterialLight = undefined;
    rootRevision = -1;
    shownFrom = 0;
    tiles.clear();
    tileRevision++;
    if (state) {
      state.free.length = 0;
      for (let slot = state.pages.length * LAYERS - 1; slot >= LAYERS; slot--) state.free.push(slot);
    }
  }

  /** After the replacement root arrives, only its own refinements can draw. Keep one page for the overview. */
  function retireMaterialRefinements(s: GlState, tilted: boolean): void {
    for (const key of tiles.keys()) if (key !== 0) tiles.delete(key);
    if (!tilted) for (const page of s.pages.splice(2)) gl.deleteTexture(page);
    s.free.length = 0;
    for (let slot = s.pages.length * LAYERS - 1; slot >= LAYERS; slot--) s.free.push(slot);
  }

  function addPage(s: GlState, side: number, layers: number): void {
    const page = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, page);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, side, side, layers);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    s.pages.push(page);
  }

  /** A free layer: a free slot, a new page within the budget, or the least recently drawn evictable tile. */
  function allocate(s: GlState, tier: number): number {
    if (tier === 0) {
      if (!s.pages.length) addPage(s, MATERIAL_ROOT_PIXELS + 2 * MATERIAL_TILE_GUTTER, 3);
      return 0;
    }
    const free = s.free.pop();
    if (free !== undefined) return free;
    if (s.pages.length < maxPages + 1) {
      const first = s.pages.length * LAYERS;
      addPage(s, TILE + 2 * MATERIAL_TILE_GUTTER, 3 * LAYERS);
      for (let slot = first + LAYERS - 1; slot > first; slot--) s.free.push(slot);
      return first;
    }
    let victim: Tile | undefined,
      victimKey = 0;
    for (const [key, tile] of tiles) {
      if (tile.tier === 0 || tile.used >= stamp) continue;
      if (!victim || tile.used < victim.used) {
        victim = tile;
        victimKey = key;
      }
    }
    if (!victim) return -1;
    tiles.delete(victimKey);
    tileRevision++;
    return victim.slot;
  }

  const needs = (tier: number, ix: number, iy: number): boolean => {
    const tile = tiles.get(tileKey(tier, ix, iy));
    return !tile || tile.generation !== generation;
  };

  function cancelMaterialJobs(keep?: (tier: number, x: number, y: number) => boolean): void {
    for (const [key, job] of materialJobs) {
      if (job.generation === generation && keep?.(job.tier, job.x, job.y)) continue;
      materialJobs.delete(key);
      job.abort.abort();
    }
  }
  /** Marks stale only the current tiles whose baked square (with its gutter, and the reach of a few of its pixels:
   * filtering, symbols) meets one of the world boxes; the others are carried into the new generation. */
  function staleIn(boxes: readonly Rect4[]): void {
    if (!boxes.length) return;
    const current = generation;
    generation++;
    tileRevision++;
    for (const tile of tiles.values()) {
      if (tile.generation !== current) continue;
      const ts = gridSize / 2 ** tile.tier,
        pad = (MATERIAL_TILE_GUTTER * ts) / (tile.tier ? TILE : MATERIAL_ROOT_PIXELS),
        x0 = tile.ix * ts - pad,
        y0 = tile.iy * ts - pad,
        x1 = (tile.ix + 1) * ts + pad,
        y1 = (tile.iy + 1) * ts + pad;
      if (!boxes.some(b => b.minX <= x1 && x0 <= b.maxX && b.minY <= y1 && y0 <= b.maxY)) tile.generation = generation;
    }
  }
  /** Tier 0 holds the current look: the whole map can be shown in it. */
  const lookBaked = (): boolean => (tiles.get(0)?.generation ?? -1) >= lookGeneration;
  /** The generation from which tiles may be drawn by this frame. */
  function drawFloor(): void {
    if (lookBaked()) shownFrom = lookGeneration;
  }
  const drawable = (tile: Tile): boolean => tile.generation >= shownFrom;

  /** The tile needing a bake and not yet asked for nearest to (cx, cy) (distance from its centre: the picture refines
   * from the centre of the view outwards, in rings, never in rows or columns), within the world rectangle grown by
   * `pad` tiles. */
  function scan(tier: number, minX: number, minY: number, maxX: number, maxY: number, cx: number, cy: number, pad: number): boolean {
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
        const d = (ix - px) ** 2 + (iy - py) ** 2;
        if (d < best && needs(tier, ix, iy) && !materialJobs.has(tileKey(tier, ix, iy))) {
          best = d;
          foundX = ix;
          foundY = iy;
        }
      }
    // Fresh tiles nearer than the next one to bake belong to the current plan: touched, they cannot be evicted for a
    // tile of lower priority (else a plan larger than the budget would bake and evict in a loop at rest).
    for (let iy = y0; iy <= y1; iy++)
      for (let ix = x0; ix <= x1; ix++) {
        const tile = tiles.get(tileKey(tier, ix, iy));
        if (tile && tile.generation === generation && (ix - px) ** 2 + (iy - py) ** 2 < best) tile.used = stamp;
      }
    if (best === Infinity) return false;
    foundTier = tier;
    return true;
  }

  /** What the top view draws for a view tile: its tier, its four children's (tier + 1), or its nearest drawable
   * ancestor's; -1 for nothing. */
  function standInTier(tier: number, ix: number, iy: number): number {
    const tile = tiles.get(tileKey(tier, ix, iy));
    if (tile && drawable(tile)) return tier;
    if (children(tier, ix, iy)) return tier + 1;
    for (let a = tier - 1; a >= 0; a--) {
      const ancestor = tiles.get(tileKey(a, ix >> (tier - a), iy >> (tier - a)));
      if (ancestor && drawable(ancestor)) return a;
    }
    return -1;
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
        if (d >= best || !needs(cover, ax, ay) || materialJobs.has(tileKey(cover, ax, ay)) || !needs(tier, ix, iy) || standInTier(tier, ix, iy) >= cover) continue;
        best = d;
        foundX = ax;
        foundY = ay;
      }
    if (best === Infinity) return false;
    foundTier = cover;
    return true;
  }

  /** The next tile to ask the producer for: the root, the coarse cover of the view, its tiles from the centre out, then
   * at rest the ring of tiles around it, which a pan reaches first. */
  function nextRequest(frame: LiveFrame | undefined): boolean {
    if (needs(0, 0, 0)) {
      if (materialJobs.has(0)) return false;
      foundTier = 0;
      foundX = 0;
      foundY = 0;
      return true;
    }
    let minX = 0,
      minY = 0,
      maxX = 0,
      maxY = 0,
      cx = 0,
      cy = 0,
      k = 0;
    const tilted = !!frame?.camera.tilted;
    if (tilted) {
      // What the squares of the tilted frame asked for, from the centre of the view outwards (PatchList.centreOffset).
      let nearest = -1;
      for (let i = 0; i < wantedCount; i++) {
        const tier = wantedTier[i],
          x = wantedX[i],
          y = wantedY[i];
        if (materialJobs.has(tileKey(tier, x, y))) continue;
        const beforeNearest = nearest < 0 || wantedDepth[i] < wantedDepth[nearest];
        if (beforeNearest && needs(tier, x, y)) nearest = i;
      }
      if (nearest >= 0) {
        foundTier = wantedTier[nearest];
        foundX = wantedX[nearest];
        foundY = wantedY[nearest];
        return true;
      }
    } else if (frame) {
      const [sx, sy, tx, ty] = frame.worldToPixel;
      minX = -tx / sx;
      minY = -ty / sy;
      maxX = (frame.width - tx) / sx;
      maxY = (frame.height - ty) / sy;
      cx = frame.view.cx;
      cy = frame.view.cy;
      k = viewTier(frame);
      return scanCover(k, minX, minY, maxX, maxY, cx, cy) || scan(k, minX, minY, maxX, maxY, cx, cy, 0) || (!frame.moving && scan(k, minX, minY, maxX, maxY, cx, cy, 1));
    }
    return false;
  }

  /** Visible tiles of the wanted tier and coarse tiles still to bake (stats only). */
  function countPending(frame: LiveFrame | undefined): number {
    let count = Number(needs(0, 0, 0));
    if (!frame) return count;
    if (frame.camera.tilted) {
      for (let i = 0; i < wantedCount; i++) if (wantedTier[i] > 0 && needs(wantedTier[i], wantedX[i], wantedY[i])) count++;
      return count;
    }
    const [sx, sy, tx, ty] = frame.worldToPixel,
      k = viewTier(frame),
      n = 2 ** k,
      ts = gridSize / n;
    const x0 = Math.max(0, Math.floor(-tx / sx / ts)),
      x1 = Math.min(n - 1, Math.ceil((frame.width - tx) / sx / ts) - 1);
    const y0 = Math.max(0, Math.floor(-ty / sy / ts)),
      y1 = Math.min(n - 1, Math.ceil((frame.height - ty) / sy / ts) - 1);
    if (k > 0) for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) if (needs(k, ix, iy)) count++;
    return count;
  }

  function requestMaterial(renderer: MaterialGroundTiles, tier: number, x: number, y: number): void {
    const key = tileKey(tier, x, y);
    if (materialJobs.has(key)) return;
    const pixels = tier === 0 ? MATERIAL_ROOT_PIXELS : TILE;
    const light = renderer.lighting();
    const job: MaterialJob = { generation, tier, x, y, abort: new AbortController(), bytes: 0, light: { ...light } };
    materialJobs.set(key, job);
    performance.mark('material:tile-request', { detail: { level: tier, x, y } });
    void renderer
      .materialTile(tier, x, y, pixels, MATERIAL_TILE_GUTTER, job.abort.signal)
      .then(reply => {
        if (materialJobs.get(key) !== job) return;
        job.planes = materialPlanes(reply, pixels, job.light);
        job.bytes = job.planes.reduce((size, data) => size + data.length, 0);
        job.source = reply.source ?? 'producer';
        options.invalidate();
      })
      .catch(error => {
        if (materialJobs.get(key) !== job) return;
        materialJobs.delete(key);
        if (renderer.contentRevision() !== seenRevision) {
          options.invalidate();
          return;
        }
        materialFailure = job.generation;
        console.warn('Ground material tile failed', error);
        options.invalidate();
      });
  }

  /** Uploads the planes of one arrived job. A refused upload must not cost an eviction. */
  function upload(s: GlState, key: number, job: MaterialJob, planes: readonly MaterialPlane[], tilted: boolean): 'ok' | 'deferred' | 'full' {
    const { tier, x: ix, y: iy } = job,
      existing = tiles.get(key);
    const root = tier === 0;
    if (!root && uploadedMaterialBytes + job.bytes > FRAME_UPLOAD_BYTES) return 'deferred';
    const slot = existing?.slot ?? allocate(s, tier);
    if (slot < 0) return 'full';
    const side = (root ? MATERIAL_ROOT_PIXELS : TILE) + 2 * MATERIAL_TILE_GUTTER;
    const uploadStarted = performance.now();
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, s.pages[Math.floor(slot / LAYERS)]);
    let constants = 0;
    for (const [plane, data] of planes.entries()) {
      const size = data instanceof Uint8Array ? side : 1;
      if (size === 1) constants |= 1 << plane;
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, (slot % LAYERS) + plane * (root ? 1 : LAYERS), size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, data instanceof Uint8Array ? data : Uint8Array.from(data));
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    performance.mark('material:tile-upload', { detail: { level: tier, x: ix, y: iy, ms: performance.now() - uploadStarted } });
    materialJobs.delete(key);
    storeTile(key, existing, tier, ix, iy, slot, constants, job.source, hasCanopy(planes[0]));
    if (root) {
      if (generation === replacementGeneration) retireMaterialRefinements(s, tilted);
      rootLight = job.light;
      rootRevision = seenRevision;
      performance.mark('material:root-upload');
    } else uploadedMaterialBytes += job.bytes;
    return 'ok';
  }

  function hasCanopy(plane: MaterialPlane): boolean {
    for (let i = 3; i < plane.length; i += 4) if (plane[i]) return true;
    return false;
  }

  function storeTile(key: number, existing: Tile | undefined, tier: number, ix: number, iy: number, slot: number, constantPlanes: number, source: MaterialTileSource | undefined, hasCanopy: boolean): void {
    if (existing) {
      existing.generation = generation;
      existing.constantPlanes = constantPlanes;
      existing.source = source;
      existing.hasCanopy = hasCanopy;
    } else tiles.set(key, { tier, ix, iy, slot, generation, constantPlanes, source, hasCanopy, used: stamp });
    tileRevision++;
  }

  /** Bakes the next tiles in request order straight into their slots, within the baker's GPU budget and the slice's
   * time; the root still comes from the producer. `more`: tiles remain for a later slice. */
  function bakeOnGpu(s: GlState, renderer: MaterialGroundTiles, gpu: GroundBakeRevision, frame: LiveFrame | undefined, started: number, budgetMs: number): { arrived: boolean; more: boolean } {
    const allowed = baker!.tilesAllowed(!!frame?.moving);
    let baked = 0,
      arrived = false;
    baker!.begin();
    try {
      for (;;) {
        if (baked >= allowed || performance.now() - started >= budgetMs) return { arrived, more: true };
        if (!nextRequest(frame)) return { arrived, more: false };
        if (foundTier === 0) {
          requestMaterial(renderer, 0, 0, 0);
          return { arrived, more: true };
        }
        const key = tileKey(foundTier, foundX, foundY),
          existing = tiles.get(key),
          slot = existing?.slot ?? allocate(s, foundTier);
        // No layer can be freed before the next frame marks what it still shows.
        if (slot < 0) return { arrived, more: false };
        const t = performance.now();
        baker!.bake(gpu.context, gpu.family, { page: s.pages[Math.floor(slot / LAYERS)], layer: slot % LAYERS, stride: LAYERS }, { level: foundTier, x: foundX, y: foundY, pixels: TILE, gutter: MATERIAL_TILE_GUTTER });
        // Canopy is unknown without a readback: the town canopy mask reads the tile (one draw) instead of skipping it.
        storeTile(key, existing, foundTier, foundX, foundY, slot, 0, undefined, true);
        baked++;
        stats.baked++;
        stats.bakeMs = performance.now() - t;
        if (frame && shown(frame, foundTier, foundX, foundY)) arrived = true;
      }
    } finally {
      baker!.end();
    }
  }

  /** Destination-out with the same canopy coverage that the ground material renders.
   * Each rectangle reads a resident tile or its ancestor, with no transfer or readback. */
  function eraseTownCanopy(viewport: Rect4, town: Rect4, width: number, height: number): void {
    const s = state,
      mask = s?.canopyMask;
    if (!s || !mask || !(gridSize > 0) || !(width > 0 && height > 0)) return;
    const minX = Math.max(0, viewport.minX, town.minX),
      minY = Math.max(0, viewport.minY, town.minY);
    const maxX = Math.min(gridSize, viewport.maxX, town.maxX),
      maxY = Math.min(gridSize, viewport.maxY, town.maxY);
    if (!(maxX > minX && maxY > minY)) return;
    const density = width / (viewport.maxX - viewport.minX);
    const tier = Math.max(0, Math.min(MAX_TIER, Math.ceil(Math.log2(density / density0()))));
    const span = gridSize / 2 ** tier,
      sx = 2 / (viewport.maxX - viewport.minX),
      sy = -2 / (viewport.maxY - viewport.minY);
    let drawing = false;
    for (let y = Math.floor(minY / span); y < Math.ceil(maxY / span); y++)
      for (let x = Math.floor(minX / span); x < Math.ceil(maxX / span); x++) {
        let t = tier,
          px = x,
          py = y,
          tile: Tile | undefined;
        for (; t >= 0; t--, px >>= 1, py >>= 1) {
          const candidate = tiles.get(tileKey(t, px, py));
          if (candidate && drawable(candidate)) {
            tile = candidate;
            break;
          }
        }
        if (!tile?.hasCanopy) continue;
        if (!drawing) {
          gl.useProgram(mask.program);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindVertexArray(null);
          gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
          drawing = true;
        }
        const srcSpan = gridSize / 2 ** t;
        const x0 = Math.max(minX, x * span),
          x1 = Math.min(maxX, (x + 1) * span);
        const y0 = Math.max(minY, y * span),
          y1 = Math.min(maxY, (y + 1) * span);
        gl.uniform4f(mask.box, -1 + (x0 - viewport.minX) * sx, 1 + (y0 - viewport.minY) * sy, -1 + (x1 - viewport.minX) * sx, 1 + (y1 - viewport.minY) * sy);
        gl.uniform4f(mask.uv, x0 / srcSpan - px, y0 / srcSpan - py, x1 / srcSpan - px, y1 / srcSpan - py);
        gl.uniform1i(mask.layer, tile.slot % LAYERS);
        gl.uniform1i(mask.constant, (tile.constantPlanes ?? 0) & 1);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, s.pages[Math.floor(tile.slot / LAYERS)]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    if (drawing) gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  function noteMaterialFrame(frame: LiveFrame, draws: number): void {
    stats.presentedRevision = draws ? rootRevision : -1;
    stats.materialPending = Number(rootRevision !== seenRevision || tiles.get(0)?.generation !== generation);
    if (!draws || stats.materialPending) return;
    const rootArrived = presentedMaterial !== generation;
    const visibleRefined = refinedMaterial !== generation && countPending(frame) === 0;
    if (!rootArrived && !visibleRefined) return;
    const detail = { revision: rootRevision, tier: viewTier(frame), tilted: frame.camera.tilted };
    if (rootArrived) {
      presentedMaterial = generation;
      performance.mark('material:root-presented', { detail });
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
    return frame.camera.tilted || (tier <= viewTier(frame) + 1 && inView(frame, tier, ix, iy, 0));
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

  function beginTiles(): void {
    stamp++;
    drawFloor();
    stats.materialMemoryTiles = stats.materialDiskTiles = stats.materialProducerTiles = 0;
  }

  function markDrawn(tile: Tile): void {
    if (tile.used !== stamp) {
      if (tile.source === 'memory') stats.materialMemoryTiles++;
      else if (tile.source === 'disk') stats.materialDiskTiles++;
      else if (tile.source === 'producer') stats.materialProducerTiles++;
    }
    tile.used = stamp;
  }

  /** The nearest baked ancestor's sub-rectangle for tile (tier, ix, iy) as an opaque item; false if none. */
  function pushAncestor(tier: number, ix: number, iy: number, x0: number, y0: number, x1: number, y1: number): boolean {
    for (let a = tier - 1; a >= 0; a--) {
      const shift = tier - a,
        ax = ix >> shift,
        ay = iy >> shift,
        tile = tiles.get(tileKey(a, ax, ay));
      if (!tile || !drawable(tile)) continue;
      markDrawn(tile);
      const span = 1 / 2 ** shift,
        u0 = (ix - (ax << shift)) * span,
        v0 = (iy - (ay << shift)) * span;
      if (opaqueCount < MAX_ITEMS) pushItem(opaqueItems, opaqueCount++, x0, y0, x1, y1, u0, v0, u0 + span, v0 + span, instanceSlot(tile), 1);
      return true;
    }
    return false;
  }

  /** The four children of a tile when all of them can be drawn (the view after a zoom out), else undefined. */
  function children(tier: number, ix: number, iy: number): Tile[] | undefined {
    if (tier >= MAX_TIER) return undefined;
    const found: Tile[] = [];
    for (let c = 0; c < 4; c++) {
      const tile = tiles.get(tileKey(tier + 1, 2 * ix + (c & 1), 2 * iy + (c >> 1)));
      if (!tile || !drawable(tile)) return undefined;
      found.push(tile);
    }
    return found;
  }

  /** The four children of tile (tier, ix, iy) as opaque items over its rectangle; false if one of them is missing. */
  function pushChildren(tier: number, ix: number, iy: number, x0: number, y0: number, x1: number, y1: number): boolean {
    const found = children(tier, ix, iy);
    if (!found || opaqueCount + 4 > MAX_ITEMS) return false;
    const xm = (x0 + x1) / 2,
      ym = (y0 + y1) / 2;
    for (const [c, tile] of found.entries()) {
      markDrawn(tile);
      pushItem(opaqueItems, opaqueCount++, c & 1 ? xm : x0, c >> 1 ? ym : y0, c & 1 ? x1 : xm, c >> 1 ? y1 : ym, 0, 0, 1, 1, instanceSlot(tile), 1);
    }
    return true;
  }

  /** The tiles as the draped ground of a tilted frame reads them. */
  const drapeTiles: DrapeTiles = {
    tilePixels: TILE,
    mapSize: () => gridSize,
    finestTier,
    revision: () => tileRevision,
    begin(): void {
      beginTiles();
      wantedCount = 0;
    },
    resolve(squareTier: number, sx: number, sy: number, tier: number, priority: number, out: DrapeTile): boolean {
      if (light) tier = Math.max(0, tier - 1);
      const shift = squareTier - tier,
        ix = sx >> shift,
        iy = sy >> shift;
      if (wantedCount < MAX_WANTED && needs(tier, ix, iy)) {
        wantedTier[wantedCount] = tier;
        wantedX[wantedCount] = ix;
        wantedY[wantedCount] = iy;
        wantedDepth[wantedCount++] = priority;
      }
      const tile = findTile(tiles, squareTier, sx, sy, tier, out, drawable);
      if (!tile) return false;
      markDrawn(tile);
      out.page = Math.floor(tile.slot / LAYERS);
      out.layer = (tile.slot % LAYERS) + (tile.constantPlanes ?? 0) * LAYERS;
      return true;
    },
    pageCount: () => state?.pages.length ?? 0,
    page: index => state!.pages[index],
  };
  /** The ground of the tilted frames; made with the first relief or the first tilted frame. */
  let draped: DrapedGround | undefined;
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
    const current = lastMaterialLight ?? rootLight;
    if (!rootLight || !current) return current;
    // Keep the installed encoding and presentation mode while displaying a previous root.
    const active = renderer === seenRenderer && renderer?.contentRevision() === rootRevision && tiles.get(0)?.generation === generation;
    if (active && current.heightMin === rootLight.heightMin && current.heightSpan === rootLight.heightSpan) return current;
    const { mode, townGlow } = active ? current : rootLight;
    return { ...current, heightMin: rootLight.heightMin, heightSpan: rootLight.heightSpan, mode, townGlow };
  }

  /** Tier 0 covers the map. A tilt also needs the prepared relief mesh. */
  const covers = (tilted: boolean): boolean => !!state && gridSize > 0 && options.mapSize() === gridSize && tiles.has(0) && (!tilted || draped?.prepared(options.terrain()) === true);

  /** Test hook only: one tile baked on the GPU and by the Rust producer, compared plane by plane (readPixels). */
  async function bakeParity(tier: number, x: number, y: number): Promise<GroundParity> {
    const renderer = options.renderer(),
      gpu = renderer?.groundBake?.();
    if (!renderer || !gpu) throw new Error('The current look is not baked on the GPU');
    const probe = (baker ??= new GroundBaker(gl));
    let readiness = probe.prepare(gpu.context, gpu.family);
    for (; readiness === 'compiling'; readiness = probe.prepare(gpu.context, gpu.family)) await new Promise(resolve => requestAnimationFrame(resolve));
    if (readiness === 'failed') throw new Error(`Ground family ${gpu.family.name} failed to link`);
    const pixels = tier === 0 ? MATERIAL_ROOT_PIXELS : TILE,
      side = pixels + 2 * MATERIAL_TILE_GUTTER;
    const ours = probe.bakeToBytes(gpu.context, gpu.family, { level: tier, x, y, pixels, gutter: MATERIAL_TILE_GUTTER });
    const theirs = materialPlanes(await renderer.materialTile(tier, x, y, pixels, MATERIAL_TILE_GUTTER), pixels, renderer.lighting()).map(plane => fullPlane(plane, side));
    options.invalidate();
    return { tier, x, y, side, planes: ours.map((plane, i) => planeDifference(plane, theirs[i])), gpuAlbedo: albedoUrl(ours[0], side), rustAlbedo: albedoUrl(theirs[0], side) };
  }

  return {
    name: 'ground',
    covers,
    eraseTownCanopy,
    bakeParity,
    materialLight,
    tilts: true,

    ready(frame: LiveFrame): boolean {
      return frame.width > 0 && covers(frame.camera.tilted);
    },

    draw(frame: LiveFrame): void {
      const s = state;
      if (!s) return;
      const started = performance.now();
      const lighting = frame.materialLight ?? materialLight();
      light = frame.quality === 'light';
      if (frame.camera.tilted) {
        if (!draped) return;
        draped.draw(frame, options.terrain(), paperRgb(), options.cave?.(), options.night?.(), lighting);
        stats.drawCalls = draped.stats.drawCalls;
        noteMaterialFrame(frame, stats.drawCalls);
        stats.triangles = draped.stats.triangles;
        stats.patches = draped.stats.patches;
        stats.patchUploads = draped.stats.uploads;
        stats.fading = 0;
        diagnostics?.tiltedFrame(draped.stats.otherTier, draped.stats.drapeOtherTier);
        stats.ms = performance.now() - started;
        return;
      }
      beginTiles();
      paperRgb();
      if (frame.exportBackground !== false) {
        gl.clearColor(paper[0], paper[1], paper[2], 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      const sx = frame.worldToPixel[0],
        sy = frame.worldToPixel[1],
        tx = frame.worldToPixel[2],
        ty = frame.worldToPixel[3];
      const k = viewTier(frame),
        n = 2 ** k,
        ts = gridSize / n;
      const minX = -tx / sx,
        minY = -ty / sy,
        maxX = (frame.width - tx) / sx,
        maxY = (frame.height - ty) / sy;
      opaqueCount = 0;
      if (maxX > 0 && maxY > 0 && minX < gridSize && minY < gridSize) {
        const x0 = Math.max(0, Math.floor(minX / ts)),
          x1 = Math.min(n - 1, Math.ceil(maxX / ts) - 1);
        const y0 = Math.max(0, Math.floor(minY / ts)),
          y1 = Math.min(n - 1, Math.ceil(maxY / ts) - 1);
        for (let iy = y0; iy <= y1; iy++) {
          // Edges in world metres, from the same expression for both neighbours: no gap, no overlap.
          const wy0 = iy * ts,
            wy1 = (iy + 1) * ts;
          for (let ix = x0; ix <= x1; ix++) {
            const wx0 = ix * ts,
              wx1 = (ix + 1) * ts;
            const key = tileKey(k, ix, iy),
              tile = tiles.get(key);
            if (!tile || !drawable(tile)) {
              diagnostics?.ancestor(key, frame.now);
              if (!pushChildren(k, ix, iy, wx0, wy0, wx1, wy1)) pushAncestor(k, ix, iy, wx0, wy0, wx1, wy1);
              continue;
            }
            markDrawn(tile);
            if (opaqueCount < MAX_ITEMS) pushItem(opaqueItems, opaqueCount++, wx0, wy0, wx1, wy1, 0, 0, 1, 1, instanceSlot(tile), 1);
          }
        }
      }
      // Group visible tile instances by texture page.
      let used = 0,
        draws = 0;
      for (let page = 0; page < s.pages.length; page++) {
        const first = used;
        for (let i = 0; i < opaqueCount; i++) {
          const o = i * FLOATS,
            slot = opaqueItems[o + 8];
          if (Math.floor(slot / LAYERS) !== page) continue;
          const d = used * FLOATS;
          for (let c = 0; c < 8; c++) instanceData[d + c] = opaqueItems[o + c];
          instanceData[d + 8] = Math.floor(slot) - page * LAYERS + (slot % 1) * 8 * LAYERS;
          instanceData[d + 9] = opaqueItems[o + 9];
          used++;
        }
        if (used > first) {
          ranges[draws * 3] = page;
          ranges[draws * 3 + 1] = first;
          ranges[draws * 3 + 2] = used - first;
          draws++;
        }
      }
      if (draws) {
        const first = firstTopDraw ? performance.now() : 0;
        gl.useProgram(s.program);
        if (lighting) s.lightUniforms?.(lighting, frame.quality);
        gl.uniform2f(s.uSize, frame.width, frame.height);
        const originX = -tx / sx,
          originY = -ty / sy,
          nearX = Math.fround(originX),
          nearY = Math.fround(originY);
        gl.uniform4f(s.uOrigin, nearX, nearY, originX - nearX, originY - nearY);
        gl.uniform2f(s.uScale, sx, sy);
        gl.uniform1i(s.uTiles, 0);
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
        gl.activeTexture(gl.TEXTURE0);

        for (let d = 0; d < draws; d++) {
          const first = ranges[d * 3 + 1];
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, s.pages[ranges[d * 3]]);
          gl.vertexAttribPointer(0, 4, gl.FLOAT, false, FLOATS * 4, first * FLOATS * 4);
          gl.vertexAttribPointer(1, 4, gl.FLOAT, false, FLOATS * 4, first * FLOATS * 4 + 16);
          gl.vertexAttribPointer(2, 2, gl.FLOAT, false, FLOATS * 4, first * FLOATS * 4 + 32);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, ranges[d * 3 + 2]);
        }
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        if (firstTopDraw) {
          firstTopDraw = false;
          performance.mark('material:first-draw-top', { detail: { cpuMs: performance.now() - first } });
        }
      }
      diagnostics?.topFrame(frame.now);
      noteMaterialFrame(frame, draws);
      stats.drawCalls = draws;
      stats.triangles = used * 2;
      stats.tier = k;
      stats.fading = 0;
      stats.ms = performance.now() - started;
    },

    work(budgetMs: number, frame: LiveFrame | undefined): boolean {
      if (gl.isContextLost()) return false;
      const size = options.mapSize();
      if (!(size > 0)) return false;
      const s = ensure();
      if (!s) return false;
      if (size !== gridSize) resetTiles(size);
      if (!s.canopyMask && options.townCanopy?.()) {
        const program = compile(gl, CANOPY_MASK_VS, CANOPY_MASK_FS);
        s.canopyMask = { program, box: gl.getUniformLocation(program, 'uBox'), uv: gl.getUniformLocation(program, 'uUv'), layer: gl.getUniformLocation(program, 'uLayer'), constant: gl.getUniformLocation(program, 'uConstant') };
      }
      // A tilted frame shows up to 134 tiles of several tiers (tests/world.drapeBudget.test.ts) whatever the quality:
      // the light budget (96 tiles) would evict, as the camera moves, tiles a few frames from being shown again.
      if (frame) maxPages = pagesFor(frame.camera.tilted ? 'full' : frame.quality);
      const renderer = options.renderer();
      if (!renderer) return false;
      const revision = renderer.contentRevision();
      light = frame?.quality === 'light';
      if (renderer !== seenRenderer || revision !== seenRevision) {
        // A local edit (contentChanges): only the tiles over its boxes go stale, the others stay current.
        const currentLight = renderer.lighting();
        const sameEncoding = !rootLight || (currentLight?.heightMin === rootLight.heightMin && currentLight.heightSpan === rootLight.heightSpan && currentLight.mode === rootLight.mode);
        const changes = sameEncoding && renderer === seenRenderer && revision > seenRevision ? renderer.contentChanges?.(seenRevision) : undefined;
        seenRenderer = renderer;
        seenRevision = revision;
        if (changes) {
          staleIn(changes);
          if (tiles.get(0)?.generation === generation) rootRevision = revision;
          lookGeneration = generation;
        } else {
          generation++;
          lookGeneration = generation;
          replacementGeneration = generation;
          tileRevision++;
        }
      }
      cancelMaterialJobs((tier, x, y) => {
        if (tier === 0 || !frame) return true;
        if (frame.camera.tilted) {
          for (let i = 0; i < wantedCount; i++) if (tier === wantedTier[i] && x === wantedX[i] && y === wantedY[i]) return true;
          return false;
        }
        const target = viewTier(frame);
        return (tier === target || tier === target - COVER_TIERS) && inView(frame, tier, x, y, 1);
      });
      stats.materialPending = Number(rootRevision !== seenRevision || tiles.get(0)?.generation !== generation);
      stats.materialFailed = Number(materialFailure === generation);
      if (materialFailure === generation && !tiles.has(0)) return false;
      const started = performance.now();
      const limit = frame?.moving ? MOVING_BAKES : 4;
      // The upload budget is per presented frame, including all its idle slices.
      if (uploadFrame !== frame?.now) {
        uploadFrame = frame?.now;
        uploadedMaterialBytes = 0;
      }
      let baked = 0,
        waiting = 0,
        arrived = false,
        pending = false;
      try {
        // The arrived tiles, in the order they were asked for.
        for (const [key, job] of materialJobs) {
          if (materialFailure === generation) break;
          if (!job.planes) continue;
          if (baked >= limit || performance.now() - started >= budgetMs) {
            pending = true;
            break;
          }
          const t = performance.now(),
            result = upload(s, key, job, job.planes, !!frame?.camera.tilted);
          if (result === 'deferred') {
            pending = true;
            break;
          }
          // No layer can be freed before the next frame marks what it still shows.
          if (result === 'full') break;
          baked++;
          stats.baked++;
          stats.bakeMs = performance.now() - t;
          if (job.tier === 0 || (frame && shown(frame, job.tier, job.x, job.y))) arrived = true;
        }
        for (const job of materialJobs.values()) if (!job.planes) waiting++;
        // Once the root has landed, a GPU-baked revision refines on the GPU; stand-ins show while its programs link.
        // A family whose program fails to link stays on the producer.
        const gpu = tiles.has(0) && materialFailure !== generation ? renderer.groundBake?.() : undefined;
        const readiness = gpu && (baker ??= new GroundBaker(gl)).prepare(gpu.context, gpu.family);
        if (gpu && readiness === 'ready') {
          const result = bakeOnGpu(s, renderer, gpu, frame, started, budgetMs);
          arrived ||= result.arrived;
          pending ||= result.more;
        } else if (gpu && readiness === 'compiling') pending = true;
        else {
          // The producer stays IN_FLIGHT requests ahead of the uploads, whether or not this frame could upload.
          while (materialFailure !== generation && waiting < IN_FLIGHT && nextRequest(frame)) {
            requestMaterial(renderer, foundTier, foundX, foundY);
            waiting++;
          }
        }
        pending ||= waiting > 0;
      } finally {
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame?.target ?? null);
      }
      stats.tiles = tiles.size;
      stats.bytes = s.pages.length ? ROOT_BYTES + (s.pages.length - 1) * pageBytes : 0;
      stats.pending = countPending(frame);
      // Start tilt on a work slice once the root has landed. A compact linking check can poll in later slices.
      if (frame?.camera.tilted || (!frame?.moving && tiles.has(0))) {
        parallelTiltLink ??= !!gl.getExtension('KHR_parallel_shader_compile');
        const heights = options.terrain();
        {
          draped ??= new DrapedGround(gl, drapeTiles);
          if (!draped.prepared(heights)) {
            const ready = !(frame?.moving && !parallelTiltLink) && draped.prepare(heights);
            if (ready && frame?.camera.tilted) options.invalidate();
            pending ||= !ready;
          }
        }
      }
      if (arrived) options.invalidate();
      return pending;
    },

    contextLost(): void {
      cancelMaterialJobs();
      // Its programs, textures and queries died with the context.
      baker = undefined;
      state = undefined;
      sentCount = -1;
      firstTopDraw = true;
      parallelTiltLink = undefined;
      draped?.contextLost();
      wantedCount = 0;
      tileRevision++;
      tiles.clear();
      rootLight = lastMaterialLight = undefined;
      rootRevision = -1;
      shownFrom = 0;
      stats.presentedRevision = -1;
      gridSize = 0;
      seenRenderer = undefined;
      seenRevision = NaN;
    },

    stats(): LiveLayerStats {
      return stats;
    },

    dispose(): void {
      if (!gl.isContextLost()) draped?.dispose();
      draped = undefined;
      release();
      gridSize = 0;
    },
  };
}
