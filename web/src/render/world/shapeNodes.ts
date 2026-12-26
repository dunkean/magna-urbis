/** Reading the nodes of the shaped ground (groundShape.ts), apart from its making: the root workers read the same nodes (render/vegetation/rootSource.ts). */

/** Side of a block and spacing of its nodes (m). A block holds the nodes of its four edges: neighbours repeat them. */
export const SHAPE_BLOCK = 256,
  SHAPE_STEP = 2;
const CELLS = SHAPE_BLOCK / SHAPE_STEP;
export const SHAPE_SIDE = CELLS + 1;

/** Height above the natural ground (m) at a point: `index` gives the layer of `nodes` of each of the side x side blocks, -1 where the ground is natural. */
export function shapeHeightAt(side: number, index: Int16Array, nodes: readonly Float32Array[], x: number, y: number): number {
  const bx = Math.floor(x / SHAPE_BLOCK),
    by = Math.floor(y / SHAPE_BLOCK);
  if (bx < 0 || by < 0 || bx >= side || by >= side) return 0;
  const layer = index[by * side + bx];
  if (layer < 0) return 0;
  const gx = (x - bx * SHAPE_BLOCK) / SHAPE_STEP,
    gy = (y - by * SHAPE_BLOCK) / SHAPE_STEP,
    i = Math.min(CELLS - 1, Math.floor(gx)),
    j = Math.min(CELLS - 1, Math.floor(gy)),
    fx = gx - i,
    fy = gy - j,
    d = nodes[layer],
    at = j * SHAPE_SIDE + i;
  return (d[at] * (1 - fx) + d[at + 1] * fx) * (1 - fy) + (d[at + SHAPE_SIDE] * (1 - fx) + d[at + SHAPE_SIDE + 1] * fx) * fy;
}
