/**
 * Live ground (contract.ts): the terrain material baked into world-space tiles and drawn as textured quads,
 * instead of the procedural material re-evaluated per pixel on every redraw.
 *
 * Pyramid in map metres: square tiles of TILE device pixels; tier k has 2^k x 2^k tiles over the map, density
 * TILE * 2^k / mapSize device pixels per metre (tier 0 covers the map with one tile). A frame wants the coarsest tier
 * whose density is at least `view.scale * dpr` (tiles minified by less than 2, never magnified), clamped to the tier of
 * the 2D zoom limit (MAX_SCALE). A tile not baked yet is replaced by the matching sub-rectangle of its nearest baked
 * ancestor; tiers 0..COARSE_TIERS-1 are baked first and never evicted, so once tier 0 exists there is no hole.
 *
 * Material producers supply upload-ready planes with a sampling gutter. Both projections use the same light
 * uniforms and tile coordinates. The root has its own small array page so a coarse frame needs no fine residency.
 *
 * Other materials: the renderer (TerrainGl/TerrainGpu.renderWorldTile, another context) draws the tile with a GUTTER of extra
 * pixels on every side (the painted water, the bank widths and the crown-foot test read neighbours in screen space:
 * without the gutter they would clamp at every tile edge); its canvas is uploaded in the same task into a staging
 * texture (texSubImage2D: Chrome's GPU-to-GPU path for canvas sources exists for 2D targets only, a 3D upload reads
 * the canvas back on the CPU) and the inner TILE x TILE square is copied into a layer of a TEXTURE_2D_ARRAY page
 * (copyTexSubImage3D, GPU only). One instanced draw per page and pass (opaque, fading) draws the frame.
 *
 * Filtering: LINEAR without mipmaps. A tile shown at its own tier is minified by less than 2, where bilinear taps
 * still cover the footprint (at 2:1 they average the 2x2 texels under the pixel) and the material itself fades its
 * detail below 2 to 4 pixels; mipmaps would have to be regenerated for the whole array page at each bake. Only a view
 * zoomed out until the map is smaller than TILE device pixels minifies tier 0 further.
 *
 * Seams: tile quads share their edges exactly (both computed from the same world coordinate); each tile is its own
 * array layer, sampled with CLAMP_TO_EDGE, so no texel of a neighbour bleeds in; the material is a function of world
 * position, so both sides of an edge agree.
 *
 * A tilted camera (frame.camera.tilted) sees the same tiles draped on the relief: the layer hands that frame to its
 * draped ground (render/world/drapedGround.ts), which reads the tiles through `DrapeTiles` and names the ones its
 * squares want; those are then what the layer bakes first. The same terrain shows the map drape of the frame over
 * them (`LiveFrame.drape`: water, cartography, town plan), whose tiles the compositor bakes.
 *
 * Light quality requests half the linear pixel density (one tier coarser), warms only tiers 0..1 and never
 * prefetches a finer tier: roughly a quarter of visible tile bakes/instances, five warm tiles instead of 21.
 * One unit although long: the pyramid, its baking order, its eviction and both ways of showing it share the one
 * table of tiles.
 */
import type { GroundTileRenderer, LiveFrame, LiveGroundOptions, LiveLayer, LiveLayerStats, MaterialGroundTiles } from './contract';
import { TREE_PAINT_PAGES, type TreePaintSource } from '../world/treePaint';
import { MAX_SCALE, type Rect4 } from '../view';
import { GROUND_PAGE_LAYERS as LAYERS, type DrapeTile, type DrapeTiles } from '../world/contract';
import { DrapedGround } from '../world/drapedGround';
import { findTile, tileKey } from '../world/tilePyramid';
import { GroundDiagnostics, layerDiagnosticsEnabled } from './layerDiagnostics';
import { MATERIAL_LAYOUT_VERSION, MATERIAL_ROOT_PIXELS, MATERIAL_TILE_GUTTER, MATERIAL_TILE_PIXELS } from './contract';
import type { ConstantMaterialPlane, MaterialTilePlanes, MaterialTileSource } from './contract';
import { noteMaterialLightLink, MATERIAL_CAVE_LAMPS_GLSL, MATERIAL_LIGHT_GLSL, materialLightUniforms, type MaterialLight } from './materialLight';

