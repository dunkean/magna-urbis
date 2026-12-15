import { afterEach, describe, expect, it, vi } from 'vitest';
import { PaintedTreePlacement } from '../src/render/world/paintedTrees3d';
import { TREES_BLOCK } from '../src/render/world/treesBlocks';
import { createWorldTreesLayer } from '../src/render/world/treesLayer';
import { TerrainHeights } from '../src/render/world/heights';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import { gpuContext } from '../src/render/gpu/context';
import { ORCHARD_SPACING, ringsDistance, orchardKeeps, orchardRasterRooted, orchardTree, type OrchardTree } from '../src/render/orchardRows';
import type { ForestOccupation, LandDetail } from '../../rust/bridge/terrainForest';
import { occupationAt } from '../src/render/vegetation/placement';
import { forestOccupation } from '../src/ui/forestOccupation';
import { landDetail } from '../src/ui/landDetail';
import { TREE_STRIDE, type TreeInputs } from '../src/render/terrain3dTrees';
import type { LiveFrame } from '../src/render/live/contract';

type Ring = { x: number; y: number }[];
const insideRing = (ring: Ring, x: number, y: number): boolean => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
};
const rotated = (cx: number, cy: number, w: number, h: number, angle: number): Ring =>
  [
    [-w, -h],
    [w, -h],
    [w, h],
    [-w, h],
  ].map(([u, v]) => ({ x: cx + u * Math.cos(angle) - v * Math.sin(angle), y: cy + u * Math.sin(angle) + v * Math.cos(angle) }));

/** Reference placement: every parcel of the map against the whole block's lattice. */
function referenceOrchards(occupation: ForestOccupation, detail: LandDetail, seed: number, minX: number, minY: number): number[] {
  const out: number[] = [],
    tree = {} as OrchardTree,
    maxX = minX + TREES_BLOCK,
    maxY = minY + TREES_BLOCK;
  for (const patch of detail.orchards ?? []) {
    const xs = patch.poly.map(p => p.x),
      ys = patch.poly.map(p => p.y);
    if (Math.max(...xs) < minX || Math.max(...ys) < minY || Math.min(...xs) >= maxX || Math.min(...ys) >= maxY) continue;
    const [ca, sa] = patch.along,
      us = [minX * ca + minY * sa, maxX * ca + minY * sa, minX * ca + maxY * sa, maxX * ca + maxY * sa],
      vs = [-minX * sa + minY * ca, -maxX * sa + minY * ca, -minX * sa + maxY * ca, -maxX * sa + maxY * ca];
    for (let j = Math.floor(Math.min(...vs) / ORCHARD_SPACING) - 1; j <= Math.ceil(Math.max(...vs) / ORCHARD_SPACING); j++)
      for (let i = Math.floor(Math.min(...us) / ORCHARD_SPACING) - 1; i <= Math.ceil(Math.max(...us) / ORCHARD_SPACING); i++) {
        const { x, y, radius, h } = orchardTree(i, j, ca, sa, seed, tree);
        if (x < minX || y < minY || x >= maxX || y >= maxY || !insideRing(patch.poly, x, y) || patch.holes?.some(hole => insideRing(hole, x, y))) continue;
        const place = occupationAt(occupation, x, y);
        if (place.cls !== 4 || place.room <= 0 || !orchardKeeps(patch.landClass, h) || !orchardRasterRooted(detail, x, y, ca, sa, radius)) continue;
        // Independent of the spatial index and raster resolution, as in the vector map.
        const clearance = ringsDistance([patch.poly, ...(patch.holes ?? [])], x, y);
        if (3 + Math.min(6, clearance) / 2 <= 1.2 * radius) continue;
        out.push(x, y);
      }
  }
  return out;
}

