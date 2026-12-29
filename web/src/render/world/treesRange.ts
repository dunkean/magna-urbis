/** Capacity of the block-based world trees (treesLayer). The distance slider pays for a larger forest without
 * changing the 600 m default; the separate 3D view's fixed-lathe instance ceiling remains in terrain3dTrees. */
import { TREE_DISTANCE_MAX, clampTreeDistance } from '../terrain3dTrees';
import { TREES_BLOCK } from './treesBlocks';
import { smoothstep } from '../util';

/** Two discs (target and eye ground point), including the blocks straddling each boundary. */
export const TREE_MAX_BLOCKS = Math.ceil((2 * Math.PI * (TREE_DISTANCE_MAX + TREES_BLOCK * Math.SQRT2) ** 2) / TREES_BLOCK ** 2);
/** Larger ranges allow more silhouettes, with a fixed ceiling even at the 5 km setting. */
export const treeTriangleBudget = (metres: number): number => Math.min(2100000, 250000 * (clampTreeDistance(metres) / 600) ** 2);
/** One 48-byte instance per tree. Keep the previous number of blocks in half the GPU memory. */
export const treeMemoryBudget = (metres: number): number => Math.min(256, 16 * (clampTreeDistance(metres) / 600) ** 2) * 1024 * 1024;
/** Only dominant crowns cross the individual range. Bound the extra stream to four rows of existing
 * root blocks, even at maximum depth; this extension buys no extra triangles or cache space. */
export const canopyReach = (distance: number): number => Math.min(TREE_DISTANCE_MAX, distance + Math.min(distance * 0.65, TREES_BLOCK * 4));

/** Continuously favour large silhouettes, including in an orbit crossing 60 degrees. Splitting the view into
 * two quotas at 20 px used to add or remove up to two thirds of a stand on either side of that line. */
export const treeWeight = (pixels: number): number => 1 + 2 * smoothstep(10, 34, pixels);

/** One silhouette per candidate is already reserved. A small or empty block returns its spare share to the
 * others. An unknown block reserves a full share until the next pose, so an upload cannot thin its neighbours.
 * The caller supplies reusable scratch in any order and gets a single scale for all the weights. */
export function treeQuota(blocks: { weight: number; demand: number }[], available: number): number {
  let weight = 0,
    demand = 0;
  for (const block of blocks) {
    weight += block.weight;
    demand += block.demand;
  }
  if (demand <= available) return Infinity;
  blocks.sort((a, b) => a.demand / a.weight - b.demand / b.weight);
  for (const block of blocks) {
    if (block.demand * weight >= available * block.weight) break;
    available -= block.demand;
    weight -= block.weight;
  }
  return Math.max(0, available) / weight;
}

/** The distance slider and planted roots stay the same at every tier. Mesh tiers spend their extra triangles on
 * solid and close silhouettes. */
export interface TreeTier {
  budget: number;
  solid: number;
  close: number;
  floor: number;
  max: number;
}
export const TREE_TIERS: Readonly<Record<'minimal' | 'flat' | 'v2', TreeTier>> = { minimal: { budget: 0.3, solid: 0.4, close: 0, floor: 0.5, max: 1 }, flat: { budget: 0.6, solid: 0.7, close: 0.6, floor: 0.6, max: 1 }, v2: { budget: 1, solid: 1, close: 1, floor: 0.6, max: 1.5 } };
