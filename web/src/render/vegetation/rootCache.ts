/**
 * One root-block cache for every consumer of a tree family (R-5 R5-3, docs/RENDER_PIPELINES_PLAN.md "Caching and
 * invalidation"): the roots of a 96 m block (TREE_VOLUME_BLOCK) of one placement family, made once and read by the 3D trees
 * layer (world/treesBlocks.ts), the 3D export (v2/exportTrees.ts) and any other instance buffer of that family.
 *
 * A block is updated only where the map changed:
 * - a new forest field (biome, climate, seed, displayed water): every block of every family goes;
 * - an edit (roads, buildings' occupation, land use, clearings): TreeContent.rootKey changes only for the blocks whose rasters
 *   or exact geometry it reaches, the other blocks hit;
 * - a style setting (the family's placement parameters, TreeContent.look): that family's blocks go, the others stay;
 * - a season: nothing (a draw uniform, in no key).
 * Building footprints are no part of a root block: the callers filter them (TreeBuildings), so a town edit filters cached
 * roots again. The water, height and slope callbacks are checked against the samples recorded while the block was made.
 *
 * A block holds its roots in world metres and in the stable draw order of the tree layer (a hash of the position, grass
 * last), so a filtered subset keeps that order.
 */
import { forestHash } from '../../../../rust/bridge/terrainForest';
import { TREE_VOLUME_BLOCK } from '../../../../rust/bridge/treeOwnership';
import { buildNearTreesSteps, TREE_STRIDE, type TreeInputs } from '../terrain3dTrees';
import { treeSamplesMatch, type TreeContent, type TreeSamples } from '../world/treesContent';
import type { TreeYards } from '../world/paintedTrees3d';

/** A family's roots in one block: TREE_STRIDE floats each, world coordinates, draw order. */
export interface RootBlock {
  data: Float32Array;
  count: number;
  ids: Uint32Array;
  samples: TreeSamples;
}
export type RootFamilyId = 'physical' | 'painted' | 'paper';
/** The family a tree source places: the Satellite stand, the Painted map woods or the Parchment marks. */
export const rootFamilyOf = (inputs: Pick<TreeInputs, 'painted'>): RootFamilyId => (!inputs.painted ? 'physical' : inputs.painted.atlas === 'paper' ? 'paper' : 'painted');

interface Entry extends RootBlock {
  content: string;
  bytes: number;
}
interface Family {
  look: string;
  blocks: Map<number, Entry>;
}
const sampleBytes = (s: TreeSamples): number => s.water.byteLength + s.height.byteLength + (s.slope?.byteLength ?? 0);

/** Triples (x, y, value) of a callback, in a typed buffer reused from block to block: a dense block records some 20,000 numbers. */
class SampleLog {
  private values = new Float64Array(3 << 12);
  private size = 0;
  push(x: number, y: number, value: number): void {
    if (this.size === this.values.length) {
      const grown = new Float64Array(2 * this.size);
      grown.set(this.values);
      this.values = grown;
    }
    this.values[this.size] = x;
    this.values[this.size + 1] = y;
    this.values[this.size + 2] = value;
    this.size += 3;
  }
  take(): Float64Array<ArrayBuffer> {
    const taken = this.values.slice(0, this.size);
    this.size = 0;
    return taken;
  }
}
/** Logs out of use. A block is made over several slices, and another may start meanwhile (3D export). */
const spareLogs: SampleLog[] = [];
const sampleLog = (): SampleLog => spareLogs.pop() ?? new SampleLog();

/** The roots of a block as the family places them, with the callback samples that validate them. Made here for the page, and in
 * the root workers (rootJobs.ts) for the physical family. */
export function* rootBlockSteps(inputs: TreeInputs, bx: number, by: number, yards?: TreeYards): Generator<void, RootBlock> {
  const minX = bx * TREE_VOLUME_BLOCK,
    minY = by * TREE_VOLUME_BLOCK;
  const water = sampleLog(),
    height = sampleLog(),
    slope = sampleLog(),
    emitted: number[] = [];
  const slopeAt = inputs.slope;
  const observed: TreeInputs = {
    ...inputs,
    emittedId: (_id, cell) => emitted.push(cell),
    water: (x, y) => {
      const value = inputs.water(x, y);
      water.push(x, y, value);
      return value;
    },
    height: (x, y) => {
      const value = inputs.height(x, y);
      height.push(x, y, value ?? NaN);
      return value;
    },
    slope:
      slopeAt &&
      ((x, y) => {
        const value = slopeAt(x, y);
        slope.push(x, y, value);
        return value;
      }),
  };
  // The Painted map and the Parchment stand their 2D trees as billboards on the same roots (paintedTrees3d.ts).
  const painted = inputs.painted;
  const trees = painted
    ? yield* painted.blockSteps(observed, minX, minY, TREE_VOLUME_BLOCK, yards)
    : yield* buildNearTreesSteps(yards ? { ...observed, yards: yards.modelled(bx, by) } : observed, { x: minX, y: minY, forwardX: 0, forwardY: 1, area: { minX, minY, maxX: minX + TREE_VOLUME_BLOCK, maxY: minY + TREE_VOLUME_BLOCK } });
  // The stable order takes its own step, apart from the last placement band.
  yield;
  const count = trees.length / TREE_STRIDE;
  // Every prefix samples the whole block, including plantations of equal-height trees. Grass fills the tail.
  // One exact number per root sorts them natively: grass (1 bit), hash (32 bits), place in the stream (20 bits).
  const PLACES = 2 ** 20,
    order = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const at = i * TREE_STRIDE,
      rank = forestHash(Math.round(Math.fround(trees[at] - minX) * 16), Math.round(Math.fround(trees[at + 1] - minY) * 16), bx, by);
    order[i] = ((trees[at + 7] < 0 ? 2 ** 32 : 0) + rank) * PLACES + i;
  }
  order.sort();
  const data = new Float32Array(count * TREE_STRIDE),
    ids = new Uint32Array(count);
  for (let to = 0; to < count; to++) {
    const place = order[to] % PLACES,
      from = place * TREE_STRIDE,
      at = to * TREE_STRIDE;
    for (let k = 0; k < TREE_STRIDE; k++) data[at + k] = trees[from + k];
    ids[to] = emitted[place];
  }
  const samples = { water: water.take(), height: height.take(), slope: slopeAt && slope.take() };
  spareLogs.push(water, height, slope);
  return { data, count, ids, samples };
}

