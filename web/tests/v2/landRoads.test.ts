import { expect, it, vi } from 'vitest';
import type { World } from '../../src/gen/types';
import type { PageActions, PageState } from '../../src/v2/page/contract';
import { defaultSettings } from '../../src/v2/settings';
import { addSettlement, insertSettlement } from '../../src/v2/settlementAdd';
import { effectiveRegion } from '../../src/v2/regionSettings';
import { effectiveRegionalExits } from '../../src/v2/regionalExits';
import { parseProject, serializeProject } from '../../src/v2/project';
import { hasRegionalRoads, makeRegionalRoads } from '../../src/v2/page/regionalRoads';

const relief = { mapSize: 8000, stats: {}, options: {} } as unknown as World;
function page(done: boolean, world = relief) {
  const settings = defaultSettings();
  settings.extent = 8000;
  settings.runtime = { ...settings.runtime, backend: 'native' } as typeof settings.runtime;
  const state = { settings, world, busy: false } as unknown as PageState,
    generate = vi.fn(async () => done);
  return { state, generate, actions: { generate, touchRecipe: vi.fn() } as unknown as PageActions };
}

it('makes roads on a map without places and keeps their counts when a town is founded', async () => {
  const { state, actions, generate } = page(true),
    asked = effectiveRegionalExits(state.settings);
  expect(hasRegionalRoads(state)).toBe(false);
  expect(await makeRegionalRoads(state, actions)).toBe(true);
  expect(generate).toHaveBeenCalledWith('roads');
  expect(hasRegionalRoads(state)).toBe(true);
  const key = addSettlement(state.settings, relief, { population: 200000, culture: 'medina', position: { x: 2000, y: 2000 } });
  const restored = parseProject(serializeProject(state.settings)).settings;
  expect(effectiveRegion(restored).roads).toMatchObject({ exits: asked, land: { culture: state.settings.options.culture } });
  const town = insertSettlement({ ...relief, debug: { v2RustRegion: { roads: null } } }, state.settings, key);
  expect(town.settlements).toMatchObject([{ key, main: true }]);
  expect((town.debug!.v2RustRegion as { placement: { settlements: unknown[] } }).placement.settlements).toHaveLength(1);
});
it('leaves the recipe as it was when the run fails', async () => {
  const { state, actions } = page(false);
  await makeRegionalRoads(state, actions);
  expect(state.settings.region?.roads?.land).toBeUndefined();
});
it('routes again between the places of a map that has some', async () => {
  const { state, actions, generate } = page(true, { ...relief, settlements: [{ key: 'main' }] } as unknown as World);
  await makeRegionalRoads(state, actions);
  expect(generate).toHaveBeenCalledWith('roads');
  expect(state.settings.region?.roads?.land).toBeUndefined();
});
