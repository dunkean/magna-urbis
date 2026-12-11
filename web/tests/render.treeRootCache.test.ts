import { describe, expect, it } from 'vitest';
import { TreeRootCache } from '../src/render/vegetation/rootCache';
import { TreeContent } from '../src/render/world/treesContent';
import { treeBlockSteps } from '../src/render/world/treesBlocks';
import { exportRoots, exportTreeParts } from '../src/v2/exportTrees';
import { TREE_STRIDE, type TreeInputs } from '../src/render/terrain3dTrees';
import type { ForestOccupation } from '../../rust/bridge/terrainForest';
import type { PaintedTreePlacement } from '../src/render/world/paintedTrees3d';

function stand(): TreeInputs {
  const n = 128,
    rgba = new Uint8Array(n * n * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([235, 110, 80, 255], i);
  // Deep woods everywhere: open far negative, woods far positive, no class, roots free.
  const occupation: ForestOccupation = { x: 0, y: 0, width: 2400, n: 128, rgba: new Uint8Array(128 * 128 * 4).fill(0).map((_, i) => [0, 255, 0, 255][i % 4]), key: 'base' };
  return { field: { x: 0, y: 0, width: 2400, n, rgba, key: 'temperate' }, occupation, seed: 5, climate: { temperature: 10, precipitation: 900 }, renderV2: 1, zone: 0, season: 0.5, water: () => 0, height: () => 20 };
}
function run<T>(steps: Generator<void, T>): T {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}
/** A brushed family whose roots are given: one tree and one grass tuft per block. */
function brushed(key: string, atlas: 'painted' | 'paper', made: { count: number }): PaintedTreePlacement {
  return {
    key,
    atlas,
    palette: { tints: Float32Array.of(0.2, 0.4, 0.1, 0, 0, 0, 0, 0, 0, 0, 0, 0), wood: Float32Array.of(0.3, 0.2, 0.1), season: Float32Array.of(1, 0, 0, 0), snow: new Float32Array(16), snowColor: Float32Array.of(1, 1, 1) },
    *blockSteps(_inputs: TreeInputs, minX: number, minY: number) {
      made.count++;
      return Float32Array.of(minX + 10, minY + 20, 20, 4, 9, 2, 0.25, 1, 1, 1, 1, 0, minX + 30, minY + 30, 20, 0.3, 1, 1, 0, -1, 1, 1, 1, 0);
    },
  } as unknown as PaintedTreePlacement;
}
const block = (cache: TreeRootCache, inputs: TreeInputs, bx: number, by: number, content = new TreeContent(inputs)) => run(cache.blockSteps(inputs, content, bx, by));

describe('shared tree root cache (R5-3)', () => {
  it('rebuilds only the blocks an occupation edit reaches, and nothing for a season', () => {
    const cache = new TreeRootCache(1 << 30),
      inputs = stand();
    block(cache, inputs, 3, 3);
    block(cache, inputs, 15, 15);
    expect(cache.stats.built).toBe(2);
    // A new season: same roots.
    block(cache, { ...inputs, season: 0.95 }, 3, 3);
    block(cache, { ...inputs, season: 0.95 }, 15, 15);
    expect(cache.stats).toEqual({ built: 2, hits: 2 });
    // An edit inside block (3, 3): a building class texel at its centre.
    const rgba = inputs.occupation!.rgba.slice(),
      cell = 2400 / 128,
      t = Math.floor(336 / cell) * 128 + Math.floor(336 / cell);
    rgba[t * 4 + 2] = 8;
    const edited = { ...inputs, occupation: { ...inputs.occupation!, rgba, key: 'edited' } };
    block(cache, edited, 3, 3);
    block(cache, edited, 15, 15);
    expect(cache.stats).toEqual({ built: 3, hits: 3 });
  });

  it('drops every block for a new forest field and one family for its own setting', () => {
    const cache = new TreeRootCache(1 << 30),
      inputs = stand(),
      made = { count: 0 },
      painted = { ...inputs, painted: brushed('spacing-20', 'painted', made) };
    block(cache, inputs, 3, 3);
    block(cache, painted, 3, 3);
    expect([cache.size('physical'), cache.size('painted')]).toEqual([1, 1]);
    // Another Painted map spacing: the Painted map blocks go, the Satellite stand stays.
    block(cache, { ...inputs, painted: brushed('spacing-30', 'painted', made) }, 3, 3);
    block(cache, inputs, 3, 3);
    expect(made.count).toBe(2);
    expect(cache.stats.built).toBe(3);
    // A new biome: a new field, every block is made again.
    const field = { ...inputs.field, key: 'tropical' };
    block(cache, { ...inputs, field }, 3, 3);
    expect(cache.stats.built).toBe(4);
    expect(cache.size('painted')).toBe(0);
  });

  it('serves the 3D blocks and the export from the same roots', () => {
    const inputs = stand();
    const live = run(treeBlockSteps(inputs, 3, 3));
    const area = { x: 3 * 96, y: 3 * 96, width: 96, height: 96 };
    const exported = run(exportRoots(inputs, area));
    expect(exported.length).toBe(live.count);
    // Same trees, same order: the block's local roots are the export's world roots less the block corner.
    expect(exported.slice(0, 5).map(({ data, at }) => [data[at] - area.x, data[at + 1] - area.y])).toEqual(Array.from({ length: Math.min(5, live.count) }, (_, i) => [live.data[i * TREE_STRIDE], live.data[i * TREE_STRIDE + 1]]));
  });

  it('exports the Parchment and Painted map trees of their own family, without grass', () => {
    for (const atlas of ['paper', 'painted'] as const) {
      const inputs = { ...stand(), painted: brushed(`export-${atlas}`, atlas, { count: 0 }) },
        area = { x: 0, y: 0, width: 192, height: 96 };
      const roots = run(exportRoots(inputs, area));
      // One tree per block, the tufts left out.
      expect(roots.map(({ data, at }) => [data[at], data[at + 1]])).toEqual([
        [10, 20],
        [106, 20],
      ]);
      const parts = run(exportTreeParts(inputs, area));
      expect(parts.length).toBeGreaterThan(0);
      // Parchment crowns take the symbols' fill (palette.tints[0..2]); the Painted map the brush tint times its pigment.
      expect(parts.map(p => p.color)).toContain('#336622');
      const ys = parts.flatMap(p => Array.from(p.positions.filter((_, i) => i % 3 === 1)));
      // Crown tops at the billboard's height (9 m) over the 20 m ground.
      expect(Math.max(...ys)).toBeCloseTo(29, 0);
    }
  });
});
