import { expect, it, vi } from 'vitest';
import type { LiveFrame } from '../src/render/live/contract';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import { TerrainHeights } from '../src/render/world/heights';
import { TreeYards } from '../src/render/world/paintedTrees3d';
import { createWorldTreesLayer } from '../src/render/world/treesLayer';
import { mockGl } from './helpers/worldBuildings';

// Dense foreground, one clearing and a lighter forest at the far end of the map.
// The real budget and shader handover still choose the prefixes and their streaming fades.
vi.mock('../src/render/world/treesBlocks', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/world/treesBlocks')>();
  const { TREE_STRIDE } = await import('../src/render/terrain3dTrees');
  const stand = (side: number) => {
    const count = side * side,
      data = new Float32Array(count * TREE_STRIDE);
    for (let i = 0; i < count; i++) data.set([(((i % side) + 0.5) * 96) / side, ((Math.floor(i / side) + 0.5) * 96) / side, 20, 2, 15, 8, 0, 0.4, 0.2, 0.3, 0.1, 0], i * TREE_STRIDE);
    return { data, count, samples: { water: new Float64Array(), height: new Float64Array() } };
  };
  const dense = stand(36),
    hillside = stand(16),
    empty = stand(0);
  return {
    ...original,
    treeBlockSteps: function* (_inputs: unknown, bx: number, by: number) {
      return bx === 13 && by === 12 ? empty : bx >= 20 ? hillside : dense;
    },
  };
});

it('retains the map until the first stand, then removes the flat forest under thinned individuals and the collective skyline', () => {
  const gl = mockGl(),
    terrain = new TerrainHeights(new Float32Array(16).fill(20), 4, 4000, 0, 1),
    inputs = { field: { x: 0, y: 0, width: 4000, n: 1, rgba: new Uint8Array([235, 110, 80, 255]), key: 'forest' }, seed: 5, climate: { temperature: 10, precipitation: 900 }, renderV2: 1, zone: 0, season: 0.45, water: () => 0 };
  let shown = true;
  const yards = new TreeYards([]);
  const layer = createWorldTreesLayer(gl, { inputs: () => inputs, terrain: () => terrain, distance: () => 600, yardTrees: () => yards, shown: () => shown, invalidate() {} }),
    floor = layer.groundCoverage;
  const frame = (cx: number, cy: number, scale: number, pitch: number, now: number) => {
    const camera = createFrameCamera(),
      view = { cx, cy, scale, pitch, yaw: 1.35 };
    frameCamera(camera, view, 1440, 900, 1440, 900, 1, terrain);
    return { gl, camera, view, now, cssW: 1440, cssH: 900, width: 1440, height: 900, dpr: 1 } as unknown as LiveFrame;
  };
  const load = (f: LiveFrame) => {
    layer.draw(f);
    while (layer.work!(Infinity, f));
    layer.draw(f);
    expect(layer.failure?.()).toBeUndefined();
  };
  try {
    const near = frame(1200, 1200, 4, 0.3, 0);
    load(near);
    expect(floor.covers(1199, 1199, 1201, 1201)).toBe(false);
    expect(floor.soon!(1199, 1199, 1201, 1201)).toBe(true);
    layer.draw({ ...near, now: 1000 });
    floor.revision({ ...near, now: 1010 });
    expect(layer.stats!().canopyRoots).toBe(0);
    expect(layer.stats!().budgetCut).toBeGreaterThan(0);
    expect(floor.covers(1199, 1199, 1201, 1201)).toBe(true);
    expect(layer.yardCoverage.covers(1199, 1199, 1201, 1201)).toBe(true);
    expect(floor.covers(1295, 1199, 1297, 1201)).toBe(false);
    expect(floor.reach!()).toBe(510);
    expect(floor.coversPart!(1200, 1200, 2000, 1201)).toBe(true);
    expect(floor.covers(3000, 3000, 3100, 3100)).toBe(false);

    // At 7° the stand can have risen even before the town stamp mode's additional angle margin.
    floor.revision(frame(1200, 1200, 8, 0, 1100));
    expect(floor.covers(1199, 1199, 1201, 1201)).toBe(false);
    floor.revision(frame(1200, 1200, 8, (7 * Math.PI) / 180, 1800));
    expect(floor.covers(1199, 1199, 1201, 1201)).toBe(true);

    const far = frame(3230, 802, 0.7, 1.22, 2000);
    load(far);
    layer.draw({ ...far, now: 3000 });
    floor.revision({ ...far, now: 3010 });
    expect(layer.stats!().individual).toBe(0);
    expect(layer.stats!().canopyRoots).toBeGreaterThan(0);
    expect(floor.covers(3229, 801, 3231, 803)).toBe(true);
    expect(floor.reach!()).toBeGreaterThan(600);
    expect(layer.coverage.covers(3229, 801, 3231, 803)).toBe(false);
    // The full individual stand no longer fits, but the skyline owns
    // its town stamps even for a moving camera and on the first rest frame.
    for (const [i, moving] of [true, false].entries()) {
      floor.revision({ ...far, now: 3020 + i * 10, moving });
      expect(layer.yardCoverage.covers(3229, 801, 3231, 803)).toBe(true);
    }
    shown = false;
    expect(floor.covers(3229, 801, 3231, 803)).toBe(false);
    shown = true;
    floor.revision(frame(3230, 802, 0.7, 0, 3100));
    expect(floor.reach!()).toBe(0);
    expect(layer.yardCoverage.covers(3229, 801, 3231, 803)).toBe(false);
    expect(floor.covers(3229, 801, 3231, 803)).toBe(false);
  } finally {
    layer.dispose();
  }
});