function glMock(): WebGL2RenderingContext {
  return new Proxy({} as WebGL2RenderingContext, {
    get: (t, n) => {
      const target = t as unknown as Record<string | symbol, unknown>;
      return (target[n] ??= String(n).startsWith('get') ? vi.fn(() => true) : String(n).startsWith('create') ? vi.fn(() => ({})) : vi.fn());
    },
  });
}
function stand(): TreeInputs {
  const n = 128,
    rgba = new Uint8Array(n * n * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([235, 110, 80, 255], i);
  return { field: { x: 0, y: 0, width: 2400, n, rgba, key: 'landscape' }, seed: 5, climate: { temperature: 10, precipitation: 900 }, renderV2: 1, zone: 0, season: 0.5, water: () => 0, height: () => 20 };
}
afterEach(() => vi.unstubAllGlobals());

describe('tree budgets and placement cost', () => {
  it('plants the same orchard roots in the same order from the parcel index, block by block, without duplicates', () => {
    const areas = [
      { poly: rotated(300, 300, 70, 40, 0.3) },
      { poly: rotated(380, 250, 30, 90, -0.7), holes: [rotated(380, 250, 10, 20, 0.2)] },
      { poly: rotated(470, 480, 50, 50, 1.1) },
      // Far parcels the index never visits for these blocks.
      ...Array.from({ length: 200 }, (_, i) => ({ poly: rotated(5000 + (i % 20) * 120, 5000 + Math.floor(i / 20) * 120, 40, 30, i * 0.1) })),
    ];
    const landuse = { areas: areas.map(a => ({ ...a, kind: 'orchard' as const })), reserve: [], farmsteads: [] };
    const occupation = { ...forestOccupation(landuse, 1024)!, detail: landDetail(landuse, undefined, 1024)! };
    const inputs: TreeInputs = { ...stand(), occupation };
    const placement = new PaintedTreePlacement({ spacing: 6, palette: {} as never, atlas: 'painted', seed: 5, climate: { temperature: 10, rainfall: 900 }, forest: false });
    const seen = new Set<string>();
    let total = 0,
      steps = 0;
    for (let by = 1; by <= 6; by++)
      for (let bx = 1; bx <= 6; bx++) {
        const work = placement.blockSteps(inputs, bx * TREES_BLOCK, by * TREES_BLOCK, TREES_BLOCK);
        let step = work.next();
        for (; !step.done; step = work.next()) steps++;
        const roots: number[] = [];
        for (let i = 0; i < step.value.length; i += TREE_STRIDE) roots.push(step.value[i], step.value[i + 1]);
        expect(roots).toEqual(referenceOrchards(occupation, occupation.detail, inputs.seed, bx * TREES_BLOCK, by * TREES_BLOCK).map(Math.fround));
        for (let i = 0; i < roots.length; i += 2) seen.add(`${roots[i]},${roots[i + 1]}`);
        total += roots.length / 2;
      }
    expect(total).toBeGreaterThan(100);
    expect(seen.size).toBe(total);
    // Blocks holding several parcels yield between them.
    expect(steps).toBeGreaterThan(0);
  });

  it('charges block buffers to the context ledger and returns them on eviction, context loss and disposal', () => {
    const gl = glMock(),
      ledger = gpuContext(gl).ledger,
      owned = (owner: string) => ledger.stats().owners[owner]?.bytes ?? 0;
    const heights = new TerrainHeights(new Float32Array(16).fill(20), 4, 2400, 0, 1),
      inputs = stand(),
      layer = createWorldTreesLayer(gl, { inputs: () => inputs, terrain: () => heights, distance: () => 600, shown: () => true, budgetBytes: 1, invalidate: () => {} });
    const view = { cx: 1200, cy: 1200, scale: 4, pitch: 0.3, yaw: 0 },
      camera = createFrameCamera(),
      frame = { gl, view, cssW: 1600, cssH: 900, dpr: 1, width: 1600, height: 900, camera } as unknown as LiveFrame;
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
    expect(owned('trees:meshes')).toBeGreaterThan(0);
    expect(owned('trees:blocks')).toBe(layer.stats!().bytes);
    // A one-byte budget evicts every block not drawn last frame, never a drawn one, and the ledger follows.
    view.cx = view.cy = 600;
    settle();
    expect(layer.stats!().drawCalls).toBeGreaterThan(0);
    expect(owned('trees:blocks')).toBe(layer.stats!().bytes);
    layer.contextLost!();
    expect(owned('trees:blocks')).toBe(0);
    expect(owned('trees:meshes')).toBe(0);
    settle();
    expect(owned('trees:blocks')).toBeGreaterThan(0);
    layer.dispose!();
    expect(owned('trees:blocks')).toBe(0);
    expect(owned('trees:meshes')).toBe(0);
  });

  it('rebuilds, never revalidates, a block whose validation samples went over the CPU budget', () => {
    vi.stubGlobal('__muLayerDiagnostics', true);
    let inputs = stand();
    const heights = new TerrainHeights(new Float32Array(64 * 64).fill(20), 64, 2400, 0, 1),
      gl = glMock(),
      layer = createWorldTreesLayer(gl, { inputs: () => inputs, terrain: () => heights, distance: () => 600, shown: () => true, sampleBudgetBytes: 1, invalidate: () => {} });
    const view = { cx: 1200, cy: 1200, scale: 4, pitch: 0.3, yaw: 0 },
      camera = createFrameCamera(),
      frame = { gl, view, cssW: 1600, cssH: 900, dpr: 1, width: 1600, height: 900, camera, moving: false } as unknown as LiveFrame;
    const settle = () => {
      frameCamera(camera, view, 1600, 900, 1600, 900, 1, heights);
      for (let i = 0; i < 4; i++) {
        layer.draw(frame);
        while (layer.work!(8, frame));
      }
      layer.draw(frame);
    };
    settle();
    const built = layer.stats!().built ?? 0,
      calls = layer.stats!().drawCalls;
    expect(built).toBeGreaterThan(0);
    // Same values from a new callback: with its samples kept the block would be reused; without them it is rebuilt.
    inputs = { ...inputs, water: () => 0, field: { ...inputs.field, key: 'settlements' } };
    settle();
    expect(layer.stats!().built).toBeGreaterThan(built);
    expect(layer.stats!().drawCalls).toBe(calls);
    // A real change reaches every block: no stale roots stay.
    inputs = { ...inputs, water: () => 1, field: { ...inputs.field, key: 'flooded' } };
    settle();
    expect(layer.stats!().drawCalls).toBe(0);
    layer.dispose!();
  });
});
