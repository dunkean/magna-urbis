import { treeWater, treeWaterGrids, waterChannel } from './treesWater';

/** Stored separately from the other scree in shape.y, still in the stone mesh. */
export const SUBMERGED_STONE = 2.125;

type Water = (x: number, y: number) => number;
type RiverEdge = (x: number, y: number, wet: boolean) => boolean;
const BANK_WIDTH = 1.5, SHALLOW_WIDTH = 0.95;
// Same local full-width convention as V2 terrainProjection and networkEdits.
const MAJOR_WIDTH = 60;
const shores = new WeakMap<Water, { still: Water; edge: RiverEdge }>();

/** Sample standing water separately so even at a confluence the wider
 * channel, a lake or the sea can veto an underwater deposit. */
export function riverEdgeOf(water: Water, x: number, y: number, side: number): RiverEdge | undefined {
  const grids = treeWaterGrids(water);
  if (!grids) return;
  const channel = waterChannel(water);
  let shore = shores.get(water);
  if (!shore) {
    const still = treeWater({ ...grids, rivers: new Float32Array(0) });
    const edge: RiverEdge = (x, y, wet) => {
      if (still(x, y) >= 0.05) return false;
      if (wet) return !!channel && channel(x, y) && !channel(x, y, 0, MAJOR_WIDTH) && !channel(x, y, -SHALLOW_WIDTH);
      if (channel?.(x, y, BANK_WIDTH)) return true;
      return still(x - BANK_WIDTH, y) >= 0.05 || still(x + BANK_WIDTH, y) >= 0.05 ||
        still(x, y - BANK_WIDTH) >= 0.05 || still(x, y + BANK_WIDTH) >= 0.05;
    };
    shores.set(water, shore = { still, edge });
  }
  if (channel?.(x + side / 2, y + side / 2, side * Math.SQRT1_2 + BANK_WIDTH)) return shore.edge;
  // Nine probes per 8 m block spare inland grass a per-root shoreline search.
  for (const dy of [-BANK_WIDTH, side / 2, side + BANK_WIDTH])
    for (const dx of [-BANK_WIDTH, side / 2, side + BANK_WIDTH])
      if (shore.still(x + dx, y + dy) >= 0.05) return shore.edge;
}
