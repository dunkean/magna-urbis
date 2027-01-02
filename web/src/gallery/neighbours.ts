/** The plain bodies that stand against a house built in a row: the page draws them, and the house has no window behind them. */
import type { Facts } from './protocol';

/** A house this near to the side of its lot (m) has its neighbour against it. */
const WALL_TO_WALL = 0.7;
export interface Neighbour {
  /** -1 to the left of the house, 1 to its right, and where its wall stands. */
  side: -1 | 1;
  edge: number;
  back: number;
  face: number;
  top: number;
}
/** Lower than the house and a little behind its front. */
export function neighbours({ row, plan, lot, height }: Pick<Facts, 'row' | 'plan' | 'lot' | 'height'>): Neighbour[] {
  const face = plan[3] - 0.35,
    back = Math.max(plan[1], face - 6),
    top = Math.max(2.4, height * 0.55);
  return row ? ([-1, 1] as const).map(side => ({ side, edge: side < 0 ? plan[0] : plan[2], back, face, top })).filter(({ side, edge }) => side * edge >= lot[0] / 2 - WALL_TO_WALL) : [];
}
