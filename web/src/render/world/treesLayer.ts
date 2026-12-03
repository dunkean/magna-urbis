/** Trees for the tilted world view. A streamed block uploads one instance buffer, shared by all three indexed
 * silhouettes. Camera motion changes the lengths of its nested instance ranges. Each tree is drawn once.
 * Hidden views retain their cache. New map terrain retires all blocks before the next draw. */
import { DetailBudget } from './detailBudget';
import type { LiveFrame, LiveLayerStats, TreeCoverageQuery } from '../live/contract';
import { crownFreeWanted } from '../live/crownMode';
import type { RoofMode } from '../roofMode';
import { TreeDiagnostics, layerDiagnosticsEnabled } from '../live/layerDiagnostics';
import { TREE_LEAFLESS, TREE_STRIDE, clampTreeDistance, treeBiomeKey, treeLimits, treeSeasonUniforms, type TreeInputs, type TreeLimits, type TreeSeason } from '../terrain3dTrees';
import type { TerrainHeights } from './heights';
import type { GroundShape } from './groundShape';
import type { Building3dScene } from '../urbanBuildingGeometry';
import { treeBuildings, type TreeBuildings } from './treesBuildings';
import { TreeContent, treeSamplesMatch, type TreeSamples } from './treesContent';
import { TREES_BLOCK, TREE_SIZE_M, treeBlockSteps, treeCloseShare, treeDrawShare, treeInputsKey, treeSolidShare, type TreeBlock } from './treesBlocks';
import { bareTreeMesh, bareMiddleMesh, bareDistantMesh } from '../../../../rust/bridge/bareTree';
import { TREE_PLAN_ANGLE } from '../../../../rust/bridge/treeOwnership';
import { SATELLITE_TREES, TREE_MESHES, WORLD_TREE_FS, WORLD_TREE_VS, type TreePalette } from './treesShader';
import { TREE_MAX_BLOCKS, TREE_TIERS, treeMemoryBudget, treeTriangleBudget } from './treesRange';
import { TreeCoverage } from './treesVisibility';
import { PAINTED_TREE_FS, PAINTED_TREE_VS } from './paintedTreesShader';
import { SNOW_TOP, type PaintedTreePalette, type PaintedTreePlacement, type TreeAtlas, type TreeYards } from './paintedTrees3d';
import { loadVegetationBillboards, type VegetationBillboardAtlas } from '../ground/modules/vegetationAtlas';
import { VOLUME_LIGHT, ViewVolume, hazeDistance, startVolumeProgram, volumeProgramLinked, uniformsOf, volumeDepth, volumeDepthEnd, volumeFailure, volumesDrawn, type VolumeLayer } from './volumes';

export interface WorldTreesOptions {
  /** The inputs of the near trees of the satellite looks (render/terrain3dTrees.ts TreeInputs, made by v2/display/worldVolumes.ts),
   * without `height` (the trees stand on `terrain`); undefined: no modelled trees (another look, or switched off). A
   * publication triggers local content checks in work slices (TreeContent), without dropping installed blocks. */
  inputs(): Omit<TreeInputs, 'height'> | undefined;
  terrain(): TerrainHeights | undefined;
  /** Identity of the published map terrain. Replacing a map retires its entire forest, even while trees are hidden. */
  terrainSource?(): object | undefined;
  /** Published town footprints; indexed once per scene, queried only while building a tree block. */
  buildings?(): Building3dScene | undefined;
  /** The towns' yard, court, park and square trees the Painted map stands in 3D (paintedTrees3d.ts TreeYards). */
  yardTrees?(): TreeYards | undefined;
  /** Tree distance (m), the 3D view's slider (clampTreeDistance): a horizontal radius around the target. */
  distance(): number;
  /** The "3D trees" switch: off, nothing is drawn or built, and the blocks already built are kept for the next time. */
  shown(): boolean;
  /** The building detail level (low … extra): the trees take the matching tier (treesRange.ts TREE_TIERS). */
  detail?(): RoofMode;
  /** Night ambience: the trees take the night tint. */
  night?(): boolean;
  /** The colours of the look (SATELLITE_TREES when absent): uniforms, so a change of look rebuilds no block. */
  palette?(): TreePalette;
  paintedPalette?(): PaintedTreePalette | undefined;
  /** GPU memory the blocks may use, in bytes. */
  budgetBytes?: number;
  /** Asks for a frame (a wanted block was built). */
  invalidate(): void;
}
export interface WorldTreesLayer extends VolumeLayer {
  /** This view still owes a streamed block or the end of its on-screen fade. */
  pendingPresentation(): boolean;
  /** Where the trees stand drawn: the ground removes its flat crowns only there (contract.ts TreeCoverageQuery). */
  readonly coverage: TreeCoverageQuery;
}

const UNIFORMS = ['uProjection', 'uBlock', 'uRelief', 'uSegments', 'uFacing', 'uTreeUp', 'uTrunk', 'uRepaintLow', 'uRepaintHigh', 'uRepaint', 'eye', 'treeLight', 'fogDistance', 'uNight', 'uFar', 'uSeasonColour', 'uFruitSnow', 'uSnowBand', 'uSnowLut[0]', 'uAppear'] as const;
/** Range (m) of the grass billboards at the high detail tier: grass is only worth its quads near the camera. */
const GRASS_RANGE = 160;
/** A newly installed block fades in over this time (ms), dithered (WORLD_TREE_FS uAppear). */
const APPEAR_MS = 250;
/** The season uniforms of the last inputs drawn: the season is a draw input only (terrain3dTrees.ts treeSeasonUniforms). */
let seasonHeld: { key: string; season: TreeSeason } | undefined;
function seasonOf(inputs: Omit<TreeInputs, 'height'>): TreeSeason {
  const key = JSON.stringify([inputs.season, inputs.renderV2, inputs.climateZone, inputs.calendar, inputs.crownSnow, inputs.climate.temperature, inputs.climate.precipitation]);
  if (seasonHeld?.key !== key) seasonHeld = { key, season: treeSeasonUniforms(inputs) };
  return seasonHeld.season;
}
type Program = { program: WebGLProgram; u: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>; indices: WebGLBuffer; vertices: WebGLBuffer };
// The Painted map's and the Parchment's woods are billboard trees (paintedTreesShader.ts) on the same blocks, ranges and budgets
// as the modelled trees: the side view of each tree's 2D specimen (drawSprites).
const SPRITE_UNIFORMS = ['uProjection', 'uBlock', 'uRelief', 'uFacing', 'eye', 'fogDistance', 'uBillboards', 'uPaper', 'uCrownTints[0]', 'uWood', 'uBareTint', 'uSeason', 'uFall[0]', 'uSpring', 'uSnow[0]', 'uSnowTop', 'uSnowColor', 'uLeafMean', 'uNight', 'uAppear'] as const;
type Sprites = { program: WebGLProgram; u: Record<(typeof SPRITE_UNIFORMS)[number], WebGLUniformLocation | null>; atlases: Map<TreeAtlas, WebGLTexture> };
/** Stale empty blocks remembered at most (their metadata only), beyond what a view can want. */
const EMPTY_SLOTS_KEPT = 2 * TREE_MAX_BLOCKS;
const BRANCH_LEVEL = TREE_MESHES.length;
const meshes = [...TREE_MESHES, bareTreeMesh, bareMiddleMesh, bareDistantMesh];
const MESH_VERTICES = Float32Array.from(meshes.flatMap(mesh => mesh.vertices));
const INDICES = Uint16Array.from(
  meshes.flatMap((mesh, i) => {
    const first = meshes.slice(0, i).reduce((n, earlier) => n + earlier.vertices.length / 4, 0);
    return mesh.indices.map(index => first + index);
  }),
);
const INDEX_OFFSETS = meshes.map((_, i) => meshes.slice(0, i).reduce((n, mesh) => n + mesh.indices.length * Uint16Array.BYTES_PER_ELEMENT, 0));
const TRIANGLES = meshes.map(mesh => mesh.indices.length / 3);

