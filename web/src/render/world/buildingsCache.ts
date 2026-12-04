/** Building block/level cache owned by buildingsLayer. Builds bounded mesh parts, uploads them over work slices and evicts GPU levels without touching the last draw's resources. */
import { BUILDING_STRIDE, type BuildingPaint, type BuildingSeat } from './buildingsMesh';
import { BLOCK_CELLS, blockPart, type BuildingBlock } from './buildingsBlocks';
import { expandBuildingPart, indexBuildingPart, type BuildingPart } from './buildingsIndex';
import { SHAPE_BLOCK } from './groundShape';
import type { TerrainHeights } from './heights';
import { countWork } from '../workCount';
/** Buildings meshed between clock checks. */
const BUILD_CHUNK = 8;
/** GPU bytes retained by building levels; levels used by the last draw cannot be evicted. */
const BUDGET_BYTES = 96 * 1024 * 1024;
const CELLS = BLOCK_CELLS * BLOCK_CELLS;
/** Unfinished jobs kept for a block that left the view (a pan sweeping past): its next visit resumes them. */
const SUSPENDED_JOBS = 8;
/** Levels a block kind keeps a mean weight for (BuildingBlock.levels is three). */
const WEIGHED_LEVELS = 4;
/** Share of the budget the coarsest levels of the town may hold without being evicted: the boxes of every block, made
 * ahead and kept, so a district the camera reaches always has something to draw. They are a small part of a detailed
 * frame; past this share (a tiny explicit budget, a huge town) they are evicted like the others. */
const OVERVIEW_SHARE = 0.25;
/** GroundShape shares unchanged tiles by identity. A missing tile is natural ground; false marks a job
 * which sampled two revisions of one tile in different work slices. */
type GroundTiles = Map<number, Float32Array | undefined> | false;
export interface BuildingLevel {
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
  low: number;
  high: number;
}
export interface BuildingSlot {
  block: BuildingBlock;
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
}

