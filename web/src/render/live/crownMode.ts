/** When a tilted frame leaves the trees to the modelled tree layer instead of painting flat crowns: one rule for every
 * drape that paints crowns (the ground's tiles, the town's tree stamps), so that they switch together. */
import { TREE_PLAN_ANGLE } from '../../../../rust/bridge/treeOwnership';

/** Pitch past TREE_PLAN_ANGLE a tilt must reach before the flat crowns leave for the modelled trees. The mode is left
 * at the angle itself, where the trees layer stops drawing: a pitch hovering on the boundary does not swap back and
 * forth. */
export const CROWN_FREE_MARGIN = (3 * Math.PI) / 180;
/** Restore flat crowns as soon as the standing trees begin to fade out of the picture. */
const CROWN_FREE_OPACITY = { enter: 0.995, leave: 0.96 } as const;

/** The crown-free mode a tilted frame wants, given the current one (both switches hold it across a band). The caller
 * checks that the frame is tilted and that modelled trees are shown at all. */
export const crownFreeWanted = (pitch: number, treeOpacity: number, current: boolean): boolean => pitch > TREE_PLAN_ANGLE + (current ? 0 : CROWN_FREE_MARGIN) && treeOpacity >= (current ? CROWN_FREE_OPACITY.leave : CROWN_FREE_OPACITY.enter);
