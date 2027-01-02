/** The trees a building is hung in, as the map plants them (cityGrove.ts homeCrowns, paintedTrees3d.ts TreeYards). */
import type { CanopyTree, CityCanopy } from '../render/cityGrove';
import { buildNearTreesSteps, TREE_STRIDE, type TreeInputs } from '../render/terrain3dTrees';
import { TreeYards } from '../render/world/paintedTrees3d';
import { TREE_PLACE } from '../render/world/standaloneTrees';
import { TREE_VOLUME_BLOCK } from '../../../rust/bridge/treeOwnership';

/** No wood grows round the lot: the trees of the building alone. */
const bare: TreeInputs = { ...TREE_PLACE, field: { x: -TREE_VOLUME_BLOCK, y: -TREE_VOLUME_BLOCK, width: 2 * TREE_VOLUME_BLOCK, n: 2, rgba: new Uint8Array(16), key: '' }, seed: 1, zone: 1, water: () => 0, height: () => 0 };

/** Instances of the map's trees, and the box of their crowns: [x0, y0, x1, y1, top]. */
export function treesOf(crowns: CanopyTree[]): { trees: Float32Array; box: [number, number, number, number, number] } {
  // The blocks of a map count from its corner, a building from the middle of its lot.
  const yards = new TreeYards([{ trees: crowns.map(tree => ({ ...tree, x: tree.x + TREE_VOLUME_BLOCK / 2, y: tree.y + TREE_VOLUME_BLOCK / 2 })) } as CityCanopy]),
    half = TREE_VOLUME_BLOCK / 2,
    area = { minX: -half, minY: -half, maxX: half, maxY: half },
    work = buildNearTreesSteps({ ...bare, yards: yards.modelled(0, 0).map(tree => ({ ...tree, x: tree.x - half, y: tree.y - half })) }, { x: 0, y: 0, forwardX: 0, forwardY: 1, area });
  let step = work.next();
  while (!step.done) step = work.next();
  const trees = Float32Array.from(step.value),
    box: [number, number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity, 0];
  for (let i = 0; i < trees.length; i += TREE_STRIDE) {
    const [x, y, z, r, h] = trees.subarray(i, i + 5);
    box[0] = Math.min(box[0], x - r);
    box[1] = Math.min(box[1], y - r);
    box[2] = Math.max(box[2], x + r);
    box[3] = Math.max(box[3], y + r);
    box[4] = Math.max(box[4], z + h);
  }
  return { trees, box };
}
