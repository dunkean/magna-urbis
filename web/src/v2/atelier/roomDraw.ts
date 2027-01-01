/** Redraws the rooms of any building and keeps its volumes and locked floors. */
import { DrawConflict, keepRoomDraw, roomDrawInput } from './drawEdits';
import { drawPlans, UnsuitableDraw } from './planDraw';
import type { Design } from './types';

export const largestSeed = 0xffffffff;
export const nextSeed = (draw: number) => (draw === largestSeed ? 0 : draw + 1);

/** This exact seed cannot furnish a usable plan. The building is unchanged. */
export class RejectedDraw extends Error {
  constructor(
    readonly draw: number,
    cause: Error,
  ) {
    super(cause.message);
  }
}

interface RoomDraw {
  design: Design;
  draw: number;
  /** A single floor, or every unlocked one. */
  only?: number;
  /** The floor on screen, where a reroll must show a change. */
  visible: number;
  /** Incompatible or identical draws to pass over. None for a typed seed, which is exact. */
  skips: number;
  stale(): boolean;
}

const rooms = ({ levels }: Design, index: number) => JSON.stringify([levels[index].layout?.rooms, levels[index].layout?.doors]);

export async function drawRooms({ design, draw, only, visible, skips, stale }: RoomDraw, plan: typeof drawPlans = drawPlans) {
  const index = only ?? visible;
  const replaceable = !!design.levels[index].layout && !design.levels[index].fixed;
  for (; ; draw = nextSeed(draw), skips--) {
    try {
      const drawn = await plan(draw, roomDrawInput(design, only));
      if (stale()) return;
      const result = keepRoomDraw(design, drawn, only);
      if (skips <= 0 || !replaceable || rooms(design, index) !== rooms(result, index)) return { design: result, draw };
    } catch (error) {
      if (stale()) return;
      if (!(error instanceof UnsuitableDraw || error instanceof DrawConflict)) throw error;
      if (skips <= 0) throw new RejectedDraw(draw, error);
    }
  }
}
