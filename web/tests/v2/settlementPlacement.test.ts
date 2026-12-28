import { afterEach, expect, it, vi } from 'vitest';
import type { World } from '../../src/gen/types';
import type { PageActions, PageState } from '../../src/v2/page/contract';
import { placeSettlement } from '../../src/v2/page/settlementAdd';
import { defaultSettings } from '../../src/v2/settings';

const { route, finish } = vi.hoisted(() => ({ route: vi.fn(), finish: vi.fn() }));
vi.mock('../../src/v2/townRoads', () => ({ withRoadRouter: route }));
vi.mock('../../src/v2/roadOverrides', () => ({ recordTownRoads: vi.fn() }));
vi.mock('../../src/v2/page/editProgress', () => ({ startEditProgress: () => ({ next: vi.fn(), finish }) }));
vi.mock('../../src/v2/page/editHistory', () => ({
  editHistoryOf: (state: PageState) => ({
    pending: () => false,
    async edit(_label: string, run: () => Promise<void>) {
      const settings = structuredClone(state.settings);
      try {
        await run();
      } catch (error) {
        state.settings = settings;
        throw error;
      }
    },
  }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each(['stop', 'road error', 'refused', 'success'])('locks placement through road routing and town generation, then unlocks on %s', async outcome => {
  const cancel = new EventTarget();
  vi.stubGlobal('document', { getElementById: () => cancel });
  const world = { seed: 'test', mapSize: 4000, stats: {}, site: {}, settlements: [{ key: 'main', main: true, center: { x: 800, y: 800 }, population: 1200 }] } as unknown as World;
  const state = { world, pristine: world, settings: defaultSettings(), busy: false } as PageState;
  let complete!: (result: unknown) => void, fail!: (error: Error) => void;
  route.mockReturnValueOnce(
    new Promise((resolve, reject) => {
      complete = resolve;
      fail = reject;
    }),
  );
  const generate = vi.fn(async () => {
    state.busy = true;
    try {
      expect(state.pristine?.settlements).toHaveLength(2);
      expect(state.world).toBe(world);
      await place();
      if (outcome === 'refused') return false;
      state.world = { ...state.pristine! };
      state.pristine = state.world;
      return true;
    } finally {
      state.busy = false;
    }
  });
  const actions = { setBusy: (busy: boolean) => (state.busy = busy), touchRecipe: vi.fn(), toast: vi.fn(), generate } as unknown as PageActions;
  const place = () => placeSettlement(state, actions, { name: '', population: 500, culture: 'medina', connect: true }, { x: 2000, y: 2000 });
  const run = place();
  expect(state.busy).toBe(true);
  await place();
  expect(route).toHaveBeenCalledOnce();
  expect(state.settings.region?.customPlaces).toHaveLength(1);
  if (outcome === 'stop') cancel.dispatchEvent(new Event('click'));
  else if (outcome === 'road error') fail(new Error('route failed'));
  else complete({ world: { ...world, settlements: [...world.settlements!, { key: 'place-2' }] }, reached: [] });
  if (outcome === 'road error') await expect(run).rejects.toThrow('route failed');
  else await run;
  expect(state.busy).toBe(false);
  expect(finish).toHaveBeenCalledOnce();
  expect(generate).toHaveBeenCalledTimes(outcome === 'success' || outcome === 'refused' ? 1 : 0);
  expect(state.world!.settlements).toHaveLength(outcome === 'success' ? 2 : 1);
  expect(state.settings.region?.customPlaces ?? []).toHaveLength(outcome === 'success' ? 1 : 0);
  expect(state.pristine).toBe(state.world);
});
