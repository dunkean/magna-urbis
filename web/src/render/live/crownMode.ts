/** When a tilted frame leaves the trees to the tree layer instead of painting flat crowns: one rule for every drape that
 * paints crowns (the ground's tiles, the town's tree stamps), so that they switch together. */
import { TREE_PLAN_ANGLE } from '../../../../rust/bridge/treeOwnership';

/** Pitch past the plan angle a tilt must reach before the flat crowns leave for the standing trees. The mode is left at
 * the angle itself, where the trees layer stops drawing: a pitch hovering on the boundary does not swap back and forth. */
export const CROWN_FREE_MARGIN = (3 * Math.PI) / 180;
/** Keep the standing mode through a small zoom reversal. The distant trees retain their individual size fade. */
export const CROWN_FREE_OPACITY = { enter: 0.995, leave: 0.82 } as const;

/** Plan angle of the billboard trees (Painted map, Parchment). An upright sprite seen from near the top view is a sliver
 * squashed by the rising relief (camera.ts riseAt, full from 0.25 rad): the billboards wait for a really tilted view,
 * past the full rise, and dissolve in over BILLBOARD_FADE while the flat crowns stay. The modelled trees of the Satellite
 * looks keep TREE_PLAN_ANGLE. */
export const BILLBOARD_PLAN_ANGLE = (32 * Math.PI) / 180;
export const BILLBOARD_FADE = (6 * Math.PI) / 180;

/** Pitch at or below which the trees of a look stay flat (billboards: sprites of the Painted map and the Parchment). */
export const treePlanAngle = (billboards: boolean): number => (billboards ? BILLBOARD_PLAN_ANGLE : TREE_PLAN_ANGLE);

/** Share of the billboards a pitch shows: 0 up to their plan angle, 1 from BILLBOARD_FADE past it. */
export function billboardTilt(pitch: number): number {
  const t = Math.max(0, Math.min(1, (pitch - BILLBOARD_PLAN_ANGLE) / BILLBOARD_FADE));
  return t * t * (3 - 2 * t);
}

/** The crown-free mode a tilted frame wants, given the current one (both switches hold it across a band). The caller
 * checks that the frame is tilted and that standing trees are shown at all. */
export const crownFreeWanted = (pitch: number, treeOpacity: number, current: boolean, planAngle = TREE_PLAN_ANGLE): boolean => pitch > planAngle + (current ? 0 : CROWN_FREE_MARGIN) && treeOpacity >= (current ? CROWN_FREE_OPACITY.leave : CROWN_FREE_OPACITY.enter);
