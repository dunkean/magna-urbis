import { describe, expect, it } from 'vitest';
import { pavedMouths } from '../src/render/city/pavedMouths';

const p = (x: number, y: number) => ({ x, y });
describe('paving carried to the next street', () => {
  const main = { path: [p(0, -50), p(0, 50)], width: 6, stone: true };
  it('lays the last stretch of earth between two paved streets, up to the axis of the second', () => {
    const side = { path: [p(-60, 0), p(-8, 0)], width: 5, stone: true },
      through = { path: [p(-8, 0), p(-4, 1), p(40, 1)], width: 3, stone: false };
    const mouth = pavedMouths([main, side, through]).get(1)!;
    expect(mouth.start).toEqual([]);
    expect(mouth.end).toEqual([p(-4, 1), p(0, 1)]);
  });
  it('leaves a street that stops far from any other, or already meets one', () => {
    const far = { path: [p(-90, 0), p(-30, 0)], width: 5, stone: true },
      lane = { path: [p(-30, 0), p(40, 0)], width: 3, stone: false },
      met = { path: [p(60, 50), p(0, 50)], width: 5, stone: true };
    expect(pavedMouths([main, far, lane, met]).size).toBe(0);
  });
});