export class TreeRootCache {
  private readonly families = new Map<RootFamilyId, Family>();
  private field: string | undefined;
  private bytes = 0;
  /** Blocks made and blocks served from the cache (diagnostics and tests). */
  readonly stats = { built: 0, hits: 0 };
  constructor(readonly maxBytes: number) {}

  /** The roots of block (bx, by) for this source: cached when its content key and callback samples still hold. `content`
   * is the source's TreeContent (one per publication, shared with the caller's own block keys). */
  *blockSteps(inputs: TreeInputs, content: TreeContent, bx: number, by: number, yards?: TreeYards): Generator<void, RootBlock> {
    const held = this.held(inputs, content, bx, by);
    if (held) return held;
    const blocks = this.familyOf(inputs, content);
    const block = yield* rootBlockSteps(inputs, bx, by, yards);
    // The family may have been replaced while the block was made: keep it only if it is still the current one.
    if (this.families.get(rootFamilyOf(inputs))?.blocks === blocks) this.keep(inputs, content, bx, by, block);
    else this.stats.built++;
    return block;
  }

  /** The cached roots of block (bx, by), when they still hold for this source. */
  held(inputs: TreeInputs, content: TreeContent, bx: number, by: number): RootBlock | undefined {
    const blocks = this.familyOf(inputs, content),
      key = by * 65536 + bx,
      held = blocks.get(key);
    if (!held || held.content !== content.rootKey(bx, by) || !treeSamplesMatch(held.samples, inputs)) return undefined;
    // Most recently used last: the eviction walks the map from its start.
    blocks.delete(key);
    blocks.set(key, held);
    this.stats.hits++;
    return held;
  }

  /** Keeps the roots just made of block (bx, by) for this source, here or by a root worker. */
  keep(inputs: TreeInputs, content: TreeContent, bx: number, by: number, block: RootBlock): void {
    this.stats.built++;
    const blocks = this.familyOf(inputs, content),
      key = by * 65536 + bx,
      entry: Entry = { ...block, content: content.rootKey(bx, by), bytes: block.data.byteLength + block.ids.byteLength + sampleBytes(block.samples) };
    this.drop(blocks, key);
    blocks.set(key, entry);
    this.bytes += entry.bytes;
    this.evict();
  }

  /** Every block, every family. */
  clear(): void {
    this.families.clear();
    this.bytes = 0;
  }

  /** Blocks held for a family (tests and diagnostics). */
  size(family: RootFamilyId): number {
    return this.families.get(family)?.blocks.size ?? 0;
  }

  private familyOf(inputs: TreeInputs, content: TreeContent): Map<number, Entry> {
    // A new forest field changes every root of the map.
    if (inputs.field.key !== this.field) {
      this.clear();
      this.field = inputs.field.key;
    }
    const id = rootFamilyOf(inputs);
    let family = this.families.get(id);
    // Another placement setting of this family (spacing, density, shares, seed, climate): its blocks go, the others stay.
    if (family && family.look !== content.look) {
      for (const entry of family.blocks.values()) this.bytes -= entry.bytes;
      family = undefined;
    }
    if (!family) this.families.set(id, (family = { look: content.look, blocks: new Map() }));
    return family.blocks;
  }

  private drop(blocks: Map<number, Entry>, key: number): void {
    const entry = blocks.get(key);
    if (!entry) return;
    this.bytes -= entry.bytes;
    blocks.delete(key);
  }

  private evict(): void {
    for (const family of this.families.values())
      for (const key of family.blocks.keys()) {
        if (this.bytes <= this.maxBytes) return;
        this.drop(family.blocks, key);
      }
  }
}

/** The page's one root cache: about 1000 dense Satellite blocks, or every block a long 3D range and an export need. */
export const treeRoots = new TreeRootCache(96 * 1024 * 1024);
