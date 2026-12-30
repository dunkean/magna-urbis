/** A second reading of the installed roots, for the silhouette of a wood seen from afar. Nothing is planted:
 * the dominant tree of each occupied cell already passed the family's water, way, clearing and footprint tests. */
import { TREE_VOLUME_BLOCK } from '../../../../rust/bridge/treeOwnership';
import { TREE_FRUIT, TREE_STRIDE, type TreeInputs } from '../terrain3dTrees';
import { occupationAt, roomKeeps } from '../vegetation/placement';

/** Reused only while ordering one block, never held by the returned stream. */
export class CanopyScratch {
  readonly top = new Int32Array((TREE_VOLUME_BLOCK / 6) ** 2);
  readonly area = new Float32Array(this.top.length);
  marks = new Float32Array(0);
}

/** Place the canopy in a contiguous prefix so the existing nested draw ranges can thin it without a second
 * buffer. Within each part preserve the roots' spatial shuffle, including the painted grass suffix. The original
 * stream is shared with the export and root cache and must stay untouched.
 *
 * Physical flags are rounded to an integer in the shader. Their fractional part carries the group: 0 outside,
 * 1/8 for an isolated or edge crown, up to 3/8 for a group filling a gap. Painted flags already use 23 bits,
 * so a negative -(flags + 1) marks a dominant sprite, whose authored width stays unchanged. */
export function treeCanopy(data: Float32Array, inputs: Pick<TreeInputs, 'painted' | 'occupation'>, x: number, y: number, scratch = new CanopyScratch()): { data: Float32Array; count: number } {
  if (!data.length) return { data, count: 0 };
  // The paper families already have at most one mark per 6 m cell. Their sprites have fixed
  // widths, so silently merging marks on the 8 m mesh grid opened holes at the handover.
  const CELL = inputs.painted ? 6 : 8,
    SIDE = TREE_VOLUME_BLOCK / CELL,
    CELLS = SIDE * SIDE;
  const top = scratch.top.fill(-1, 0, CELLS),
    area = scratch.area.fill(0, 0, CELLS);
  let count = 0;
  for (let i = 0; i < data.length; i += TREE_STRIDE) {
    if (data[i + 7] < 0) continue;
    const col = Math.min(SIDE - 1, Math.max(0, Math.floor(data[i] / CELL))),
      row = Math.min(SIDE - 1, Math.max(0, Math.floor(data[i + 1] / CELL))),
      cell = row * SIDE + col,
      was = top[cell];
    if (was < 0) count++;
    // Compare absolute tops: on a ridge a shorter tree on higher ground can be the skyline.
    if (was < 0 || data[i + 2] + data[i + 4] > data[was + 2] + data[was + 4]) top[cell] = i;
    area[cell] += data[i + 3] ** 2;
  }
  if (!count) return { data, count };
  const roots = data.length / TREE_STRIDE;
  if (scratch.marks.length < roots) scratch.marks = new Float32Array(Math.max(roots, scratch.marks.length * 2));
  const marks = scratch.marks.fill(0, 0, roots);
  for (let cell = 0; cell < CELLS; cell++) {
    const i = top[cell];
    if (i < 0) continue;
    let width = 0;
    const radius = data[i + 3];
    // Keep an irregular fringe of individual silhouettes around holes, roads, isolated trees and planted rows.
    // Only closed stands can borrow the area of their lower crowns, and only up to the cell's radius.
    if (!inputs.painted && !(data[i + 11] & TREE_FRUIT) && radius > 0 && radius < CELL / 2 && cell >= SIDE && cell + SIDE < CELLS && cell % SIDE && cell % SIDE !== SIDE - 1 && top[cell - 1] >= 0 && top[cell + 1] >= 0 && top[cell - SIDE] >= 0 && top[cell + SIDE] >= 0) {
      const target = Math.min(CELL / 2, radius * 1.5, Math.sqrt(area[cell]));
      if (target > radius) {
        const o = occupationAt(inputs.occupation, x + data[i], y + data[i + 1]);
        if (!inputs.occupation || (o.woods >= target && o.open < -target && roomKeeps(o, target))) width = target / radius - 1;
      }
    }
    marks[i / TREE_STRIDE] = 0.125 + 0.5 * width;
  }
  const ordered = new Float32Array(data.length);
  let leader = 0,
    lower = count * TREE_STRIDE;
  for (let i = 0; i < data.length; i += TREE_STRIDE) {
    const mark = marks[i / TREE_STRIDE],
      to = mark ? leader : lower;
    for (let k = 0; k < TREE_STRIDE; k++) ordered[to + k] = data[i + k];
    if (mark) {
      ordered[to + 11] = inputs.painted ? -1 - data[i + 11] : data[i + 11] + mark;
      leader += TREE_STRIDE;
    } else lower += TREE_STRIDE;
  }
  return { data: ordered, count };
}
