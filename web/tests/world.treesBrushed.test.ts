import { expect, it, vi } from 'vitest';
import { fieldHash, scallopSalt } from '../src/render/ground/modules/paper/paper';
import type { LiveFrame } from '../src/render/live/contract';
import { TREE_STRIDE, type TreeInputs } from '../src/render/terrain3dTrees';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import { TerrainHeights } from '../src/render/world/heights';
import { PaintedTreePlacement, paperTreePalette } from '../src/render/world/paintedTrees3d';
import { treeCanopy } from '../src/render/world/treesCanopy';
import { createWorldTreesLayer } from '../src/render/world/treesLayer';
import { mockGl } from './helpers/worldBuildings';

vi.mock('../src/render/ground/modules/vegetationAtlas', async importOriginal => ({
  ...(await importOriginal<typeof import('../src/render/ground/modules/vegetationAtlas')>()),
  loadVegetationSprites: async () => ({ width: 1, height: 1, data: new Uint8Array(4) }),
}));

const seed = 41;
function woods(scalloped: boolean): TreeInputs {
  const field = { x: 0, y: 0, width: 384, n: 1, rgba: new Uint8Array([235, 110, 80, 255]), key: 'brushed' };
  const palette = paperTreePalette([0.6, 0.6, 0.4], [0.2, 0.1, 0], { leaf: 1, spring: 0, snow: 0, autumn: 0 }, { color: [0.9, 0.9, 0.8] });
  return {
    field,
    occupation: { ...field, rgba: new Uint8Array([0, 255, 0, 255]), key: 'woods' },
    seed,
    climate: { temperature: 10, precipitation: 900 },
    renderV2: 0,
    zone: 0,
    season: 0.5,
    water: () => 0,
    height: () => 20,
    painted: new PaintedTreePlacement({ seed, palette, atlas: 'paper', forest: true, climate: { temperature: 10, rainfall: 900 }, spacing: 20, paper: { density: 1, conifer: 0, palm: 0, larch: 0, zone: 'temperate', scalloped } }),
  };
}
function block(inputs: TreeInputs, x: number, y: number) {
  const job = inputs.painted!.blockSteps(inputs, x, y, 96);
  let step = job.next();
  while (!step.done) step = job.next();
  return step.value;
}

it('keeps the engraved points, sizes and minimum separation across streamed blocks, independent of plain mark density', () => {
  const engraved = woods(true),
    plain = woods(false),
    salt = scallopSalt(seed),
    points: number[][] = [];
  expect(engraved.painted!.standKey).not.toBe(plain.painted!.standKey);
  for (const bx of [0, 96]) {
    const data = block(engraved, bx, 0);
    expect(data.length).toBeGreaterThan(50 * TREE_STRIDE);
    expect(data.length).toBeLessThan(block(plain, bx, 0).length);
    for (let i = 0; i < data.length; i += TREE_STRIDE) {
      const x = data[i],
        y = data[i + 1],
        cx = Math.floor(x / 6),
        cy = Math.floor(y / 6);
      expect(x).toBe(Math.fround((cx + fieldHash(cx, cy, salt)) * 6));
      expect(y).toBe(Math.fround((cy + fieldHash(cx, cy, salt + 7)) * 6));
      const size = fieldHash(cx, cy, salt + 23);
      expect(data[i + 3]).toBe(Math.fround(6.1 * (size > 0.94 ? 1.35 + (size - 0.94) * 4 : 0.72 + 0.55 * size * size)));
      points.push([x, y]);
    }
  }
  let closest = Infinity;
  for (let i = 0; i < points.length; i++) for (let j = 0; j < i; j++) closest = Math.min(closest, Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1]));
  expect(closest).toBeGreaterThanOrEqual(4.5 - 1e-4);
  expect(block({ ...engraved, water: () => 1 }, 0, 0)).toHaveLength(0);
  expect(block({ ...engraved, slope: () => 2 }, 0, 0)).toHaveLength(0);
});

it('keeps one skyline tree for each true-size paper mark without changing the modelled canopy grid', () => {
  for (const scalloped of [false, true]) {
    const inputs = woods(scalloped),
      data = block(inputs, 0, 0);
    expect(treeCanopy(data, inputs, 0, 0).count).toBe(data.length / TREE_STRIDE);
  }
  const data = new Float32Array(2 * TREE_STRIDE);
  data.set([2, 2, 0, 3, 10]);
  data.set([7, 7, 0, 3, 10], TREE_STRIDE);
  expect(treeCanopy(data, {}, 0, 0).count).toBe(1);
});

it('retires the prior stamp layout on a style switch and returns to the plan immediately on a fast upward turn', async () => {
  let inputs = woods(false);
  const gl = mockGl(),
    terrain = new TerrainHeights(new Float32Array(16).fill(20), 4, 384, 0, 1),
    layer = createWorldTreesLayer(gl, { inputs: () => inputs, terrain: () => terrain, distance: () => 600, shown: () => true, invalidate() {} });
  const frame = (now: number, pitch = 1.05) => {
    const camera = createFrameCamera(),
      view = { cx: 160, cy: 160, scale: 8, pitch, yaw: 0.3 };
    frameCamera(camera, view, 1440, 900, 1440, 900, 1, terrain);
    return { gl, camera, view, now, cssW: 1440, cssH: 900, width: 1440, height: 900, dpr: 1 } as unknown as LiveFrame;
  };
  const load = async (now: number) => {
    const f = frame(now);
    layer.draw(f);
    for (let step = 0; step < 8 && layer.work!(Infinity, f); step++) await Promise.resolve();
    layer.draw(frame(now + 1000));
    expect(layer.failure?.()).toBeUndefined();
    expect(layer.stats!().instances).toBeGreaterThan(0);
    expect(layer.groundCoverage.covers(159, 159, 161, 161)).toBe(true);
  };
  try {
    await load(0);
    inputs = woods(true);
    layer.draw(frame(1010));
    expect(layer.stats!().instances).toBe(0);
    expect(layer.groundCoverage.covers(159, 159, 161, 161)).toBe(false);
    await load(1020);
    layer.draw(frame(2030, 0.2));
    expect(layer.stats!().instances).toBe(0);
    expect(layer.groundCoverage.reach!()).toBe(0);
    inputs = { ...inputs, painted: new PaintedTreePlacement({ seed, palette: inputs.painted!.palette, atlas: 'painted', forest: true, climate: { temperature: 10, rainfall: 900 }, spacing: 20 }) };
    await load(2050);
    layer.draw(frame(3100, (36 * Math.PI) / 180));
    expect(layer.stats!().individual).toBe(1);
    expect(layer.groundCoverage.covers(159, 159, 161, 161)).toBe(true);
    layer.draw(frame(3110, 0.2));
    expect(layer.stats!().instances).toBe(0);
  } finally {
    layer.dispose();
  }
});
