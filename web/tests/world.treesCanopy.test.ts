import { describe, expect, it, vi } from 'vitest';
import type { LiveFrame } from '../src/render/live/contract';
import { TREE_DECIDUOUS, TREE_LEAFLESS, TREE_STRIDE, type TreeInputs } from '../src/render/terrain3dTrees';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import { TerrainHeights } from '../src/render/world/heights';
import { CanopyScratch, treeCanopy } from '../src/render/world/treesCanopy';
import { createWorldTreesLayer } from '../src/render/world/treesLayer';
import { canopyReach, treeTriangleBudget } from '../src/render/world/treesRange';
import { mockGl } from './helpers/worldBuildings';

// Two real-sized roots per cell, identical blocks to isolate the camera handoff from biome placement.
vi.mock('../src/render/world/treesBlocks', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/world/treesBlocks')>();
  const data = new Float32Array(12 * 12 * 2 * 12);
  for (let i = 0; i < 288; i++) data.set([2 + (i % 24) * 4, 4 + Math.floor(i / 24) * 8, 20, 2, i % 2 ? 18 : 12, 8, 0, 0.3, 0.2, 0.3, 0.1, 0], i * 12);
  const block = { data, count: 288, samples: { water: new Float64Array(), height: new Float64Array() } };
  return {
    ...original,
    treeBlockSteps: function* () {
      return block;
    },
  };
});

const root = (x: number, y: number, ground = 10, h = 15, flags = 0, phase = 1) => [x, y, ground, 2, h, 8, 0, phase, 0.2, 0.3, 0.1, flags];

describe('collective forest canopy', () => {
  it('reuses scratch without leaking leaders or edge widths across block and style changes', () => {
    const scratch = new CanopyScratch();
    const previous = Float32Array.from([...root(7, 7), ...root(8, 8), ...root(8, 16)]);
    const printed = treeCanopy(previous, { painted: {} as TreeInputs['painted'] }, 0, 0, scratch);
    const snapshot = printed.data.slice();
    const next = Float32Array.from([...root(1, 1, 0, 4), ...root(2, 2, 0, 17)]);
    expect(treeCanopy(next, {}, 0, 0, scratch)).toEqual(treeCanopy(next, {}, 0, 0));
    expect(printed.data).toEqual(snapshot);
    expect(treeCanopy(new Float32Array(), {}, 0, 0, scratch).count).toBe(0);
  });

  it('keeps the skyline, seasonal flags, openings and original cache, widening only a closed group', () => {
    const flags = TREE_DECIDUOUS | TREE_LEAFLESS;
    const data = Float32Array.from([...root(10, 10, 2, 19), ...root(14, 14, 12, 14, flags), ...root(4, 12), ...root(20, 12), ...root(12, 4), ...root(12, 20)]),
      original = data.slice(),
      group = treeCanopy(data, {}, 0, 0);
    expect(group.count).toBe(5);
    expect(group.data[0]).toBe(14);
    expect(Math.round(group.data[11])).toBe(flags);
    expect(group.data[11] - flags).toBeGreaterThan(0.125);
    expect(group.data[TREE_STRIDE + 11]).toBe(0.125);
    expect(group.data[group.count * TREE_STRIDE]).toBe(10);
    expect(data).toEqual(original);
    const edge = treeCanopy(data.subarray(0, data.length - TREE_STRIDE), {}, 0, 0);
    expect(edge.data[11] - flags).toBe(0.125);
  });

  it('preserves every painted flag bit and excludes grass from the canopy prefix', () => {
    const flags = (1 << 23) - 1,
      data = Float32Array.from([...root(8, 8, 10, 12, flags), ...root(20, 20, 12, 1, 0, -1)]),
      group = treeCanopy(data, { painted: {} as TreeInputs['painted'] }, 0, 0);
    expect(group.count).toBe(1);
    expect(-1 - group.data[11]).toBe(flags);
    expect(group.data[TREE_STRIDE + 7]).toBe(-1);
  });

  it('holds a tilted skyline after individual trees leave and hands the vertical view back to the map', () => {
    const gl = mockGl(),
      terrain = new TerrainHeights(new Float32Array(16).fill(20), 4, 4000, 0, 1),
      inputs = { field: { x: 0, y: 0, width: 4000, n: 1, rgba: new Uint8Array([235, 110, 80, 255]), key: 'canopy' }, seed: 5, climate: { temperature: 10, precipitation: 900 }, renderV2: 1, zone: 0, season: 0.45, water: () => 0 };
    let shown = true,
      now = 0;
    const layer = createWorldTreesLayer(gl, { inputs: () => inputs, terrain: () => terrain, distance: () => 600, shown: () => shown, invalidate() {} });
    const render = (scale: number, pitch = 1.22) => {
      const camera = createFrameCamera(),
        view = { cx: 3230, cy: 802, scale, pitch, yaw: 1.35 };
      frameCamera(camera, view, 1440, 900, 1440, 900, 1, terrain);
      const frame = { gl, camera, view, now, cssW: 1440, cssH: 900, width: 1440, height: 900, dpr: 1, exportBackground: false } as unknown as LiveFrame;
      layer.draw(frame);
      while (layer.work!(Infinity, frame));
      now += 1000;
      layer.draw({ ...frame, now });
      expect(layer.failure?.()).toBeUndefined();
      const stats = layer.stats!();
      expect(stats.triangles).toBeLessThanOrEqual(treeTriangleBudget(600));
      return { ...stats };
    };
    try {
      expect(render(3.3, 1.05).individual).toBe(1);
      expect(render(1.07).canopyRoots).toBeGreaterThan(0);
      const skyline = render(0.7);
      expect(skyline.individual).toBe(0);
      expect(skyline.canopyReach).toBe(canopyReach(600));
      expect(skyline.instances).toBeGreaterThan(0);
      expect(skyline.instances).toBe(skyline.canopyRoots);
      expect(layer.coverage.covers(3229, 801, 3231, 803)).toBe(false);
      expect(render(1.07, 0).instances).toBe(0);
      shown = false;
      expect(render(3.3).instances).toBe(0);
    } finally {
      layer.dispose();
    }
  });
});
