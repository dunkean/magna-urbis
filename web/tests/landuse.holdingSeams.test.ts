import { expect, it } from 'vitest';
import { intersectionS, mpArea, unionS } from '../src/gen/geo/bool';

it('measures the union of a fully noded holed partition independently of per-ring cleanup', () => {
  const a = { x: 0, y: 87 },
    b = { x: 100, y: 87.001 };
  const t = { x: 2, y: 87.00002 },
    foot = { x: 2, y: 0 };
  const hole = [
    { x: 20, y: 150 },
    { x: 85, y: 150 },
    { x: 85, y: 235 },
    { x: 20, y: 235 },
  ];
  const parts = [
    { outer: [{ x: 0, y: 0 }, foot, t, a], holes: [] },
    { outer: [foot, { x: 100, y: 0 }, b, t], holes: [] },
    { outer: [a, t, b, { x: 100, y: 300 }, { x: 0, y: 300 }], holes: [hole] },
  ];
  const expected = 100 * 300 - 65 * 85;
  expect(mpArea(parts)).toBeCloseTo(expected, 3);
  const joined = unionS(parts[0], ...parts.slice(1));
  expect(mpArea(joined)).toBeCloseTo(expected, 3);
  expect(joined).toHaveLength(1);
  expect(joined[0].holes).toHaveLength(1);
  expect(mpArea(intersectionS(joined, hole))).toBeLessThan(0.0005);
  // The unary overload rounds each parcel then cleans it individually. On the upper
  // parcel it removes the T-station; on both lower parcels the very same point is a corner.
  expect(Math.abs(mpArea(unionS(parts)) - expected)).toBeCloseTo(0.001, 7);
});
