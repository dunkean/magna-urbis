import { describe, expect, it } from 'vitest';
import { patchBetween } from '../../src/render/heightPatch';
import { satelliteFringe } from '../../src/v2/display/satelliteFringe';

const rect = (x: number, end = x + 1) => ({
  outer: [
    { x, y: 0 },
    { x: end, y: 0 },
    { x: end, y: 2 },
    { x, y: 2 },
  ],
  holes: [],
});

function fixture() {
  const rgba = new Uint8Array(10 * 10 * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([240, 16, 7, 255], i);
  const land = { x: 0, y: 0, width: 10, n: 10, rgba, key: 'reserve' };
  const layout = { key: 'main', quarters: [{ zone: 'edge', shape: rect(0, 9) }], blocks: ['block', 'block', 'place', 'block', 'block'].map((kind, i) => ({ kind, zone: i === 3 ? 'core' : 'edge', shape: rect(i) })) };
  const town = { layouts: [layout], partitions: [{ key: 'main', parcels: [{ block: 1, use: 'plot', id: 'house' }], programme: { reservations: [{ block: 4 }] } }], scene: { buildings: [{ parcel_id: 'house' }] } } as unknown as Parameters<typeof satelliteFringe>[1][number];
  return { land, town };
}

describe('Satellite vacant outskirts', () => {
  it('softens empty blocks and released gaps while preserving houses, squares, the core, reservations, roads and fields', () => {
    const { land, town } = fixture();
    land.rgba[6 * 4 + 3] = 100;
    land.rgba[7 * 4 + 2] = 1;
    land.rgba[8 * 4 + 2] = 8;
    const before = land.rgba.slice();
    const result = satelliteFringe(land, [town]);
    expect(land.rgba).toEqual(before);
    expect(Array.from({ length: 10 }, (_, i) => result[4 * i + 2])).toEqual([135, 7, 7, 7, 7, 135, 7, 1, 8, 7]);
    expect(patchBetween(land.rgba, result)).toEqual({ x0: 0, y0: 0, x1: 8, y1: 1 });
    for (let i = 0; i < result.length; i++) expect(result[i] & (i % 4 === 2 ? 127 : 255)).toBe(before[i]);
  });

  it('does not interpret missing buildings at the planning stage as vacant lots', () => {
    const { land, town } = fixture();
    expect(satelliteFringe(land, [{ ...town, scene: undefined }])).toBe(land.rgba);
  });
});