/** Device pixels of a baked tile. */
const TILE = MATERIAL_TILE_PIXELS;
const ROOT_BYTES = (MATERIAL_ROOT_PIXELS + 2 * MATERIAL_TILE_GUTTER) ** 2 * 4 * 3;
const MATERIAL_UPLOAD_BYTES = (TILE + 2 * MATERIAL_TILE_GUTTER) ** 2 * 4 * 3;
/** Extra device pixels rendered around a tile and dropped at the copy. */
const GUTTER = 32;
const RENDER = TILE + 2 * GUTTER;
/** Tiles per TEXTURE_2D_ARRAY page (16 MiB). */
const TILE_BYTES = TILE * TILE * 4;
const PAGE_BYTES = TILE_BYTES * LAYERS;
/** At most 512 MiB whatever the budget: bounds the draws of a frame (one per page and pass). */
const MAX_PAGES = 32;
/** Tiers 0..2 (the map at 512, 1024 and 2048 pixels, 21 tiles): baked first, never evicted. */
const COARSE_TIERS = 3;
const MAX_TIER = 20;
const FADE_MS = 120;
/** Items of one kind (opaque, fading) per frame; a 8K view at the worst minification needs about 650. */
const MAX_ITEMS = 2048;
/** Floats per item and per instance: destination rectangle (world metres), source rectangle (uv), layer, alpha. */
const FLOATS = 10;
/** A renderer that cannot draw (programs linking) is asked again after this delay. */
const RETRY_MS = 100;
/** Tiles a tilted frame may ask for: one per square it draws at most. */
const MAX_WANTED = 1024;
/** After a look switch the layer is not ready (the page keeps its last picture) until tier 0 of the new look is baked,
 * at most this long: a renderer that cannot draw the new look yet then lets the old tiles show. */
const LOOK_HOLD_MS = 1500;
/** A moving view bakes first the stretch it will uncover in this time: at a brisk drag (800 CSS px/s) about one tile
 * (256 to 512 device pixels) ahead of its leading edge. */
const LEAD_S = 0.4;
/** Two frames further apart than this are not one motion: no velocity is read from them. */
const MOTION_GAP_S = 0.12;
/** Tiles baked after a moving frame (each costs about 0.4 ms of CPU and a 576 px square of the ground shader on the
 * GPU, a fraction of the whole view the display without tiles drew every frame); the work budget stops it sooner. */
const MOVING_BAKES = 3;

const vertexSource = (material: boolean) => `#version 300 es
layout(location=0) in vec4 aDst;
layout(location=1) in vec4 aSrc;
layout(location=2) in vec2 aLayerAlpha;
uniform vec2 uSize;
// World position of the frame's top-left pixel (xy, with the remainder float32 drops in zw) and device pixels per metre:
// the instances stay in world metres, a moving view changes these two uniforms only.
uniform vec4 uOrigin; uniform vec2 uScale;
out vec3 vUv; out float vAlpha;
${material ? 'flat out float vPerMetre; out vec2 vWorld;' : ''}
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 world = mix(aDst.xy, aDst.zw, c);
  vec2 p = ((world - uOrigin.xy) - uOrigin.zw) * uScale;
  vUv = vec3(mix(aSrc.xy, aSrc.zw, c), aLayerAlpha.x); vAlpha = aLayerAlpha.y;
  ${material ? 'vPerMetre = (aSrc.z - aSrc.x) / (aDst.z - aDst.x); vWorld = world;' : ''}
  gl_Position = vec4(p.x / uSize.x * 2.0 - 1.0, 1.0 - p.y / uSize.y * 2.0, 0.0, 1.0);
}`;
const fragmentSource = (material: boolean) => `#version 300 es
precision highp float; precision highp sampler2DArray;
uniform sampler2DArray uTiles;
in vec3 vUv; in float vAlpha;
out vec4 outColor;
${material ? `flat in float vPerMetre; in vec2 vWorld; ${MATERIAL_LIGHT_GLSL}${MATERIAL_CAVE_LAMPS_GLSL}` : ''}
void main() { outColor = vec4(${material ? 'lightCavernTowns(lightMaterial(vUv, vPerMetre, vec3(0., 0., 1.)), vWorld)' : 'texture(uTiles, vUv).rgb'} * vAlpha, vAlpha); }`;

interface Tile {
  tier: number;
  ix: number;
  iy: number;
  slot: number;
  generation: number;
  crowns: boolean;
  constantPlanes?: number;
  source?: MaterialTileSource;
  shownAt: number;
  used: number;
}
// The top view groups instances by page before expanding this mask into the layer attribute.
const instanceSlot = (tile: Tile): number => tile.slot + (tile.constantPlanes ?? 0) / 8;

type MaterialPlane = Uint8Array | ConstantMaterialPlane;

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
  staging?: WebGLTexture;
  stagingFbo?: WebGLFramebuffer;
  lightUniforms?: ReturnType<typeof materialLightUniforms>;
  pages: WebGLTexture[];
  crownPages: Map<number, WebGLTexture>;
  free: number[];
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

