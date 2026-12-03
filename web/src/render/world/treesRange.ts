/** Capacity of the block-based world trees (treesLayer). The distance slider pays for a larger forest without
 * changing the 600 m default; the separate 3D view's fixed-lathe instance ceiling remains in terrain3dTrees. */
import { TREE_DISTANCE_MAX, clampTreeDistance } from '../terrain3dTrees';
import { TREES_BLOCK } from './treesBlocks';

/** Two discs (target and eye ground point), including the blocks straddling each boundary. */
export const TREE_MAX_BLOCKS = Math.ceil((2 * Math.PI * (TREE_DISTANCE_MAX + TREES_BLOCK * Math.SQRT2) ** 2) / TREES_BLOCK ** 2);
/** Larger ranges allow more silhouettes, with a fixed ceiling even at the 5 km setting. */
export const treeTriangleBudget = (metres: number): number => Math.min(2100000, 250000 * (clampTreeDistance(metres) / 600) ** 2);
/** One 48-byte instance per tree. Keep the previous number of blocks in half the GPU memory. */
export const treeMemoryBudget = (metres: number): number => Math.min(256, 16 * (clampTreeDistance(metres) / 600) ** 2) * 1024 * 1024;

/** The distance slider sets the same footprint for every tier. Mesh tiers spend the extra triangles on
 * solid and close silhouettes. Billboards already cost one quad, so lower tiers keep a stable sample. */
export interface TreeTier {
  billboards: number;
  budget: number;
  solid: number;
  close: number;
  floor: number;
  max: number;
}
export const TREE_TIERS: Readonly<Record<'minimal' | 'flat' | 'v2' | 'crafted', TreeTier>> = {
  minimal: { billboards: 0.65, budget: 0.3, solid: 0.4, close: 0, floor: 0.5, max: 1 },
  flat: { billboards: 0.85, budget: 0.6, solid: 0.7, close: 0.6, floor: 0.6, max: 1 },
  v2: { billboards: 1, budget: 1, solid: 1, close: 1, floor: 0.6, max: 1.5 },
  crafted: { billboards: 1, budget: 1.6, solid: 1.25, close: 1.25, floor: 0.75, max: 3 },
};
