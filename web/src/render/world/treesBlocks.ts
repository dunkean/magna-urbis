/** Modelled world trees in view-independent blocks. Every distance draws ranges of the same shuffled array.
 * Detail and thinning follow the projected size of a stand tree in CSS pixels. */
import type { TreeInputs } from '../terrain3dTrees';
import { TREE_STRIDE } from '../terrain3dTrees';
import type { TreeBuildings } from './treesBuildings';
import { TreeContent, type TreeSamples } from './treesContent';
import type { TreeYards } from './paintedTrees3d';
import { treeRoots } from '../vegetation/rootCache';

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

/** The instances of the block (bx, by): the family's cached roots (render/vegetation/rootCache.ts) off the town footprints,
 * block-local. `content`: the source's TreeContent, shared with the caller's block keys. */
export function* treeBlockSteps(inputs: TreeInputs, bx: number, by: number, buildings?: TreeBuildings, yards?: TreeYards, content = new TreeContent(inputs, buildings, yards)): Generator<void, TreeBlock> {
  const minX = bx * TREES_BLOCK,
    minY = by * TREES_BLOCK;
  const roots = yield* treeRoots.blockSteps(inputs, content, bx, by, yards);
  // The footprint filter keeps the roots' stable order.
  const data = new Float32Array(roots.data.length),
    ids = new Uint32Array(roots.count);
  let count = 0;
  for (let i = 0; i < roots.count; i++) {
    const at = i * TREE_STRIDE;
    if (buildings && !buildings.keeps(roots.data[at], roots.data[at + 1], roots.data[at + 3])) continue;
    const to = count * TREE_STRIDE;
    data.set(roots.data.subarray(at, at + TREE_STRIDE), to);
    data[to] -= minX;
    data[to + 1] -= minY;
    ids[count++] = roots.ids[i];
  }
  return { data: count === roots.count ? data : data.slice(0, count * TREE_STRIDE), count, ids: count === roots.count ? ids : ids.slice(0, count), samples: roots.samples };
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
    inputs.farms?.key ?? '',
    inputs.climate.temperature,
    inputs.climate.precipitation,
  ].join('|');
}