export function createLiveGroundLayer(gl: WebGL2RenderingContext, options: LiveGroundOptions): LiveLayer & { treePaint: TreePaintSource; covers(tilted: boolean): boolean } {
  const material = options.material === true;
  const pinnedTiers = material ? 1 : COARSE_TIERS;
  const pageBytes = material ? MATERIAL_UPLOAD_BYTES * LAYERS : PAGE_BYTES;
  let state: GlState | undefined;
  /** Baked tiles only (slot >= 0), by tileKey. */
  const tiles = new Map<number, Tile>();
  /** Map side the pyramid was built for; tiles are dropped when it changes. */
  let gridSize = 0;
  /** Content generation: a tile whose generation differs is stale (shown until re-baked). */
  let generation = 0;
  /** First generation of the current look (`lookChanged`), and when it began. Once tier 0 holds the current look, no
   * tile of an older look is drawn: a missing or older tile shows its nearest ancestor of this look instead. */
  let lookGeneration = 0,
    lookAt = -Infinity;
  /** Tiles below this generation are not drawn (set per frame: the current look's once its tier 0 is baked). */
  let shownFrom = 0;
  let rootLight: MaterialLight | undefined;
  let rootRevision = -1;
  let lastMaterialLight: MaterialLight | undefined;
  let seenRenderer: GroundTileRenderer | undefined,
    seenRevision = NaN;
  let blockedUntil = 0;
  const materialJobs = new Map<number, { generation: number; tier: number; x: number; y: number; abort: AbortController; planes?: readonly MaterialPlane[]; bytes: number; light: MaterialLight; source?: MaterialTileSource }>();
  let uploadFrame: number | undefined,
    uploadedMaterialBytes = 0;
  let materialFailure = -1;
  let presentedMaterial = -1;
  let refinedMaterial = -1;
  let firstTopDraw = true;
  let treeMaterials = false;
  const pagesFor = (quality: 'full' | 'light'): number => {
    const planes = treeMaterials ? 3 : 1;
    // Retain enough draped patches at low pitch; the full forest cache stays under 512 MiB.
    const bytes = options.budgetBytes ?? Math.min(512, (quality === 'light' ? 96 : 192) * (material ? 3 : planes)) * 1048576;
    const limit = material ? MAX_PAGES - 1 : options.treeMaterials ? Math.floor((512 * 1048576) / (3 * PAGE_BYTES)) : MAX_PAGES;
    return Math.max(material ? 1 : 2, Math.min(limit, Math.floor((bytes - (material ? ROOT_BYTES : 0)) / (planes * pageBytes))));
  };
  let maxPages = pagesFor('full');
  let light = false;
  /** Draw counter: tiles drawn by the last frame (`used === stamp`) are never evicted. */
  let stamp = 0;
  let paperCss = '',
    paper: [number, number, number] = [1, 1, 1];
  const opaqueItems = new Float32Array(MAX_ITEMS * FLOATS),
    fadeItems = new Float32Array(MAX_ITEMS * FLOATS);
  let opaqueCount = 0,
    fadeCount = 0;
  const instanceData = new Float32Array(MAX_ITEMS * 2 * FLOATS);
  /** The instances the buffer holds (`sentCount` of them; -1: none): it is written again only when they change, that
   * is when the set of tiles drawn changes or one fades in, never for a view that only moves. */
  const sent = new Float32Array(MAX_ITEMS * 2 * FLOATS);
  let sentCount = -1;
  /** Per draw: page, first instance, count. */
  const ranges = new Int32Array(2 * MAX_PAGES * 3);
  /** `patches`: squares of the terrain mesh in the last tilted frame; `patchUploads`: lists of squares sent to the GPU;
   * optional coarse-tile probes are owned by layerDiagnostics.ts. */
  const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, tiles: 0, bytes: 0, pending: 0, bakeMs: 0, baked: 0, tier: 0, patches: 0, patchUploads: 0, fading: 0 };
  const diagnostics = layerDiagnosticsEnabled() ? new GroundDiagnostics(stats) : undefined;
  /** The tiles the last tilted frame wanted and did not find fresh, with the depth of the square that wants each. */
  const wantedTier = new Uint8Array(MAX_WANTED),
    wantedX = new Int32Array(MAX_WANTED),
    wantedY = new Int32Array(MAX_WANTED),
    wantedDepth = new Float32Array(MAX_WANTED);
  let wantedCount = 0;
  /** Bumped whenever a tile is baked, dropped or made stale (DrapeTiles.revision). */
  let tileRevision = 0,
    paintIndexRevision = -1;
  let paintTiers: number[] = [];
  // Scan result of nextBake.
  let foundTier = 0,
    foundX = 0,
    foundY = 0;

  const density0 = (): number => TILE / gridSize;
  const finestTier = (dpr: number): number => Math.max(0, Math.min(MAX_TIER, Math.ceil(Math.log2((MAX_SCALE * dpr) / density0()) - 1e-9)));
  /** Coarsest tier whose density is at least the frame's (device pixels per metre). */
  const viewTier = (frame: LiveFrame): number => {
    const max = frame.exportBackground === undefined ? finestTier(frame.dpr) : MAX_TIER;
    const density = frame.view.scale * frame.dpr * (frame.quality === 'light' ? 0.5 : 1);
    if (material && max > 0 && density > MATERIAL_ROOT_PIXELS / gridSize && density <= density0()) return 1;
    return Math.max(0, Math.min(max, Math.ceil(Math.log2(density / density0()) - 1e-9)));
  };

  function ensure(): GlState | undefined {
    if (state) return state;
    if (gl.isContextLost()) return undefined;
    const started = performance.now(),
      vertex = vertexSource(material),
      fragment = fragmentSource(material),
      program = compile(gl, vertex, fragment);
    if (material) noteMaterialLightLink('top', started, vertex, fragment);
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
    let staging: WebGLTexture | undefined, stagingFbo: WebGLFramebuffer | undefined;
    if (!material) {
      staging = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, staging);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, RENDER, RENDER);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindTexture(gl.TEXTURE_2D, null);
      stagingFbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, stagingFbo);
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, staging, 0);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    }
    sentCount = -1;
    state = {
      program,
      uSize: gl.getUniformLocation(program, 'uSize'),
      uOrigin: gl.getUniformLocation(program, 'uOrigin'),
      uScale: gl.getUniformLocation(program, 'uScale'),
      uTiles: gl.getUniformLocation(program, 'uTiles'),
      vao,
      instances,
      staging,
      stagingFbo,
      lightUniforms: material ? materialLightUniforms(gl, program) : undefined,
      pages: [],
      crownPages: new Map(),
      free: [],
    };
    return state;
  }

  function release(): void {
    cancelMaterialJobs();
    if (state && !gl.isContextLost()) {
      gl.deleteProgram(state.program);
      gl.deleteVertexArray(state.vao);
      gl.deleteBuffer(state.instances);
      if (state.staging) gl.deleteTexture(state.staging);
      if (state.stagingFbo) gl.deleteFramebuffer(state.stagingFbo);
      for (const page of state.crownPages.values()) gl.deleteTexture(page);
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
      for (let slot = state.pages.length * LAYERS - 1; slot >= (material ? LAYERS : 0); slot--) state.free.push(slot);
    }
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
    if (material && tier === 0) {
      if (!s.pages.length) addPage(s, MATERIAL_ROOT_PIXELS + 2 * MATERIAL_TILE_GUTTER, 3);
      return 0;
    }
    const free = s.free.pop();
    if (free !== undefined) return free;
    if (s.pages.length < maxPages + (material ? 1 : 0)) {
      const first = s.pages.length * LAYERS;
      addPage(s, TILE + (material ? 2 * MATERIAL_TILE_GUTTER : 0), (material ? 3 : 1) * LAYERS);
      for (let slot = first + LAYERS - 1; slot > first; slot--) s.free.push(slot);
      return first;
    }
    let victim: Tile | undefined,
      victimKey = 0;
    for (const [key, tile] of tiles) {
      if (tile.tier < pinnedTiers || tile.used >= stamp) continue;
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

  function hasBakedAncestor(tier: number, ix: number, iy: number): boolean {
    for (let a = tier - 1; a >= 0; a--) if (tiles.has(tileKey(a, ix >> (tier - a), iy >> (tier - a)))) return true;
    return false;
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
        pad = material ? (MATERIAL_TILE_GUTTER * ts) / (tile.tier ? TILE : MATERIAL_ROOT_PIXELS) : ((GUTTER + 16) * ts) / TILE,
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
    else if (!material) shownFrom = -1;
  }
  const drawable = (tile: Tile): boolean => tile.generation >= shownFrom && (!treeMaterials || tile.crowns || gridSize / (2 ** tile.tier * TILE) >= 32);

  /** The tile needing a bake nearest to (cx, cy) (distance from its centre: the picture refines from the centre of the
   * view outwards, in rings, never in rows or columns), within the world rectangle grown by `pad` tiles. */
  function scan(tier: number, minX: number, minY: number, maxX: number, maxY: number, cx: number, cy: number, pad: number, skipQueued = false): boolean {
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
        if (d < best && needs(tier, ix, iy) && !(skipQueued && materialJobs.has(tileKey(tier, ix, iy)))) {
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

  /** The view's centre in the last top-view frame, its time, and the velocity of a moving view (metres per second). */
  let lastCx = NaN,
    lastCy = NaN,
    lastAt = 0,
    velX = 0,
    velY = 0;
  function track(frame: LiveFrame): void {
    const dt = (frame.now - lastAt) / 1000;
    if (!frame.moving) velX = velY = 0;
    else if (dt > 0 && dt < MOTION_GAP_S && Number.isFinite(lastCx)) {
      velX = velX * 0.5 + ((frame.view.cx - lastCx) / dt) * 0.5;
      velY = velY * 0.5 + ((frame.view.cy - lastCy) / dt) * 0.5;
    }
    lastCx = frame.view.cx;
    lastCy = frame.view.cy;
    lastAt = frame.now;
  }

  /** The next tile to bake, in priority order: tier 0 (one tile: no hole after it), the view at the wanted tier centre
   * outwards (what the user looks at; thin rivers and paths are under a pixel in the coarse tiers; a moving view from
   * where it is going), the other coarse
   * tiers, a ring of one tile around the view, the view one tier finer, then one tier coarser. */
  function nextBake(frame: LiveFrame | undefined, skipQueued = false): boolean {
    if (needs(0, 0, 0)) {
      if (skipQueued && materialJobs.has(0)) return false;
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
        if (skipQueued && materialJobs.has(tileKey(tier, x, y))) continue;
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
      // A moving view first bakes where it is going: the view and the stretch it will uncover in the next LEAD_S,
      // nearest first to where it will then be centred (the leading edge before the trailing one).
      const ax = frame.moving ? velX * LEAD_S : 0,
        ay = frame.moving ? velY * LEAD_S : 0;
      if (material) return scan(k, minX, minY, maxX, maxY, cx, cy, 0, skipQueued);
      if (scan(k, Math.min(minX, minX + ax), Math.min(minY, minY + ay), Math.max(maxX, maxX + ax), Math.max(maxY, maxY + ay), cx + ax, cy + ay, 0)) return true;
    }
    if (material || (frame?.refineAtRest === false && !frame.moving)) return false;
    const coarse = Math.min(frame?.quality === 'light' ? 1 : COARSE_TIERS - 1, frame ? finestTier(frame.dpr) : COARSE_TIERS - 1);
    for (let tier = 1; tier <= coarse; tier++) {
      const n = 2 ** tier;
      for (let iy = 0; iy < n; iy++)
        for (let ix = 0; ix < n; ix++)
          if (needs(tier, ix, iy)) {
            foundTier = tier;
            foundX = ix;
            foundY = iy;
            return true;
          }
    }
    if (!frame || tilted) return false;
    return scan(k, minX, minY, maxX, maxY, cx, cy, 1) || (frame.quality !== 'light' && k + 1 <= finestTier(frame.dpr) && scan(k + 1, minX, minY, maxX, maxY, cx, cy, 0)) || (k > 0 && scan(k - 1, minX, minY, maxX, maxY, cx, cy, 0));
  }

  /** Visible tiles of the wanted tier and coarse tiles still to bake (stats only). */
  function countPending(frame: LiveFrame | undefined): number {
    let count = 0;
    const coarse = material || (frame?.refineAtRest === false && !frame.moving) ? 1 : frame?.quality === 'light' ? 2 : COARSE_TIERS;
    for (let tier = 0; tier < coarse; tier++) {
      const n = 2 ** tier;
      for (let iy = 0; iy < n; iy++) for (let ix = 0; ix < n; ix++) if (needs(tier, ix, iy)) count++;
    }
    if (!frame) return count;
    if (frame.camera.tilted) {
      for (let i = 0; i < wantedCount; i++) if (wantedTier[i] >= coarse && needs(wantedTier[i], wantedX[i], wantedY[i])) count++;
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
    if (k >= coarse) for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) if (needs(k, ix, iy)) count++;
    return count;
  }

  function requestMaterial(renderer: MaterialGroundTiles, tier: number, x: number, y: number): void {
    const key = tileKey(tier, x, y);
    if (materialJobs.has(key)) return;
    const pixels = tier === 0 ? MATERIAL_ROOT_PIXELS : TILE;
    const light = renderer.lighting();
    const job = { generation, tier, x, y, abort: new AbortController(), planes: undefined as readonly MaterialPlane[] | undefined, bytes: 0, light: { ...light }, source: undefined as MaterialTileSource | undefined };
    materialJobs.set(key, job);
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

  /** Renders and uploads one tile. A refused render must not cost an eviction. */
  function bake(s: GlState, renderer: GroundTileRenderer, tier: number, ix: number, iy: number, uploadBudget: number): 'ok' | 'waiting' | 'deferred' | 'blocked' | 'full' {
    const key = tileKey(tier, ix, iy),
      existing = tiles.get(key);
    if ('materialTile' in renderer) {
      requestMaterial(renderer, tier, ix, iy);
      const job = materialJobs.get(key)!;
      if (!job.planes) return 'waiting';
      const root = tier === 0;
      if (!root && uploadedMaterialBytes + job.bytes > uploadBudget) return 'deferred';
      const slot = existing?.slot ?? allocate(s, tier);
      if (slot < 0) return 'full';
      const side = (root ? MATERIAL_ROOT_PIXELS : TILE) + 2 * MATERIAL_TILE_GUTTER;
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, s.pages[Math.floor(slot / LAYERS)]);
      let constants = 0;
      for (const [plane, data] of job.planes.entries()) {
        const size = data instanceof Uint8Array ? side : 1;
        if (size === 1) constants |= 1 << plane;
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, (slot % LAYERS) + plane * (root ? 1 : LAYERS), size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, data instanceof Uint8Array ? data : Uint8Array.from(data));
      }
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      materialJobs.delete(key);
      storeTile(key, existing, tier, ix, iy, slot, false, constants, job.source);
      if (root) {
        rootLight = job.light;
        rootRevision = seenRevision;
        performance.mark('material:root-upload');
      } else uploadedMaterialBytes += job.bytes;
      return 'ok';
    }
    const ts = gridSize / 2 ** tier,
      g = (GUTTER * ts) / TILE,
      x = ix * ts,
      y = iy * ts;
    const box: Rect4 = { minX: x - g, minY: y - g, maxX: x + ts + g, maxY: y + ts + g };
    const crowns = treeMaterials && ts / TILE < 32;
    const source = renderer.renderWorldTile(box, RENDER);
    if (!source || (source as HTMLCanvasElement).width !== RENDER || (source as HTMLCanvasElement).height !== RENDER) return 'blocked';
    const slot = existing ? existing.slot : allocate(s, tier);
    if (slot < 0) return 'full';
    const copy = (pixels: TexImageSource, plane: number): void => {
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, s.staging!);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.stagingFbo!);
      const page = Math.floor(slot / LAYERS);
      let texture = s.pages[page];
      if (plane > 0) {
        const held = s.crownPages.get(page);
        if (held) texture = held;
        else {
          texture = gl.createTexture()!;
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
          gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, TILE, TILE, 2 * LAYERS);
          gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          s.crownPages.set(page, texture);
        }
      }
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
      gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, (slot % LAYERS) + (plane === 2 ? LAYERS : 0), GUTTER, GUTTER, TILE, TILE);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    };
    copy(source, 0);
    if (crowns) {
      for (const mode of ['floor', 'keys'] as const) {
        const extra = renderer.renderWorldTile(box, RENDER, mode);
        if (!extra) {
          tiles.delete(key);
          s.free.push(slot);
          return 'blocked';
        }
        copy(extra, mode === 'floor' ? 1 : 2);
      }
    }
    storeTile(key, existing, tier, ix, iy, slot, crowns);
    return 'ok';
  }

  function storeTile(key: number, existing: Tile | undefined, tier: number, ix: number, iy: number, slot: number, crowns: boolean, constantPlanes?: number, source?: MaterialTileSource): void {
    if (existing) {
      // Replaced in place: no fade over its stale self; a tile of another look was not drawn, it fades in over its ancestor.
      if (existing.generation < lookGeneration) existing.shownAt = !material && tier > 0 ? performance.now() : -Infinity;
      existing.generation = generation;
      existing.crowns = crowns;
      existing.constantPlanes = constantPlanes;
      existing.source = source;
    } else tiles.set(key, { tier, ix, iy, slot, generation, crowns, constantPlanes, source, used: stamp, shownAt: !material && hasBakedAncestor(tier, ix, iy) ? performance.now() : -Infinity });
    tileRevision++;
  }

  function noteMaterialFrame(frame: LiveFrame, draws: number): void {
    if (!material) return;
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

  /** The tile is shown by the frame (directly or as an ancestor of a shown tile). */
  function shown(frame: LiveFrame, tier: number, ix: number, iy: number): boolean {
    // A tilted frame is selected again for any new tile (DrapeTiles.revision).
    if (frame.camera.tilted) return true;
    if (tier > viewTier(frame)) return false;
    const [sx, sy, tx, ty] = frame.worldToPixel,
      ts = gridSize / 2 ** tier;
    return ix * ts * sx + tx < frame.width && (ix + 1) * ts * sx + tx > 0 && iy * ts * sy + ty < frame.height && (iy + 1) * ts * sy + ty > 0;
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
    if (material) stats.materialMemoryTiles = stats.materialDiskTiles = stats.materialProducerTiles = 0;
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
      out.crowns = tile.crowns;
      return true;
    },
    pageCount: () => state?.pages.length ?? 0,
    page: index => state!.pages[index],
    crownPage: index => state!.crownPages.get(index),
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
    if (!material) return undefined;
    const renderer = options.renderer();
    if (renderer && 'lighting' in renderer) lastMaterialLight = renderer.lighting();
    const current = lastMaterialLight ?? rootLight;
    if (!rootLight || !current) return current;
    // Keep the installed encoding and presentation mode while displaying a previous root.
    const active = renderer === seenRenderer && renderer?.contentRevision() === rootRevision && tiles.get(0)?.generation === generation;
    if (active && current.heightMin === rootLight.heightMin && current.heightSpan === rootLight.heightSpan) return current;
    const { mode, townGlow } = active ? current : rootLight;
    return { ...current, heightMin: rootLight.heightMin, heightSpan: rootLight.heightSpan, mode, townGlow };
  }

  /** Tier 0 covers the map. A tilt also needs the prepared relief mesh. */
  const covers = (tilted: boolean): boolean => !!state && gridSize > 0 && options.mapSize() === gridSize && tiles.has(0) && (lookBaked() || performance.now() - lookAt > LOOK_HOLD_MS) && (!tilted || draped?.prepared(options.terrain()) === true);

  return {
    name: 'ground',
    covers,
    materialLight,
    treePaint: {
      revision: () => tileRevision,
      locate(x, y, radius, pages, target, offset) {
        if (!treeMaterials || !state || !gridSize) return false;
        // Select the finest resident current tile at the root; never read back the GPU or request a bake.
        if (paintIndexRevision !== tileRevision) {
          const current = new Set<number>();
          for (const tile of tiles.values()) if (tile.crowns && tile.generation === generation) current.add(tile.tier);
          paintTiers = [...current].sort((a, b) => b - a);
          paintIndexRevision = tileRevision;
        }
        for (const tier of paintTiers) {
          const scale = 2 ** tier / gridSize,
            u = x * scale,
            v = y * scale;
          const ix = Math.floor(u),
            iy = Math.floor(v),
            tile = tiles.get(tileKey(tier, ix, iy));
          if (!tile?.crowns || tile.generation !== generation) continue;
          const page = Math.floor(tile.slot / LAYERS),
            colour = state.pages[page],
            crowns = state.crownPages.get(page);
          if (!crowns) continue;
          let index = pages.findIndex(p => p.colour === colour);
          if (index < 0) {
            if (pages.length === TREE_PAINT_PAGES) continue;
            index = pages.push({ colour, crowns }) - 1;
          }
          target[offset] = Math.min(TILE - 1, Math.floor((u - ix) * TILE));
          target[offset + 1] = Math.min(TILE - 1, Math.floor((v - iy) * TILE));
          const radiusTexels = Math.min(TILE, Math.ceil(radius * scale * TILE));
          target[offset + 2] = (radiusTexels * TREE_PAINT_PAGES + index) * LAYERS + (tile.slot % LAYERS);
          return true;
        }
        return false;
      },
    },
    tilts: true,

    ready(frame: LiveFrame): boolean {
      return frame.width > 0 && covers(frame.camera.tilted);
    },

    /** The tiles are the ground: a finer tile that arrives refines this picture, no other renderer replaces it. */
    restExact: () => true,

    draw(frame: LiveFrame): void {
      const s = state;
      if (!s) return;
      const started = performance.now();
      const lighting = frame.materialLight ?? materialLight();
      light = frame.quality === 'light';
      if (frame.camera.tilted) {
        if (!draped) return;
        draped.draw(frame, options.terrain(), paperRgb(), options.cave?.(), options.night?.(), options.treeSelection?.(frame)?.image(), lighting);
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
      track(frame);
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
      fadeCount = 0;
      let fading = false;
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
              pushAncestor(k, ix, iy, wx0, wy0, wx1, wy1);
              continue;
            }
            markDrawn(tile);
            const alpha = Math.min(1, (frame.now - tile.shownAt) / FADE_MS);
            if (alpha < 1 && pushAncestor(k, ix, iy, wx0, wy0, wx1, wy1)) {
              fading = true;
              if (fadeCount < MAX_ITEMS) pushItem(fadeItems, fadeCount++, wx0, wy0, wx1, wy1, 0, 0, 1, 1, instanceSlot(tile), alpha);
            } else if (opaqueCount < MAX_ITEMS) pushItem(opaqueItems, opaqueCount++, wx0, wy0, wx1, wy1, 0, 0, 1, 1, instanceSlot(tile), 1);
          }
        }
      }
      // Instances grouped by page: opaque items first, fading ones over them.
      let used = 0,
        draws = 0;
      for (let pass = 0; pass < 2; pass++) {
        const items = pass ? fadeItems : opaqueItems,
          count = pass ? fadeCount : opaqueCount;
        for (let page = 0; page < s.pages.length; page++) {
          const first = used;
          for (let i = 0; i < count; i++) {
            const o = i * FLOATS,
              slot = items[o + 8];
            if (Math.floor(slot / LAYERS) !== page) continue;
            const d = used * FLOATS;
            for (let c = 0; c < 8; c++) instanceData[d + c] = items[o + c];
            instanceData[d + 8] = Math.floor(slot) - page * LAYERS + (slot % 1) * 8 * LAYERS;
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
      if (draws) {
        const first = material && firstTopDraw ? performance.now() : 0;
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
        // Premultiplied source-over (resetLiveState): opaque tiles replace, fading ones blend over their ancestor.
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
        if (material && firstTopDraw) {
          firstTopDraw = false;
          performance.mark('material:first-draw-top', { detail: { cpuMs: performance.now() - first } });
        }
      }
      diagnostics?.topFrame(frame.now);
      noteMaterialFrame(frame, draws);
      stats.drawCalls = draws;
      stats.triangles = used * 2;
      stats.tier = k;
      // Tiles still fading in over their ancestors: this frame is not the final picture of the view.
      stats.fading = fading ? 1 : 0;
      stats.ms = performance.now() - started;
      if (fading) options.invalidate();
    },

    work(budgetMs: number, frame: LiveFrame | undefined): boolean {
      if (gl.isContextLost()) return false;
      const size = options.mapSize();
      if (!(size > 0)) return false;
      const s = ensure();
      if (!s) return false;
      if (size !== gridSize) resetTiles(size);
      // A tilted frame shows up to 134 tiles of several tiers (tests/world.drapeBudget.test.ts) whatever the quality:
      // the light budget (96 tiles) would evict, as the camera moves, tiles a few frames from being shown again.
      if (frame) maxPages = pagesFor(frame.camera.tilted ? 'full' : frame.quality);
      const renderer = options.renderer();
      if (!renderer) return false;
      const revision = renderer.contentRevision();
      light = frame?.quality === 'light';
      const crowns = !material && (options.treeMaterials?.() ?? false);
      if (renderer !== seenRenderer || revision !== seenRevision || crowns !== treeMaterials) {
        // A local edit (contentChanges): only the tiles over its boxes go stale, the others stay current.
        const currentLight = 'lighting' in renderer ? renderer.lighting() : undefined;
        const sameEncoding = !rootLight || (currentLight?.heightMin === rootLight.heightMin && currentLight.heightSpan === rootLight.heightSpan && currentLight.mode === rootLight.mode);
        const changes = sameEncoding && crowns === treeMaterials && renderer === seenRenderer && revision > seenRevision ? renderer.contentChanges?.(seenRevision) : undefined;
        treeMaterials = crowns;
        seenRenderer = renderer;
        seenRevision = revision;
        if (changes) {
          staleIn(changes);
          if (material && tiles.get(0)?.generation === generation) rootRevision = revision;
          if (material) lookGeneration = generation;
        } else {
          generation++;
          if (material) lookGeneration = generation;
          tileRevision++;
        }
      }
      if (material)
        cancelMaterialJobs((tier, x, y) => {
          if (tier === 0 || !frame) return true;
          if (frame.camera.tilted) {
            for (let i = 0; i < wantedCount; i++) if (tier === wantedTier[i] && x === wantedX[i] && y === wantedY[i]) return true;
            return false;
          }
          const targetTier = viewTier(frame);
          return tier === targetTier && shown(frame, tier, x, y);
        });
      stats.materialPending = material ? Number(rootRevision !== seenRevision || tiles.get(0)?.generation !== generation) : 0;
      stats.materialFailed = material ? Number(materialFailure === generation) : 0;
      if (materialFailure === generation && !tiles.has(0)) return false;
      const started = performance.now();
      if (started < blockedUntil) return true;
      const limit = frame?.moving ? MOVING_BAKES : 4;
      // The resident pyramid covers a gesture while the producer works ahead. At rest allow one
      // padded three-plane tile's worth of uploads per presented frame, including all its idle slices.
      if (uploadFrame !== frame?.now) {
        uploadFrame = frame?.now;
        uploadedMaterialBytes = 0;
      }
      const uploadBudget = frame?.moving ? 0 : MATERIAL_UPLOAD_BYTES;
      let baked = 0,
        arrived = false,
        pending = false;
      try {
        while (materialFailure !== generation && nextBake(frame)) {
          if (baked >= limit || performance.now() - started >= budgetMs) {
            pending = true;
            break;
          }
          const t = performance.now(),
            result = bake(s, renderer, foundTier, foundX, foundY, uploadBudget);
          if (result === 'waiting') {
            // Have the next visible job waiting in the producer's lane while this tile bakes.
            if ('materialTile' in renderer && materialJobs.size < 2 && nextBake(frame, true)) requestMaterial(renderer, foundTier, foundX, foundY);
            pending = true;
            break;
          }
          if (result === 'deferred') {
            pending = true;
            break;
          }
          if (result === 'blocked') {
            blockedUntil = performance.now() + RETRY_MS;
            pending = true;
            break;
          }
          // No layer can be freed before the next frame marks what it still shows.
          if (result === 'full') break;
          baked++;
          stats.baked++;
          stats.bakeMs = performance.now() - t;
          if (foundTier === 0 || (frame && shown(frame, foundTier, foundX, foundY))) arrived = true;
        }
      } finally {
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame?.target ?? null);
      }
      stats.tiles = tiles.size;
      stats.bytes = material && s.pages.length ? ROOT_BYTES + (s.pages.length - 1) * pageBytes : s.pages.length * pageBytes + s.crownPages.size * 2 * PAGE_BYTES;
      stats.pending = countPending(frame);
      // Start tilt on a work slice once the root has landed. A compact linking check can poll in later slices.
      if (frame?.camera.tilted || (!frame?.moving && (material ? tiles.has(0) : frame?.refineAtRest !== false))) {
        parallelTiltLink ??= !!gl.getExtension('KHR_parallel_shader_compile');
        const heights = options.terrain();
        if (heights || frame?.camera.tilted || material) {
          draped ??= new DrapedGround(gl, drapeTiles, material);
          if (!draped.prepared(heights)) {
            const ready = !(material && frame?.moving && !parallelTiltLink) && draped.prepare(heights);
            if (ready && frame?.camera.tilted) options.invalidate();
            pending ||= !ready;
          }
        }
      }
      if (arrived) options.invalidate();
      return pending;
    },

    invalidate(): void {
      if (material) return;
      generation++;
      tileRevision++;
    },

    lookChanged(): void {
      if (material) return;
      generation++;
      tileRevision++;
      lookGeneration = generation;
      lookAt = performance.now();
      // The frame that lets the old tiles show if tier 0 of the new look cannot be baked in time (`ready`).
      setTimeout(options.invalidate, LOOK_HOLD_MS + 1);
    },

    contextLost(): void {
      cancelMaterialJobs();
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
      blockedUntil = 0;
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
