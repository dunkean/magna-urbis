import { expect, it, vi } from 'vitest';
import type { LiveFrame } from '../src/render/live/contract';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import { TerrainHeights } from '../src/render/world/heights';
import type { TreeBlock } from '../src/render/world/treesBlocks';
import { createWorldTreesLayer } from '../src/render/world/treesLayer';
import type { TreeInputs } from '../src/render/terrain3dTrees';

// Small identical blocks (40 trees, 15 m tall): no budget cut and every stand in reach is full size.
vi.mock('../src/render/world/treesBlocks', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/world/treesBlocks')>();
  const { TREE_STRIDE } = await import('../src/render/terrain3dTrees');
  const count = 40,
    data = new Float32Array(count * TREE_STRIDE);
  for (let i = 0; i < count; i++) data.set([(i % 8) * 12 + 6, Math.floor(i / 8) * 18 + 6, 20, 2, 15], i * TREE_STRIDE);
  const block: TreeBlock = { data, count, samples: { water: new Float64Array(), height: new Float64Array() } };
  return {
    ...original,
    treeBlockSteps: function* () {
      yield;
      return block;
    },
  };
});

function glMock(): WebGL2RenderingContext {
  return new Proxy({} as WebGL2RenderingContext, {
    get: (t, n) => {
      const target = t as unknown as Record<string | symbol, unknown>;
      return (target[n] ??= String(n).startsWith('get') ? vi.fn(() => true) : String(n).startsWith('create') ? vi.fn(() => ({})) : vi.fn());
    },
  });
}

it('keeps the ground crown-free while an established stand streams in the blocks a turn brings into view', () => {
  let clock = 0;
  // Each call advances the clock: a moving slice stops after the visible blocks, so the prefetch ring stays unbuilt.
  const now = vi.spyOn(performance, 'now').mockImplementation(() => (clock += 1));
  const heights = new TerrainHeights(new Float32Array(16).fill(20), 4, 2400, 0, 1),
    inputs: TreeInputs = { field: { x: 0, y: 0, width: 2400, n: 1, rgba: new Uint8Array([235, 110, 80, 255]), key: 'forest' }, seed: 5, climate: { temperature: 10, precipitation: 900 }, renderV2: 1, zone: 0, season: 0.5, water: () => 0, height: () => 20 },
    gl = glMock(),
    options = { inputs: () => inputs, terrain: () => heights, distance: () => 600, shown: () => true, invalidate: () => {} },
    layer = createWorldTreesLayer(gl, options),
    fresh = createWorldTreesLayer(gl, options);
  const frame = (yaw: number, at: number, moving = false) => {
    const camera = createFrameCamera(),
      view = { cx: 1200, cy: 1200, scale: 8, pitch: 1.05, yaw };
    frameCamera(camera, view, 1600, 900, 1600, 900, 1, heights);
    return { gl, camera, view, now: at, moving, cssW: 1600, cssH: 900, width: 1600, height: 900, dpr: 1 } as unknown as LiveFrame;
  };
  const build = (target: typeof layer, f: LiveFrame) => {
    target.draw(f);
    for (let i = 0; i < 400; i++) target.work!(8, f);
  };
  // Squares within the modelled near range (400 m) around the target.
  const square = (target: typeof layer, f: LiveFrame) => {
    target.coverage.revision(f);
    return target.coverage.covers(950, 950, 1450, 1450);
  };
  try {
    build(layer, frame(0.3, 0, true));
    layer.draw(frame(0.3, 1000));
    // The first handover waited for whole trees; the view now stands whole and the crown mode is established.
    expect(square(layer, frame(0.3, 1100))).toBe(true);
    // A turn brings blocks into view that are not built yet: their squares stay crown-free, no crowned bake in between.
    expect(square(layer, frame(1.1, 1200))).toBe(true);
    expect(layer.pendingPresentation()).toBe(true);
    // A view never established still keeps its crowns until its trees stand whole.
    build(fresh, frame(1.1, 2000, true));
    expect(square(fresh, frame(1.1, 2000))).toBe(false);
    fresh.draw(frame(1.1, 3000));
    expect(square(fresh, frame(1.1, 3100))).toBe(true);
  } finally {
    layer.dispose();
    fresh.dispose();
    now.mockRestore();
  }
});