/** Blocks this far (m) outside the frustum are built at rest after the visible ones, so that a pan finds them ready. */
const PREFETCH_M = 1.5 * TREES_BLOCK;

/** Horizontal distance from a point to the block whose north-west corner is (minX, minY). */
const gapSquared = (minX: number, minY: number, x: number, y: number): number => Math.max(minX - x, 0, x - minX - TREES_BLOCK) ** 2 + Math.max(minY - y, 0, y - minY - TREES_BLOCK) ** 2;

interface Slot {
  content: string;
  checked: number;
  /** The footprints its trees keep off (TreeBuildings.blockKey). */
  town: number;
  samples: TreeSamples;
  drawn?: number;
  data: Float32Array;
  roots: Uint32Array;
  eligible: number;
  viewRevision: number;
  inView: boolean;
  range?: { view: number; all: number; solid: number; close: number; demand: number; base: number; detail: number };
  wasVisible: Uint8Array;
  /** Prefix counts of the roots that may stand bare (TREE_LEAFLESS), packed after the others: in a leafless season they
   * draw the branch meshes, otherwise the leafy ones. */
  barePrefix?: Uint32Array;
  /** frame.now when the block was installed over no drawn trees (its fade-in), -Infinity when it replaced drawn ones. */
  installed: number;
  vao?: WebGLVertexArrayObject;
  buffer?: WebGLBuffer;
  count: number;
  bytes: number;
  used: number;
  /** Ground height range of its trees (m, before exaggeration) and its tallest tree. */
  low: number;
  high: number;
  top: number;
  /** Ground under the block centre, used by the streamer's coarse visibility test. */
  centreHeight: number;
  centreRevision: number;

  /** Base instance currently bound in the VAO. */
  first: number;
  radius: number;
}
interface Building {
  key: number;
  content: string;
  steps: Generator<void, TreeBlock>;
  block?: TreeBlock;
}
interface Candidate {
  key: number;
  distance2: number;
  depth: number;
  solidShare: number;
  closeShare: number;
}

function triangleCost(slot: Slot, count: number, lod: number): number {
  const bare = slot.barePrefix?.[count] ?? 0;
  return (count - bare) * TRIANGLES[lod] + bare * TRIANGLES[BRANCH_LEVEL + lod];
}

