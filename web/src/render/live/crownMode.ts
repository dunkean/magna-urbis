/** When a tilted frame leaves the trees to the tree layer instead of painting flat crowns: one rule for every drape that
 * paints crowns (the ground's tiles, the town's tree stamps), so that they switch together. */
import { TREE_PLAN_ANGLE } from '../../../../rust/bridge/treeOwnership';

/** Pitch past the plan angle a tilt must reach before the flat crowns leave for the standing trees. The mode is left at
 * the angle itself, where the trees layer stops drawing: a pitch hovering on the boundary does not swap back and forth. */
export const CROWN_FREE_MARGIN = (3 * Math.PI) / 180;
/** Keep the standing mode through a small zoom reversal. The distant trees retain their individual size fade. */
export const CROWN_FREE_OPACITY = { enter: 0.995, leave: 0.82 } as const;

/** Pitch from which the grass of a drawn sheet stands as blades: an upright drawing seen from near the top view is a sliver. Until
 * then the sheet keeps its own tufts, as the bare trees and the palms lie (paintedTreesShader.ts). */
export const BLADES_ANGLE = (36 * Math.PI) / 180;

/** The crown-free mode a tilted frame wants, given the current one (both switches hold it across a band). The caller
 * checks that the frame is tilted and that standing trees are shown at all. */
export const crownFreeWanted = (pitch: number, treeOpacity: number, current: boolean, planAngle = TREE_PLAN_ANGLE): boolean => pitch > planAngle + (current ? 0 : CROWN_FREE_MARGIN) && treeOpacity >= (current ? CROWN_FREE_OPACITY.leave : CROWN_FREE_OPACITY.enter);
