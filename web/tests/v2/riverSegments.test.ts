import { expect, it } from 'vitest';
import type { HydrologyData } from '../../../rust/bridge/hydrology';
import type { TerrainData } from '../../../rust/bridge/terrain';
import { riverSegments, type WaterDisplay } from '../../src/ui/vectorWaterRender';
import { terrainRiverSegments } from '../../src/v2/display/riverSegments';

const display: WaterDisplay = { style: 'render3d', showLakes: true, showOxbows: false, riverArea: 0.02, riverMode: 'grid', overlay: 'none' };
const saved = [
  {
    path: [
      { x: 0, y: 10 },
      { x: 40, y: 30 },
    ],
    width: [4, 12],
  },
];
const hydrology = { width: 100, resolution: 8, riverCount: 1, riverOffsets: new Uint32Array([0, 2]), riverPoints: new Float32Array([0, 10, 4, 7, 40, 30, 12, 5]), riverMeta: new Uint32Array(6), nodeMeta: new Uint32Array(3) } as HydrologyData;

it('gives both passes the same measured capsule for retained and hydraulic paths and keeps hydrology first', () => {
  const expected = new Float32Array([0, 10, 40, 30, 4, 12, 40 / 255, 94 / 255, 98 / 255]);
  for (const material of [true, false]) {
    const options = { ...display, material };
    expect(terrainRiverSegments({}, saved, options)).toEqual(expected);
    expect(terrainRiverSegments({ hydrology }, [...saved, ...saved], options)).toEqual(expected);
    expect(terrainRiverSegments({}, [], options)).toBeUndefined();
  }
});

it('clips a saved channel at the moat and interpolates its width in map metres', () => {
  const cut = () => ({ segment: 0, t: 0.25 });
  const mouths: number[] = [];
  expect(terrainRiverSegments({}, saved, { ...display, cut }, mouths)).toEqual(new Float32Array([0, 10, 10, 15, 4, 6, 40 / 255, 94 / 255, 98 / 255]));
  expect(mouths).toEqual([]);
});

it('prefers native water and preserves the renderer-specific colour channels even when the network is empty', () => {
  const water = { hydro: { n: 2, width: 100, receiver: [1, -1, -1, -1], sea: [0, 1, 0, 0], accumulation: [1e6, 2e6, 0, 0], filled: [4, 0, 0, 0] }, lake: new Uint8Array(4) } as unknown as NonNullable<TerrainData['water']>;
  for (const material of [true, false]) {
    const options = { ...display, material, thread: material };
    const actual = terrainRiverSegments({ water, hydrology }, saved, options);
    expect(actual).toHaveLength(9);
    expect(actual).toEqual(riverSegments(water, options));
    expect(terrainRiverSegments({ water, hydrology }, saved, { ...options, riverArea: 5 })).toHaveLength(0);
  }
});
