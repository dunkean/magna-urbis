import { describe, expect, it } from 'vitest';
import { onlyUseChanged, townEditState, withKeptLooks } from '../src/v2/urbanEditMerge';

type Town = Parameters<typeof withKeptLooks>[0];
const square = (x: number) => ({
  outer: [
    { x, y: 0 },
    { x: x + 10, y: 0 },
    { x: x + 10, y: 10 },
  ],
  holes: [],
});
const house = (id: string, x: number, wealth: number, more: Record<string, unknown> = {}) => ({
  id,
  parcel_id: 'lot-' + id,
  offset: 0,
  function: 'domestic',
  culture: { pack: 'alpine' },
  preview: true,
  surface: [square(x)],
  programme: { role: 'house', district_role: 'market', wealth, massing: [{ floors: 2, roof: 'gable', wall: 'timber', eave_m: 5 + wealth }], ...more },
});
const town = (sites: unknown[], x = 0): Town => ({ sites, partitions: [{ key: 'a', parcels: ['lot-a', 'lot-b', 'lot-c'].map(id => ({ id, shape: square(x) })) }] }) as unknown as Town;

describe('a quarter given another use', () => {
  it('keeps the houses that look the same and draws the others', () => {
    const before = town([house('a', 0, 0.5), house('b', 0, 0.5), house('c', 0, 0.5)]),
      other = [{ floors: 3, roof: 'gable', wall: 'timber', eave_m: 8 }],
      fresh = [house('a', 0.007, 0.42, { district_role: 'craft' }), house('b', 0.007, 0.42, { massing: other }), { ...house('c', 0.007, 0.42), function: 'workshop' }],
      [a, b, c] = withKeptLooks(before, town(fresh));
    expect(a.surface).toBe(before.sites![0].surface);
    expect(a.programme).toMatchObject({ district_role: 'craft', wealth: 0.42, massing: [{ eave_m: 5.5 }] });
    expect(b).toBe(fresh[1]);
    expect(c).toBe(fresh[2]);
  });
  it('draws a house again when its lot moved or the quarter became much richer', () => {
    const before = town([house('a', 0, 0.5)]),
      moved = [house('a', 0.007, 0.5)],
      rich = [house('a', 0.007, 0.9)];
    expect(withKeptLooks(before, town(moved, 1))[0]).toBe(moved[0]);
    expect(withKeptLooks(before, town(rich))[0]).toBe(rich[0]);
  });
  it('is recognised by its role alone', () => {
    const state = (quarters: Record<string, unknown>, buildings = {}) => townEditState('', { quarters, buildings } as Parameters<typeof townEditState>[1]);
    expect(onlyUseChanged(state({}), state({ 1: { role: 'craft' } }))).toBe(true);
    expect(onlyUseChanged(state({ 1: { role: 'craft', wealth: 0.2 } }), state({ 1: { role: 'market', wealth: 0.2 } }))).toBe(true);
    expect(onlyUseChanged(state({}), state({ 1: { role: 'craft', wealth: 0.2 } }))).toBe(false);
    expect(onlyUseChanged(state({}), state({ 1: { role: 'craft' } }, { b: { floors: 3 } }))).toBe(false);
  });
});
