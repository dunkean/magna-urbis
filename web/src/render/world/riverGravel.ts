import { treeWater, treeWaterGrids, waterChannel } from './treesWater';

/** Stored separately from the other scree in shape.y, still in the stone mesh. */
export const SUBMERGED_STONE = 2.125;

type Water = (x: number, y: number) => number;
type RiverEdge = (x: number, y: number, wet: boolean) => boolean;
const edges = new WeakMap<Water, RiverEdge>();

/**
 * V2's drawn running channels are already indexed in treeWater. Use
 * the same ribbon, expanded on land and inset for the water. A sampler
 * with an empty segment list reads sea and lakes alone, even at mouths
 * and confluences. A routing pixel alone never qualifies as a stream.
 */
export function riverEdgeOf(water: Water, x: number, y: number, side: number): RiverEdge | undefined {
  const channel = waterChannel(water);
  if (!channel || !channel(x + side / 2, y + side / 2, side * Math.SQRT1_2 + 1.15)) return;
  const cached = edges.get(water);
  if (cached) return cached;
  const grids = treeWaterGrids(water);
  if (!grids?.rivers?.length) return;
  const still = treeWater({ ...grids, rivers: new Float32Array(0) });
  const edge: RiverEdge = (x, y, wet) => {
    if (still(x, y) >= 0.05) return false;
    // The water is draped on the relief, without a separate depth grid.
    // Keep submerged stones within 65 cm of dry land. Deposit gravel
    // a little farther up the bank, on either side of the channel.
    return wet ? !channel(x, y, -0.65) : channel(x, y, 1.15);
  };
  edges.set(water, edge);
  return edge;
}
