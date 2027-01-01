import { expect, it } from 'vitest';
import { TREE_STRIDE } from '../src/render/terrain3dTrees';
import { rootBlockSteps } from '../src/render/vegetation/rootCache';

it('stands every tropical crown once and spreads the budgeted prefix across the stand', () => {
  const rgba = new Uint8Array(16 * 16 * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([236, 180, 12, 126], i);
  const inputs = { field: { x: 0, y: 0, width: 512, n: 16, rgba, key: 'rainforest' }, seed: 81, climate: { temperature: 26, precipitation: 2300 }, zone: 10, renderV2: 1, season: 0.5, water: () => 0, height: () => 10 };
  const steps = rootBlockSteps(inputs, 2, 2);
  let next = steps.next();
  while (!next.done) next = steps.next();
  const { data, count } = next.value;
  expect(count).toBeGreaterThan(10);
  const quadrants = new Set<number>(),
    places = new Set<string>();
  for (let k = 0; k < count; k++) {
    const [x, y] = data.subarray(k * TREE_STRIDE);
    places.add(x + ',' + y);
    if (k < count / 3) quadrants.add(Number(x >= 240) + 2 * Number(y >= 240));
  }
  expect(places.size).toBe(count);
  expect(quadrants.size).toBe(4);
});
