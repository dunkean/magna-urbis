import { expect, it, vi } from 'vitest';
import { treePlans } from '../src/render/ground/modules/treePlans';

const refused = new Error('HTTP 404');
vi.mock('../src/render/world/forestPlans', () => ({ FOREST_PLANS: { levels: 5 }, loadForestPlans: () => Promise.reject(refused) }));

it('reports a missing forest atlas and keeps the ground on its analytic crowns', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const textures = await treePlans.textures!({ configuration: { forestPlans: true }, recipe: {}, source: { forest: {} } } as never);
  expect(textures).toMatchObject([{ name: 'uForestPlans', width: 1, height: 1 }]);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('Forest plan atlas'), refused);
  warn.mockRestore();
});