it.each(['stylised', 'realistic'] as const)('uses the %s plan at every zoom and respects the standing tree override and triangle budget', mode => {
  const gl = mockGl(),
    terrain = new TerrainHeights(new Float32Array(16).fill(20), 4, 4000, 0, 1),
    inputs = { field: { x: 0, y: 0, width: 4000, n: 1, rgba: new Uint8Array([235, 110, 80, 255]), key: 'forest' }, seed: 5, climate: { temperature: 10, precipitation: 900 }, renderV2: 1, zone: 0, season: 0.45, water: () => 0 };
  let locked = false;
  const layer = createWorldTreesLayer(gl, { inputs: () => inputs, terrain: () => terrain, distance: () => 600, treeModel: () => mode, locked: () => locked, shown: () => true, invalidate() {} });
  const pose = (pitch: number, now: number, standing = true) => {
    const camera = createFrameCamera(),
      view = { cx: 1200, cy: 1200, scale: 4, pitch, yaw: 1.35, standing: true };
    frameCamera(camera, view, 1440, 900, 1440, 900, 1, terrain);
    const f = { gl, camera, view, now, cssW: 1440, cssH: 900, width: 1440, height: 900, dpr: 1, quality: 'full' } as unknown as LiveFrame;
    layer.draw(f);
    while (layer.work!(Infinity, f));
    layer.draw({ ...f, now: now + 800 });
    expect(layer.failure?.()).toBeUndefined();
    const stats = layer.stats!();
    if (!standing) {
      expect(stats.opacity).toBe(0);
      expect(stats.instances).toBe(0);
      return { ...stats };
    }
    expect(stats.opacity).toBe(1);
    expect(stats.triangles).toBeLessThanOrEqual(250000);
    expect(stats.instances).toBeGreaterThan(0);
    return { ...stats };
  };
  try {
    expect(layer.standInPlan(2000)).toBe(false);
    expect(layer.standInPlan(250)).toBe(mode === 'stylised');
    const plan = pose(0, 0, mode === 'stylised');
    locked = true;
    expect(layer.standInPlan(250)).toBe(true);
    const lockedPlan = pose(0, 1000);
    if (mode === 'stylised') expect(lockedPlan.instances).toBe(plan.instances);
    locked = false;
    expect(layer.standInPlan(250)).toBe(mode === 'stylised');
    expect(pose(0.01, 2000).crownsAway).toBe(1);
    const dense = pose(0.3, 3000);
    expect(dense.profileTrees).toBeGreaterThan(0);
    expect(dense.instances).toBeGreaterThan(31250);
    if (mode === 'realistic') {
      expect(layer.standInPlan(100)).toBe(false);
      pose(0, 4000, false);
    }
  } finally {
    layer.dispose();
  }
});
