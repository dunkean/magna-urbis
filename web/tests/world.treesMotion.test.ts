import { expect, it, vi } from 'vitest';
import type { LiveFrame } from '../src/render/live/contract';
import type { TreeInputs } from '../src/render/terrain3dTrees';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import { TerrainHeights } from '../src/render/world/heights';
import { createWorldTreesLayer } from '../src/render/world/treesLayer';
import { treeQuota, treeTriangleBudget, treeWeight } from '../src/render/world/treesRange';

// Put the layer under silhouette pressure without depending on biome placement.
vi.mock('../src/render/world/treesBlocks', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/world/treesBlocks')>();
  const { TREE_STRIDE } = await import('../src/render/terrain3dTrees');
  const count = 2400,
    data = new Float32Array(count * TREE_STRIDE);
  for (let i = 0; i < count; i++) data.set([i % 96, Math.floor(i / 96), 20, 2, 15], i * TREE_STRIDE);
  const block = { data, count, samples: { water: new Float64Array(), height: new Float64Array() } };
  return {
    ...original,
    treeBlockSteps: function* () {
      yield;
      return block;
    },
  };
});

it('allocates a continuous share across the old 20 px cutoff and reserves space for incoming blocks', () => {
  expect(treeWeight(20.001) - treeWeight(19.999)).toBeLessThan(0.001);
  const blocks = [
    { weight: 3, demand: 100 },
    { weight: 2, demand: 3 },
    { weight: 1, demand: Infinity },
  ];
  expect(treeQuota(blocks, 43)).toBe(10);
  expect(treeQuota(blocks, 0)).toBe(0);
  expect(treeQuota([{ weight: 1, demand: 10 }], 10)).toBe(Infinity);
});

it('keeps a downward flight modelled, eases density through the stop, and follows daylight without reuploading roots', () => {
  let centre = false,
    count = 0;
  const gl = new Proxy(
    {
      getUniformLocation: (_: unknown, name: string) => name,
      uniform4f: (name: string, x: number, y: number) => {
        if (name === 'uBlock') centre = x === -48 && y === -48;
      },
      drawElementsInstanced: (_: number, __: number, ___: number, ____: number, instances: number) => {
        if (centre) count += instances;
      },
    } as Record<string, unknown>,
    { get: (target, key: string) => (target[key] ??= key.startsWith('get') ? () => true : key.startsWith('create') ? () => ({}) : vi.fn()) },
  ) as unknown as WebGL2RenderingContext;
  const terrain = new TerrainHeights(new Float32Array(16).fill(20), 4, 2400, 0, 1),
    inputs: TreeInputs = { field: { x: 0, y: 0, width: 2400, n: 1, rgba: new Uint8Array([235, 110, 80, 255]), key: 'forest' }, seed: 5, climate: { temperature: 10, precipitation: 900 }, renderV2: 1, zone: 0, season: 0.5, water: () => 0, height: () => 20 },
    layer = createWorldTreesLayer(gl, { inputs: () => inputs, terrain: () => terrain, distance: () => 600, shown: () => true, invalidate: () => {} });
  const frame = (eye: number, now: number, moving = false) => {
    const camera = createFrameCamera(),
      view = { cx: 1200, cy: 1200, scale: 8, pitch: 0.05, yaw: 0, eye };
    frameCamera(camera, view, 1600, 900, 1600, 900, 1, terrain);
    return { gl, camera, view, now, moving, cssW: 1600, cssH: 900, width: 1600, height: 900, dpr: 1 } as unknown as LiveFrame;
  };
  const draw = (f: LiveFrame) => {
    count = 0;
    layer.draw(f);
    expect(layer.stats!().triangles).toBeLessThanOrEqual(treeTriangleBudget(600));
    return count;
  };
  try {
    const low = frame(70, 0);
    draw(low);
    layer.work!(Infinity, low);
    const initial = draw(frame(70, 1000));
    expect(initial).toBeGreaterThan(0);
    const high = frame(310, 1016, true),
      moving = draw(high);
    expect(moving).toBeLessThan(initial);
    expect(moving).toBeGreaterThanOrEqual(initial - Math.ceil(initial * 0.05));
    layer.work!(Infinity, high);
    const stopped = draw(frame(310, 1032));
    expect(stopped).toBeGreaterThanOrEqual(moving - Math.ceil(moving * 0.05));
    for (let i = 1; i <= 80; i++) draw(frame(310, 1032 + 16 * i));
    expect(count).toBeLessThan(stopped);
    expect(count).toBeGreaterThan(0);
    expect(layer.pendingPresentation()).toBe(false);
    const uploads = vi.mocked(gl.bufferData).mock.calls.length;
    draw({ ...frame(310, 2400), sceneSun: { direction: [1, 0, 0], fill: [0, 0, 1], strength: 0.7 } });
    expect(gl.uniform3f).toHaveBeenCalledWith('treeLight', 1, 0, 0);
    expect(gl.uniform1f).toHaveBeenCalledWith('treeStrength', 0.7);
    expect(gl.bufferData).toHaveBeenCalledTimes(uploads);
  } finally {
    layer.dispose();
  }
});
