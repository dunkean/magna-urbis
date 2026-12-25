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

/** "Always 3D trees" (appearance.city.treesLock): how far (m) the trees stand at the default view depth, farther with it, and the reach under which the
 * lock gives up for the trees of an unlocked view. */
const LOCK_REACH = 4000;
export const LOCK_LEAST = 900;
export const treeLockReach = (chosen: number, viewDepth: number): number => Math.max(chosen, Math.min(TREE_DISTANCE_MAX, LOCK_REACH * Math.sqrt(viewDepth)));
/** Trees a locked view may draw: about 15 million triangles of the six-triangle silhouette, against 2.1 million at the most without the lock. */
export const LOCK_TREES = 2500000;
/** Largest share of the context's planned memory for a locked forest. */
export const LOCK_MEMORY = 0.3;
/** A locked tree shrinks into its painted crown at a third of the size an unlocked one does: a pixel or so. */
export const LOCK_SIZE = 3;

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
