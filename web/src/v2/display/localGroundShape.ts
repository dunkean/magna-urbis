import { buildingSeats } from '../../render/city3d/scene';
import type { SeatGround } from '../../render/city3d/terrainSeat';
import { groundShapePads } from '../../ui/urbanGroundShape';
import type { RustTownSnapshot } from '../rustUrban';
import { sameContent } from '../terrainIntern';

/** Buildings edited in place can keep the shaped ground only when they still seat identically, including terraces
 * and stilt foundations. The caller checks that the natural relief, roads, layouts and parcels are unchanged.
 * Bound this shortcut to small edits. Larger batches go straight to the sliced regional pass. */
export function sameBuildingPads(before: readonly RustTownSnapshot[], after: readonly RustTownSnapshot[], ground: SeatGround): boolean {
  if (before.length !== after.length) return false;
  let compared = 0;
  for (let i = 0; i < before.length; i++) {
    const a = before[i],
      b = after[i];
    if (a.stage !== b.stage) return false;
    if (a.scene === b.scene) continue;
    if (!a.scene || !b.scene || 'projection' in a.scene || 'projection' in b.scene) return false;
    const left = a.scene.buildings,
      right = b.scene.buildings;
    if (left.length !== right.length) return false;
    for (let j = 0; j < left.length; j++) {
      const old = left[j],
        next = right[j];
      if (old === next) continue;
      if (old.id !== next.id || ++compared > 8) return false;
      const previous = groundShapePads(old.footprint, buildingSeats(old, ground)),
        current = groundShapePads(next.footprint, buildingSeats(next, ground));
      if (!sameContent(previous, current) || !sameContent(current, previous)) return false;
    }
  }
  return true;
}
