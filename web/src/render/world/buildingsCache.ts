/** Building block/level cache owned by buildingsLayer. Builds bounded mesh parts, uploads them over work slices and evicts GPU levels without touching the last draw's resources.
 * Its geometry buffers are charged to the context's ledger (render/gpu/allocation.ts) from their allocation to their deletion: `buildings:uploads` while a level uploads, `buildings:levels` once built. */
import { BUILDING_STRIDE, type BuildingPaint, type BuildingSeat } from './buildingsMesh';
import type { BuildingColorSlots } from './buildingsSlots';
import { BuildingsAway } from './buildingsAway';
import type { HouseMeshers } from './houseMeshers';
import { BLOCK_CELLS, BUILDING_BLOCK, blockPart, type BuildingBlock } from './buildingsBlocks';
import { expandBuildingPart, indexBuildingPart, shadowReferences, type BuildingPart } from './buildingsIndex';
import { FacadePanels, type PanelBatch } from './buildingsPanels';
import { SHAPE_BLOCK, SHAPE_SIDE, SHAPE_STEP } from './groundShape';
import { sameNaturalGround, type TerrainHeights } from './heights';
import { countWork } from '../workCount';
import { besideChanges, neighbourhoodOf } from '../houseNeighbours';
import { houseRecord } from '../houseTypes';
import { isBuildingProjection } from '../urbanBuildingGeometry';
import { drawingSet } from '../houseSurfaceTexture';
import { gpuContext } from '../gpu/context';
import type { Allocation } from '../gpu/allocation';
/** Buildings meshed between clock checks. */
const BUILD_CHUNK = 8;
/** GPU bytes retained by building levels; levels used by the last draw cannot be evicted. */
const BUDGET_BYTES = 96 * 1024 * 1024;
const CELLS = BLOCK_CELLS * BLOCK_CELLS;
/** Unfinished jobs kept for a block that left the view (a pan sweeping past): its next visit resumes them, within
 * this many jobs and bytes (meshed parts and allocated buffers; the newest is always kept). */
const SUSPENDED_JOBS = 8,
  SUSPENDED_BYTES = 64 * 1024 * 1024;
/** Levels a block kind keeps a mean weight for (BuildingBlock.levels is five at most). */
const WEIGHED_LEVELS = 5;
/** Share of the budget the coarsest levels of the town may hold without being evicted: the boxes of every block, made
 * ahead and kept, so a district the camera reaches always has something to draw. They are a small part of a detailed
 * frame; past this share (a tiny explicit budget, a huge town) they are evicted like the others. */
const OVERVIEW_SHARE = 0.25;
/** Coarsest levels of bare blocks around the view built in a row while a block in view waits for a finer level: the
 * neighbourhood fills first, but a wide one no longer holds the view's detail back until all of it is built. */
const NEIGHBOUR_RUN = 4;
/** The neighbourhood of the view whose blocks get their coarsest level before the frame's finer ones (aim): this many
 * times the distance of the farthest block in view, and at least this far (metres). */
const NEIGHBOURHOOD_SPAN = 2,
  NEIGHBOURHOOD_MIN = 768;
/** GroundShape shares unchanged tiles by identity. A missing tile is natural ground; false marks a job
 * which sampled two revisions of one tile in different work slices. */
type GroundTiles = Map<number, Float32Array | undefined> | false;
export interface BuildingLevel {
  /** Counts below include six references per panel, in the same cell order. */
  panels?: PanelBatch;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  indexBuffer?: WebGLBuffer;
  indexBytes: 0 | 2 | 4;
  /** Vertex references in the original triangle order, including repetitions. */
  vertices: number;
  /** First vertex reference of each cell, and the end. */
  cellFirst: Int32Array;
  bytes: number;
  /** Draw tick it was last shown in. */
  used: number;
  /** Its buffers were deleted: a held presentation (buildingsLayer.ts) no longer draws it. */
  dropped?: boolean;
  groundTiles?: GroundTiles;
  /** The house drawings its faces show. */
  drawings: Uint32Array;
  /** The natural heights its seated faces read (TerrainHeights.data). */
  relief?: Float32Array;
  low: number;
  high: number;
  /** The triangles that may cast a house shadow (shadowReferences), in their order: their own index buffer and vertex
   * array (none when there is none), and the first reference of each cell. Absent: every triangle may. */
  shadow?: { vao?: WebGLVertexArrayObject; buffer?: WebGLBuffer; indexBytes: 2 | 4; vertices: number; cellFirst: Int32Array };
  /** Its ledger charge (`bytes`), handed over with the level. */
  charge?: Allocation;
  /** The colour slots its vertices address, held for the buildings of its block until it goes. */
  slots?: BuildingColorSlots;
}
/** A unit of a block (a cell, or -1: all of it) that changed level at `since`, and the level it showed before. */
export interface LevelFade {
  cell: number;
  from: BuildingLevel;
  since: number;
}
export interface BuildingSlot {
  block: BuildingBlock;
  /** Its place in `BuildingBlockCache.slots`: equal requests go in slot order. */
  index: number;
  planGround?: { key: string; lightness: number };
  levels: (BuildingLevel | undefined)[];
  /** The levels the last frame that saw the block wanted (bit per level). */
  need: number;
  /** Depth along the view axis at that draw, and its tick. */
  depth: number;
  seen: number;
  /** Last screen-size level of a yard block, before the triangle budget. */
  yardLevel: number;
  /** Last published level per cell, with element zero for a level shared by the whole block. */
  shown?: Int8Array;
  /** Level chosen per unit by the last published selection (element zero: the whole block, -1 when split in cells;
   * `block.levels` for nothing), and its tick: the hysteresis of the next frame's choice. */
  chosen?: Int8Array;
  chosenTick?: number;
  /** Units of the block that change level on screen (buildingsLayer.ts). */
  fades?: LevelFade[];
  /** Tick of the last frame in which one of its wanted levels was not built: the block keeps its shown levels. */
  unbuilt?: number;
  /** Tick of the last frame in which one of its wanted units had nothing to draw, neither its level nor a shown one. */
  gap?: number;
  /** Order of its requests among the frame's, nearest first: the depth of a tilted frame, the distance to the centre
   * of a top view (where every block has the same depth). Absent: `depth`. */
  priority?: number;
  /** Mean weights of its block kind (BuildingBlockCache.expectedTriangles). */
  weights?: Float64Array;
  /** Squared ground distance from the point the camera looks at, whether or not the frame sees the block: the order of
   * the levels built ahead (BuildingBlockCache.work). Absent: slot order. */
  reach?: number;
  /** Its levels being made by the house workers, one bit a level (buildingsAway.ts). */
  away?: number;
  /** Some of its houses need the page. */
  stays?: boolean;
  /** Built without its coarsest level first (`coverFirst`): that level is still to make ahead. */
  owed?: boolean;
}

