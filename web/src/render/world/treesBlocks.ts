/** Modelled world trees in view-independent blocks. Every distance draws ranges of the same shuffled array.
 * Detail and thinning follow the projected size of a stand tree in CSS pixels. */
import { forestHash } from '../../../../rust/bridge/terrainForest';
import { buildNearTreesSteps, TREE_STRIDE, type TreeInputs } from '../terrain3dTrees';
import type { TreeBuildings } from './treesBuildings';
import type { TreeSamples } from './treesContent';
import type { TreeYards } from './paintedTrees3d';

/** Side of a block of trees (m): a multiple of the builder's own block. About 600 trees in a dense stand. */
import { TREE_VOLUME_BLOCK as TREES_BLOCK } from '../../../../rust/bridge/treeOwnership';
export { TREES_BLOCK };
/** Height of the tree a block's screen size is measured with (m): a typical stand tree. */
export const TREE_SIZE_M = 15;
/** A block has one stable instance order for all distances and detail levels. */
export interface TreeBlock {
  data: Float32Array;
  count: number;
  ids?: Uint32Array;
  samples: TreeSamples;
}

/** The instances of the block (bx, by). One step per 24 m of the block. */
export function* treeBlockSteps(inputs: TreeInputs, bx: number, by: number, buildings?: TreeBuildings, yards?: TreeYards): Generator<void, TreeBlock> {
  const minX = bx * TREES_BLOCK,
    minY = by * TREES_BLOCK;
  const water: number[] = [],
    height: number[] = [],
    slope: number[] = [];
  const emitted: number[] = [];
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
  const trees = painted ? yield* painted.blockSteps(observed, minX, minY, TREES_BLOCK, yards) : yield* buildNearTreesSteps(observed, { x: minX, y: minY, forwardX: 0, forwardY: 1, area: { minX, minY, maxX: minX + TREES_BLOCK, maxY: minY + TREES_BLOCK } });
  // The footprint filter and the stable order take their own step, apart from the last placement band.
  yield;
  let count = 0;
  for (let i = 0; i < trees.length; i += TREE_STRIDE) {
    if (buildings && !buildings.keeps(trees[i], trees[i + 1], trees[i + 3])) continue;
    const to = count++ * TREE_STRIDE;
    emitted[to / TREE_STRIDE] = emitted[i / TREE_STRIDE];
    if (to !== i) trees.copyWithin(to, i, i + TREE_STRIDE);
    trees[to] -= minX;
    trees[to + 1] -= minY;
  }
  // Every prefix samples the whole block, including plantations of equal-height trees. Grass fills the tail.
  const rank = Uint32Array.from({ length: count }, (_, i) => forestHash(Math.round(trees[i * TREE_STRIDE] * 16), Math.round(trees[i * TREE_STRIDE + 1] * 16), bx, by));
  const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => Number(trees[a * TREE_STRIDE + 7] < 0) - Number(trees[b * TREE_STRIDE + 7] < 0) || rank[a] - rank[b]);
  const ids = Uint32Array.from(order, i => emitted[i]);
  const data = new Float32Array(count * TREE_STRIDE);
  order.forEach((from, to) => data.set(trees.subarray(from * TREE_STRIDE, (from + 1) * TREE_STRIDE), to * TREE_STRIDE));
  return { data, count, ids, samples: { water: Float64Array.from(water), height: Float64Array.from(height), slope: slopeAt && Float64Array.from(slope) } };
}

const transition = (pixels: number, start: number, end: number): number => {
  const t = Math.min(1, Math.max(0, (pixels - start) / (end - start)));
  return t * t * (3 - 2 * t);
};
/** Cumulative shares upgraded from the impostor to a solid crown, then to the close mesh. */
export const treeSolidShare = (pixels: number): number => transition(pixels, 18, 38);
export const treeCloseShare = (pixels: number): number => transition(pixels, 64, 112);
/** At a distance the ground's stand pigment can carry the forest without subpixel trees. */
export const treeDrawShare = (pixels: number): number => Math.min(1, (pixels / 5) ** 2) * transition(pixels, 1, 2);
export function treeDrawCount(count: number, pixels: number): number {
  return Math.round(count * treeDrawShare(pixels));
}

/** Cheap publication stamp. TreeContent and the block's callback samples decide whether its contents changed. */
export function treeInputsKey(inputs: Omit<TreeInputs, 'height'>): string {
  return [
    inputs.field.key,
    inputs.occupation?.key,
    inputs.occupation?.detail?.key,
    inputs.seed,
    inputs.renderV2,
    inputs.zone,
    // The season, crown snow and the calendar's colours are draw uniforms (treeSeasonUniforms): only the larch share places trees.
    inputs.climateZone,
    inputs.calendar?.larch,
    inputs.painted?.key ?? '',
    inputs.climate.temperature,
    inputs.climate.precipitation,
  ].join('|');
}
