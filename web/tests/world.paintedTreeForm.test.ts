import { expect, it } from 'vitest';
import { VEGETATION_BILLBOARD_COLUMNS, VEGETATION_BILLBOARD_ROWS, VEGETATION_BOUGH_LEVELS, VEGETATION_CROWN_COLUMNS, VEGETATION_CROWN_ROWS, VEGETATION_SPRITE_HEIGHT, VEGETATION_SPRITE_LEVELS, VEGETATION_SPRITE_WIDTH } from '../src/render/ground/modules/vegetationAtlas';
import { BRUSH_LIMBS, BRUSH_TRIANGLES, spatialTreeLimit } from '../src/render/world/paintedTreeForm';
import { treeTriangleBudget } from '../src/render/world/treesRange';

it('keeps the original profile mips intact and fits the plan brushes in the same texture', () => {
  const rects = VEGETATION_SPRITE_LEVELS.map<{ x: number; y: number; right: number; bottom: number }>(({ x, y, cell }) => ({
    x, y, right: x + 2 * VEGETATION_BILLBOARD_COLUMNS * cell, bottom: y + VEGETATION_BILLBOARD_ROWS * cell,
  }));
  for (const { x, y, cell } of VEGETATION_BOUGH_LEVELS) {
    const right = x + VEGETATION_CROWN_COLUMNS * cell,
      bottom = y + VEGETATION_CROWN_ROWS * cell;
    expect(right).toBeLessThanOrEqual(VEGETATION_SPRITE_WIDTH);
    expect(bottom).toBeLessThanOrEqual(VEGETATION_SPRITE_HEIGHT);
    for (const r of rects) expect(right <= r.x || x >= r.right || bottom <= r.y || y >= r.bottom).toBe(true);
    rects.push({ x, y, right, bottom });
  }
});

it('reserves the entire forest and its shadows before adding the near skeletons, forks and folded boughs', () => {
  expect(BRUSH_TRIANGLES).toBe(12 + 6 * BRUSH_LIMBS + 6 * (BRUSH_LIMBS + 1));
  for (const radius of [200, 600, 1500, 5000])
    for (const shadows of [false, true]) {
      const budget = treeTriangleBudget(radius),
        cost = shadows ? 4 : 2;
      for (const share of [0.2, 0.6, 0.95, 1]) {
        const trees = Math.floor((budget * share) / cost),
          count = spatialTreeLimit(budget, trees, shadows, 1);
        expect(count).toBeGreaterThanOrEqual(0);
        expect(cost * trees + count * BRUSH_TRIANGLES).toBeLessThanOrEqual(budget);
        if (share === 1) expect(count).toBe(0);
        if (share < 0.95) expect(count).toBeGreaterThan(0);
      }
    }
});