/** Blocks waiting for a level, lowest (rank, order, slot index) first: a binary heap whose entries are checked against
 * their block when they reach the top (BuildingBlockCache.top). A block whose request changes is pushed again, not
 * searched for; its outdated entries leave as they surface. */
class JobQueue {
  size = 0;
  private slot = new Int32Array(64);
  private rank = new Float32Array(64);
  private order = new Float64Array(64);
  private level = new Int8Array(64);
  get headSlot(): number {
    return this.slot[0];
  }
  get headRank(): number {
    return this.rank[0];
  }
  get headOrder(): number {
    return this.order[0];
  }
  get headLevel(): number {
    return this.level[0];
  }
  /** Adds an entry; `sorted` false defers the order to `heapify` (a queue made at once). */
  push(slot: number, rank: number, order: number, level: number, sorted = true): void {
    if (this.size === this.slot.length) {
      const n = this.size * 2,
        slots = new Int32Array(n),
        ranks = new Float32Array(n),
        orders = new Float64Array(n),
        levels = new Int8Array(n);
      slots.set(this.slot);
      ranks.set(this.rank);
      orders.set(this.order);
      levels.set(this.level);
      this.slot = slots;
      this.rank = ranks;
      this.order = orders;
      this.level = levels;
    }
    let i = this.size++;
    this.slot[i] = slot;
    this.rank[i] = rank;
    this.order[i] = order;
    this.level[i] = level;
    while (sorted && i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.before(i, parent)) break;
      this.swap(i, parent);
      i = parent;
    }
  }
  heapify(): void {
    for (let i = (this.size >> 1) - 1; i >= 0; i--) this.sink(i);
  }
  pop(): void {
    if (!this.size) return;
    this.size--;
    if (this.size) {
      this.swap(0, this.size);
      this.sink(0);
    }
  }
  private sink(i: number): void {
    for (;;) {
      const left = 2 * i + 1,
        right = left + 1;
      let first = i;
      if (left < this.size && this.before(left, first)) first = left;
      if (right < this.size && this.before(right, first)) first = right;
      if (first === i) return;
      this.swap(i, first);
      i = first;
    }
  }
  private before(a: number, b: number): boolean {
    if (this.rank[a] !== this.rank[b]) return this.rank[a] < this.rank[b];
    if (this.order[a] !== this.order[b]) return this.order[a] < this.order[b];
    return this.slot[a] < this.slot[b];
  }
  private swap(a: number, b: number): void {
    const slot = this.slot[a],
      rank = this.rank[a],
      order = this.order[a],
      level = this.level[a];
    this.slot[a] = this.slot[b];
    this.rank[a] = this.rank[b];
    this.order[a] = this.order[b];
    this.level[a] = this.level[b];
    this.slot[b] = slot;
    this.rank[b] = rank;
    this.order[b] = order;
    this.level[b] = level;
  }
}
const sameOrder = (a: number, b: number): boolean => a === b || (a !== a && b !== b);