interface BuildingJob {
  slot: BuildingSlot;
  level: number;
  next: number;
  parts: (BuildingPart | undefined)[];
  vertices: number;
  unique: number;
  cell: number;
  cellFirst: Int32Array;
  groundTiles?: GroundTiles;
  low: number;
  high: number;
  uploaded: number;
  vertexOffset: number;
  indexOffset: number;
  indexBytes: 0 | 2 | 4;
  /** Built ahead for a bare block, not asked by a frame: it goes on while no frame asks for another level. */
  overview?: boolean;
  /** The first level of a block that has none (its coarsest): never set aside for a block in view with nothing to draw. */
  cover?: boolean;
  buffer?: WebGLBuffer;
  indexBuffer?: WebGLBuffer;
  /** The inputs its parts were meshed with: a resumed job continues only with the same ones. */
  paint?: BuildingPaint;
  seat?: BuildingSeat;
}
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
  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly budgetBytes: () => number | undefined,
    private readonly depth: () => number = () => 1,
    private readonly terrain?: TerrainHeights,
    private readonly noteSubmission?: () => void,
  ) {}
  /** A seated face read the mutable shaped terrain at an emitted vertex, possibly outside its owner's block. */
  readonly sampledGround = (x: number, y: number): void => {
    const job = this.pending,
      terrain = this.terrain;
    if (!job || !terrain || job.groundTiles === false) return;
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
    for (const job of this.suspended) this.releaseJob(job);
    this.suspended.length = 0;
    this.blocks = blocks;
    this.slots = blocks.map(block => ({ block, levels: new Array<BuildingLevel | undefined>(block.levels).fill(undefined), need: 0, depth: Infinity, seen: -1, yardLevel: 0 }));
  }
  /** setBlocks for the blocks of a new scene of the same town, relief and geometry, taking the built levels of
   * `previous`'s blocks that hold the same buildings (same objects, same order): only the blocks a local edit changed
   * are built again. Then `previous` is cleared, unless `release` is false: the levels it did not hand over stay alive
   * there (a held presentation still draws them) and the caller clears it. Returns the blocks kept. */
  adoptBlocks(blocks: BuildingBlock[], previous: BuildingBlockCache, compatible: (block: BuildingBlock) => boolean, release = true): number {
    const previousSlots = new Map<string, BuildingSlot>();
    for (const slot of previous.slots) previousSlots.set(slot.block.key, slot);
    this.setBlocks(blocks);
    let kept = 0,
      keptLevels = 0;
    for (const slot of this.slots) {
      const was = previousSlots.get(slot.block.key),
        a = was?.block.buildings,
        b = slot.block.buildings;
      if (!was || !a || a.length !== b.length || was.levels.length !== slot.levels.length || a.some((building, i) => building !== b[i]) || !compatible(slot.block)) continue;
      for (let i = 0; i < was.levels.length; i++) {
        const level = was.levels[i];
        if (!level || !this.sameGround(level)) continue;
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
  cancelPending(): void {
    if (this.pending) this.releaseJob(this.pending);
    this.pending = undefined;
    for (const job of this.suspended) this.releaseJob(job);
    this.suspended.length = 0;
  }
  private releaseJob(job: BuildingJob): void {
    if (job.buffer) this.gl.deleteBuffer(job.buffer);
    if (job.indexBuffer) this.gl.deleteBuffer(job.indexBuffer);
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
  contextLost(): void {
    for (const slot of this.slots) slot.levels.fill(undefined);
    this.bytes = this.coarseBytes = 0;
    this.pending = undefined;
    this.suspended.length = 0;
  }
  private readonly startJob = (slot: BuildingSlot, level: number): BuildingJob => ({
    slot,
    level,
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
  });

  private readonly dropLevel = (slot: BuildingSlot, index: number): void => {
    const gl = this.gl;
    const level = slot.levels[index];
    if (!level) return;
    gl.deleteBuffer(level.buffer);
    if (level.indexBuffer) gl.deleteBuffer(level.indexBuffer);
    gl.deleteVertexArray(level.vao);
    level.dropped = true;
    this.bytes -= level.bytes;
    if (index === slot.levels.length - 1) this.coarseBytes -= level.bytes;
    slot.levels[index] = undefined;
  };
  /** Copies the parts of a finished job into its buffer until `deadline`; once all are in, the level is installed.
   * True when the level is installed. */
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
      gl.bufferData(gl.ARRAY_BUFFER, Math.max(4, (job.indexBytes ? job.unique : job.vertices) * stride), gl.STATIC_DRAW);
    } else {
      gl.bindBuffer(gl.ARRAY_BUFFER, job.buffer);
      if (job.indexBuffer) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, job.indexBuffer);
    }
    while (job.uploaded < job.parts.length) {
      const part = job.parts[job.uploaded]!;
      job.parts[job.uploaded++] = undefined;
      if (part.indices.length) {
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
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    if (job.indexBuffer) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, job.indexBuffer);
    gl.bindBuffer(gl.ARRAY_BUFFER, job.buffer);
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
    const bytes = job.vertexOffset + job.indexOffset;
    job.slot.levels[job.level] = { vao, buffer: job.buffer, indexBuffer: job.indexBuffer, indexBytes: job.indexBytes, vertices: job.vertices, cellFirst: job.cellFirst, bytes, used: tick, groundTiles: job.groundTiles, low: job.low, high: job.high };
    this.bytes += bytes;
    if (job.level === job.slot.levels.length - 1) this.coarseBytes += bytes;
    this.weigh(job.slot, job.level, job.vertices);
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
      // Not once a coarsest level went: one built ahead then evicts another, which is bare again, without end.
      if (coarse) this.spilled = true;
    }
  };

  /** A block the frame draws has no level at all. */
  private uncovered(tick: number): boolean {
    for (const slot of this.slots) if (slot.seen === tick && slot.need && !slot.levels.some(Boolean)) return true;
    return false;
  }
  private setAside(job: BuildingJob): void {
    this.pending = undefined;
    this.suspended.push(job);
    if (this.suspended.length > SUSPENDED_JOBS) this.releaseJob(this.suspended.shift()!);
  }

  /** Builds levels until `deadline`, one block at a time, in this order:
   *  0. the coarsest level of a block the frame draws that has no level yet: it is drawn in place of the level the
   *     frame asked for until that one is built (buildingsLayer.ts), so no district in view stays empty;
   *  1. the coarsest level of the bare blocks around the view (`neighbourhood`), nearest first: the next pan or turn
   *     lands on buildings;
   *  2. the levels the frame asked for, the coarsest ones first, then the nearest block;
   *  3. the coarsest level of the rest of the town, nearest first, the lot boundaries last.
   * 1 and 3 are built ahead (`prepareOverview`), within OVERVIEW_SHARE of the budget. True while more is pending. */
  work(deadline: number, tick: number, paint: BuildingPaint, seat: BuildingSeat, onBuilt: () => void, prepareOverview = true): boolean {
    const active = this.pending;
    // A level the frame no longer asks for (its block left the view, the budget chose another) is set aside for the
    // levels it does ask for. A level built ahead goes on in the views that prepare them. A finer level under way
    // yields to a block in view that has nothing to draw.
    if (active && (!prepareOverview || !active.overview) && (active.slot.seen !== tick || !(active.slot.need & (1 << active.level)))) this.setAside(active);
    else if (active && !active.cover && this.uncovered(tick)) this.setAside(active);
    let built = false;
    for (;;) {
      if (!this.pending) {
        let next: BuildingSlot | undefined,
          level = 0,
          tier = Infinity,
          nextOrder = Infinity;
        const ahead = prepareOverview && !this.spilled && this.coarseBytes < this.budget() * OVERVIEW_SHARE;
        for (const slot of this.slots) {
          const coarsest = slot.block.levels - 1,
            bare = !slot.levels.some(Boolean);
          let rank: number,
            wanted = coarsest,
            order: number;
          if (slot.seen === tick && slot.need) {
            order = slot.priority ?? slot.depth;
            if (bare) rank = 0;
            else {
              // The finest level it lacks among those the frame wanted.
              wanted = -1;
              for (let l = 0; l <= coarsest; l++)
                if (slot.need & (1 << l) && !slot.levels[l]) {
                  wanted = l;
                  break;
                }
              if (wanted < 0) continue;
              rank = wanted === coarsest ? 2 : 2.5;
            }
          } else if (ahead && bare) {
            order = slot.reach ?? Infinity;
            rank = slot.block.yard ? 3.5 : order <= this.neighbourhood ? 1 : 3;
          } else continue;
          if (rank < tier || (rank === tier && order < nextOrder)) {
            next = slot;
            level = wanted;
            tier = rank;
            nextOrder = order;
          }
        }
        if (!next) break;
        const held = this.resumed(next, level, paint, seat),
          job = (this.pending = held ?? this.startJob(next, level));
        job.overview = tier === 1 || tier >= 3;
        job.cover = tier < 2 || tier >= 3;
        countWork(held ? 'volumes.blockLevelResumed' : job.overview ? 'volumes.blockOverview' : tier === 0 ? 'volumes.blockCover' : 'volumes.blockLevel');
      }
      const job = this.pending!;
      job.paint ??= paint;
      job.seat ??= seat;
      const cells = job.slot.block.cells,
        count = job.slot.block.buildings.length;
      while (job.next < count) {
        while (job.cell < CELLS && job.next >= cells[job.cell + 1]) job.cellFirst[++job.cell] = job.vertices;
        // A crafted house can take a millisecond to mesh: a fixed chunk of BUILD_CHUNK held a 3 ms pan slice for 5 to
        // 12 ms. At least one building per slice, so a block always progresses.
        const room = Math.max(1, Math.min(BUILD_CHUNK, Math.floor((deadline - performance.now()) / this.buildingMs))),
          to = Math.min(count, job.next + room, job.cell < CELLS ? cells[job.cell + 1] : count),
          chunkStart = performance.now(),
          part = blockPart(job.slot.block, job.level, paint, seat!, job.next, to);
        this.buildingMs = Math.max(0.02, this.buildingMs * 0.7 + ((performance.now() - chunkStart) / (to - job.next)) * 0.3);
        countWork('volumes.meshBuildingVisits', to - job.next);
        const indexed = indexBuildingPart(part, job.unique);
        job.low = Math.min(job.low, indexed.low);
        job.high = Math.max(job.high, indexed.high);
        if (indexed.low < job.slot.block.low) job.slot.block.low = indexed.low;
        if (indexed.high > job.slot.block.high) job.slot.block.high = indexed.high;
        job.parts.push(indexed);
        job.unique += indexed.unique;
        job.vertices += indexed.indices.length;
        job.next = to;
        if (performance.now() >= deadline) break;
      }
      if (job.next >= count) {
        while (job.cell < CELLS) job.cellFirst[++job.cell] = job.vertices;
      }
      if (job.next >= count && performance.now() < deadline && this.uploadStep(job, deadline, tick)) {
        this.pending = undefined;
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
    return false;
  }
}
