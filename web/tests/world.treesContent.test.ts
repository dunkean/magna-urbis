import { afterEach, describe, expect, it, vi } from 'vitest';
import { TreeContent, treeSamplesMatch } from '../src/render/world/treesContent';
import { treeBlockSteps } from '../src/render/world/treesBlocks';
import { treeBuildings } from '../src/render/world/treesBuildings';
import { createWorldTreesLayer } from '../src/render/world/treesLayer';
import { TerrainHeights } from '../src/render/world/heights';
import { GroundShape, SHAPE_STEP } from '../src/render/world/groundShape';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import type { LiveFrame } from '../src/render/live/contract';
import type { Building3dScene } from '../src/render/urbanBuildingGeometry';
import type { TreeInputs } from '../src/render/terrain3dTrees';

function stand(): TreeInputs {
  const n = 128,
    rgba = new Uint8Array(n * n * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([235, 110, 80, 255], i);
  return { field: { x: 0, y: 0, width: 2400, n, rgba, key: 'landscape' }, seed: 5, climate: { temperature: 10, precipitation: 900 }, renderV2: 1, zone: 0, season: 0.5, water: () => 0, height: () => 20 };
}
function build(inputs: TreeInputs, bx = 12, by = 12) {
  const steps = treeBlockSteps(inputs, bx, by);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}
afterEach(() => vi.unstubAllGlobals());

describe('tree block content', () => {
  it('retires the previous forest before drawing a map regenerated while trees were hidden', () => {
    let inputs = stand(),
      terrainSource = {},
      shown = true;
    let heights = new TerrainHeights(new Float32Array(16).fill(20), 4, 2400, 0, 1);
    const gl = new Proxy({} as WebGL2RenderingContext, {
      get: (t, n) => {
        const target = t as unknown as Record<string | symbol, unknown>;
        return (target[n] ??= String(n).startsWith('get') ? vi.fn(() => true) : String(n).startsWith('create') ? vi.fn(() => ({})) : vi.fn());
      },
    });
    const layer = createWorldTreesLayer(gl, { inputs: () => inputs, terrain: () => heights, terrainSource: () => terrainSource, distance: () => 600, shown: () => shown, invalidate: () => {} });
    const view = { cx: 1200, cy: 1200, scale: 4, pitch: 0.3, yaw: 0 },
      camera = createFrameCamera();
    const frame = { gl, view, cssW: 1600, cssH: 900, dpr: 1, width: 1600, height: 900, camera } as unknown as LiveFrame;
    const settle = () => {
      frameCamera(camera, view, 1600, 900, 1600, 900, 1, heights);
      for (let i = 0; i < 4; i++) {
        layer.draw(frame);
        while (layer.work!(8, frame));
      }
      layer.draw(frame);
    };
    settle();
    expect(layer.stats!().drawCalls).toBeGreaterThan(0);
    shown = false;
    layer.draw(frame);
    terrainSource = {};
    heights = new TerrainHeights(new Float32Array(16).fill(-10), 4, 2400, 0, 1);
    inputs = { ...inputs, water: () => 1 };
    expect(layer.work!(8, frame)).toBe(false);
    shown = true;
    layer.draw(frame);
    expect(layer.stats!().drawCalls).toBe(0);
    expect(vi.mocked(gl.deleteBuffer)).toHaveBeenCalled();
    settle();
    expect(layer.stats!().drawCalls).toBe(0);
    layer.dispose();
  });

  it('ignores global keys and callback identities but catches local field, bank and beach edits (the season only recolours)', () => {
    const inputs = stand(),
      original = new TreeContent(inputs).key(12, 12);
    expect(new TreeContent({ ...inputs, field: { ...inputs.field, rgba: inputs.field.rgba.slice(), key: 'another-stage' }, water: () => 0 }).key(12, 12)).toBe(original);
    const rgba = inputs.field.rgba.slice();
    rgba[0] = 0;
    expect(new TreeContent({ ...inputs, field: { ...inputs.field, rgba } }).key(12, 12)).toBe(original);
    rgba[(64 * 128 + 64) * 4] = 0;
    expect(new TreeContent({ ...inputs, field: { ...inputs.field, rgba } }).key(12, 12)).not.toBe(original);
    // The season only recolours (draw uniforms): it rebuilds no block.
    expect(new TreeContent({ ...inputs, season: 0.75 }).key(12, 12)).toBe(original);
    const bank = new Uint8Array(rgba.length),
      beach = { x: 0, y: 0, width: 2400, n: 128, data: new Uint8Array(128 * 128) };
    const before = new TreeContent({ ...inputs, field: { ...inputs.field, bank, beach } }).key(12, 12);
    const afterBank = bank.slice();
    afterBank[(64 * 128 + 64) * 4 + 2] = 50;
    expect(new TreeContent({ ...inputs, field: { ...inputs.field, bank: afterBank, beach } }).key(12, 12)).not.toBe(before);
    const afterBeach = beach.data.slice();
    afterBeach[64 * 128 + 64] = 255;
    expect(new TreeContent({ ...inputs, field: { ...inputs.field, bank, beach: { ...beach, data: afterBeach } } }).key(12, 12)).not.toBe(before);
  });

  it('records water-rejected candidates, including blocks with no surviving tree', () => {
    const dry = stand(),
      wet = { ...dry, water: () => 1 },
      block = build(wet);
    expect(block.count).toBe(0);
    expect(block.samples.water.length).toBeGreaterThan(0);
    expect(treeSamplesMatch(block.samples, { ...wet, water: () => 1 })).toBe(true);
    expect(treeSamplesMatch(block.samples, dry)).toBe(false);
    const trees = build(dry);
    expect(trees.count).toBeGreaterThan(0);
    expect(treeSamplesMatch(trees.samples, { ...dry, height: () => 21 })).toBe(false);
    expect(treeSamplesMatch(trees.samples, { ...dry, height: () => undefined })).toBe(false);
  });

  it('limits footprint invalidation to nearby blocks and includes courtyard changes', () => {
    const inputs = stand(),
      shape = {
        outer: [
          { x: 1160, y: 1160 },
          { x: 1180, y: 1160 },
          { x: 1180, y: 1180 },
          { x: 1160, y: 1180 },
        ],
        holes: [],
      };
    const scene = { buildings: [{ footprint: [shape] }], materials: [] } as unknown as Building3dScene;
    const before = new TreeContent(inputs),
      after = new TreeContent(inputs, treeBuildings(scene));
    expect(after.key(12, 12)).not.toBe(before.key(12, 12));
    expect(after.key(3, 3)).toBe(before.key(3, 3));
  });

  it('retains installed buffers during validation and a changed replacement, with no frame-time sampling', () => {
    vi.stubGlobal('__muLayerDiagnostics', true);
    let inputs = stand();
    let heights = new TerrainHeights(new Float32Array(64 * 64).fill(20), 64, 2400, 0, 1);
    const gl = new Proxy({} as WebGL2RenderingContext, {
      get: (t, n) => {
        const target = t as unknown as Record<string | symbol, unknown>;
        return (target[n] ??= String(n).startsWith('get') ? vi.fn(() => true) : String(n).startsWith('create') ? vi.fn(() => ({})) : vi.fn());
      },
    });
    const layer = createWorldTreesLayer(gl, { inputs: () => inputs, terrain: () => heights, distance: () => 600, shown: () => true, invalidate: () => {} });
    const view = { cx: 1200, cy: 1200, scale: 4, pitch: 0.3, yaw: 0 },
      camera = createFrameCamera();
    const frame = { gl, view, cssW: 1600, cssH: 900, dpr: 1, width: 1600, height: 900, camera, moving: false } as unknown as LiveFrame;
    const settle = () => {
      frameCamera(camera, view, 1600, 900, 1600, 900, 1, heights);
      for (let i = 0; i < 4; i++) {
        layer.draw(frame);
        while (layer.work!(8, frame));
      }
      layer.draw(frame);
    };
    settle();
    const built = layer.stats!().built,
      calls = layer.stats!().drawCalls,
      uploads = vi.mocked(gl.bufferData).mock.calls.length;
    expect(built).toBeGreaterThan(0);
    expect(calls).toBeGreaterThan(0);
    const water = vi.fn(() => 0);
    inputs = { ...inputs, water, field: { ...inputs.field, rgba: inputs.field.rgba.slice(), key: 'settlements' } };
    heights = new TerrainHeights(heights.data.slice(), 64, 2400, 0, 1);
    layer.work!(0, frame);
    layer.draw(frame);
    expect(layer.stats!().drawCalls).toBe(calls);
    expect(vi.mocked(gl.deleteBuffer)).not.toHaveBeenCalled();
    settle();
    expect(layer.stats!().built).toBe(built);
    expect(vi.mocked(gl.bufferData).mock.calls.length).toBe(uploads);
    heights = new TerrainHeights(heights.data, 64, 2400, 0, 1.3);
    settle();
    expect(layer.stats!().built).toBe(built);
    expect(vi.mocked(gl.bufferData).mock.calls.length).toBe(uploads);
    water.mockClear();
    layer.draw(frame);
    expect(water).not.toHaveBeenCalled();
    const shape = new GroundShape(heights.width);
    for (let y = 1152 / SHAPE_STEP; y <= 1248 / SHAPE_STEP; y++)
      for (let x = 1152 / SHAPE_STEP; x <= 1248 / SHAPE_STEP; x++) shape.level(x, y, 2);
    const reused = layer.stats!().reused ?? 0;
    heights.shape = shape;
    settle();
    expect(layer.stats!().built).toBeGreaterThan(built);
    expect(layer.stats!().reused).toBeGreaterThan(reused);
    const shaped = layer.stats!().built,
      shapedCalls = layer.stats!().drawCalls;
    inputs = { ...inputs, seed: inputs.seed + 1 };
    layer.work!(0.001, frame);
    layer.draw(frame);
    expect(layer.stats!().drawCalls).toBe(shapedCalls);
    settle();
    expect(layer.stats!().built).toBeGreaterThan(shaped);
    expect(vi.mocked(gl.deleteBuffer)).toHaveBeenCalled();
    layer.dispose!();
  });
});