export interface BuildingJob {
  panels?: FacadePanels;
  drawings: Uint32Array;
  slot: BuildingSlot;
  level: number;
  /** Made by the house workers: a few copies from the screen, it is not set aside. */
  sent?: boolean;
  next: number;
  parts: (BuildingPart | undefined)[];
  vertices: number;
  unique: number;
  cell: number;
  cellFirst: Int32Array;
  groundTiles?: GroundTiles;
  relief?: Float32Array;
  low: number;
  high: number;
  uploaded: number;
  vertexOffset: number;
  indexOffset: number;
  indexBytes: 0 | 2 | 4;
  /** Built ahead for a bare block, not asked by a frame: it goes on while no frame asks for another level. */
  overview?: boolean;
  /** First visible mesh, including a roof overview replacing boxes on approach. */
  cover?: boolean;
  buffer?: WebGLBuffer;
  indexBuffer?: WebGLBuffer;
  /** The ledger charge of `buffer` and `indexBuffer` while it uploads. */
  charge?: Allocation;
  /** Bytes of the meshed parts not uploaded yet. */
  partBytes: number;
  /** Vertex references uploaded so far. */
  refs: number;
  /** The references of the triangles that may cast a shadow (shadowReferences), their count, and their first one per
   * cell up to `shadowCell`. */
  shadow?: Uint32Array;
  shadowCount: number;
  shadowCell: number;
  shadowFirst: Int32Array;
  /** The inputs its parts were meshed with: a resumed job continues only with the same ones. */
  paint?: BuildingPaint;
  seat?: BuildingSeat;
  /** The colour slots it holds, handed over to its level. */
  slots?: BuildingColorSlots;
}
const jobBytes = (job: BuildingJob): number => job.partBytes + (job.panels?.data.byteLength ?? 0) + (job.shadow?.byteLength ?? 0) + (job.charge?.bytes ?? 0);
export class BuildingBlockCache {
  slots: BuildingSlot[] = [];
  blocks: BuildingBlock[] = [];
  bytes = 0;
  /** Bytes of the coarsest levels, part of `bytes` (OVERVIEW_SHARE). */
  private coarseBytes = 0;
  /** A coarsest level was evicted: no more are built ahead. */
  private spilled = false;
  /** Squared distance (BuildingSlot.reach) within which the bare blocks get their coarsest level before the frame's
   * finer levels: where the next pan, turn or zoom-out lands. The rest of the town follows them. */
  neighbourhood = Infinity;
  /** Smoothed meshing time of one building (ms): a chunk takes only as many buildings as the slice has time left for. */
  private buildingMs = 0.25;
  /** Parts never straddle a cell. A finished mesh is uploaded part by part to bound dense levels' work slices. */
  private pending: BuildingJob | undefined;
  /** Jobs set aside when their block left the view before its level was built, newest last. A 2D pan that crossed a
   * block used to throw its meshed parts away and mesh the whole block again on the way back. */
  private suspended: BuildingJob[] = [];
  /** Triangles and buildings of the levels installed so far, per block kind (houses, walls, yards…) and level: what a
   * level not built yet is expected to weigh in a frame's triangle budget. */
  private readonly weights = new Map<string, Float64Array>();
  /** The blocks of the frame that want a level (`front`: ranks 0, 2 and 2.5 of `work`) and the bare blocks built ahead
   * (`ahead`: ranks 1, 3 and 3.5), made again only when the frame's requests or the point aimed at change (`requested`,
   * `aim`): a frame at a still camera after a level was built keeps them. A level built, set aside or evicted pushes its
   * block again. */
  /** Give a bare block a first mesh before its detail. Off while the previous picture of
   * an edited town stands in for its blocks: nobody would see that level, and it doubled the meshing of an edit. */
  coverFirst = true;
  private tilted = false;
  private readonly front = new JobQueue();
  private readonly ahead = new JobQueue();
  private frontStale = true;
  private aheadStale = true;
  /** Neighbourhood levels built in a row while the frame waited for a finer level (NEIGHBOUR_RUN). */
  private aheadRun = 0;
  /** The blocks the last selection saw, with their requests (`need`) and order, its tick, and its revision. */
  private request: BuildingSlot[] = [];
  private requestNeed = new Int32Array(0);
  private requestOrder = new Float64Array(0);
  private requestCount = -1;
  private requestTick = -1;
  private requestRevision = 0;
  /** The point `aim` last measured the reach from, with the request revision it saw. */
  private aimX = NaN;
  private aimY = NaN;
  private aimRevision = -1;
  /** The tick of the running `work` (the blocks it pushes again are weighed for it). */
  private tick = -1;
  /** Rank, level and order of the last `frontKey` / `aheadKey`. */
  private keyLevel = 0;
  private keyOrder = 0;
  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly budgetBytes: () => number | undefined,
    private readonly depth: () => number = () => 1,
    private readonly terrain?: TerrainHeights,
    private readonly noteSubmission?: () => void,
    meshers?: HouseMeshers,
    /** Slots of the house workers were written. */
    slotsRead?: () => void,
  ) {
    if (meshers) this.away = new BuildingsAway(meshers, job => this.releaseJob(job), slotsRead);
  }
  private readonly away?: BuildingsAway;
  /** Levels the house workers finished, to upload; `hungry`: others wait for them. */
  private ready: BuildingJob[] = [];
  private hungry = false;
  /** A seated face read the mutable shaped terrain at an emitted vertex, possibly outside its owner's block. */
  readonly sampledGround = (x: number, y: number): void => {
    const job = this.pending,
      terrain = this.terrain;
    if (!job || !terrain || job.groundTiles === false) return;
    // The relief brush moves the grid under a mesh that is being made.
    if ((job.relief ??= terrain.data) !== terrain.data) {
      job.groundTiles = false;
      return;
    }
    const bx = Math.floor(x / SHAPE_BLOCK),
      by = Math.floor(y / SHAPE_BLOCK),
      side = Math.ceil(terrain.width / SHAPE_BLOCK);
    if (bx < 0 || by < 0 || bx >= side || by >= side) return;
    const key = by * side + bx,
      shape = terrain.shape,
      tile = shape?.ground[shape.index[key]];
    const tiles = job.groundTiles || (job.groundTiles = new Map<number, Float32Array | undefined>());
    if (!tiles.has(key)) tiles.set(key, tile);
    else if (tiles.get(key) !== tile) job.groundTiles = false;
  };
  private sameGround({ groundTiles }: { groundTiles?: GroundTiles }): boolean {
    if (groundTiles === false) return false;
    const shape = this.terrain?.shape;
    if (groundTiles) for (const [key, tile] of groundTiles) if (shape?.ground[shape.index[key]] !== tile) return false;
    return true;
  }
  /** The ground under a block's buildings is what its level was seated on. A tile is wide: an edit elsewhere in it keeps the level, which takes the new tile. */
  private sameGroundUnder(level: BuildingLevel, { minX, minY, maxX, maxY }: BuildingBlock): boolean {
    const { groundTiles } = level,
      terrain = this.terrain;
    if (groundTiles === false) return false;
    if (!groundTiles || !terrain) return true;
    const shape = terrain.shape,
      side = Math.ceil(terrain.width / SHAPE_BLOCK),
      node = (at: number, block: number): number => Math.max(0, Math.min(SHAPE_SIDE - 1, (at - block * SHAPE_BLOCK) / SHAPE_STEP));
    for (const [key, tile] of groundTiles) {
      const now = shape?.ground[shape.index[key]];
      if (now === tile) continue;
      const bx = key % side,
        by = Math.floor(key / side),
        i0 = Math.floor(node(minX - 2 * SHAPE_STEP, bx)),
        i1 = Math.ceil(node(maxX + 2 * SHAPE_STEP, bx));
      for (let j = Math.floor(node(minY - 2 * SHAPE_STEP, by)), last = Math.ceil(node(maxY + 2 * SHAPE_STEP, by)); j <= last; j++) for (let at = j * SHAPE_SIDE + i0; at <= j * SHAPE_SIDE + i1; at++) if ((now?.[at] ?? 0) !== (tile?.[at] ?? 0)) return false;
    }
    if (level.relief && !sameNaturalGround(level.relief, terrain, minX, minY, maxX, maxY)) return false;
    level.relief = terrain.data;
    for (const key of groundTiles.keys()) groundTiles.set(key, shape?.ground[shape.index[key]]);
    return true;
  }
  private weightsOf(slot: BuildingSlot): Float64Array {
    if (slot.weights) return slot.weights;
    const key = slot.block.key,
      kind = key.slice(key.lastIndexOf('/') + 1);
    let weights = this.weights.get(kind);
    if (!weights) this.weights.set(kind, (weights = new Float64Array(2 * WEIGHED_LEVELS)));
    return (slot.weights = weights);
  }
  private weigh(slot: BuildingSlot, level: number, vertices: number): void {
    if (level >= WEIGHED_LEVELS) return;
    const weights = this.weightsOf(slot);
    weights[2 * level] += vertices / 3;
    weights[2 * level + 1] += slot.block.buildings.length;
  }
  /** Triangles `buildings` buildings of the block are expected to draw at a level not built yet: the mean of the levels
   * built for its kind in this mesh set. Undefined before the first one. The selection weighs the frame with it, so a
   * far block the triangle budget would demote is never meshed at the level it cannot keep. */
  expectedTriangles(slot: BuildingSlot, level: number, buildings: number): number | undefined {
    if (level >= WEIGHED_LEVELS) return undefined;
    const weights = this.weightsOf(slot),
      weighed = weights[2 * level + 1];
    return weighed > 0 ? (weights[2 * level] / weighed) * buildings : undefined;
  }
  setBlocks(blocks: BuildingBlock[]): void {
    this.dropAway();
    for (const job of this.suspended) this.releaseJob(job);
    this.suspended.length = 0;
    this.blocks = blocks;
    this.slots = blocks.map((block, index) => ({ block, index, levels: new Array<BuildingLevel | undefined>(block.levels).fill(undefined), need: 0, depth: Infinity, seen: -1, yardLevel: 0 }));
    this.forgetRequests();
  }
  /** The slots, their levels or the pending job changed wholesale: the queues are made again, from the next request. */
  private forgetRequests(): void {
    this.frontStale = this.aheadStale = true;
    this.front.size = this.ahead.size = 0;
    this.request.length = 0;
    this.requestCount = -1;
    this.aimX = this.aimY = NaN;
  }
  /** The house workers have something to make, or made it. */
  private get made(): boolean {
    return this.hungry || !!this.away?.busy || this.ready.length > 0;
  }
  /** A level the last frame asked for is not built yet; the levels built ahead of the view do not count. */
  awaited(): boolean {
    return this.front.size > 0 || this.made || (!!this.pending && !this.pending.overview);
  }
  /** The blocks the frame's selection saw (`seen` at `tick`), after it set their `need`, `priority` and `depth`. The
   * queue of the frame's levels is made again only when they differ from the last selection's. */
  requested(visible: readonly BuildingSlot[], count: number, tick: number, tilted = false): void {
    this.requestTick = tick;
    let same = count === this.requestCount && tilted === this.tilted;
    this.tilted = tilted;
    for (let i = 0; same && i < count; i++) {
      const slot = visible[i];
      same = slot === this.request[i] && slot.need === this.requestNeed[i] && sameOrder(slot.priority ?? slot.depth, this.requestOrder[i]);
    }
    if (same) return;
    if (this.requestNeed.length < count) {
      this.requestNeed = new Int32Array(count * 2);
      this.requestOrder = new Float64Array(count * 2);
    }
    this.request.length = count;
    for (let i = 0; i < count; i++) {
      const slot = visible[i];
      this.request[i] = slot;
      this.requestNeed[i] = slot.need;
      this.requestOrder[i] = slot.priority ?? slot.depth;
    }
    this.requestCount = count;
    this.requestRevision++;
    this.frontStale = this.aheadStale = true;
  }
  /** How far each block lies from the point the camera looks at, seen or not, and the neighbourhood of the view:
   * NEIGHBOURHOOD_SPAN times as far as its farthest block in view. Measured again only when that point or the frame's
   * requests changed. */
  aim(tx: number, ty: number, tick: number): void {
    if (tx === this.aimX && ty === this.aimY && this.requestTick === tick && this.aimRevision === this.requestRevision) return;
    let far = 0;
    for (const slot of this.slots) {
      const b = slot.block,
        x = (b.minX + b.maxX) / 2 - tx,
        y = (b.minY + b.maxY) / 2 - ty,
        reach = (slot.reach = x * x + y * y);
      if (slot.seen === tick && reach > far) far = reach;
    }
    this.neighbourhood = Math.max(NEIGHBOURHOOD_MIN * NEIGHBOURHOOD_MIN, far * NEIGHBOURHOOD_SPAN * NEIGHBOURHOOD_SPAN);
    this.aimX = tx;
    this.aimY = ty;
    this.aimRevision = this.requestTick === tick ? this.requestRevision : -1;
    this.aheadStale = true;
  }
  /** setBlocks for the blocks of a new scene of the same town and geometry, taking the built levels of
   * `previous`'s blocks that hold the same buildings (same objects, same order) with the same ones beside them, in the
   * next block too (a wall closes the windows it stands against): only the blocks a local edit changed are built again. Then `previous` is cleared, unless `release` is false: the levels it did not hand over stay alive
   * there (a held presentation still draws them) and the caller clears it. Returns the blocks kept. */
  adoptBlocks(blocks: BuildingBlock[], previous: BuildingBlockCache, compatible: (block: BuildingBlock) => boolean, release = true): number {
    const previousSlots = new Map<string, BuildingSlot>();
    for (const slot of previous.slots) previousSlots.set(slot.block.key, slot);
    this.setBlocks(blocks);
    let kept = 0,
      keptLevels = 0;
    const same = this.slots.map(({ block }) => {
      const a = previousSlots.get(block.key)?.block.buildings,
        b = block.buildings;
      return !!a && a.length === b.length && a.every((building, i) => building === b[i]);
    });
    // Only what the blocks that differ hold can have come or gone. A town drawn anew keeps no block: nothing to look for.
    const unchanged = new Set(this.slots.filter((_, i) => same[i]).map(slot => slot.block.key)),
      others = (slots: readonly BuildingSlot[]) => slots.filter(slot => !unchanged.has(slot.block.key)).flatMap(slot => slot.block.buildings);
    // The buildings grouped into these blocks know their town; a block of lot walls alone has none.
    let town: ReturnType<typeof neighbourhoodOf>;
    for (const { block } of this.slots) if (unchanged.has(block.key) && !isBuildingProjection(block.buildings[0]) && (town = neighbourhoodOf(block.buildings[0]))) break;
    const beside = town && besideChanges(others(previous.slots), others(this.slots), town);
    for (const [i, slot] of this.slots.entries()) {
      const was = previousSlots.get(slot.block.key);
      if (!was || !same[i] || was.levels.length !== slot.levels.length || slot.block.buildings.some(building => beside?.has(building) && !isBuildingProjection(building) && houseRecord(building)) || !compatible(slot.block)) {
        countWork('volumes.changedBlock:' + slot.block.key.slice(slot.block.key.lastIndexOf('/') + 1));
        continue;
      }
      for (let i = 0; i < was.levels.length; i++) {
        const level = was.levels[i];
        if (!level) continue;
        if (!this.sameGroundUnder(level, slot.block)) {
          countWork('volumes.changedGround');
          continue;
        }
        slot.levels[i] = level;
        this.weigh(slot, i, level.vertices);
        keptLevels++;
        was.levels[i] = undefined;
        previous.bytes -= level.bytes;
        this.bytes += level.bytes;
        if (i === was.levels.length - 1) {
          previous.coarseBytes -= level.bytes;
          this.coarseBytes += level.bytes;
        }
        // Grouping estimates the vertical extent. Carry the measured bounds of this exact level.
        slot.block.low = Math.min(slot.block.low, level.low);
        slot.block.high = Math.max(slot.block.high, level.high);
      }
      slot.yardLevel = was.yardLevel;
      slot.shown = was.shown;
      kept++;
    }
    if (release) previous.clear();
    countWork('volumes.retainedLevels', keptLevels);
    return kept;
  }
  clear(): void {
    for (const slot of this.slots) for (let i = 0; i < slot.levels.length; i++) this.dropLevel(slot, i);
    this.slots = [];
    this.blocks = [];
    this.spilled = false;
    this.cancelPending();
  }
  private dropAway(): void {
    this.away?.clear();
    for (const job of this.ready) this.releaseJob(job);
    this.ready = [];
    this.hungry = false;
  }
  cancelPending(): void {
    this.dropAway();
    if (this.pending) this.releaseJob(this.pending);
    this.pending = undefined;
    for (const job of this.suspended) this.releaseJob(job);
    this.suspended.length = 0;
    this.forgetRequests();
  }
  private releaseJob(job: BuildingJob): void {
    if (job.buffer) this.gl.deleteBuffer(job.buffer);
    if (job.indexBuffer) this.gl.deleteBuffer(job.indexBuffer);
    job.charge?.release();
    job.slots?.release(job.slot.block.buildings, job.level);
    job.buffer = job.indexBuffer = job.charge = job.slots = undefined;
    job.slot.away = (job.slot.away ?? 0) & ~(1 << job.level);
  }
  private charge(owner: string, bytes: number): Allocation {
    return gpuContext(this.gl).ledger.charge({ owner, bytes, priority: 'required' })!;
  }
  /** The job of the block at this level set aside earlier, if its inputs and ground still hold. */
  private resumed(slot: BuildingSlot, level: number, paint: BuildingPaint, seat: BuildingSeat): BuildingJob | undefined {
    const i = this.suspended.findIndex(job => job.slot === slot && job.level === level);
    if (i < 0) return undefined;
    const [job] = this.suspended.splice(i, 1);
    if (job.paint === paint && job.seat === seat && this.sameGround(job)) return job;
    this.releaseJob(job);
    return undefined;
  }
  /** Every handle is dead: forget them without deleting. Their charges went with the ledger's generation; a release
   * still balances a ledger not told yet. */
  contextLost(): void {
    this.dropAway();
    for (const slot of this.slots)
      for (let i = 0; i < slot.levels.length; i++) {
        const level = slot.levels[i];
        level?.charge?.release();
        level?.slots?.release(slot.block.buildings, i);
        slot.levels[i] = undefined;
      }
    this.bytes = this.coarseBytes = 0;
    for (const job of [...this.suspended, ...(this.pending ? [this.pending] : [])]) {
      job.charge?.release();
      job.slots?.release(job.slot.block.buildings, job.level);
    }
    this.pending = undefined;
    this.suspended.length = 0;
    this.forgetRequests();
  }
  private readonly startJob = (slot: BuildingSlot, level: number): BuildingJob => ({
    slot,
    level,
    drawings: drawingSet(),
    low: Infinity,
    high: -Infinity,
    next: 0,
    parts: [],
    vertices: 0,
    unique: 0,
    cell: 0,
    cellFirst: new Int32Array(CELLS + 1),
    uploaded: 0,
    vertexOffset: 0,
    indexOffset: 0,
    indexBytes: 0,
    partBytes: 0,
    refs: 0,
    shadowCount: 0,
    shadowCell: 0,
    shadowFirst: new Int32Array(CELLS + 1),
  });

  private readonly dropLevel = (slot: BuildingSlot, index: number): void => {
    const gl = this.gl;
    const level = slot.levels[index];
    if (!level) return;
    gl.deleteBuffer(level.buffer);
    if (level.indexBuffer) gl.deleteBuffer(level.indexBuffer);
    gl.deleteVertexArray(level.vao);
    if (level.panels) gl.deleteVertexArray(level.panels.vao);
    if (level.shadow?.buffer) gl.deleteBuffer(level.shadow.buffer);
    if (level.shadow?.vao) gl.deleteVertexArray(level.shadow.vao);
    level.charge?.release();
    level.slots?.release(slot.block.buildings, index);
    level.dropped = true;
    this.bytes -= level.bytes;
    if (index === slot.levels.length - 1) this.coarseBytes -= level.bytes;
    slot.levels[index] = undefined;
  };
  /** A vertex array over a level's vertices, drawn through `indices` if any. */
  private vertexArray(buffer: WebGLBuffer, indices: WebGLBuffer | undefined): WebGLVertexArrayObject {
    const gl = this.gl,
      stride = BUILDING_STRIDE * 4;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    if (indices) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 36);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    if (indices) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    return vao;
  }
  /** Copies the parts of a finished job into its buffer until `deadline`; once all are in, the level is installed with
   * the index list of its triangles that may cast a house shadow. True when the level is installed. */
  private readonly uploadStep = (job: BuildingJob, deadline: number, tick: number): boolean => {
    const gl = this.gl;
    const stride = BUILDING_STRIDE * 4;
    gl.bindVertexArray(null);
    if (!job.buffer) {
      // WebGL2 reserves the all-ones index for primitive restart.
      const width = job.unique <= 65535 ? 2 : 4;
      if (job.unique * stride + job.vertices * width < job.vertices * stride) {
        job.indexBytes = width;
        job.indexBuffer = gl.createBuffer()!;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, job.indexBuffer);
        this.noteSubmission?.();
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, job.vertices * width, gl.STATIC_DRAW);
      }
      job.buffer = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, job.buffer);
      this.noteSubmission?.();
      const vertexBytes = Math.max(4, (job.indexBytes ? job.unique : job.vertices) * stride + (job.panels?.bytes ?? 0));
      gl.bufferData(gl.ARRAY_BUFFER, vertexBytes, gl.STATIC_DRAW);
      job.charge = this.charge('buildings:uploads', vertexBytes + job.vertices * job.indexBytes);
    } else {
      gl.bindBuffer(gl.ARRAY_BUFFER, job.buffer);
      if (job.indexBuffer) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, job.indexBuffer);
    }
    while (job.uploaded < job.parts.length) {
      const part = job.parts[job.uploaded]!;
      job.parts[job.uploaded++] = undefined;
      job.partBytes -= part.data.buffer.byteLength + part.indices.byteLength;
      // Parts never straddle a cell: the cells starting here start the part's shadow references too.
      while (job.shadowCell <= CELLS && job.cellFirst[job.shadowCell] <= job.refs) job.shadowFirst[job.shadowCell++] = job.shadowCount;
      if (part.indices.length) {
        const room = job.shadowCount + part.indices.length;
        if (!job.shadow || job.shadow.length < room) {
          const grown = new Uint32Array(Math.min(job.vertices, Math.max(room, 2 * (job.shadow?.length ?? 0))));
          if (job.shadow) grown.set(job.shadow.subarray(0, job.shadowCount));
          job.shadow = grown;
        }
        job.shadowCount = shadowReferences(part, !!job.indexBytes, job.refs, job.shadow, job.shadowCount);
        job.refs += part.indices.length;
        if (job.indexBytes) {
          // Dense levels can cross the 16-bit boundary in a later slice.
          let indices = part.indices;
          if (indices.BYTES_PER_ELEMENT !== job.indexBytes) indices = job.indexBytes === 2 ? new Uint16Array(indices) : new Uint32Array(indices);
          this.noteSubmission?.();
          gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, job.indexOffset, indices);
          gl.bufferSubData(gl.ARRAY_BUFFER, job.vertexOffset, part.data, 0, part.unique * BUILDING_STRIDE);
          job.indexOffset += indices.byteLength;
          job.vertexOffset += part.unique * stride;
        } else {
          const vertices = expandBuildingPart(part);
          this.noteSubmission?.();
          gl.bufferSubData(gl.ARRAY_BUFFER, job.vertexOffset, vertices);
          job.vertexOffset += part.data.byteLength;
        }
      }
      if (performance.now() >= deadline) break;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    if (job.indexBuffer) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    if (job.uploaded < job.parts.length) return false;
    while (job.shadowCell <= CELLS) job.shadowFirst[job.shadowCell++] = job.shadowCount;
    const vao = this.vertexArray(job.buffer, job.indexBuffer);
    const panels = job.panels?.count ? job.panels.upload(gl, job.buffer, job.vertexOffset) : undefined;
    const vertices = job.vertices + 6 * (job.panels?.count ?? 0);
    if (panels) {
      for (let i = 0; i <= CELLS; i++) job.cellFirst[i] += 6 * panels.cellFirst[i];
      countWork('volumes.facadePanels', job.panels!.count);
    }
    let bytes = job.vertexOffset + job.indexOffset + (job.panels?.bytes ?? 0),
      shadow: BuildingLevel['shadow'];
    // The shadow passes draw only the triangles that may cast one, through their own indices into the same vertices.
    if (job.shadowCount < vertices) {
      const indexBytes = (job.indexBytes ? job.unique : job.vertices) <= 65535 ? 2 : 4;
      shadow = { indexBytes, vertices: job.shadowCount, cellFirst: job.shadowFirst };
      if (job.shadowCount) {
        const list = job.shadow!.subarray(0, job.shadowCount);
        shadow.buffer = gl.createBuffer()!;
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, shadow.buffer);
        this.noteSubmission?.();
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indexBytes === 2 ? new Uint16Array(list) : list, gl.STATIC_DRAW);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
        shadow.vao = this.vertexArray(job.buffer, shadow.buffer);
        bytes += job.shadowCount * indexBytes;
      }
    }
    job.shadow = undefined;
    job.charge?.release();
    job.charge = undefined;
    job.slot.away = (job.slot.away ?? 0) & ~(1 << job.level);
    job.slot.levels[job.level] = {
      vao,
      buffer: job.buffer,
      indexBuffer: job.indexBuffer,
      indexBytes: job.indexBytes,
      panels,
      vertices,
      cellFirst: job.cellFirst,
      bytes,
      used: tick,
      groundTiles: job.groundTiles,
      drawings: job.drawings,
      relief: job.relief,
      low: job.low,
      high: job.high,
      shadow,
      charge: this.charge('buildings:levels', bytes),
      slots: job.slots,
    };
    job.slots = undefined;
    this.bytes += bytes;
    if (job.level === job.slot.levels.length - 1) this.coarseBytes += bytes;
    this.weigh(job.slot, job.level, vertices);
    countWork('volumes.meshUploadBytes', bytes);
    return true;
  };

  /** The GPU bytes this cache may hold. Extended depth retains more detail between views; an explicit memory limit
   * still takes precedence. */
  budget(): number {
    return this.budgetBytes() ?? BUDGET_BYTES * Math.min(4, this.depth());
  }
  /** Over budget: the levels drawn least recently go, never one of the last frame. The finer levels first: the coarsest
   * level of a block is what a district draws the moment the camera reaches it, and it stays while the coarsest levels
   * together hold less than OVERVIEW_SHARE of the budget. */
  private readonly evict = (tick: number): void => {
    const budget = this.budget();
    if (this.bytes <= budget) return;
    // Most overflows need at most one eviction, or every candidate is still in use. Keep those cases allocation-free.
    let oldest: BuildingSlot | undefined,
      oldestIndex = -1,
      oldestTick = tick;
    for (const slot of this.slots) {
      for (let index = 0; index < slot.levels.length - 1; index++) {
        const level = slot.levels[index];
        if (level && level.used < oldestTick) {
          oldest = slot;
          oldestIndex = index;
          oldestTick = level.used;
        }
      }
    }
    if (oldest) {
      this.dropLevel(oldest, oldestIndex);
      this.requeue(oldest);
      if (this.bytes <= budget) return;
    }
    const share = budget * OVERVIEW_SHARE;
    const candidates: { slot: BuildingSlot; index: number; used: number; coarse: boolean }[] = [];
    for (const slot of this.slots) {
      for (let index = 0; index < slot.levels.length; index++) {
        const level = slot.levels[index],
          coarse = index === slot.levels.length - 1;
        if (level && level.used < tick && (!coarse || this.coarseBytes > share)) candidates.push({ slot, index, used: level.used, coarse });
      }
    }
    // Stable sort preserves slot and level order for ties.
    candidates.sort((a, b) => Number(a.coarse) - Number(b.coarse) || a.used - b.used);
    for (const { slot, index, coarse } of candidates) {
      if (this.bytes <= budget || (coarse && this.coarseBytes <= share)) break;
      this.dropLevel(slot, index);
      this.requeue(slot);
      // Not once a coarsest level went: one built ahead then evicts another, which is bare again, without end.
      if (coarse) this.spilled = true;
    }
  };

  /** A tilted close view needs the native overview (main roof pans and gables) even if an earlier pan or top view
   * left boxes in the cache. A distant or deliberately boxed view still uses the cheap extrusion. */
  private firstLevel(slot: BuildingSlot): number {
    if (!this.coverFirst) return -1;
    const overview = slot.block.nearest + 1;
    if (this.tilted && slot.block.nearest && slot.need & ((2 << overview) - 1) && !slot.levels.slice(0, overview + 1).some(Boolean)) return overview;
    return slot.levels.some(Boolean) ? -1 : slot.block.levels - 1;
  }
  /** The rank of a block in view that wants a level (0: first coverage and foreground houses; 2: its coarsest; 2.5: a finer one), with
   * `keyLevel` and `keyOrder`; -1 when it wants none. */
  private frontKey(slot: BuildingSlot, tick: number): number {
    if (slot.seen !== tick || !slot.need) return -1;
    const coarsest = slot.block.levels - 1;
    this.keyOrder = slot.priority ?? slot.depth;
    this.keyLevel = this.firstLevel(slot);
    if (this.keyLevel >= 0) return 0;
    // The finest level it lacks among those the frame wanted.
    for (let l = 0; l <= coarsest; l++)
      if (slot.need & (1 << l) && !slot.levels[l] && !this.away?.takes(slot, l)) {
        this.keyLevel = l;
        // Fill roughly one row of visible blocks ahead of detailed houses. A long view into town can include
        // thousands of distant boxes, none of which should hold up the windows on the street below the eye.
        if (this.tilted && slot.block.nearest && l < slot.block.nearest + 2) {
          this.keyOrder += BUILDING_BLOCK;
          return 0;
        }
        return l === coarsest ? 2 : 2.5;
      }
    return -1;
  }
  /** The rank of a bare block the frame does not ask for (1: in the neighbourhood; 3: farther; 3.5: lot boundaries),
   * with `keyLevel` and `keyOrder`; -1 for any other block. */
  private aheadKey(slot: BuildingSlot, tick: number): number {
    const coarsest = slot.block.levels - 1,
      bare = !slot.levels.some(Boolean);
    if (bare ? slot.seen === tick && slot.need : !slot.owed || slot.levels[coarsest]) return -1;
    this.keyLevel = coarsest;
    this.keyOrder = slot.reach ?? Infinity;
    if (!bare) return 3;
    return slot.block.yard ? 3.5 : this.keyOrder <= this.neighbourhood ? 1 : 3;
  }
  /** A block's levels or job changed: its entry for what it wants now. */
  private requeue(slot: BuildingSlot): void {
    let rank = this.frontKey(slot, this.tick);
    if (rank >= 0) this.front.push(slot.index, rank, this.keyOrder, this.keyLevel);
    else if ((rank = this.aheadKey(slot, this.tick)) >= 0) this.ahead.push(slot.index, rank, this.keyOrder, this.keyLevel);
  }
  /** Makes the queues that are out of date: from the frame's request when it came for this tick, else from every block
   * (a caller that reports no selection; slots set by hand). */
  private refresh(tick: number): void {
    this.tick = tick;
    if (this.requestTick !== tick) {
      this.requestCount = -1;
      this.frontStale = this.aheadStale = true;
    }
    if (this.frontStale) {
      const known = this.requestCount >= 0,
        from = known ? this.request : this.slots,
        count = known ? this.requestCount : this.slots.length;
      this.front.size = 0;
      for (let i = 0; i < count; i++) {
        const slot = from[i],
          rank = this.frontKey(slot, tick);
        if (rank >= 0) this.front.push(slot.index, rank, this.keyOrder, this.keyLevel, false);
      }
      this.front.heapify();
      this.frontStale = false;
    }
    if (this.aheadStale) {
      this.ahead.size = 0;
      for (const slot of this.slots) {
        const rank = this.aheadKey(slot, tick);
        if (rank >= 0) this.ahead.push(slot.index, rank, this.keyOrder, this.keyLevel, false);
      }
      this.ahead.heapify();
      this.aheadStale = false;
    }
  }
  /** Drops the entries at the top of a queue that no longer hold, pushing their block again with what it wants now.
   * True when the top is a block that wants its level. */
  private top(queue: JobQueue, front: boolean): boolean {
    while (queue.size) {
      const slot = this.slots[queue.headSlot],
        rank = slot ? (front ? this.frontKey(slot, this.tick) : this.aheadKey(slot, this.tick)) : -1;
      if (rank === queue.headRank && this.keyLevel === queue.headLevel && sameOrder(this.keyOrder, queue.headOrder)) return true;
      queue.pop();
      if (rank >= 0) queue.push(slot.index, rank, this.keyOrder, this.keyLevel);
    }
    return false;
  }
  private setAside(job: BuildingJob): void {
    this.pending = undefined;
    this.suspended.push(job);
    let bytes = 0;
    for (const held of this.suspended) bytes += jobBytes(held);
    while (this.suspended.length > 1 && (this.suspended.length > SUSPENDED_JOBS || bytes > SUSPENDED_BYTES)) {
      const old = this.suspended.shift()!;
      bytes -= jobBytes(old);
      this.releaseJob(old);
    }
    this.requeue(job.slot);
  }

  /** Builds levels until `deadline`, one block at a time, in this order:
   *  0. first coverage in view, interleaved by depth with the visible houses' detail in a tilt;
   *  1. the coarsest level of the bare blocks around the view (`neighbourhood`), nearest first: the next pan or turn
   *     lands on buildings; NEIGHBOUR_RUN of them at a time while 2 waits;
   *  2. the levels the frame asked for, the coarsest ones first, then the nearest block;
   *  3. the coarsest level of the rest of the town, nearest first, the lot boundaries last.
   * 1 and 3 are built ahead (`prepareOverview`), within OVERVIEW_SHARE of the budget. True while more is pending. */
  work(deadline: number, tick: number, paint: BuildingPaint, seat: BuildingSeat, onBuilt: () => void, prepareOverview = true): boolean {
    if (this.away?.over()) this.frontStale = true;
    this.refresh(tick);
    this.feed(deadline, tick, paint, seat);
    const active = this.pending;
    if (active && !active.sent) {
      // The first mesh is useful across slices even when the frame ultimately wants only level 0. A pan
      // bringing distant blocks into view must not keep interrupting the same foreground detail job.
      const slot = active.slot,
        wanted = slot.seen === tick && slot.need && (slot.need & (1 << active.level) || this.firstLevel(slot) === active.level),
        urgent = this.top(this.front, true) && this.front.headRank === 0;
      if (!wanted && (!prepareOverview || !active.overview || this.bytes >= this.budget() || (this.tilted && urgent))) this.setAside(active);
      else if (!active.cover && urgent && (!this.tilted || this.front.headOrder < (slot.priority ?? slot.depth))) this.setAside(active);
    }
    let built = false;
    for (;;) {
      if (built) this.feed(deadline, tick, paint, seat);
      this.pending ??= this.ready.shift();
      if (!this.pending) {
        // The visible meshes alone may fill the cache. Do not allocate speculative
        // levels in that case, even if the quota for overview meshes is still free.
        const inView = this.top(this.front, true),
          budget = this.budget(),
          around = prepareOverview && !this.spilled && this.bytes < budget && this.coarseBytes < budget * OVERVIEW_SHARE && this.top(this.ahead, false);
        let queue: JobQueue;
        if (inView && this.front.headRank === 0) queue = this.front;
        else if (around && this.ahead.headRank === 1 && (!inView || this.aheadRun < NEIGHBOUR_RUN)) {
          queue = this.ahead;
          if (inView) this.aheadRun++;
        } else if (inView) {
          queue = this.front;
          this.aheadRun = 0;
        } else if (around) queue = this.ahead;
        else break;
        const next = this.slots[queue.headSlot],
          level = queue.headLevel,
          tier = queue.headRank;
        queue.pop();
        if (level < next.block.levels - 1 && !next.levels.some(Boolean)) next.owed = true;
        const held = this.resumed(next, level, paint, seat);
        const job = (this.pending = held ?? this.startJob(next, level));
        job.overview = tier === 1 || tier >= 3;
        job.cover = job.overview || this.firstLevel(next) === level;
        countWork(held ? 'volumes.blockLevelResumed' : job.overview ? 'volumes.blockOverview' : job.cover ? 'volumes.blockCover' : 'volumes.blockLevel');
      }
      const job = this.pending!;
      this.start(job, paint, seat);
      const cells = job.slot.block.cells,
        count = job.slot.block.buildings.length;
      while (job.next < count) {
        while (job.cell < CELLS && job.next >= cells[job.cell + 1]) {
          job.cellFirst[++job.cell] = job.vertices;
          if (job.panels) job.panels.cellFirst[job.cell] = job.panels.count;
        }
        // A crafted house can take a millisecond to mesh: a fixed chunk of BUILD_CHUNK held a 3 ms pan slice for 5 to
        // 12 ms. At least one building per slice, so a block always progresses.
        const room = Math.max(1, Math.min(BUILD_CHUNK, Math.floor((deadline - performance.now()) / this.buildingMs))),
          to = Math.min(count, job.next + room, job.cell < CELLS ? cells[job.cell + 1] : count),
          chunkStart = performance.now(),
          part = blockPart(job.slot.block, job.level, paint, seat!, job.next, to, job.panels, job.drawings);
        this.buildingMs = Math.max(0.02, this.buildingMs * 0.7 + ((performance.now() - chunkStart) / (to - job.next)) * 0.3);
        countWork('volumes.meshBuildingVisits', to - job.next);
        const indexed = indexBuildingPart(part, job.unique);
        if (job.panels) {
          indexed.low = Math.min(indexed.low, job.panels.low);
          indexed.high = Math.max(indexed.high, job.panels.high);
        }
        job.low = Math.min(job.low, indexed.low);
        job.high = Math.max(job.high, indexed.high);
        if (indexed.low < job.slot.block.low) job.slot.block.low = indexed.low;
        if (indexed.high > job.slot.block.high) job.slot.block.high = indexed.high;
        job.parts.push(indexed);
        job.partBytes += indexed.data.buffer.byteLength + indexed.indices.byteLength;
        job.unique += indexed.unique;
        job.vertices += indexed.indices.length;
        job.next = to;
        if (performance.now() >= deadline) break;
      }
      if (job.next >= count) {
        while (job.cell < CELLS) {
          job.cellFirst[++job.cell] = job.vertices;
          if (job.panels) job.panels.cellFirst[job.cell] = job.panels.count;
        }
      }
      if (job.next >= count && performance.now() < deadline && this.uploadStep(job, deadline, tick)) {
        this.pending = undefined;
        this.requeue(job.slot);
        // A frame is due only for a block the last frame saw; an overview built ahead shows nothing new.
        built ||= job.slot.seen === tick;
        // A long run of levels (a large town at the crafted detail) sheds the finer levels no frame draws as it goes.
        this.evict(tick);
      }
      if (performance.now() >= deadline) {
        if (built) onBuilt();
        return true;
      }
    }
    if (built) onBuilt();
    this.evict(tick);
    return this.made;
  }
  /** Keeps the house workers busy and takes what they made. */
  private feed(deadline: number, tick: number, paint: BuildingPaint, seat: BuildingSeat): void {
    if (!this.away) return;
    this.hungry = this.away.feed(this.requestCount < 0 ? this.slots : this.request, tick, (slot, level) => {
      const job = this.startJob(slot, level);
      job.sent = true;
      this.start(job, paint, seat);
      countWork('volumes.blockLevel');
      return job;
    });
    this.away.step(
      deadline,
      tick,
      paint,
      seat,
      job => void this.ready.push(job),
      slot => this.requeue(slot),
    );
  }
  /** What a job is meshed with, from its first building on. */
  private start(job: BuildingJob, paint: BuildingPaint, seat: BuildingSeat): void {
    if (!job.paint) {
      job.paint = paint;
      job.slots = paint.slots;
      job.slots?.hold(job.slot.block.buildings, job.level);
    }
    job.seat ??= seat;
    // The house levels up to the detailed one contain the windows and porch meshes. Keep the distant levels
    // at a single draw per block and skip all structures and lot boundaries.
    if (job.slot.block.nearest && job.level <= job.slot.block.nearest && paint.slots) job.panels ??= new FacadePanels(CELLS);
  }
}
