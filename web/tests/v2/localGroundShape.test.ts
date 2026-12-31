import { expect, it } from 'vitest';
import type { Partition } from '../../../rust/bridge/urban';
import { groundShapeRegions } from '../../src/ui/urbanGroundShape';
import { sameBuildingPads } from '../../src/v2/display/localGroundShape';
import type { RustTownSnapshot } from '../../src/v2/rustUrban';

const shape = (x: number, width: number, height = 10) => ({
  outer: [
    { x, y: 0 },
    { x: x + width, y: 0 },
    { x: x + width, y: height },
    { x, y: height },
  ],
  holes: [],
});
const town = (x: number, role: string, fixedFarmSeat = false): RustTownSnapshot[] =>
  [{ stage: 'buildings', scene: { buildings: [{ id: 'house', function: 'domestic', ground_z_m: 12, footprint: [shape(x, 10)], programme: { role, fixedFarmSeat } }] } }] as unknown as RustTownSnapshot[];

it('retains the shaped ground only for an edit that leaves every actual seat unchanged', () => {
  const ground = { at: () => 12, cut: true };
  const before = town(10, 'house');
  expect(sameBuildingPads(before, town(10, 'tenement'), ground)).toBe(true);
  expect(sameBuildingPads(before, town(11, 'house'), ground)).toBe(false);
  expect(sameBuildingPads(before, town(10, 'house', true), ground)).toBe(false);
  const removed = town(10, 'house');
  removed[0].scene!.buildings.pop();
  expect(sameBuildingPads(before, removed, ground)).toBe(false);
});

it('reprofiles the entire touched yard without spreading to its neighbours, fields or oversized plots', () => {
  const partitions = [
    {
      parcels: [
        { use: 'plot', shape: shape(10, 160) },
        { use: 'garden', shape: shape(170, 20) },
        { use: 'field', shape: shape(0, 100) },
        { use: 'compound', shape: shape(0, 100, 100) },
      ],
    },
  ] as unknown as Partition[];
  const dirty = [{ x0: 12, y0: 1, x1: 20, y1: 4 }];
  expect(groundShapeRegions(dirty, partitions)).toEqual([{ x0: 10, y0: 0, x1: 170, y1: 10 }]);
  expect(dirty[0]).toEqual({ x0: 12, y0: 1, x1: 20, y1: 4 });
  expect(groundShapeRegions([], partitions)).toEqual([]);
});