export function createWorldTreesLayer(gl: WebGL2RenderingContext, options: WorldTreesOptions): WorldTreesLayer {
  let drawFailure: ReturnType<typeof volumeFailure> | undefined;
  const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, instances: 0, bytes: 0 };
  const diagnostics = layerDiagnosticsEnabled() ? new TreeDiagnostics(stats) : undefined;
  const volume = new ViewVolume();
  const coverage = new TreeCoverage();
  const meshSlots = new Map<number, Slot>(),
    spriteSlots = new Map<number, Slot>();
  let slots = meshSlots;
  // On a biome change only the currently drawn stands can bridge the rebuild.
  const replacingBiome = new Set<number>();
  let biome = '',
    lastDraw = -1;
  const candidates: Candidate[] = [],
    byDepth: Candidate[] = [];
  let cursor = 0;
  /** The blocks the view wants (in the frustum, large enough), and those around it built at rest (PREFETCH_M). */
  const wanted = new Set<number>(),
    prefetch: { key: number; distance2: number }[] = [];
  let prefetchCursor = 0;
  /** The detail tier of the building level, and the frame-time factor within its bounds. */
  let tierName: RoofMode | undefined,
    tier = TREE_TIERS.v2,
    detail = new DetailBudget(tier.floor, tier.max, 1);
  /** The plan the coverage answers for: its disc centres, and whether the flat crowns may leave under drawn trees. */
  let coverageRevision = 0,
    crownsAway = false,
    readyRevision = -1,
    readyValue = false;
  const planned = { tx: 0, ty: 0, gx: 0, gy: 0, eye: false };
  // Counts are nested prefixes of one stable order: close trees, all solid trees, then all visible trees.
  const visible: Slot[] = [],
    visibleKey = new Float64Array(TREE_MAX_BLOCKS),
    visibleAll = new Int32Array(TREE_MAX_BLOCKS),
    visibleSolid = new Int32Array(TREE_MAX_BLOCKS),
    visibleClose = new Int32Array(TREE_MAX_BLOCKS);
  let viewRevision = 0;
  let lastPose: readonly number[] = [],
    plannedRelief = -1,
    opacity = 0,
    prepared = false,
    wasStanding = false;
  let packed = new Float32Array(0);
  let visibleCount = 0;
  let tick = 0,
    bytes = 0,
    presentationPending = false;
  let program: Program | undefined;
  /** The program the driver is linking (startVolumeProgram), from the first work slice on. */
  let linking: WebGLProgram | undefined;
  let sprites: Sprites | undefined, spriteLinking: WebGLProgram | undefined;
  const billboards = new Map<TreeAtlas, VegetationBillboardAtlas>(),
    billboardLoads = new Map<TreeAtlas, Promise<void>>();
  /** The program of the current source: sprites for the Painted map, the modelled meshes otherwise. */
  const drawable = (): boolean => (source?.painted ? !!sprites?.atlases.has(source.painted.atlas) : !!program);
  let source: Omit<TreeInputs, 'height'> | undefined,
    sourceKey = '',
    heights: TerrainHeights | undefined,
    shape: GroundShape | undefined,
    inputs: TreeInputs | undefined;
  let building: Building | undefined;
  let scene: Building3dScene | undefined, buildings: TreeBuildings | undefined, yards: TreeYards | undefined;
  let revision = 0,
    reliefRevision = 0,
    content: TreeContent | undefined;
  let terrainSource: object | undefined;
  let distance = NaN,
    limits: TreeLimits = treeLimits(600);
  let submitted = false;
  const noteSubmission = (): void => {
    submitted = true;
  };

  const drop = (slot: Slot): void => {
    coverageRevision++;
    if (slot.buffer) gl.deleteBuffer(slot.buffer);
    if (slot.vao) gl.deleteVertexArray(slot.vao);
    bytes -= slot.bytes;
  };
  const dropAll = (): void => {
    for (const cache of [meshSlots, spriteSlots]) {
      for (const slot of cache.values()) drop(slot);
      cache.clear();
    }
    replacingBiome.clear();
    building = undefined;
    cursor = visibleCount = 0;
    visible.length = 0;
    presentationPending = false;
    prepared = false;
  };

  /** A new publication checks local content in work slices. Installed blocks remain visible until replaced, except those
   * whose footprints changed: their trees would stand on the new town until a slice reaches them. */
  const sync = (): void => {
    const next = options.inputs(),
      nextHeights = options.terrain(),
      nextShape = nextHeights?.shape,
      nextScene = options.buildings?.(),
      nextYards = next?.painted ? options.yardTrees?.() : undefined,
      nextSource = options.terrainSource?.();
    if (nextSource !== terrainSource) {
      dropAll();
      terrainSource = nextSource;
    }
    // Sprites and meshes have different placements and bindings. Retain the inactive look within the same budget.
    const nextSlots = next ? (next.painted ? spriteSlots : meshSlots) : slots;
    if (nextSlots !== slots) {
      slots = nextSlots;
      replacingBiome.clear();
      biome = '';
      plannedRelief = -1;
    }
    const key = next ? treeInputsKey(next) : '';
    const reliefChanged = nextHeights !== heights || nextShape !== shape;
    if (next === source && key === sourceKey && !reliefChanged && nextScene === scene && nextYards === yards) return;
    if (next) {
      const nextBiome = treeBiomeKey(next);
      if (biome && nextBiome !== biome) {
        for (const [block, slot] of slots) {
          if (slot.drawn === lastDraw) replacingBiome.add(block);
          else {
            drop(slot);
            slots.delete(block);
            replacingBiome.delete(block);
          }
        }
      }
      biome = nextBiome;
    }
    building = undefined;
    content = undefined;
    cursor = prefetchCursor = 0;
    prepared = false;
    revision++;
    coverageRevision++;
    if (reliefChanged) reliefRevision++;
    source = next;
    sourceKey = key;
    heights = nextHeights;
    shape = nextShape;
    scene = nextScene;
    yards = nextYards;
    buildings = treeBuildings(scene);
    options.invalidate();
    if (!next || !nextHeights) {
      inputs = undefined;
      return;
    }
    // Instance heights are stored in metres. Capture the shaped ground published for this build.
    inputs = { ...next, height: (x, y) => nextHeights.naturalMetresAt(x, y) + (nextShape?.drawnAt(x, y) ?? 0) };
  };

  /** Roots that appeared and vanished in the frame's compaction (probes: trees that keep coming back). */
  const churn = [0, 0];
  function compactRoots(slot: Slot, minX: number, minY: number, frame: LiveFrame, initial = false): Float32Array | undefined {
    if (slot.viewRevision === viewRevision) return undefined;
    slot.viewRevision = viewRevision;
    const camera = frame.camera,
      [tx, ty, tz] = camera.target,
      [gx, gy] = camera.eye,
      rise = camera.rise,
      drawnPerMetre = heights!.exaggeration * rise,
      low = slot.low * drawnPerMetre,
      high = slot.high * drawnPerMetre + slot.top * rise,
      centre = (low + high) / 2 - tz,
      radius = Math.hypot(TREES_BLOCK * 0.71 + slot.radius * 1.25, (high - low) / 2);
    slot.inView = volume.sees(minX + TREES_BLOCK / 2 - tx, minY + TREES_BLOCK / 2 - ty, centre, radius);
    if (!slot.inView) return undefined;
    const closest = Math.max(camera.near, 0.5),
      reliefPixels = (camera.focal / frame.dpr) * rise * Math.abs(Math.sin(camera.pitch)) * opacity,
      far = limits.far,
      grassFar = Math.min(far, GRASS_RANGE * tier.range),
      data = slot.data;
    let kept = 0,
      changed = false;
    for (let root = 0; root < slot.count; root++) {
      const j = root * TREE_STRIDE,
        rx = minX - tx + data[j],
        ry = minY - ty + data[j + 1],
        rz = data[j + 2] * drawnPerMetre - tz,
        h = data[j + 4] * rise,
        r = data[j + 3],
        jitter = data[j + 7],
        // A negative jitter marks a grass billboard (paintedTrees3d.ts grass): the short grass range.
        range = (jitter < 0 ? grassFar : far) * (0.88 + (0.12 * (jitter < 0 ? -1 - jitter : jitter)) / (2 * Math.PI)),
        dx = rx + tx - gx,
        dy = ry + ty - gy;
      const pixelHeight = (data[j + 4] * reliefPixels) / Math.max(closest, volume.depth(rx, ry, rz + 0.5 * h));
      // Bit 1: large and near enough last time (the size and range hysteresis, kept while off screen); bit 0: drawn.
      // A tree drawn at the range's edge leaves 6 % farther than it enters.
      const was = slot.wasVisible[root],
        sized = was & 2,
        reach = sized ? range * 1.06 : range,
        large = pixelHeight >= (sized ? 2 : 4) && Math.min(rx * rx + ry * ry, dx * dx + dy * dy) <= reach * reach,
        seen = volume.sees(rx, ry, rz + 0.5 * h, r + 0.5 * h),
        show = large && seen;
      // Probes count the trees that appear or vanish on screen (not those crossing the frustum's edge).
      if (seen && large !== !!sized) churn[large ? 0 : 1]++;
      slot.wasVisible[root] = (show ? 1 : 0) | (large ? 2 : 0);
      if (!show) continue;
      if (slot.roots[kept] !== root) changed = true;
      slot.roots[kept++] = root;
    }
    if (!changed && kept === slot.eligible) return undefined;
    slot.eligible = kept;
    if (!kept) return undefined;
    const prefix = slot.barePrefix;
    if (!prefix && kept === slot.count) return data;
    if (prefix) for (let j = 0; j < kept; j++) prefix[j + 1] = prefix[j] + (data[slot.roots[j] * TREE_STRIDE + 11] & TREE_LEAFLESS);
    const floats = kept * TREE_STRIDE,
      length = initial ? data.length : floats;
    if (packed.length < length) packed = new Float32Array(length);
    let leafy = 0,
      bare = kept - (prefix?.[kept] ?? 0);
    for (let j = 0; j < kept; j++) {
      const start = slot.roots[j] * TREE_STRIDE;
      const to = prefix && data[start + 11] & TREE_LEAFLESS ? bare++ : leafy++;
      packed.set(data.subarray(start, start + TREE_STRIDE), to * TREE_STRIDE);
    }
    // The first allocation leaves room for roots revealed by a later view.
    if (initial) packed.fill(0, floats, length);
    return packed.subarray(0, length);
  }

  function writeInstances(slot: Slot, ordered: Float32Array): void {
    if (slot.buffer) {
      gl.bindBuffer(gl.ARRAY_BUFFER, slot.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, ordered);
      return;
    }
    // Empty and offscreen blocks keep their placement on the CPU until a root can actually draw.
    const vao = gl.createVertexArray(),
      buffer = gl.createBuffer();
    try {
      if (!vao || !buffer) throw new Error('World trees: no vertex array or buffer for a block');
      gl.bindVertexArray(vao);
      if (program && !source?.painted) {
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, program.indices);
        gl.bindBuffer(gl.ARRAY_BUFFER, program.vertices);
        gl.enableVertexAttribArray(3);
        gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      submitted = true;
      gl.bufferData(gl.ARRAY_BUFFER, ordered, gl.DYNAMIC_DRAW);
      for (let i = 0; i < 3; i++) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, 4, gl.FLOAT, false, TREE_STRIDE * 4, i * 16);
        gl.vertexAttribDivisor(i, 1);
      }
      slot.vao = vao;
      slot.buffer = buffer;
    } finally {
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      if (!slot.buffer) {
        if (vao) gl.deleteVertexArray(vao);
        if (buffer) gl.deleteBuffer(buffer);
      }
    }
  }

  const upload = (key: number, block: TreeBlock, signature: string, frame: LiveFrame): boolean => {
    const previous = slots.get(key);
    const relief = heights!;
    const bx = key % 65536,
      by = Math.floor(key / 65536),
      data = block.data,
      count = block.count,
      centreHeight = relief.heightAt((bx + 0.5) * TREES_BLOCK, (by + 0.5) * TREES_BLOCK),
      slot: Slot = {
        content: signature,
        checked: revision,
        town: buildings?.blockKey(bx, by) ?? 0,
        samples: block.samples,
        count,
        bytes: data.byteLength,
        used: tick,
        low: Infinity,
        high: -Infinity,
        top: 0,
        centreHeight,
        centreRevision: reliefRevision,
        radius: 0,
        data,
        roots: new Uint32Array(count),
        eligible: 0,
        viewRevision: -1,
        inView: false,
        wasVisible: new Uint8Array(count),
        first: 0,
        installed: previous?.eligible ? -Infinity : frame.now,
      };
    for (let i = 0; i < count * TREE_STRIDE; i += TREE_STRIDE) {
      slot.low = Math.min(slot.low, data[i + 2]);
      slot.high = Math.max(slot.high, data[i + 2]);
      slot.top = Math.max(slot.top, data[i + 4]);
      slot.radius = Math.max(slot.radius, data[i + 3]);
    }
    if (count) {
      // The CPU side first (bare-root prefix, compaction): an exception there creates no GL object.
      // Separate leafy and bare roots so each mesh still draws a contiguous prefix.
      for (let i = 11; !source?.painted && i < data.length; i += TREE_STRIDE)
        if (data[i] & TREE_LEAFLESS) {
          slot.barePrefix = new Uint32Array(count + 1);
          slot.bytes += slot.barePrefix.byteLength;
          break;
        }
      const ordered = compactRoots(slot, bx * TREES_BLOCK, by * TREES_BLOCK, frame, true);
      if (ordered) writeInstances(slot, ordered);
      bytes += slot.bytes;
    } else slot.bytes = 0;
    if (previous) drop(previous);
    slots.set(key, slot);
    replacingBiome.delete(key);
    coverageRevision++;
    const changed = slot.eligible > 0 || !!previous?.range?.all;
    if (changed) prepared = false;
    return changed;
  };

  /** Over budget: the blocks drawn least recently go, never one of the last frame. */
  const evict = (deadline: number): boolean => {
    // Empty blocks hold no GPU storage, only their metadata: beyond a bound the stale ones are forgotten too.
    for (const cache of [meshSlots, spriteSlots])
      if (cache.size > EMPTY_SLOTS_KEPT)
        for (const [key, slot] of cache)
          if (!slot.bytes && slot.used < tick) {
            cache.delete(key);
            if (cache.size <= EMPTY_SLOTS_KEPT) break;
          }
    const budget = options.budgetBytes ?? treeMemoryBudget(distance);
    if (bytes <= budget) return false;
    // Large ranges can retain thousands of blocks. Order once instead of scanning the whole cache for every
    // eviction; lowering the distance must not turn reclamation into a quadratic, unbounded work slice.
    const stale = [meshSlots, spriteSlots].flatMap(cache => [...cache].filter(([, slot]) => slot.bytes && slot.used < tick).map(([key, slot]) => ({ cache, key, slot }))).sort((a, b) => a.slot.used - b.slot.used);
    for (const { cache, key, slot } of stale) {
      if (bytes <= budget) return false;
      if (performance.now() >= deadline) return true;
      drop(slot);
      cache.delete(key);
    }
    return false;
  };

  /** The program once the driver has linked it: started in the first visible work slice and polled in later ones;
   * false while it links. Hidden trees do not compile a program or build blocks. */
  const link = (): boolean => {
    if (source?.painted) return linkSprites(source.painted.atlas);
    if (program) return true;
    linking ??= startVolumeProgram(gl, WORLD_TREE_VS, WORLD_TREE_FS, noteSubmission);
    if (!volumeProgramLinked(gl, linking, 'World trees')) return false;
    const indices = gl.createBuffer()!,
      vertices = gl.createBuffer()!;
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    submitted = true;
    gl.bufferData(gl.ARRAY_BUFFER, MESH_VERTICES, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, INDICES, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    program = { program: linking, u: uniformsOf(gl, linking, UNIFORMS), indices, vertices };
    linking = undefined;
    prepared = false;
    coverageRevision++;
    options.invalidate();
    return true;
  };
  /** The billboard program and the look's billboard atlas (vegetationAtlas.ts, decoded once per look), linked like the meshes. */
  const linkSprites = (kind: TreeAtlas): boolean => {
    if (sprites?.atlases.has(kind)) return true;
    if (!sprites) spriteLinking ??= startVolumeProgram(gl, PAINTED_TREE_VS, PAINTED_TREE_FS, noteSubmission);
    const atlas = billboards.get(kind);
    if (!atlas) {
      if (!billboardLoads.has(kind))
        billboardLoads.set(
          kind,
          loadVegetationBillboards(kind).then(
            data => {
              billboards.set(kind, data);
              options.invalidate();
            },
            () => void billboardLoads.delete(kind),
          ),
        );
      return false;
    }
    if (!sprites && !volumeProgramLinked(gl, spriteLinking!, 'Billboard trees')) return false;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, atlas.maxMipLevel + 1, gl.RGBA8, atlas.width, atlas.height);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, atlas.width, atlas.height, gl.RGBA, gl.UNSIGNED_BYTE, atlas.data);
    // Premultiplied texels: the mips average colour with its coverage, so no dark fringe shows at a distance.
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, atlas.maxMipLevel);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.bindTexture(gl.TEXTURE_2D, null);
    submitted = true;
    sprites ??= { program: spriteLinking!, u: uniformsOf(gl, spriteLinking!, SPRITE_UNIFORMS), atlases: new Map() };
    sprites.atlases.set(kind, texture);
    spriteLinking = undefined;
    prepared = false;
    coverageRevision++;
    options.invalidate();
    return true;
  };
  const slice = (started: number, pending: boolean, redraw: boolean): boolean => {
    if (redraw) options.invalidate();
    diagnostics?.slice(started);
    return pending;
  };

  /** The stream plan depends on the view and terrain. Installing a block only advances its cursor. */
  function plan(frame: LiveFrame, relief: TerrainHeights): void {
    const camera = frame.camera,
      overhead = camera.pitch <= TREE_PLAN_ANGLE,
      [tx, ty, tz] = camera.target,
      [gx, gy, gz] = camera.eye,
      rise = camera.rise,
      focal = camera.focal / frame.dpr,
      closest = Math.max(camera.near, 0.5),
      nextTier = options.detail?.() ?? 'v2';
    if (nextTier !== tierName) {
      tierName = nextTier;
      tier = TREE_TIERS[nextTier];
      detail = new DetailBudget(tier.floor, tier.max, 1);
    }
    // The tier's share of the distance slider: the installed blocks stay, the range and the coverage follow at once.
    const nextDistance = clampTreeDistance(options.distance() * tier.range);
    const factor = detail.value;
    const pose = [factor, tier.budget, tier.solid, tier.close, ...camera.targetViewProjection, tx, ty, tz, gx, gy, gz, rise, focal, closest, camera.pitch, camera.distance, frame.cssW, frame.cssH, Number(Number.isFinite(frame.view.eye)), relief.exaggeration];
    if (plannedRelief === reliefRevision && distance === nextDistance && pose.every((v, i) => v === lastPose[i])) return;
    lastPose = pose;
    plannedRelief = reliefRevision;
    viewRevision++;
    coverageRevision++;
    prepared = false;
    cursor = prefetchCursor = 0;
    candidates.length = byDepth.length = prefetch.length = 0;
    wanted.clear();
    planned.tx = tx;
    planned.ty = ty;
    planned.gx = gx;
    planned.gy = gy;
    planned.eye = !overhead && (gx !== tx || gy !== ty);
    if (nextDistance !== distance) {
      distance = nextDistance;
      limits = treeLimits(distance);
    }
    opacity = coverage.opacity(frame, relief, distance, opacity > 0);
    if (!opacity && !overhead) return;
    volume.set(camera);
    // The target stays fixed on a tilt. A small ring of CPU placements can be ready before it starts.
    const far = overhead ? Math.min(limits.far, TREES_BLOCK * 1.5) : limits.far,
      far2 = far * far,
      streamRadius = Math.hypot(TREES_BLOCK * 0.71 + 16, 80 * rise),
      last = Math.ceil(relief.width / TREES_BLOCK) - 1;
    // Enumerate the two independent discs in the block grid. A low camera can put kilometres between them.
    const disc = (atX: number, atY: number, atEye: boolean): void => {
      const bx0 = Math.max(0, Math.floor((atX - far) / TREES_BLOCK)),
        bx1 = Math.min(last, Math.floor((atX + far) / TREES_BLOCK)),
        by0 = Math.max(0, Math.floor((atY - far) / TREES_BLOCK)),
        by1 = Math.min(last, Math.floor((atY + far) / TREES_BLOCK));
      for (let by = by0; by <= by1; by++)
        for (let bx = bx0; bx <= bx1; bx++) {
          const minX = bx * TREES_BLOCK,
            minY = by * TREES_BLOCK;
          if (gapSquared(minX, minY, atX, atY) > far2 || (atEye && gapSquared(minX, minY, tx, ty) <= far2)) continue;
          const key = by * 65536 + bx,
            slot = slots.get(key),
            centreX = minX + TREES_BLOCK / 2,
            centreY = minY + TREES_BLOCK / 2,
            x = centreX - tx,
            y = centreY - ty,
            z = (slot?.centreRevision === reliefRevision ? slot.centreHeight : relief.heightAt(centreX, centreY)) * rise - tz;
          if (!volume.sees(x, y, z, streamRadius)) {
            if (!overhead && volume.sees(x, y, z, streamRadius + PREFETCH_M)) prefetch.push({ key, distance2: x * x + y * y });
            continue;
          }
          const depth = volume.depth(x, y, z),
            pixels = (TREE_SIZE_M * focal) / Math.max(depth, closest);
          if (!treeDrawShare(pixels)) continue;
          // Rings around the view centre, and around the eye's ground point too: a foreground stand of a low or free
          // camera is not left until the rings of a distant target reach it.
          const ex = centreX - gx,
            ey = centreY - gy;
          // A machine that keeps pace upgrades its trees to solid crowns and close meshes farther out (detailBudget.ts);
          // the tier of the building detail sets how far, and the low tier never draws the close mesh.
          candidates.push({ key, distance2: Math.min(x * x + y * y, ex * ex + ey * ey), depth, solidShare: treeSolidShare(pixels * factor * tier.solid), closeShare: tier.close ? treeCloseShare(pixels * factor * tier.close) : 0 });
        }
    };
    disc(tx, ty, false);
    if (!overhead && (gx !== tx || gy !== ty)) disc(gx, gy, true);
    candidates.sort((a, b) => a.distance2 - b.distance2 || a.key - b.key);
    if (candidates.length > TREE_MAX_BLOCKS) candidates.length = TREE_MAX_BLOCKS;
    for (const { key } of candidates) wanted.add(key);
    prefetch.sort((a, b) => a.distance2 - b.distance2 || a.key - b.key);
    byDepth.push(...candidates);
    byDepth.sort((a, b) => a.depth - b.depth || a.key - b.key);
    // The block being built is kept while the new view still wants it: a pose change does not throw its work away.
    if (building && !wanted.has(building.key) && !prefetch.some(({ key }) => key === building!.key)) building = undefined;
  }

  /** Reuse the draw ranges until the view or its installed blocks change. */
  function prepare(frame: LiveFrame): void {
    const camera = frame.camera;
    const standing = volumesDrawn(camera) && options.shown();
    if (standing) sync();
    const relief = heights;
    if (standing && relief) plan(frame, relief);
    if (prepared && standing === wasStanding) return;
    prepared = true;
    wasStanding = standing;
    tick++;
    visibleCount = 0;
    churn[0] = churn[1] = 0;
    let cut = 0;
    stats.opacity = standing && relief && inputs ? opacity : 0;
    presentationPending = stats.opacity > 0 && !drawable();
    // The crown mode's band (crownMode.ts), held here so the ground's tiles switch with the town's stamps.
    const away = stats.opacity > 0 && drawable() && crownFreeWanted(camera.pitch, stats.opacity, crownsAway);
    if (away !== crownsAway) {
      crownsAway = away;
      coverageRevision++;
    }
    for (const { key } of prefetch) {
      const slot = slots.get(key);
      if (slot) slot.used = tick;
    }
    if (stats.opacity > 0 && relief && drawable()) {
      for (const { key, solidShare, closeShare } of byDepth) {
        const slot = slots.get(key);
        if (!slot) continue;
        // Keep candidates in memory even when their finer geometry is off screen.
        slot.used = tick;
        if (!slot.count) continue;
        const bx = key % 65536,
          by = Math.floor(key / 65536);
        if (slot.checked !== revision && buildings && slot.town !== buildings.blockKey(bx, by)) continue;
        const ordered = compactRoots(slot, bx * TREES_BLOCK, by * TREES_BLOCK, frame, !slot.buffer);
        if (!slot.inView) continue;
        if (ordered) writeInstances(slot, ordered);
        const all = slot.eligible;
        if (!all) continue;
        visible[visibleCount] = slot;
        visibleKey[visibleCount] = key;
        visibleAll[visibleCount] = all;
        visibleSolid[visibleCount] = Math.round(all * solidShare);
        visibleClose[visibleCount] = Math.round(all * closeShare);
        visibleCount++;
      }
      visible.length = visibleCount;
      const budget = treeTriangleBudget(limits.far) * detail.value * tier.budget;
      // Buy a silhouette throughout the visible range before spending triangles on close detail.
      // In an exceptionally dense stand reserve some distant coverage as well as a full foreground.
      const baseBudget = Math.floor(budget * 0.75);
      const nearBudget = baseBudget * 0.65,
        tail = baseBudget - nearBudget;
      const cumulative = (cost: number) => {
        if (cost <= nearBudget) return cost;
        const extra = cost - nearBudget;
        return Math.floor(nearBudget + (tail * extra) / (tail + extra));
      };
      let passed = 0,
        baseLeft = baseBudget,
        detailLeft = budget - baseBudget;
      // Neighbours can start earlier in a different order than they draw. Charge the ranges
      // already presented at this pose first, so a new block never displaces them.
      for (const slot of visible) {
        const range = slot.range;
        if (range?.view !== viewRevision) continue;
        passed += range.demand;
        baseLeft -= range.base;
        detailLeft -= range.detail;
      }
      for (let i = 0; i < visibleCount; i++) {
        const slot = visible[i];
        let range = slot.range;
        if (range?.view !== viewRevision) {
          let all = visibleAll[i];
          const cheap = triangleCost(slot, all, 2);
          const quota = Math.min(baseLeft, cumulative(passed + cheap) - cumulative(passed));
          passed += cheap;
          if (quota < cheap) {
            let low = 0,
              high = all;
            while (low < high) {
              const mid = (low + high + 1) >>> 1;
              if (triangleCost(slot, mid, 2) <= quota) low = mid;
              else high = mid - 1;
            }
            all = low;
          }
          const solid = Math.min(all, visibleSolid[i]),
            close = Math.min(solid, visibleClose[i]);
          const extra = triangleCost(slot, solid, 1) - triangleCost(slot, solid, 2) + triangleCost(slot, close, 0) - triangleCost(slot, close, 1);
          const allowance = Math.min(detailLeft, budget * 0.065);
          let lo = 0,
            hi = solid;
          if (extra > allowance)
            while (lo < hi) {
              const n = Math.ceil((lo + hi) / 2),
                c = Math.floor((n * close) / Math.max(1, solid));
              const upgraded = triangleCost(slot, n, 1) - triangleCost(slot, n, 2) + triangleCost(slot, c, 0) - triangleCost(slot, c, 1);
              if (upgraded <= allowance) lo = n;
              else hi = n - 1;
            }
          const n = extra <= allowance ? solid : lo,
            c = Math.floor((n * close) / Math.max(1, solid)),
            base = triangleCost(slot, all, 2),
            detail = triangleCost(slot, n, 1) - triangleCost(slot, n, 2) + triangleCost(slot, c, 0) - triangleCost(slot, c, 1);
          baseLeft -= base;
          detailLeft -= detail;
          slot.range = range = { view: viewRevision, all, solid: n, close: c, demand: cheap, base, detail };
        }
        cut += slot.eligible - range.all;
        visibleAll[i] = range.all;
        visibleSolid[i] = range.solid;
        visibleClose[i] = range.close;
        if (!range.all) continue;
        slot.drawn = tick;
      }
    } else visible.length = 0;
    for (const key of replacingBiome) {
      const slot = slots.get(key);
      if (slot && slot.checked !== revision && slot.drawn === tick) continue;
      if (slot && slot.checked !== revision) {
        drop(slot);
        slots.delete(key);
      }
      replacingBiome.delete(key);
    }
    lastDraw = tick;
    stats.budgetCut = cut;
    stats.appeared = churn[0];
    stats.vanished = churn[1];
  }

  /** The billboard trees (Painted map, Parchment) over the meshes' prefix ranges: one camera-facing quad per tree. */
  function drawSprites(frame: LiveFrame, relief: TerrainHeights, s: Sprites, painted: PaintedTreePlacement, palette: PaintedTreePalette): boolean {
    const camera = frame.camera,
      [tx, ty, tz] = camera.target,
      u = s.u;
    let fading = false;
    try {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, s.atlases.get(painted.atlas)!);
      volumeDepth(gl);
      gl.useProgram(s.program);
      gl.uniformMatrix4fv(u.uProjection, false, camera.targetViewProjection);
      gl.uniform2f(u.uRelief, relief.exaggeration * camera.rise, camera.rise);
      gl.uniform3f(u.eye, camera.eye[0] - tx, camera.eye[1] - ty, camera.eye[2] - tz);
      gl.uniform1f(u.fogDistance, hazeDistance(camera));
      gl.uniform1i(u.uNight, options.night?.() ? 1 : 0);
      gl.uniform3f(u.uFacing, camera.right[0], camera.right[1], -camera.forward[2]);
      gl.uniform1i(u.uBillboards, 0);
      gl.uniform1i(u.uPaper, painted.atlas === 'paper' ? 1 : 0);
      gl.uniform3fv(u['uCrownTints[0]'], palette.tints);
      gl.uniform3fv(u.uWood, palette.wood);
      gl.uniform3fv(u.uBareTint, palette.bareTint);
      gl.uniform4fv(u.uSeason, palette.season);
      gl.uniform3fv(u['uFall[0]'], palette.fall);
      gl.uniform3fv(u.uSpring, palette.spring);
      gl.uniform1fv(u['uSnow[0]'], palette.snow);
      gl.uniform1f(u.uSnowTop, SNOW_TOP);
      gl.uniform3fv(u.uSnowColor, palette.snowColor);
      gl.uniform3fv(u.uLeafMean, palette.leafMean);
      for (let i = 0; i < visibleCount; i++) {
        const slot = visible[i],
          key = visibleKey[i],
          all = visibleAll[i];
        if (!all) continue;
        const appear = Math.min(1, (frame.now - slot.installed) / APPEAR_MS);
        if (appear < 1) fading = true;
        gl.uniform1f(u.uAppear, appear);
        gl.uniform4f(u.uBlock, (key % 65536) * TREES_BLOCK - tx, Math.floor(key / 65536) * TREES_BLOCK - ty, -tz, 1);
        gl.bindVertexArray(slot.vao!);
        if (slot.first !== 0) {
          gl.bindBuffer(gl.ARRAY_BUFFER, slot.buffer!);
          for (let a = 0; a < 3; a++) gl.vertexAttribPointer(a, 4, gl.FLOAT, false, TREE_STRIDE * 4, a * 16);
          slot.first = 0;
        }
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, all);
        stats.drawCalls++;
        stats.instances += all;
        stats.triangles += 2 * all;
      }
    } finally {
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      volumeDepthEnd(gl);
    }
    return fading;
  }

  /** A block draws its trees: installed, and not held back for a town that changed under it (prepare). */
  const blockReady = (key: number): boolean => {
    const slot = slots.get(key);
    return !!slot && (slot.checked === revision || !buildings || slot.town === buildings.blockKey(key % 65536, Math.floor(key / 65536)));
  };
  const coverageQuery: TreeCoverageQuery = {
    revision: () => coverageRevision,
    covers(minX, minY, maxX, maxY) {
      if (!crownsAway || drawFailure || !options.shown()) return false;
      const far2 = limits.far * limits.far,
        bx0 = Math.floor(minX / TREES_BLOCK),
        bx1 = Math.ceil(maxX / TREES_BLOCK) - 1,
        by0 = Math.floor(minY / TREES_BLOCK),
        by1 = Math.ceil(maxY / TREES_BLOCK) - 1;
      for (let by = by0; by <= by1; by++)
        for (let bx = bx0; bx <= bx1; bx++) {
          const x = bx * TREES_BLOCK,
            y = by * TREES_BLOCK;
          // Beyond the modelled range no tree stands in for the crowns.
          if (gapSquared(x, y, planned.tx, planned.ty) > far2 && !(planned.eye && gapSquared(x, y, planned.gx, planned.gy) <= far2)) return false;
          const key = by * 65536 + bx;
          if (wanted.has(key) && !blockReady(key)) return false;
        }
      return true;
    },
    standsYards: () => !!yards && !!source?.painted,
    coverageReady() {
      if (readyRevision === coverageRevision) return readyValue;
      readyRevision = coverageRevision;
      readyValue = crownsAway && !drawFailure && options.shown() && candidates.every(({ key }) => blockReady(key));
      return readyValue;
    },
  };

  return {
    name: 'trees',
    coverage: coverageQuery,
    tilts: true,
    tiltOnly: true,
    ready: () => !drawFailure,
    failure: () => drawFailure,
    pendingPresentation: () => !drawFailure && (presentationPending || (wasStanding && !!stats.opacity && (cursor < candidates.length || (!!building && wanted.has(building.key))))) && options.shown(),
    submittedWork: () => submitted,
    work(budgetMs, frame) {
      submitted = false;
      if (drawFailure) return false;
      const started = performance.now();
      const terrain = options.terrain();
      // Keep both the installed blocks and any partially built block while hidden. Even a stale wanted list must
      // not build after the camera zooms out or the switch turns off, before the next draw clears that list.
      if (!options.shown() || !frame || !terrain) return false;
      sync();
      if (!inputs) return false;
      const overhead = frame.camera.pitch <= TREE_PLAN_ANGLE;
      if (overhead && frame.moving) return false;
      plan(frame, terrain);
      if (!opacity && !overhead) return false;
      const linked = link();
      let redraw = false;
      for (;;) {
        if (performance.now() - started > budgetMs) return slice(started, true, redraw);
        if (!building) {
          while (cursor < candidates.length && slots.get(candidates[cursor].key)?.checked === revision) cursor++;
          // The ring around the frustum only at rest: a gesture spends its slices on the blocks on screen.
          if (cursor === candidates.length && !frame.moving) while (prefetchCursor < prefetch.length && slots.get(prefetch[prefetchCursor].key)?.checked === revision) prefetchCursor++;
          if (cursor === candidates.length && (frame.moving || prefetchCursor === prefetch.length)) break;
          const key = cursor < candidates.length ? candidates[cursor++].key : prefetch[prefetchCursor++].key;
          content ??= new TreeContent(inputs, buildings, yards);
          const bx = key % 65536,
            by = Math.floor(key / 65536),
            signature = content.key(bx, by),
            slot = slots.get(key);
          if (slot && slot.content === signature && treeSamplesMatch(slot.samples, inputs)) {
            slot.checked = revision;
            if (slot.centreRevision !== reliefRevision) {
              slot.centreRevision = reliefRevision;
              slot.centreHeight = heights!.heightAt((bx + 0.5) * TREES_BLOCK, (by + 0.5) * TREES_BLOCK);
            }
            stats.reused = (stats.reused ?? 0) + 1;
            continue;
          }
          building = { key, content: signature, steps: treeBlockSteps(inputs, bx, by, buildings, yards) };
          diagnostics?.startBlock();
        }
        if (performance.now() - started > budgetMs) return slice(started, true, redraw);
        if (!building.block) {
          const step = diagnostics ? diagnostics.step(building.steps) : building.steps.next();
          if (!step.done) continue;
          building.block = step.value;
        }
        // Generate the first stand while the driver links, retaining at most one block before upload.
        if (!linked && !overhead && building.block.count) return slice(started, true, redraw);
        redraw = upload(building.key, building.block, building.content, frame) || redraw;
        diagnostics?.built();
        building = undefined;
        // Reclaim as blocks arrive, not only once the queue is empty: a camera that keeps moving resets the queue.
        if (evict(started + budgetMs)) return slice(started, true, redraw);
      }
      return slice(started, !linked || evict(started + budgetMs), redraw);
    },
    draw(frame: LiveFrame) {
      if (drawFailure) return;
      try {
        const started = performance.now();
        detail.note(frame.now, !!frame.moving);
        prepare(frame);
        stats.drawCalls = stats.triangles = stats.instances = 0;
        stats.detail = detail.value;
        diagnostics?.selection();
        const camera = frame.camera,
          relief = heights;
        if (relief && source?.painted && sprites?.atlases.has(source.painted.atlas) && visibleCount) {
          // The fade needs the next frames, at rest too: asked after this draw, not from inside it.
          if (drawSprites(frame, relief, sprites, source.painted, options.paintedPalette?.() ?? source.painted.palette)) queueMicrotask(options.invalidate);
        }
        else if (relief && program) {
          const tx = camera.target[0],
            ty = camera.target[1],
            tz = camera.target[2],
            rise = camera.rise,
            drawnPerMetre = relief.exaggeration * rise,
            far = limits.far;
          if (visibleCount) {
            const u = program.u;
            try {
              gl.useProgram(program.program);
              volumeDepth(gl);
              gl.uniformMatrix4fv(u.uProjection, false, camera.targetViewProjection);
              gl.uniform2f(u.uRelief, drawnPerMetre, rise);
              gl.uniform3f(u.eye, camera.eye[0] - tx, camera.eye[1] - ty, camera.eye[2] - tz);
              gl.uniform3f(u.treeLight, VOLUME_LIGHT[0], VOLUME_LIGHT[1], VOLUME_LIGHT[2]);
              gl.uniform1f(u.fogDistance, hazeDistance(camera));
              gl.uniform1f(u.uFar, far);
              gl.uniform1i(u.uNight, options.night?.() ? 1 : 0);
              const palette = options.palette?.() ?? SATELLITE_TREES,
                repaint = palette.repaint;
              gl.uniform3f(u.uTrunk, palette.trunk[0], palette.trunk[1], palette.trunk[2]);
              gl.uniform1i(u.uRepaint, repaint ? 1 : 0);
              if (repaint) {
                gl.uniform4f(u.uRepaintLow, repaint.low[0], repaint.low[1], repaint.low[2], repaint.from);
                gl.uniform4f(u.uRepaintHigh, repaint.high[0], repaint.high[1], repaint.high[2], repaint.to);
              }
              gl.uniform3f(u.uTreeUp, camera.up[0], camera.up[1], camera.up[2]);
              gl.uniform3f(u.uFacing, camera.right[0], camera.right[1], -camera.forward[2]);
              const season = seasonOf(source!),
                branches = season.leafless ? BRANCH_LEVEL : 0;
              gl.uniform4fv(u.uSeasonColour, season.colour);
              gl.uniform4fv(u.uFruitSnow, season.fruitSnow);
              gl.uniform2fv(u.uSnowBand, season.snowBand);
              gl.uniform1fv(u['uSnowLut[0]'], season.snowLut);
              let previousLevel = -1,
                leastDensity = 1,
                fading = false;
              const draw = (slot: Slot, level: number, first: number, count: number) => {
                if (!count) return;
                const mesh = meshes[level];
                if (level !== previousLevel) {
                  gl.uniform1i(u.uSegments, mesh.segments);
                  previousLevel = level;
                }
                if (slot.first !== first) {
                  gl.bindBuffer(gl.ARRAY_BUFFER, slot.buffer!);
                  for (let a = 0; a < 3; a++) gl.vertexAttribPointer(a, 4, gl.FLOAT, false, TREE_STRIDE * 4, first * TREE_STRIDE * 4 + a * 16);
                  slot.first = first;
                }
                gl.drawElementsInstanced(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_SHORT, INDEX_OFFSETS[level], count);
                stats.drawCalls++;
                stats.instances += count;
                stats.triangles += count * TRIANGLES[level];
              };
              for (let i = 0; i < visibleCount; i++) {
                const slot = visible[i],
                  key = visibleKey[i],
                  minX = (key % 65536) * TREES_BLOCK,
                  minY = Math.floor(key / 65536) * TREES_BLOCK;
                const all = visibleAll[i],
                  solid = visibleSolid[i],
                  close = visibleClose[i];
                if (diagnostics) leastDensity = Math.min(leastDensity, all / Math.max(slot.count, 1));
                if (!all) continue;
                gl.uniform4f(u.uBlock, minX - tx, minY - ty, -tz, 1);
                const appear = Math.min(1, (frame.now - slot.installed) / APPEAR_MS);
                if (appear < 1) fading = true;
                gl.uniform1f(u.uAppear, appear);
                gl.bindVertexArray(slot.vao!);
                let first = 0;
                for (let level = 0; level < TREE_MESHES.length; level++) {
                  const end = level === 0 ? close : level === 1 ? solid : all;
                  const prefix = slot.barePrefix;
                  if (prefix) {
                    const lo = prefix[first],
                      hi = prefix[end];
                    draw(slot, level, first - lo, end - first - (hi - lo));
                    draw(slot, branches + level, slot.eligible - prefix[slot.eligible] + lo, hi - lo);
                  } else draw(slot, level, first, end - first);
                  first = end;
                }
                if (diagnostics) {
                  visibleAll[i] = all;
                  diagnostics.block(visibleAll, i, i + 1, minX, minY, TREES_BLOCK, tx, ty, camera.eye[0], camera.eye[1], far);
                }
              }
              diagnostics?.levels(1, 1 / Math.max(0.01, leastDensity));
              // The fade needs the next frames, at rest too: asked after this draw, not from inside it.
              if (fading) queueMicrotask(options.invalidate);
            } finally {
              gl.bindVertexArray(null);
              gl.bindBuffer(gl.ARRAY_BUFFER, null);
              gl.activeTexture(gl.TEXTURE0);
              volumeDepthEnd(gl);
            }
          }
        }
        stats.bytes = bytes;
        stats.ms = performance.now() - started;
      } catch (error) {
        presentationPending = false;
        drawFailure = volumeFailure(gl, 'trees', error);
      }
    },
    invalidate() {
      drawFailure = undefined;
      sourceKey = '\0';
    },
    contextLost() {
      drawFailure = undefined;
      // Every handle is dead: forget them without deleting (the block being built goes on).
      meshSlots.clear();
      spriteSlots.clear();
      bytes = 0;
      crownsAway = false;
      coverageRevision++;
      program = linking = undefined;
      sprites = spriteLinking = undefined;
      visibleCount = 0;
      visible.length = 0;
      presentationPending = false;
      wasStanding = false;
      plannedRelief = -1;
      prepared = false;
    },
    stats: () => stats,
    dispose() {
      drawFailure = undefined;
      dropAll();
      if (program) {
        gl.deleteBuffer(program.indices);
        gl.deleteBuffer(program.vertices);
        gl.deleteProgram(program.program);
      }
      if (linking) gl.deleteProgram(linking);
      if (sprites) {
        for (const texture of sprites.atlases.values()) gl.deleteTexture(texture);
        gl.deleteProgram(sprites.program);
      }
      if (spriteLinking) gl.deleteProgram(spriteLinking);
      program = linking = undefined;
      sprites = spriteLinking = undefined;
      source = heights = inputs = undefined;
      shape = undefined;
    },
  };
}
