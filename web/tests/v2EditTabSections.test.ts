import { describe, expect, it } from 'vitest';
import { editorSection, INSPECTOR_HOST } from '../src/v2/editingTools';
import { levelsAbove, selectionParents } from '../src/v2/page/selectionParents';
import { extendSelection, mergeRefusal, mergeSubdivisions, type AreaSelection, type SelectedArea } from '../src/v2/subdivisionEdits';
import { createMapEditingActions } from '../src/v2/page/mapEditing';
import { polygonArea } from '../src/v2/urbanEditOptions';
import { makeOptions } from '../src/gen/options';
import type { V2Settings } from '../src/v2/contracts';
import type { World } from '../src/gen/types';
import type { PageActions, PageState } from '../src/v2/page/contract';

const rect = (x0: number, y0: number, x1: number, y1: number) => ({
  outer: [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ],
  holes: [],
});
const area = (id: string, x0: number, x1: number, parent = 0): SelectedArea => ({ id, index: Number(id.replace(/\D/g, '')) || 0, shape: rect(x0, 0, x1, 20), parent, point: { x: (x0 + x1) / 2, y: 10 } });
const settings = (): V2Settings => ({ options: makeOptions({ seed: 'edit-tab', culture: 'european-organic', population: 2000 }), extent: 3000, settlementCount: 1, local: {}, generation: 'procedural', urban: { backend: 'rust' } });

describe('Edit tab sections', () => {
  it('opens City content on selection, Paths on the road and river tools, Names on the label editor', () => {
    expect(['buildings', 'selection'].map(editorSection)).toEqual(['city', 'city']);
    expect(['paths', 'network:roads-draw', 'network:rivers'].map(editorSection)).toEqual(['paths', 'paths', 'paths']);
    expect(editorSection('labels')).toBe('names');
    expect(['navigate', 'family', 'busy', 'placement'].map(editorSection)).toEqual([undefined, undefined, undefined, undefined]);
  });
  it('keeps one inspector in the Edit tab, whatever tab is open', () => {
    expect(INSPECTOR_HOST).toBe('#edit-buildings');
  });
});

describe('selection parents', () => {
  const at = { x: 5, y: 5 };
  it('lists the levels above the selection, largest first', () => {
    expect(levelsAbove('house')).toEqual(['settlement', 'quarter', 'block', 'parcel']);
    expect(levelsAbove('block')).toEqual(['settlement', 'quarter']);
    expect(levelsAbove('settlement')).toEqual([]);
  });
  it('takes each parent from the same town, always lists the town and skips levels missing at the point', () => {
    const found = [
      { kind: 'building' as const, town: 'main' },
      { kind: 'parcel' as const, town: 'other' },
      { kind: 'parcel' as const, town: 'main' },
      { kind: 'quarter' as const, town: 'main' },
      { kind: 'road' as const },
    ];
    const crumbs = selectionParents(found, 'main', 'house', at);
    expect(crumbs.map(c => c.level)).toEqual(['settlement', 'quarter', 'parcel']);
    expect(crumbs[2].entity).toBe(found[2]);
    expect(crumbs.every(c => c.point === at)).toBe(true);
    expect(selectionParents(found, 'main', 'quarter', at).map(c => c.level)).toEqual(['settlement']);
  });
});

describe('multi-selection and merge', () => {
  it('Shift+click adds and removes areas of one town and level; another level starts over', () => {
    let selection: AreaSelection | undefined = extendSelection(undefined, 'main', 'parcel', area('p1', 0, 10));
    selection = extendSelection(selection, 'main', 'parcel', area('p2', 10, 18));
    expect(selection.items.map(x => x.id)).toEqual(['p1', 'p2']);
    selection = extendSelection(selection, 'main', 'parcel', area('p1', 0, 10));
    expect(selection.items.map(x => x.id)).toEqual(['p2']);
    expect(extendSelection(selection, 'main', 'block', area('3', 0, 10)).items.map(x => x.id)).toEqual(['3']);
    expect(extendSelection(selection, 'town-2', 'parcel', area('p5', 0, 10)).key).toBe('town-2');
  });
  it('merges contiguous lots of one block into the first, which keeps its id and use', () => {
    const s = settings();
    s.urban!.local = { main: { parcels: { overrides: { parcels: { p3: { culture: 'medina' } } } } } };
    s.urban!.buildings = { 'main/p3/building': { seed: 'x' } };
    const selection: AreaSelection = { key: 'main', kind: 'parcel', items: [area('p1', 0, 10), area('p3', 18, 25), area('p2', 10, 18)] };
    const outline = mergeSubdivisions(s, selection, { parcels: ['p2', 'p3'], requests: ['p3/building'] }, 'house')!;
    expect(polygonArea(outline)).toBeCloseTo(25 * 20);
    const parcels = s.urban!.local!.main.parcels!.overrides!.parcels!;
    expect(Object.keys(parcels)).toEqual(['p1']);
    expect(parcels.p1.role).toBe('house');
    expect(s.urban!.buildings!['main/p3/building']).toBeUndefined();
  });
  it('merges blocks of one quarter by deleting the absorbed ones, and refuses what the engine cannot merge', () => {
    const s = settings();
    const blocks: AreaSelection = { key: 'main', kind: 'block', items: [area('block:0.1', 0, 10, 4), area('block:0.2', 10, 30, 4)] };
    expect(polygonArea(mergeSubdivisions(s, blocks, { parcels: [], requests: [] })!)).toBeCloseTo(30 * 20);
    const saved = s.urban!.local!.main.parcels!.overrides!.blocks!;
    expect(saved['block:0.2']).toEqual({ deleted: true });
    expect(polygonArea(saved['block:0.1'].shape!)).toBeCloseTo(600);
    expect(mergeRefusal({ key: 'main', kind: 'quarter', items: [area('1', 0, 10), area('2', 10, 20)] })).toMatch(/Quarters/);
    expect(mergeRefusal({ ...blocks, items: [area('a', 0, 10, 1), area('b', 10, 20, 2)] })).toMatch(/same quarter/);
    expect(mergeRefusal({ ...blocks, items: [blocks.items[0]] })).toMatch(/at least two/);
    const apart = settings();
    expect(mergeSubdivisions(apart, { key: 'main', kind: 'parcel', items: [area('p1', 0, 10), area('p9', 30, 40)] }, { parcels: [], requests: [] })).toBeUndefined();
    expect(apart.urban!.local).toBeUndefined();
  });
});

describe('direct map edits', () => {
  it('keep the building edits, so a later city reroll reapplies them', async () => {
    const edit = { type: 'building', settlement: 'main', index: 0, signature: 's', patch: { storeys: 3 } };
    const world = { mapSize: 1000, stats: {}, terrain: undefined } as unknown as World;
    const state = { busy: false, mods: [edit], world, client: { invalidateRetained() {}, show: async () => {} } } as unknown as PageState;
    const actions = { touchRecipe() {}, updateWorld() {} } as unknown as PageActions;
    const next = { ...world, stats: { edited: 1 } } as unknown as World;
    await createMapEditingActions(state, actions).applyDirectMapEdit(next);
    expect(state.mods).toEqual([edit]);
    expect(state.pristine).toBe(next);
    expect(state.world).toBe(next);
  });
});
