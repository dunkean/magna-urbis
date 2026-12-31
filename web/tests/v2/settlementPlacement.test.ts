import { afterEach, expect, it, vi } from 'vitest';
import type { World } from '../../src/gen/types';
import type { PageActions, PageState } from '../../src/v2/page/contract';
import { placeSettlement } from '../../src/v2/page/settlementAdd';
import { defaultSettings } from '../../src/v2/settings';
import { localFields, writeUrbanControl } from '../../src/v2/urbanControls';
import { writeRequestedCounts } from '../../src/v2/programmeCounts';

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

it.each([true, false])('applies the placement draft only to the new town, first placement %s', async first => {
  const world = { seed: 'test', mapSize: 4000, stats: {}, site: {}, settlements: first ? [] : [{ key: 'main', main: true, center: { x: 800, y: 800 }, population: 1200 }] } as unknown as World;
  const state = { world, pristine: world, settings: defaultSettings(), busy: false } as PageState;
  state.settings.urban = { backend: 'rust', layout: { density: 1.1 }, local: { main: { layout: { fortification: 'none' } } } };
  const draft = defaultSettings(),
    scope = { kind: 'settlement', key: 'new-town', placing: true } as const;
  const paths = localFields(scope).map(f => f.path);
  expect(paths).toEqual(expect.arrayContaining(['layout.density', 'layout.fortification', 'layout.outbuildings', 'layout.backBuildings', 'layout.singularDensity']));
  expect(paths).not.toContain('layout.culture');
  writeUrbanControl(draft, scope, 'parcels.density', 0.9);
  writeRequestedCounts(draft, scope.key, { 'worship.parish': 2 }, 'force');
  writeUrbanControl(draft, scope, 'layout.outbuildings', 0.4);
  writeUrbanControl(draft, scope, 'layout.fortification', 'wall');
  writeUrbanControl(draft, scope, 'layout.density', 1.3);
  const controls = draft.urban!.local![scope.key];
  const expected = { layout: { culture: 'medina', fortification: 'wall', density: 1.3, outbuildings: 0.4, programme: { counts: { 'worship.parish': 2 }, countMode: 'force' } }, parcels: { density: 0.9 } };
  const key = first ? 'place-1' : 'place-2';
  const generate = vi.fn(async (stage: string) => {
    if (stage === 'region') {
      delete state.settings.urban!.local![key];
      state.world = { ...world, settlements: [{ key }] } as World;
    } else expect(state.settings.urban!.local![key]).toEqual(expected);
    return true;
  });
  const actions = { touchRecipe: vi.fn(), generate } as unknown as PageActions;
  await placeSettlement(state, actions, { name: '', population: 500, culture: 'medina', connect: false, controls }, { x: 2000, y: 2000 });
  expect(generate).toHaveBeenLastCalledWith('town', key);
  controls.layout!.density = 5;
  expect(state.settings.urban!.local).toEqual({ main: { layout: { fortification: 'none' } }, [key]: expected });
  expect(state.settings.urban!.layout).toEqual({ density: 1.1 });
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
