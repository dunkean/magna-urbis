import { describe, expect, it } from 'vitest';
import type { Farmstead } from '../src/gen/types';
import { FarmTreeIndex, farmTrees } from '../src/render/farmTrees';
import { TREE_STRIDE, type TreeInputs } from '../src/render/terrain3dTrees';
import { PaintedTreePlacement } from '../src/render/world/paintedTrees3d';
import { TREES_BLOCK } from '../src/render/world/treesBlocks';
import { TreeContent } from '../src/render/world/treesContent';
import { TreeRootCache } from '../src/render/vegetation/rootCache';

const farm = (x: number, y: number): Farmstead => ({ trees: Array.from({ length: 12 }, (_, i) => ({ x: x + 8 * (i % 4), y: y + 8 * Math.floor(i / 4) })) }) as unknown as Farmstead;
// The second farm straddles a block limit.
const farms = [farm(20, 20), farm(TREES_BLOCK - 10, 30)];

function inputs(over: Partial<TreeInputs> = {}): TreeInputs {
  const n = 16;
  return { field: { x: 0, y: 0, width: 400, n, rgba: new Uint8Array(n * n * 4), key: 'bare' }, seed: 5, climate: { temperature: 10, precipitation: 900 }, renderV2: 1, zone: 0, season: 0.5, water: () => 1, height: () => 20, farms: new FarmTreeIndex(farms), ...over };
}
function roots(source: TreeInputs): string[] {
  const cache = new TreeRootCache(1e8),
    content = new TreeContent(source),
    out: string[] = [];
  for (let bx = 0; bx < 3; bx++) {
    const work = cache.blockSteps(source, content, bx, 0);
    let step = work.next();
    while (!step.done) step = work.next();
    for (let i = 0; i < step.value.count; i++) out.push([0, 1, 3].map(k => step.value.data[i * TREE_STRIDE + k]).join());
  }
  return out.sort();
}
const painted = farms.flatMap(farmTrees).map(t => [t.x, t.y, t.radius].map(Math.fround).join());

describe('farm trees', () => {
  it('stand once each on their painted crowns, over any ground, in the physical and the brushed looks', () => {
    painted.sort();
    expect(roots(inputs())).toEqual(painted);
    for (const atlas of ['painted', 'paper'] as const) expect(roots(inputs({ painted: new PaintedTreePlacement({ spacing: 6, palette: {} as never, atlas, seed: 5, climate: { temperature: 10, rainfall: 900 }, forest: false }) }))).toEqual(painted);
  });

  it('are a part of the content of their own blocks only', () => {
    const before = new TreeContent(inputs()),
      after = new TreeContent(inputs({ farms: new FarmTreeIndex([farms[0]]) }));
    expect(after.rootKey(1, 0)).not.toBe(before.rootKey(1, 0));
    expect(after.rootKey(2, 0)).toBe(before.rootKey(2, 0));
  });

  it('give the ground a second drawing only where a crown is painted', () => {
    const index = new FarmTreeIndex(farms);
    expect(index.meets(0, 0, 60, 60)).toBe(true);
    expect(index.meets(200, 200, 300, 300)).toBe(false);
  });
});
