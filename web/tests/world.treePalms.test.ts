import { expect, it } from 'vitest';
import { buildNearTrees, TREE_PALM, TREE_SPECIES_UNIT, TREE_STRIDE, type TreeInputs } from '../src/render/terrain3dTrees';

const grid = { x: 0, y: 0, width: 192, n: 1, key: 'palm-stand' };
const inputs: TreeInputs = { field: { ...grid, rgba: new Uint8Array([240, 90, 0, 128]) }, seed: 5, climate: { temperature: 27, precipitation: 2500 }, renderV2: 1, zone: 10, season: 0.45, water: () => 0, height: () => 20 };
const view = { x: 0, y: 0, forwardX: 0, forwardY: 1, area: { minX: 0, minY: 0, maxX: 192, maxY: 192 } };
const flags = (data: Float32Array) => Array.from({ length: data.length / TREE_STRIDE }, (_, i) => data[i * TREE_STRIDE + 11] % TREE_SPECIES_UNIT);

it('marks palm gardens and courtyard palms as evergreen, including paper rendering', () => {
  const poly = [
    { x: 0, y: 0 },
    { x: 96, y: 0 },
    { x: 96, y: 96 },
    { x: 0, y: 96 },
  ];
  const data = buildNearTrees(
    {
      ...inputs,
      paperMap: true,
      occupation: { ...grid, rgba: new Uint8Array([160, 0, 4, 255]), detail: { ...grid, rgba: new Uint8Array([0, 128, 0, 255]), orchards: [{ poly, along: [1, 0], landClass: 'palm-garden' }] } },
      yards: [{ x: 120, y: 120, radius: 3, tint: 0.4, kind: 'palm', species: 14, deciduous: true }],
    },
    view,
  );
  expect(data.length).toBeGreaterThan(TREE_STRIDE);
  expect(data[data.length - TREE_STRIDE]).toBe(120);
  expect(data[data.length - TREE_STRIDE + 3]).toBe(3);
  expect(data[data.length - TREE_STRIDE + 4]).toBeCloseTo(10.2);
  expect(new Set(flags(data))).toEqual(new Set([TREE_PALM]));
});

it('keeps seasonal palm groups among tropical trees and excludes cold high ground', () => {
  const stand = buildNearTrees(inputs, view),
    palms = flags(stand).filter(f => f === TREE_PALM).length;
  expect(palms).toBeGreaterThan(0);
  for (let i = 0; i < stand.length; i += TREE_STRIDE) {
    if (stand[i + 11] % TREE_SPECIES_UNIT !== TREE_PALM) continue;
    const height = stand[i + 4];
    expect(stand[i + 3]).toBeGreaterThanOrEqual(Math.min(5.8, 0.385 * height) - 0.00001);
    expect(stand[i + 5]).toBeCloseTo(0.4 * height);
    expect(stand[i + 6]).toBe(0);
  }
  expect(palms).toBeLessThan(stand.length / TREE_STRIDE);
  expect(buildNearTrees({ ...inputs, season: 0 }, view)).toEqual(stand);
  expect(flags(buildNearTrees({ ...inputs, height: () => 2400 }, view))).not.toContain(TREE_PALM);
});
