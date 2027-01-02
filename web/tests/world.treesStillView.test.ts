import { expect, it, vi } from 'vitest';
import type { LiveFrame } from '../src/render/live/contract';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import { TerrainHeights } from '../src/render/world/heights';
import { mockGl } from './helpers/worldBuildings';
import type { TreeBlock } from '../src/render/world/treesBlocks';
import { createWorldTreesLayer } from '../src/render/world/treesLayer';

const atlas = vi.hoisted(() => ({ side: 0, model: 'realistic' as 'realistic' | 'stylised' }));
vi.mock('../src/render/world/forestAtlas', () => ({
  ForestAtlas: class {
    get side() {
      return atlas.side;
    }
    prepare() {}
    bind = () => !!atlas.side;
    reset() {}
  },
}));
vi.mock('../src/render/world/forestSprays', async importOriginal => ({
  ...(await importOriginal<typeof import('../src/render/world/forestSprays')>()),
  SprayTable: class {
    ready = true;
    prepare() {}
    bind = () => true;
    reset() {}
  },
}));
vi.mock('../src/render/world/treesBlocks', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/world/treesBlocks')>();
  const { TREE_STRIDE } = await import('../src/render/terrain3dTrees');
  const count = 20,
    data = new Float32Array(count * TREE_STRIDE);
  for (let i = 0; i < count; i++) data.set([(i % 5) * 18 + 8, Math.floor(i / 5) * 22 + 8, 20, 4, 18, 9, 0, 0.4, 0.2, 0.3, 0.1, 0], i * TREE_STRIDE);
  const block: TreeBlock = { data, count, samples: { water: new Float64Array(), height: new Float64Array() } };
  return {
    ...original,
    treeBlockSteps: function* () {
      yield;
      return block;
    },
  };
});

it('chooses the near trees of a resting view again once the pictures land, in one drawing', async () => {
  const gl = mockGl(),
    terrain = new TerrainHeights(new Float32Array(16).fill(20), 4, 4000, 0, 1),
    inputs = { field: { x: 0, y: 0, width: 4000, n: 1, rgba: new Uint8Array([235, 110, 80, 255]), key: 'forest' }, seed: 5, climate: { temperature: 10, precipitation: 900 }, renderV2: 1, zone: 0, season: 0.45, water: () => 0 };
  let asked = 0,
    now = 0;
  const layer = createWorldTreesLayer(gl, { inputs: () => inputs, terrain: () => terrain, distance: () => 600, treeModel: () => atlas.model, ultra: () => true, shown: () => true, invalidate: () => void asked++ }),
    camera = createFrameCamera(),
    view = { cx: 1200, cy: 1200, scale: 18, pitch: 0.95, yaw: 1.35 };
  frameCamera(camera, view, 1440, 900, 1440, 900, 1, terrain);
  const step = () => {
      const frame = { gl, camera, view, now: (now += 100), cssW: 1440, cssH: 900, width: 1440, height: 900, dpr: 1, quality: 'full' } as unknown as LiveFrame;
      layer.draw(frame);
      while (layer.work!(Infinity, frame));
    },
    near = () => (layer.stats!() as { nearTrees?: number }).nearTrees ?? 0;
  try {
    for (let i = 0; i < 20; i++) step();
    expect(layer.failure?.()).toBeUndefined();
    expect(layer.stats!().instances).toBeGreaterThan(0);
    expect(near()).toBe(0);
    atlas.side = 256;
    step();
    const chosen = near();
    expect(chosen).toBeGreaterThan(0);
    await Promise.resolve();
    asked = 0;
    for (let i = 0; i < 10; i++) step();
    await Promise.resolve();
    expect(near()).toBe(chosen);
    expect(layer.pendingPresentation()).toBe(false);
    expect(asked).toBe(0);
    // The stylised trees keep no copy of their instances: back in the realistic style, the blocks in reach are made again.
    atlas.model = 'stylised';
    for (let i = 0; i < 3; i++) step();
    expect(near()).toBe(0);
    atlas.model = 'realistic';
    for (let i = 0; i < 20; i++) step();
    expect(near()).toBe(chosen);
  } finally {
    layer.dispose();
  }
});
