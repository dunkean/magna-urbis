import { expect, it } from 'vitest';
import type { World } from '../../src/gen/types';
import type { V2Settings } from '../../src/v2/contracts';
import { carryLotEdits, lostLotEdits } from '../../src/v2/townEditLoss';

const square = (x: number, size = 10) => ({
  outer: [
    { x, y: 0 },
    { x: x + size, y: 0 },
    { x: x + size, y: 10 },
    { x, y: 10 },
  ],
});
const world = (lots: Record<string, ReturnType<typeof square>>) => ({ debug: { v2RustCities: { main: { compositionKey: Object.keys(lots).join(), partitions: [{ parcels: Object.entries(lots).map(([id, shape]) => ({ id, shape })) }] } } } }) as unknown as World;
const settings = { urban: { local: { main: { parcels: { overrides: { parcels: { a: { role: 'commerce.inn' }, s: { shape: square(40) } } } } } }, buildings: { 'main/a/building': { roof: 'hip' }, 'main/s/building': { floors: 2 } } } } as unknown as V2Settings;
const before = world({ a: square(0), b: square(20), s: square(40) });

it('moves the edits of a lot cut again to the lot that took its place', () => {
  const next = carryLotEdits(settings, before, world({ a2: square(1), b: square(20), s: square(40) }), 'main')!;
  expect(next.urban!.local!.main.parcels!.overrides!.parcels).toEqual({ a2: { role: 'commerce.inn' }, s: { shape: square(40) } });
  expect(next.urban!.buildings).toEqual({ 'main/a2/building': { roof: 'hip' }, 'main/s/building': { floors: 2 } });
  expect(settings.urban!.buildings).toHaveProperty(['main/a/building']);
});

it('leaves them alone when the lot is still there, gone, or very different', () => {
  expect(carryLotEdits(settings, before, before, 'main')).toBeUndefined();
  expect(carryLotEdits(settings, before, world({ a: square(3), s: square(40) }), 'main')).toBeUndefined();
  expect(carryLotEdits(settings, before, world({ b: square(20), s: square(40) }), 'main')).toBeUndefined();
  expect(carryLotEdits(settings, before, world({ a2: square(-20, 50), s: square(40) }), 'main')).toBeUndefined();
});

it('carries a building drawn in the workshop and the draw of its rooms, and counts the drawing as lost without a lot', () => {
  const drawing = { source: '{}', center: { x: 5, y: 5 }, angle: 0, parcel: 'a' };
  const drawn = { workshopBuildings: { 'main/a/building': drawing, 'other/a/building': drawing }, interiors: { 'a/building': 2 } } as unknown as V2Settings;
  const next = carryLotEdits(drawn, before, world({ a2: square(1), b: square(20), s: square(40) }), 'main')!;
  expect(next.workshopBuildings).toEqual({ 'main/a2/building': { ...drawing, parcel: 'a2' }, 'other/a/building': drawing });
  expect(next.interiors).toEqual({ 'a2/building': 2 });
  expect(lostLotEdits(drawn, before, world({ b: square(20) }))).toBe(1);
});
