import { describe, expect, it } from 'vitest';
import { mergedOutline } from '../src/v2/parcelMerge';
import { extendSelection, mergeSubdivisions, planMerge, restoreTownEdits, runSettingsTransaction, type AreaSelection, type SelectedArea } from '../src/v2/subdivisionEdits';
import { polygonArea } from '../src/v2/urbanEditOptions';
import type { V2Settings } from '../src/v2/contracts';

const rect = (x0: number, y0: number, x1: number, y1: number) => ({
  outer: [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ],
  holes: [],
});
const area = (id: string, x0: number, x1: number, parent = 0, y0 = 0, y1 = 20): SelectedArea => ({ id, index: x0, shape: rect(x0, y0, x1, y1), parent, point: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } });
const settings = (): V2Settings =>
  ({
    options: { seed: 'merge' },
    urban: {
      backend: 'rust',
      local: { town: { parcels: { overrides: { parcels: { b: { role: 'workshop' }, c: { culture: 'medina' } } } } }, other: { parcels: { overrides: { parcels: { x: { role: 'dwelling' } } } } } },
      buildings: { 'town/b/building': { seed: 'kept' }, 'other/x/building': { seed: 'other' } },
    },
  }) as unknown as V2Settings;

describe('staged subdivision merge', () => {
  it('merges A, C then B linking them into one outline, whatever the picking order', () => {
    const a = area('a', 0, 10),
      c = area('c', 20, 30),
      b = area('b', 10, 20);
    let selection: AreaSelection = extendSelection(undefined, 'town', 'parcel', a);
    selection = extendSelection(selection, 'town', 'parcel', c);
    // A and C alone do not touch: refused, C named as detached, nothing written.
    const detached = planMerge(settings(), selection);
    expect(detached.outline).toBeUndefined();
    expect(detached.detached).toEqual(['c']);
    selection = extendSelection(selection, 'town', 'parcel', b);
    expect(selection.items.map(item => item.id)).toEqual(['a', 'c', 'b']);
    const plan = planMerge(settings(), selection);
    expect(plan.refusal).toBeUndefined();
    expect(polygonArea(plan.outline!)).toBeCloseTo(600);
    // Remove then add B again: the staging follows, the kept area stays first.
    const removed = extendSelection(selection, 'town', 'parcel', b);
    expect(removed.items.map(item => item.id)).toEqual(['a', 'c']);
    expect(extendSelection(removed, 'town', 'parcel', b).items[0].id).toBe('a');
  });

  it('plans without writing, and writes one merge on a copy', () => {
    const before = settings(),
      snapshot = structuredClone(before);
    const selection: AreaSelection = { key: 'town', kind: 'parcel', items: [area('a', 0, 10), area('b', 10, 20)] };
    planMerge(before, selection);
    expect(before).toEqual(snapshot);
    const next = structuredClone(before);
    const outline = mergeSubdivisions(next, selection, { parcels: ['b'], requests: ['b/building'] }, 'dwelling');
    expect(polygonArea(outline!)).toBeCloseTo(400);
    const parcels = next.urban!.local!.town.parcels!.overrides!.parcels!;
    expect(parcels.a).toMatchObject({ role: 'dwelling', shape: outline });
    expect(parcels.b).toBeUndefined();
    expect(next.urban!.buildings!['town/b/building']).toBeUndefined();
    expect(before).toEqual(snapshot);
  });

  it('refuses lots across a street, lots meeting at a corner and quarters', () => {
    expect(planMerge(settings(), { key: 'town', kind: 'parcel', items: [area('a', 0, 10, 0), area('b', 10, 20, 1)] }).refusal).toMatch(/same block/);
    expect(mergedOutline(rect(0, 0, 10, 10), rect(10, 10, 20, 20))).toBeUndefined();
    const corner = planMerge(settings(), { key: 'town', kind: 'parcel', items: [area('a', 0, 10, 0, 0, 10), area('b', 10, 20, 0, 10, 20)] });
    expect(corner.refusal).toMatch(/do not touch/);
    expect(planMerge(settings(), { key: 'town', kind: 'quarter', items: [area('a', 0, 10), area('b', 10, 20)] }).refusal).toMatch(/Quarters/);
  });

  it('rolls the settings back when the run fails, throws or is cancelled, and never overwrites a replaced project', async () => {
    let current = settings();
    const host = { get: () => current, set: (s: V2Settings) => void (current = s) };
    const previous = current,
      next = structuredClone(current);
    expect(await runSettingsTransaction(host, next, async () => false)).toBe(false);
    expect(current).toBe(previous);
    await expect(
      runSettingsTransaction(host, next, async () => {
        throw new Error('engine refused');
      }),
    ).rejects.toThrow('engine refused');
    expect(current).toBe(previous);
    expect(await runSettingsTransaction(host, next, async () => true)).toBe(true);
    expect(current).toBe(next);
    const loaded = settings();
    expect(
      await runSettingsTransaction(host, structuredClone(loaded), async () => {
        current = loaded;
        return false;
      }),
    ).toBe(false);
    expect(current).toBe(loaded);
  });

  it('undo restores the town edits as before the merge and keeps other towns and later settings', () => {
    const before = settings();
    const merged = structuredClone(before);
    mergeSubdivisions(merged, { key: 'town', kind: 'parcel', items: [area('a', 0, 10), area('b', 10, 20)] }, { parcels: ['b'], requests: ['b/building'] });
    merged.urban!.local!.other.parcels!.overrides!.parcels!.x.role = 'temple';
    merged.urban!.buildings!['town/a/building'] = { seed: 'new' };
    merged.options.seed = 'later';
    restoreTownEdits(merged, before, 'town');
    expect(merged.urban!.local!.town).toEqual(before.urban!.local!.town);
    expect(merged.urban!.buildings!['town/b/building']).toEqual({ seed: 'kept' });
    expect(merged.urban!.buildings!['town/a/building']).toBeUndefined();
    expect(merged.urban!.local!.other.parcels!.overrides!.parcels!.x.role).toBe('temple');
    expect(merged.options.seed).toBe('later');
  });
});
