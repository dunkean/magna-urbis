import { expect, it, vi } from 'vitest';
import { example } from '../../src/v2/atelier/document';
import { UnsuitableDraw } from '../../src/v2/atelier/planDraw';
import { drawRooms, RejectedDraw } from '../../src/v2/atelier/roomDraw';
import type { Design } from '../../src/v2/atelier/types';

it('redraws the open building itself and passes over the draws it cannot hold', async () => {
  const layout = { rooms: [], doors: [], windows: [], stairs: [], hearths: [] };
  const base = example(true);
  const design: Design = { ...base, role: 'worship.parish', seed: 41, levels: base.levels.map(l => ({ ...l, layout })) };
  const plan = vi.fn(async (draw: number, source: Design) => {
    if (draw < 44) throw new UnsuitableDraw('No room for the stair');
    const drawn = { ...structuredClone(source), seed: draw };
    drawn.levels[0].layout!.doors = [{ at: { x: draw, y: 0 } }] as never;
    return drawn;
  });
  const request = { design, visible: 0, stale: () => false };
  const result = await drawRooms({ ...request, draw: 42, skips: 5 }, plan);
  expect(result?.draw).toBe(44);
  expect(result?.design.role).toBe('worship.parish');
  expect(plan.mock.calls.map(([draw]) => draw)).toEqual([42, 43, 44]);
  // A typed seed is exact.
  await expect(drawRooms({ ...request, draw: 42, skips: 0 }, plan)).rejects.toBeInstanceOf(RejectedDraw);
});
