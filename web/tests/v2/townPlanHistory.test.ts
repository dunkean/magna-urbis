import { afterEach, describe, expect, it, vi } from 'vitest';
import { autosaveHeld } from '../../src/v2/autosave';
import { defaultSettings } from '../../src/v2/settings';
import type { PageActions, PageState } from '../../src/v2/page/contract';
import { installEditHistory, redrawTownPlan } from '../../src/v2/page/editHistory';

vi.mock('../../src/v2/page/shapeTools', () => ({ shapeToolsOf: () => undefined }));

afterEach(() => vi.unstubAllGlobals());

describe('New plan for this town', () => {
  it.each([true, false])('keeps roads and buildings in one transaction (town accepted: %s)', async accepted => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', { querySelector: () => ({ hidden: false }) });
    const original = { settlements: [{ key: 'main' }], roads: ['old'] };
    const rerouted = { ...original, roads: ['new'] };
    const rebuilt = { ...rerouted, settlements: [{ key: 'main', urban: {} }] };
    const state = { world: original, settings: defaultSettings(), mods: [], canvas: {}, client: { invalidateRetained: vi.fn(), show: vi.fn() }, roadEditor: { history: () => false }, riverEditor: {}, wallShapeEditor: {}, contourEditor: {} } as unknown as PageState;
    const actions = {
      generate: async (action: string) => {
        expect(autosaveHeld()).toBe(true);
        if (action === 'town' && !accepted) return false;
        Object.assign(state, { world: action === 'roads' ? rerouted : rebuilt });
        return true;
      },
      touchRecipe: vi.fn(),
      syncControls: vi.fn(),
      updateWorld: vi.fn(),
      setBusy: vi.fn(),
      toast: vi.fn(),
    } as unknown as PageActions;
    const history = installEditHistory(state, actions);
    const seed = state.settings.options.seed;
    const result = await redrawTownPlan(state, async () => {
      state.settings.options.seed = 'new-plan';
      return (await actions.generate('roads')) && actions.generate('town', 'main');
    });
    expect(autosaveHeld()).toBe(false);
    expect(result).toBe(accepted);
    expect(history.depth().undo).toBe(accepted ? 1 : 0);
    if (accepted) {
      expect(state.world).toBe(rebuilt);
      expect(await history.undo()).toBe(true);
    }
    expect(state.world).toBe(original);
    expect(state.settings.options.seed).toBe(seed);
    if (accepted) {
      expect(await history.redo()).toBe(true);
      expect(state.world).toBe(rebuilt);
      expect(state.settings.options.seed).toBe('new-plan');
    }
  });
});
